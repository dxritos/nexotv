// Abertura, resumo e créditos do episódio (TheIntroDB, pelo site do NexoTV). Só aparece quando a base tem o episódio.
import { aparelho } from './armazem';
import type { Faixa } from './fila';
import { SITE } from './site';

export type Trecho = [number, number];
export type Marcas = { intro: Trecho | null; recap: Trecho | null; credits: Trecho | null };

const memo = new Map<string, Marcas>();
export async function marcasDo(f: Faixa, dur: number): Promise<Marcas | null> {
  if (f.tipo !== 'episode' || !f.temporada || !f.episodio) return null;
  const k = `${f.titulo}|${f.temporada}|${f.episodio}`;
  if (memo.has(k)) return memo.get(k)!;
  try {
    const a = await aparelho();
    const r = await fetch(`${SITE}/api/abertura?mac=${encodeURIComponent(a.mac)}&key=${a.key}&title=${encodeURIComponent(f.titulo)}&s=${encodeURIComponent(f.temporada)}&e=${encodeURIComponent(f.episodio)}&dur=${Math.round(dur)}`, { headers: { 'user-agent': 'NexoTV-Android' } });
    if (!r.ok) return null;
    const j = (await r.json()) as Marcas;
    memo.set(k, j);
    return j;
  } catch { return null; }
}

/** trecho que dá para pular agora (abertura ou resumo) */
export function pularAgora(m: Marcas | null, pos: number): { tipo: 'abertura' | 'resumo'; ate: number } | null {
  if (!m) return null;
  for (const [tipo, t] of [['resumo', m.recap], ['abertura', m.intro]] as const) {
    if (t && pos >= t[0] && pos < t[1] - 2) return { tipo, ate: t[1] };
  }
  return null;
}
