// Legendas da internet (SubDL, pelo site do NexoTV): busca em português, baixa e mostra por cima do vídeo.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { aparelho } from './armazem';
import type { Faixa } from './fila';
import { SITE } from './site';

export type OpcaoLegenda = { id: string; nome: string; lang: string; pacote?: boolean };
export type Cue = [number, number, string];
export type Escolha = { id: string; nome: string; atraso: number; escala?: number; v?: number; pts?: Ponto[]; off?: boolean }; // off: desligada, mas a sincronia fica guardada
/** ponto de sincronia: fala c (tempo da legenda) ouvida no tempo v do vídeo */
export type Ponto = [number, number];

async function get(caminho: string) {
  const a = await aparelho();
  let r: Response;
  try { r = await fetch(`${SITE}/api/legenda?mac=${encodeURIComponent(a.mac)}&key=${a.key}&${caminho}`, { headers: { 'user-agent': 'NexoTV-Android' } }); }
  catch { throw new Error('Sem internet para buscar legendas.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erro ${r.status}`);
  return j;
}
const params = (f: Faixa) => `type=${f.tipo === 'episode' ? 'tv' : 'movie'}&title=${encodeURIComponent(f.titulo)}&s=${encodeURIComponent(f.temporada || '')}&e=${encodeURIComponent(f.episodio || '')}`;

export async function buscarLegendas(f: Faixa): Promise<{ itens: OpcaoLegenda[]; diag?: string }> {
  const j = await get(params(f));
  return { itens: j.itens || [], diag: j.diag };
}
export async function baixarLegenda(f: Faixa, id: string): Promise<Cue[]> {
  const j = await get(`baixar=${encodeURIComponent(id)}&formato=json&${params(f)}`);
  return Array.isArray(j.cues) ? j.cues : [];
}

/** texto da legenda no tempo t (busca binária; as falas vêm em ordem) */
export function falaEm(cues: Cue[], t: number): string {
  let lo = 0, hi = cues.length - 1, achou = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (cues[m][0] <= t) { achou = m; lo = m + 1; } else hi = m - 1; }
  const out: string[] = [];
  for (let i = achou; i >= 0 && i > achou - 3; i--) if (cues[i][1] > t) out.unshift(cues[i][2]); // falas sobrepostas
  return out.join('\n');
}

// lembra a legenda escolhida (e o ajuste de sincronia) por vídeo
const CHAVE = 'legendas_escolhidas';
async function mapa(): Promise<Record<string, Escolha & { at: number }>> {
  try { return JSON.parse((await AsyncStorage.getItem(CHAVE)) || '{}'); } catch { return {}; }
}
export async function escolhaDe(url: string): Promise<Escolha | null> { return (await mapa())[url] || null; }
export async function gravarEscolha(url: string, e: Escolha | null) {
  const m = await mapa();
  if (e) m[url] = { ...e, v: 2, at: Date.now() }; else delete m[url];
  const chaves = Object.keys(m).sort((a, b) => m[b].at - m[a].at);
  for (const k of chaves.slice(300)) delete m[k];
  await AsyncStorage.setItem(CHAVE, JSON.stringify(m)).catch(() => {});
}

// Quanto a legenda "encaixa" no vídeo: compara o fim da última fala com a duração do episódio.
// Menor nota = melhor; acima de 100 = não encaixou bem.
// Regra: sem conversão sempre que der (vídeo de IPTV costuma vir sem os créditos, então a legenda
// pode passar um pouco do fim). A conversão 25 -> 23,976 quadros/s só entra quando a legenda passa
// do fim por muito (mais de 90 s) e, convertida, cabe certinho — senão ela escorrega cada vez mais.
export function encaixe(cues: Cue[], dur: number): { nota: number; escala: number } {
  if (!cues.length || !(dur > 120)) return { nota: 50, escala: 1 };
  const fim = cues[cues.length - 1][1];
  const sobra = dur - fim; // créditos no fim (s); negativo = legenda passa do fim do vídeo
  const maxCred = Math.max(300, dur * 0.12);
  if (sobra >= -90 && sobra <= maxCred) return { nota: sobra >= 0 ? sobra * 0.1 : -sobra * 0.4, escala: 1 };
  if (sobra < -90) {
    const a = 23.976 / 25, s2 = dur - fim * a;
    if (s2 >= -5 && s2 <= maxCred) return { nota: 20 + Math.abs(s2) * 0.1, escala: a };
    return { nota: 1000 - sobra, escala: 1 };
  }
  return { nota: 200 + sobra / 10, escala: 1 }; // legenda curta demais (falta pedaço)
}

// Sincronia por trecho: legenda de outra versão (HDTV × WEB) tem cortes diferentes do vídeo e a diferença muda em degraus.
// Cada toque em "Sincronizar pela fala" vale do ponto em que foi feito para a frente, até o próximo toque.
/** atraso (s) que vale no tempo v do vídeo: o do último toque antes de v (antes do 1º toque, o do 1º) */
export function atrasoEm(v: number, pts: Ponto[], escala: number, atraso: number): number {
  if (!pts.length) return atraso;
  let p = pts[0];
  for (const x of pts) if (x[1] <= v + 0.01) p = x; else break;
  return p[1] - escala * p[0];
}
/** tempo da legenda que corresponde ao tempo v do vídeo */
export const tempoLegenda = (v: number, pts: Ponto[], escala: number, atraso: number) => (v - atrasoEm(v, pts, escala, atraso)) / escala;
/** novo toque (fala c ouvida no tempo v): vale daqui para a frente — apaga toques antigos à frente (e a menos de 20 s antes) */
export function comToque(pts: Ponto[], c: number, v: number): Ponto[] {
  return [...pts.filter((p) => p[1] < v - 20), [c, v] as Ponto].sort((x, y) => x[1] - y[1]).slice(-40);
}
