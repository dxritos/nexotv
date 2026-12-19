// POST /api/trechos { mac, key, sid, k, t, s, dur, pos, visto, segs: [[de, até, hora, modo]], ev: [[hora, de, para, como]] }
// Trechos exatos do celular/PC (painel > Assistidos). O app manda a sessão inteira a cada 60 s e ao fechar o player:
// cada envio substitui o anterior da mesma sessão (sid), então um envio perdido não estraga nada.
import { db, json, fail, readJson, now, deviceAuth } from '../../src/lib.js';

const COMO = new Set(['seta', 'toque', 'barra', 'arrastar', 'abertura', 'outro', 'pausa']);
const clip = (v, n) => String(v ?? '').slice(0, n);
const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : 0);

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const a = await deviceAuth(env, request, body.mac, String(body.key ?? ''));
  if (a.error) return a.error;
  const sid = String(body.sid || '');
  if (!/^[a-z0-9]{6,40}$/.test(sid)) return fail('Sessão inválida.');
  const k = ['vod', 'episode'].includes(body.k) ? body.k : '';
  if (!k || !body.t) return fail('Vídeo inválido.');
  const t = now();
  const segs = (Array.isArray(body.segs) ? body.segs : []).slice(-300)
    .filter((x) => Array.isArray(x) && x.length >= 3)
    .map((x) => [Math.max(0, num(x[0])), Math.max(0, num(x[1])), Math.round(Number(x[2]) || t), x[3] === 2 ? 2 : 0])
    .filter((x) => x[1] >= x[0] && Math.abs(x[2] - t) < 2 * 86400);
  const ev = (Array.isArray(body.ev) ? body.ev : []).slice(-300)
    .filter((x) => Array.isArray(x) && x.length >= 4)
    .map((x) => [Math.round(Number(x[0]) || t), Math.max(0, num(x[1])), Math.max(0, num(x[2])), COMO.has(x[3]) ? x[3] : 'outro', Math.max(0, Math.round(Number(x[4]) || 0))])
    .filter((x) => Math.abs(x[0] - t) < 2 * 86400);
  if (!segs.length && !ev.length) return json({ ok: true });
  const { tr, evs } = montar(segs, ev);
  const dur = Math.max(0, Math.round(Number(body.dur) || 0)), pos = Math.max(0, Math.round(Number(body.pos) || 0));
  const visto = Math.max(0, Math.min(Math.round(Number(body.visto) || 0), 12 * 3600));
  const d = await db(env);
  const ja = await d.prepare('SELECT id FROM watch_sid WHERE sid = ? AND mac = ?').bind(sid, a.mac).first();
  if (ja) {
    await d.batch([
      d.prepare('UPDATE watch_log SET fim = ?, pos = ?, dur = ? WHERE id = ? AND mac = ?').bind(t, pos, dur, ja.id, a.mac),
      d.prepare('INSERT OR REPLACE INTO watch_tr (id, pos0, tr, visto, la, lp, pz) VALUES (?, ?, ?, ?, ?, ?, 0)').bind(ja.id, Math.round(tr[0]?.[0] || 0), JSON.stringify(tr), visto, t, pos),
      d.prepare('UPDATE watch_sid SET ev = ? WHERE sid = ?').bind(JSON.stringify(evs), sid),
    ]);
  } else {
    const ini = Math.max(t - 12 * 3600, Math.min(t, ...segs.map((x) => x[2]), ...ev.map((x) => x[0])));
    const r = await d.prepare('INSERT INTO watch_log (mac, k, t, s, ini, fim, pos, dur) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(a.mac, k, clip(body.t, 120), clip(body.s, 120), ini, t, pos, dur).run();
    const id = r.meta?.last_row_id;
    if (id) {
      await d.batch([
        d.prepare('INSERT OR REPLACE INTO watch_tr (id, pos0, tr, visto, la, lp, pz) VALUES (?, ?, ?, ?, ?, ?, 0)').bind(id, Math.round(tr[0]?.[0] || 0), JSON.stringify(tr), visto, t, pos),
        d.prepare('INSERT OR REPLACE INTO watch_sid (sid, id, mac, ev) VALUES (?, ?, ?, ?)').bind(sid, id, a.mac, JSON.stringify(evs)),
      ]);
    }
    if (Math.random() < 0.02) await d.prepare('DELETE FROM watch_sid WHERE id NOT IN (SELECT id FROM watch_log)').run();
  }
  return json({ ok: true });
}

// Junta os toques seguidos na seta/toque duplo para frente (com menos de 8 s vistos entre eles) num trecho "pulando" (modo 9).
// Um toque só continua sendo um salto comum. Os toques que viraram "pulando" ficam marcados no evento (5º campo = 1).
function montar(segs, ev) {
  const itens = [...ev.map((e, i) => ({ q: 'e', t: e[0], o: 0, i })), ...segs.map((s, i) => ({ q: 's', t: s[2], o: 1, i }))].sort((a, b) => a.t - b.t || a.o - b.o);
  const out = [], evs = ev.map((e) => [e[0], e[1], e[2], e[3], 0, e[4] || 0]); // [hora, de, para, como, pulando, segundos (pausa)]
  let ch = null;
  const flush = () => {
    if (!ch) return;
    if (ch.n >= 2) { out.push([ch.de, ch.ate, ch.em, 9]); ch.evs.forEach((i) => { evs[i][4] = 1; }); }
    else out.push(...ch.abs);
    ch = null;
  };
  for (const it of itens) {
    if (it.q === 'e') {
      const [em, de, para, como] = ev[it.i];
      if (como === 'pausa') { flush(); continue; }
      if (para > de && (como === 'seta' || como === 'toque')) {
        if (ch && Math.abs(ch.ate - de) <= 15) { ch.ate = Math.max(ch.ate, para); ch.n += 1; ch.evs.push(it.i); }
        else { flush(); ch = { de, ate: para, em, n: 1, abs: [], evs: [it.i] }; }
      } else flush();
    } else {
      const s = segs[it.i];
      if (ch && Math.abs(s[0] - ch.ate) <= 3 && s[1] - s[0] < 8) { ch.abs.push(s); ch.ate = Math.max(ch.ate, s[1]); }
      else { flush(); out.push(s); }
    }
  }
  flush();
  return { tr: out.slice(-300), evs };
}
