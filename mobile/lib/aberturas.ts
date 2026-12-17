// Abertura, resumo e créditos do episódio (TheIntroDB, pelo site do NexoTV). Só aparece quando a base tem o episódio.
import { aparelho } from './armazem';
import type { Faixa } from './fila';
import { SITE } from './site';
import { logAviso, logErro, logInfo } from './log';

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
    const ep = `${f.titulo} T${f.temporada} E${f.episodio}`;
    if (!r.ok) {
      const e = await r.json().catch(() => ({} as any));
      logErro('abertura', `${ep}: site respondeu ${r.status}${e?.error ? ` (${e.error})` : ''}`, { dur: Math.round(dur) });
      return null;
    }
    const j = (await r.json()) as Marcas;
    memo.set(k, j);
    const fx = (t: Trecho | null) => (t ? `${t[0]}–${t[1]} s` : '—');
    if (j.intro || j.recap || j.credits) logInfo('abertura', `${ep}: abertura ${fx(j.intro)} · resumo ${fx(j.recap)} · créditos ${fx(j.credits)}`, { dur: Math.round(dur) });
    else logAviso('abertura', `${ep}: sem marcação (botão de pular não aparece; próximo episódio por estimativa)`, { dur: Math.round(dur) });
    return j;
  } catch (e: any) { logErro('abertura', `${f.titulo} T${f.temporada} E${f.episodio}: sem resposta do site (${e?.message || e})`); return null; }
}

/** trecho que dá para pular agora (abertura ou resumo) */
export function pularAgora(m: Marcas | null, pos: number): { tipo: 'abertura' | 'resumo'; ate: number } | null {
  if (!m) return null;
  for (const [tipo, t] of [['resumo', m.recap], ['abertura', m.intro]] as const) {
    // aparece 2 s antes (a posição na tela anda de 1 em 1 s e as marcações da comunidade costumam vir atrasadas)
    if (t && pos >= t[0] - 2 && pos < t[1] - 2) return { tipo, ate: t[1] };
  }
  return null;
}
