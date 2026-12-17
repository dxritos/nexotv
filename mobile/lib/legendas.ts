// Legendas da internet (SubDL, pelo site do NexoTV): busca em português, baixa e mostra por cima do vídeo.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { aparelho } from './armazem';
import type { Faixa } from './fila';
import { SITE } from './site';
import { hashGuardado, motivoSemHash, tamanhoDoArquivo } from './hashArquivo';
import { logInfo } from './log';

export type OpcaoLegenda = { id: string; nome: string; lang: string; pacote?: boolean; exato?: boolean }; // exato: feita para este arquivo (impressão digital)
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
  const h = await hashGuardado(f.url).catch(() => '');
  const t = h ? await tamanhoDoArquivo(f.url) : 0;
  const j = await get(params(f) + (h ? `&hash=${h}&bytes=${t}` : ''));
  const itens: OpcaoLegenda[] = j.itens || [];
  const n = itens.filter((x) => x.exato).length;
  logInfo('legenda', h ? (n ? `Impressão digital achou ${n} legenda(s) feita(s) para este arquivo` : `Impressão digital: nenhuma legenda feita para este arquivo${j.hashInfo ? ` (${j.hashInfo})` : ''}`) : `Busca sem impressão digital (${motivoSemHash(f.url)})`, { titulo: f.titulo, ep: f.temporada ? `T${f.temporada}E${f.episodio}` : undefined });
  return { itens, diag: j.diag };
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

// Sincronia por toques: legenda de outra versão tem velocidade um pouco diferente (deriva ~1 s/min, ex.: Grimm 1,3%)
// e às vezes cortes diferentes (degrau). Entre dois toques a legenda segue a reta que liga os dois; depois do último,
// segue a velocidade medida pelos toques. Um salto grande em pouco tempo (corte) vira degrau, não reta.
const RAZ_MIN = 0.95, RAZ_MAX = 1.05;
const razao = (a: Ponto, b: Ponto) => (b[1] - a[1] > 1 ? (b[0] - a[0]) / (b[1] - a[1]) : 0); // segundos de legenda por segundo de vídeo
/** velocidade medida até o toque i: reta média (mínimos quadrados) dos toques dos 15 min anteriores — o toque humano
 *  erra ±2 s, então a média de vários toques mede bem melhor que dois toques; 0 = sem medida (menos de 2 min de toques) */
function razaoAte(pts: Ponto[], i: number): number {
  const g = pts.slice(0, i + 1).filter((p) => pts[i][1] - p[1] <= 900);
  if (g.length < 2 || pts[i][1] - g[0][1] < 120) return 0;
  const mv = g.reduce((a, p) => a + p[1], 0) / g.length, mc = g.reduce((a, p) => a + p[0], 0) / g.length;
  let num = 0, den = 0;
  for (const p of g) { num += (p[1] - mv) * (p[0] - mc); den += (p[1] - mv) ** 2; }
  const r = den ? num / den : 0;
  return r >= RAZ_MIN && r <= RAZ_MAX ? r : 0;
}
/** tempo da legenda que corresponde ao tempo v do vídeo */
export function tempoLegenda(v: number, pts: Ponto[], escala: number, atraso: number): number {
  if (!pts.length) return (v - atraso) / escala;
  let i = -1;
  for (let k = 0; k < pts.length; k++) if (pts[k][1] <= v + 0.01) i = k; else break;
  if (i >= 0 && i < pts.length - 1) {
    const r = razao(pts[i], pts[i + 1]);
    if (pts[i + 1][1] - pts[i][1] >= 60 && r >= RAZ_MIN && r <= RAZ_MAX) return pts[i][0] + (v - pts[i][1]) * r; // reta entre os toques
  }
  const b = Math.max(i, 0);
  const r = razaoAte(pts, i >= 0 ? i : pts.length - 1) || 1 / escala;
  return pts[b][0] + (v - pts[b][1]) * r;
}
/** atraso (s) que vale no tempo v do vídeo (para mostrar no painel) */
export const atrasoEm = (v: number, pts: Ponto[], escala: number, atraso: number) => (pts.length ? v - tempoLegenda(v, pts, escala, atraso) : atraso);
/** velocidade medida pelos toques (1 = igual ao vídeo), para o log */
export const velocidadeMedida = (pts: Ponto[]) => (pts.length > 1 ? razaoAte(pts, pts.length - 1) : 0);
/** novo toque (fala c ouvida no tempo v): vale daqui para a frente — apaga toques antigos à frente (e a menos de 20 s antes) */
export function comToque(pts: Ponto[], c: number, v: number): Ponto[] {
  return [...pts.filter((p) => p[1] < v - 20), [c, v] as Ponto].sort((x, y) => x[1] - y[1]).slice(-40);
}
