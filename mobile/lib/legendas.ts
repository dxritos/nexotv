// Legendas da internet (SubDL, pelo site do NexoTV): busca em português, baixa e mostra por cima do vídeo.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { aparelho } from './armazem';
import type { Faixa } from './fila';
import { SITE } from './site';

export type OpcaoLegenda = { id: string; nome: string; lang: string; pacote?: boolean };
export type Cue = [number, number, string];
export type Escolha = { id: string; nome: string; atraso: number; escala?: number; v?: number };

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

// velocidades comuns entre legenda e vídeo (23,976 / 24 / 25 quadros por segundo)
const RAZOES = [1, 23.976 / 25, 25 / 23.976, 24 / 25, 25 / 24, 23.976 / 24, 24 / 23.976];

/** 1 toque em "Sincronizar pela fala": com o ponto (fala c no tempo v do vídeo), descobre também a velocidade.
 * A última fala tem de cair antes do fim do vídeo (sobram só os créditos): fica a razão que deixa a sobra
 * menor e não negativa. Sem duração, ou tocado perto do fim (não dá para saber), fica 1. */
export function escalaPorAncora(cues: Cue[], dur: number, c: number, v: number): { escala: number; atraso: number } {
  const base = { escala: 1, atraso: v - c };
  if (!cues.length || !(dur > 300)) return base;
  const ultima = cues[cues.length - 1][1];
  if (ultima - c < 600) return base; // pouco trecho até o fim: a velocidade quase não muda nada
  const maxCred = Math.max(300, dur * 0.15);
  let melhor = { ...base, nota: Infinity };
  for (const a of RAZOES) {
    const b = v - a * c;
    const sobra = dur - (a * ultima + b);
    if (sobra < -15 || sobra > maxCred) continue;
    // empate entre razões quase iguais: prefere 1, depois 23,976↔25 (o caso comum), depois as de 24
    const nota = Math.abs(sobra) + (a === 1 ? 0 : a === RAZOES[1] || a === RAZOES[2] ? 8 : 30);
    if (nota < melhor.nota) melhor = { escala: a, atraso: b, nota };
  }
  return melhor.nota === Infinity ? base : { escala: melhor.escala, atraso: melhor.atraso };
}

/** 2 toques bem separados: razão medida, encostada na comum mais próxima (se estiver a menos de 0,4%) */
export function razaoMedida(a: number): number {
  const perto = RAZOES.reduce((m, r) => (Math.abs(r - a) < Math.abs(m - a) ? r : m), 1);
  return Math.abs(perto - a) / perto < 0.004 ? perto : a;
}
