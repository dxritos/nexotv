// Trechos assistidos com precisão de segundos (painel > Assistidos).
// O player chama amostra() a cada 1 s; aqui se vê o que aconteceu de verdade: tocando normal, em 2×, pausado,
// e cada pulo (de onde para onde e como: seta/botão, toque duplo, barra, arrastar no vídeo, pular abertura).
// Tudo vai junto para o site a cada 60 s e ao fechar o player (a sessão inteira, então um envio perdido não estraga nada).
// Não mexe no player: só observa.
import { aparelho } from './armazem';
import { SITE } from './site';

export type Como = 'seta' | 'toque' | 'barra' | 'arrastar' | 'abertura' | 'retomar';
type Seg = [number, number, number, number]; // de, até (s do vídeo), hora (s), modo (0 normal, 2 = 2×)
type Ev = [number, number, number, string, number?]; // hora, de, para, como ('pausa': de = para = onde pausou, 5º = segundos pausado)

type Sessao = {
  sid: string; k: string; t: string; s: string; dur: number;
  segs: Seg[]; ev: Ev[]; visto: number; cur: Seg | null;
  lp: number | null; la: number; tocava: boolean; vel: number;
  dica: Como | null; dicaEm: number; enviadoEm: number; mudou: boolean;
  pzEm: number; pzPos: number; // pausa feita pela pessoa (começo e onde)
};
let S: Sessao | null = null;
const agora = () => Date.now() / 1000;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** começa a registrar um vídeo (filme/episódio); fecha e envia o anterior */
export function abrirSessao(f: { tipo: string; titulo: string; sub?: string } | null) {
  fecharSessao();
  if (!f || f.tipo === 'live') return null; // canal ao vivo: sem minutagem (fica no registro comum)
  S = {
    sid: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, k: f.tipo, t: f.titulo, s: f.sub || '', dur: 0,
    segs: [], ev: [], visto: 0, cur: null, lp: null, la: agora(), tocava: false, vel: 1, dica: null, dicaEm: 0, enviadoEm: agora(), mudou: false, pzEm: 0, pzPos: 0,
  };
  return S.sid;
}
export const sidAtual = () => S?.sid || '';

/** o player vai pular agora: diz como (vale para o próximo salto de posição visto em até 30 s) */
export function dica(como: Como) { if (S) { S.dica = como; S.dicaEm = agora(); } }

function fecharPausa(t: number) {
  if (!S || !S.pzEm) return;
  const seg = Math.round(t - S.pzEm);
  if (seg >= 3) { S.ev.push([Math.round(S.pzEm), r1(S.pzPos), r1(S.pzPos), 'pausa', seg]); S.mudou = true; }
  S.pzEm = 0;
}

function fechar(ate: number) {
  if (!S || !S.cur) return;
  S.cur[1] = r1(Math.max(S.cur[0], ate));
  if (S.cur[1] - S.cur[0] >= 1) S.segs.push(S.cur);
  if (S.segs.length > 300) S.segs = S.segs.slice(-300);
  S.cur = null; S.mudou = true;
}

/** posição atual (a cada ~1 s). carregando = abrindo/reconectando: não conta nem detecta pulo até voltar.
 *  pausou = a pessoa apertou pausar (parado carregando não é pausa) */
export function amostra(pos: number, tocando: boolean, vel: number, dur: number, carregando: boolean, pausou = false) {
  if (!S || !isFinite(pos)) return;
  const t = agora();
  if (dur > 0) S.dur = Math.round(dur);
  const modo = vel >= 1.5 ? 2 : 0;
  if (carregando) { S.la = t; return; }
  // pausa da pessoa: guarda onde e quanto tempo ficou parado
  if (pausou && !S.pzEm) { S.pzEm = t; S.pzPos = pos; }
  else if (!pausou && S.pzEm) { fecharPausa(t); }
  if (S.lp == null) { S.lp = pos; S.la = t; S.tocava = tocando; S.vel = vel; if (tocando) S.cur = [r1(pos), r1(pos), Math.round(t), modo]; return; }
  const dt = Math.max(0, t - S.la);
  const esperado = S.tocava ? S.vel * dt : 0;
  const delta = pos - S.lp;
  if (Math.abs(delta - esperado) > Math.max(2.5, esperado * 0.5)) {
    // pulo: o trecho atual acaba onde estava (+ o que andou até o pulo)
    const de = Math.min(S.lp + esperado, S.dur || Infinity);
    fechar(de);
    const como = S.dica && t - S.dicaEm < 30 ? S.dica : null;
    if (como !== 'retomar') S.dica = null; // reabrindo: pode pular 2× (0 e depois o ponto salvo), nenhum conta
    if (como !== 'retomar') S.ev.push([Math.round(t), r1(de), r1(pos), como || 'outro']);
    if (S.ev.length > 300) S.ev = S.ev.slice(-300);
    if (tocando) S.cur = [r1(pos), r1(pos), Math.round(t), modo];
    S.mudou = true;
  } else if (tocando) {
    if (delta > 0) S.visto += dt; // tocando de verdade (travado carregando não conta)
    if (S.cur && S.cur[3] !== modo) { fechar(pos); S.cur = [r1(pos), r1(pos), Math.round(t), modo]; } // trocou de velocidade
    if (!S.cur) S.cur = [r1(S.tocava ? S.lp : pos), r1(pos), Math.round(t), modo];
    else S.cur[1] = r1(Math.max(S.cur[1], pos));
  } else if (S.cur) fechar(pos); // pausou
  S.lp = pos; S.la = t; S.tocava = tocando; S.vel = vel;
  if (t - S.enviadoEm >= 60) enviar();
}

async function enviar() {
  if (!S) return;
  S.enviadoEm = agora();
  const x = S;
  const segs = x.cur ? [...x.segs, [x.cur[0], x.cur[1], x.cur[2], x.cur[3]] as Seg] : x.segs;
  const ev = x.pzEm && agora() - x.pzEm >= 3 ? [...x.ev, [Math.round(x.pzEm), r1(x.pzPos), r1(x.pzPos), 'pausa', Math.round(agora() - x.pzEm)] as Ev] : x.ev;
  if (!segs.length && !ev.length) return;
  try {
    const a = await aparelho();
    await fetch(`${SITE}/api/trechos`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mac: a.mac, key: a.key, sid: x.sid, k: x.k, t: x.t, s: x.s, dur: x.dur, pos: x.lp || 0, visto: Math.round(x.visto), segs, ev }),
    });
  } catch { /* sem internet: vai no próximo envio (a sessão inteira vai de novo) */ }
}

/** saiu do player ou trocou de vídeo: fecha o trecho e manda tudo */
export function fecharSessao() {
  if (!S) return;
  fecharPausa(agora());
  fechar(S.lp ?? 0);
  enviar();
  S = null;
}
