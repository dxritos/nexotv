// Backup do celular no site: histórico, progresso, assistidos, favoritos, "Assistir depois", preferências e
// a lista de downloads. Vai sozinho (ao abrir e ao sair do app, no máximo a cada 30 min, só se mudou).
// No celular novo, "Já usava o NexoTV em outro celular" traz tudo de volta.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import { aparelho, lerListaAtual, lerListas, type Lista } from './armazem';
import { SITE } from './site';
import { ehPC } from './pc';

// celular e computador (app de Windows) usam o mesmo backup; o navegador comum não
const semBackup = Platform.OS === 'web' && !ehPC;

const POR_LISTA = ['fav_live', 'fav_vod', 'fav_series', 'depois', 'recentes', 'pos', 'vistos'];
const GLOBAIS = ['g_recentes', 'g_pos', 'g_vistos', 'g_migrado', 'prefs', 'downloads_wifi', 'pref_ordem_vod', 'pref_ordem_series', 'pref_cat_vod', 'pref_cat_series', 'pin_adulto', 'g_favs', 'g_depois', 'g_marcas_migrado', 'g_removidos'];
const PREFIXOS = ['abertura_', 'eps_'];
const MAX = 240 * 1024; // o site aceita até 256 KB

/** mesma "assinatura" de lista que o site usa (servidor + usuário, ou o link da M3U) */
export const assinatura = (l: Lista) => (l.type === 'xtream' ? `x|${String(l.dns).toLowerCase()}|${String(l.user).toLowerCase()}` : `m|${String(l.url).toLowerCase()}`);

async function montar() {
  const listas = await lerListas();
  const global: Record<string, string> = {};
  const todas = await AsyncStorage.getAllKeys();
  const chaves = [...GLOBAIS, ...todas.filter((k) => PREFIXOS.some((p) => k.startsWith(p)))];
  for (const [k, v] of await AsyncStorage.multiGet(chaves)) if (v != null) global[k] = v;
  const porLista: Record<string, Record<string, string>> = {};
  for (const l of listas) {
    const pares = await AsyncStorage.multiGet(POR_LISTA.map((n) => `l${l.id}_${n}`));
    const o: Record<string, string> = {};
    for (const [k, v] of pares) if (v != null && v !== '[]' && v !== '{}') o[k.replace(`l${l.id}_`, '')] = v;
    if (Object.keys(o).length) porLista[assinatura(l)] = o;
  }
  // downloads: só a lista do que estava baixado (os arquivos não vão)
  try {
    const d = JSON.parse((await AsyncStorage.getItem('downloads')) || '[]');
    global.downloads_lista = JSON.stringify(d.map((x: any) => ({ url: x.url, titulo: x.titulo, sub: x.sub, tipo: x.tipo, item: x.item, serieId: x.serieId, temporada: x.temporada, episodio: x.episodio, img: x.img, lista: x.lista })));
  } catch { /* sem downloads */ }
  const idAtual = await lerListaAtual();
  const listaAtual = listas.find((l) => l.id === idAtual);
  let dados = { app: 'android', v: 1, em: Date.now(), listaAtual: listaAtual ? assinatura(listaAtual) : '', global, porLista };
  let txt = JSON.stringify(dados);
  // grande demais: corta primeiro o que é menos importante (progresso por link, assistidos por link)
  for (const corte of ['pos', 'vistos', 'recentes'] as const) {
    if (txt.length <= MAX) break;
    for (const k of Object.keys(porLista)) delete porLista[k][corte];
    dados = { ...dados, porLista }; txt = JSON.stringify(dados);
  }
  return txt;
}

const hashDe = (txt: string) => { const sem = txt.replace(/"em":\d+,/, ''); let h = 0; for (let i = 0; i < sem.length; i++) h = (h * 31 + sem.charCodeAt(i)) | 0; return String(h); };

/** ok = o site tem tudo · pendente = mudou algo desde o último backup · nunca = ainda não tem backup */
export async function estadoBackup(): Promise<'ok' | 'pendente' | 'nunca'> {
  const salvo = await AsyncStorage.getItem('nuvem_hash');
  if (!salvo) return (await ultimoBackup()) ? 'pendente' : 'nunca';
  return hashDe(await montar()) === salvo ? 'ok' : 'pendente';
}

