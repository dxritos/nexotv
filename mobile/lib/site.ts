// Conversa com o site do NexoTV (mesmo servidor da TV e do painel).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { aparelho, avisarPrefs, type Lista } from './armazem';
import { gravarBloqueios, gravarOcultos } from './bloqueios';
import { esquecerCompletos } from './xtream';
import { ehPC } from './pc';
import { logErro } from './log';

const TIPO = ehPC ? 'pc' : 'celular';
// versão que vai para o painel: plataforma + começo do código da atualização (para saber se o aparelho já pegou a última)
function versaoApp() {
  if (ehPC) return 'pc';
  try { const U = require('expo-updates'); const id = String(U.updateId || ''); return id ? `android·${id.slice(0, 8)}` : 'android'; } catch { return 'android'; }
} // app de Windows aparece como computador no painel

export const SITE = 'https://nexotv.farias.app.br';

async function getJson(caminho: string) {
  let r: Response;
  try { r = await fetch(SITE + caminho, { headers: { 'user-agent': 'NexoTV-Android' } }); }
  catch (e: any) { logErro('site', `Sem conexão com o site (${caminho.split('?')[0]}): ${e?.message || e}`); throw new Error('Sem conexão com o servidor do NexoTV. Confira a internet.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { logErro('site', `${caminho.split('?')[0]} respondeu ${r.status}${j.error ? `: ${j.error}` : ''}`); throw new Error(j.error || `Erro ${r.status}`); }
  return j;
}
async function postJson(caminho: string, corpo: unknown) {
  const r = await fetch(SITE + caminho, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error(`Erro ${r.status}`);
}

// Registra o celular no 1º acesso e devolve as listas dele
export async function buscarListas(): Promise<Lista[]> {
  const a = await aparelho();
  const j = await getJson(`/api/device?mac=${encodeURIComponent(a.mac)}&key=${a.key}&kind=${TIPO}`);
  // bloqueio de conteúdo adulto definido no painel (fica guardado: vale mesmo sem internet)
  const novo = j.bloqueioAdulto ? '1' : '0';
  let mudou = false;
  if ((await AsyncStorage.getItem('bloqueio_adulto')) !== novo) { await AsyncStorage.setItem('bloqueio_adulto', novo); mudou = true; }
  // categorias bloqueadas no painel
  if (await gravarBloqueios(j.categoriasBloqueadas || [])) mudou = true;
  // canais ocultados no painel (fora do ar)
  if (await gravarOcultos(j.playlists || [])) { mudou = true; esquecerCompletos(); }
  if (mudou) avisarPrefs();
  return j.playlists || [];
}

export type Meta = { found: boolean; title?: string; overview?: string; rating?: number; votes?: number; year?: string; runtime?: number; genres?: string; poster?: string; backdrop?: string; trailer?: string; recs?: string[][]; cor?: string };
export type Temporada = { found: boolean; episodes?: { n: number; name: string; overview: string; runtime: number; still: string }[] };

export async function meta(tipo: 'movie' | 'tv', titulo: string): Promise<Meta> {
  const a = await aparelho();
  try { return await getJson(`/api/meta?mac=${encodeURIComponent(a.mac)}&key=${a.key}&type=${tipo}&title=${encodeURIComponent(titulo)}`); }
  catch { return { found: false }; }
}
/** listas prontas do TMDB (mais bem avaliados / lançamentos) — títulos para procurar na lista */
export async function listaTmdb(nome: 'top_movie' | 'top_tv' | 'novos_movie' | 'novos_tv' | 'semana_movie' | 'semana_tv' | 'br_movie' | 'br_tv'): Promise<string[][]> {
  const a = await aparelho();
  try { return (await getJson(`/api/meta?mac=${encodeURIComponent(a.mac)}&key=${a.key}&lista=${nome}`)).titles || []; }
  catch { return []; }
}
export async function metaTemporada(titulo: string, temporada: string): Promise<Temporada> {
  const a = await aparelho();
  try { return await getJson(`/api/meta?mac=${encodeURIComponent(a.mac)}&key=${a.key}&type=tv&season=${temporada}&title=${encodeURIComponent(titulo)}`); }
  catch { return { found: false }; }
}

// "Sinal de vida" para o painel (online / o que está tocando)
export type Tocando = { k: 'live' | 'vod' | 'episode'; t: string; s?: string; pos?: number; dur?: number; paused?: boolean; sid?: string } | null;
export async function status(tela: string, tocando: Tocando) {
  const a = await aparelho();
  postJson('/api/status', { mac: a.mac, key: a.key, screen: tela, playing: tocando, version: versaoApp(), kind: TIPO }).catch(() => {});
}
