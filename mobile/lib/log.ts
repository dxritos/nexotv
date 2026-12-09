// Terminal de logs do painel: erros, avisos e eventos do app vão para o site em lotes (sem usuário/senha das listas).
import { AppState } from 'react-native';
import { aparelho } from './armazem';
import { ehPC } from './pc';

const SITE = 'https://nexotv.farias.app.br';
type Nivel = 'erro' | 'aviso' | 'info';
type Linha = { at: number; nivel: Nivel; cat: string; msg: string; ctx?: Record<string, unknown> };

let fila: Linha[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let enviando = false;
let ouvindo = false;
const vistos = new Map<string, number>(); // a mesma mensagem repetida em menos de 60 s não vai de novo (ex.: reconectando)

/** link de vídeo/servidor sem usuário e senha: só o servidor e o tipo do arquivo */
export function semSenha(url?: string): string {
  if (!url) return '';
  if (!/^https?:/i.test(url)) return 'arquivo baixado';
  try {
    const u = new URL(url);
    const ext = (u.pathname.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || '';
    const tipo = (u.pathname.match(/^\/(live|movie|series|timeshift)\//i) || [])[1] || '';
    return [u.host, tipo, ext && '.' + ext.toLowerCase()].filter(Boolean).join(' ');
  } catch { return '?'; }
}

export function log(nivel: Nivel, cat: string, msg: string, ctx?: Record<string, unknown>) {
  const t = Date.now();
  const chave = `${nivel}|${cat}|${msg}`;
  if (t - (vistos.get(chave) || 0) < 60000) return;
  vistos.set(chave, t);
  if (vistos.size > 300) vistos.clear();
  fila.push({ at: Math.floor(t / 1000), nivel, cat, msg: msg.slice(0, 400), ctx });
  if (fila.length > 200) fila = fila.slice(-200);
  if (!ouvindo) { ouvindo = true; AppState.addEventListener('change', (st) => { if (st !== 'active') enviarLogs(); }); }
  agendar(nivel === 'erro' ? 3000 : 15000);
}
export const logErro = (cat: string, msg: string, ctx?: Record<string, unknown>) => log('erro', cat, msg, ctx);
export const logAviso = (cat: string, msg: string, ctx?: Record<string, unknown>) => log('aviso', cat, msg, ctx);
export const logInfo = (cat: string, msg: string, ctx?: Record<string, unknown>) => log('info', cat, msg, ctx);

function agendar(ms: number) {
  if (timer) { if (ms >= 15000) return; clearTimeout(timer); }
  timer = setTimeout(() => { timer = null; enviarLogs(); }, ms);
}

export async function enviarLogs() {
  if (enviando || !fila.length) return;
  enviando = true;
  const lote = fila.splice(0, 40);
  try {
    const a = await aparelho();
    const r = await fetch(`${SITE}/api/log`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mac: a.mac, key: a.key, origem: ehPC ? 'pc' : 'android', linhas: lote }) });
    if (r.status >= 500 || r.status === 429) throw new Error(String(r.status));
  } catch {
    fila = lote.concat(fila).slice(-200); // sem internet: tenta de novo daqui a pouco
    enviando = false;
    agendar(60000);
    return;
  }
  enviando = false;
  if (fila.length) agendar(2000);
}