let enviando = false;
/** intervalo: espera mínima entre envios (30 min; com aparelho vinculado, bem menos) */
export async function fazerBackup(forcar = false, intervalo = 30 * 60e3): Promise<{ ok: boolean; msg?: string }> {
  if (semBackup || enviando) return { ok: false };
  enviando = true;
  try {
    const ultimo = Number(await AsyncStorage.getItem('nuvem_em')) || 0;
    if (!forcar && Date.now() - ultimo < intervalo) return { ok: true };
    const txt = await montar();
    if (txt.length > MAX) return { ok: false, msg: 'Backup grande demais.' };
    // não reenvia o que não mudou (ignora o carimbo de hora)
    const h = hashDe(txt);
    if (!forcar && h === (await AsyncStorage.getItem('nuvem_hash'))) { await AsyncStorage.setItem('nuvem_em', String(Date.now())); return { ok: true }; }
    const a = await aparelho();
    const r = await fetch(`${SITE}/api/backup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mac: a.mac, key: a.key, data: txt, model: ehPC ? 'Windows' : 'Android' }) });
    if (!r.ok) return { ok: false, msg: (await r.json().catch(() => ({}))).error || `Erro ${r.status}` };
    await AsyncStorage.multiSet([['nuvem_em', String(Date.now())], ['nuvem_hash', String(h)]]);
    return { ok: true };
  } catch { return { ok: false, msg: 'Sem conexão com o site.' }; }
  finally { enviando = false; }
}

/** aplica um backup vindo do site (as listas já precisam estar baixadas neste aparelho) */
export async function restaurar(dados: any, listas: Lista[]): Promise<{ n: number; atual?: number }> {
  if (!dados || dados.app !== 'android') return { n: 0 };
  const pares: [string, string][] = [];
  for (const [k, v] of Object.entries(dados.global || {})) if (k !== 'downloads_lista' && typeof v === 'string') pares.push([k, v]);
  const porAss = new Map(listas.map((l) => [assinatura(l), l.id]));
  let n = 0;
  for (const [ass, o] of Object.entries(dados.porLista || {})) {
    const id = porAss.get(ass);
    if (id == null) continue;
    n++;
    for (const [nome, v] of Object.entries(o as Record<string, string>)) pares.push([`l${id}_${nome}`, v]);
  }
  const atual = dados.listaAtual ? porAss.get(dados.listaAtual) : undefined;
  if (atual != null) pares.push(['lista_atual', JSON.stringify(atual)]);
  if (pares.length) await AsyncStorage.multiSet(pares);
  if (dados.global?.downloads_lista && dados.global.downloads_lista !== '[]') await AsyncStorage.setItem('downloads_para_baixar', dados.global.downloads_lista);
  return { n, atual };
}

export async function ultimoBackup(): Promise<number> {
  try {
    const a = await aparelho();
    const r = await fetch(`${SITE}/api/migrar?mac=${encodeURIComponent(a.mac)}&key=${a.key}`);
    const j = await r.json();
    return (j.ultimo || 0) * 1000;
  } catch { return Number(await AsyncStorage.getItem('nuvem_em')) || 0; }
}

/** celular novo: puxa listas + backup do aparelho antigo */
export async function trazerDoAntigo(oldMac: string, oldKey: string) {
  const a = await aparelho();
  let r: Response;
  try { r = await fetch(`${SITE}/api/migrar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mac: a.mac, key: a.key, oldMac: oldMac.trim().toUpperCase(), oldKey: oldKey.replace(/\D/g, ''), manter: ehPC }) }); }
  catch { throw new Error('Sem conexão com o site do NexoTV. Confira a internet.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erro ${r.status}`);
  return j as { copiadas: number; removido: boolean; backup: any };
}

let ligado = false;
export function ligarBackupAutomatico() {
  if (ligado || semBackup) return;
  ligado = true;
  setTimeout(() => fazerBackup().catch(() => {}), 60e3);
  AppState.addEventListener('change', (st) => { if (st === 'background') fazerBackup().catch(() => {}); });
}

/** o painel mandou restaurar um backup neste celular: aplica (uma vez) ao abrir o app */
export async function verificarRestauracao(listas: Lista[]): Promise<{ aplicou: boolean; atual?: number }> {
  if (semBackup) return { aplicou: false };
  try {
    const a = await aparelho();
    const r = await fetch(`${SITE}/api/backup?mac=${encodeURIComponent(a.mac)}&key=${a.key}`);
    const j = await r.json();
    if (!j?.restore || j.restore.app !== 'android') return { aplicou: false };
    const { atual } = await restaurar(j.restore, listas);
    await AsyncStorage.removeItem('nuvem_hash'); // manda um backup novo depois
    return { aplicou: true, atual };
  } catch { return { aplicou: false }; }
}
