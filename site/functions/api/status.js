// POST /api/status { mac, key, screen, playing: { k, t, s, pos, dur } } — "sinal de vida" da TV (a cada ~1 min).
import { db, json, fail, readJson, now, deviceAuth } from '../../src/lib.js';

const clip = (v, n) => String(v ?? '').slice(0, n);

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const a = await deviceAuth(env, request, body.mac, String(body.key ?? ''));
  if (a.error) return a.error;
  const p = body.playing && typeof body.playing === 'object' ? body.playing : null;
  const data = {
    screen: clip(body.screen, 30),
    version: clip(body.version, 20),
    playing: p && p.t ? { k: clip(p.k, 10), t: clip(p.t, 120), s: clip(p.s, 120), pos: Number(p.pos) || 0, dur: Number(p.dur) || 0, paused: !!p.paused } : null,
  };
  const d = await db(env);
  await d.prepare('INSERT INTO device_status (mac, at, data) VALUES (?, ?, ?) ON CONFLICT(mac) DO UPDATE SET at = excluded.at, data = excluded.data')
    .bind(a.mac, now(), JSON.stringify(data)).run();
  await d.prepare('UPDATE devices SET last_seen = ? WHERE mac = ? AND last_seen < ?').bind(now(), a.mac, now() - 120).run();
  try { await registrarAssistido(d, a.mac, data.playing); } catch { /* histórico é opcional */ }
  return json({ ok: true });
}

// Histórico do que foi assistido (painel > Assistidos). Mesma coisa tocando = estende a última linha
// (1 gravação por minuto enquanto assiste); coisa nova ou pausa longa = linha nova. Guarda 90 dias.
async function registrarAssistido(d, mac, p) {
  if (!p || !p.t) return;
  const t = now();
  const ult = await d.prepare('SELECT id, k, t, s, fim FROM watch_log WHERE mac = ? ORDER BY id DESC LIMIT 1').bind(mac).first();
  const mesmo = ult && ult.t === p.t && ult.s === (p.s || '') && t - ult.fim < 600;
  if (mesmo) {
    if (!p.paused) await d.prepare('UPDATE watch_log SET fim = ?, pos = ?, dur = ? WHERE id = ?').bind(t, Math.floor(p.pos || 0), Math.floor(p.dur || 0), ult.id).run();
  } else {
    await d.prepare('INSERT INTO watch_log (mac, k, t, s, ini, fim, pos, dur) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(mac, p.k || '', p.t, p.s || '', t, t, Math.floor(p.pos || 0), Math.floor(p.dur || 0)).run();
    if (Math.random() < 0.02) await d.prepare('DELETE FROM watch_log WHERE ini < ?').bind(t - 90 * 86400).run();
  }
}
