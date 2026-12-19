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
    playing: p && p.t ? { k: clip(p.k, 10), t: clip(p.t, 120), s: clip(p.s, 120), pos: Number(p.pos) || 0, dur: Number(p.dur) || 0, paused: !!p.paused, ...(p.sid ? { sid: clip(p.sid, 40) } : {}) } : null,
  };
  const d = await db(env);
  await d.prepare('INSERT INTO device_status (mac, at, data) VALUES (?, ?, ?) ON CONFLICT(mac) DO UPDATE SET at = excluded.at, data = excluded.data')
    .bind(a.mac, now(), JSON.stringify(data)).run();
  await d.prepare('UPDATE devices SET last_seen = ? WHERE mac = ? AND last_seen < ?').bind(now(), a.mac, now() - 120).run();
  // app novo (celular/PC) manda o código da sessão: os trechos exatos chegam por /api/trechos; aqui só o "Agora"
  if (!data.playing?.sid) { try { await registrarAssistido(d, a.mac, data.playing); } catch { /* histórico é opcional */ } }
  return json({ ok: true });
}

// Histórico do que foi assistido (painel > Assistidos). Mesma coisa tocando = estende a última linha
// (1 gravação por minuto enquanto assiste); coisa nova ou pausa longa = linha nova. Guarda 90 dias.
async function registrarAssistido(d, mac, p) {
  if (!p || !p.t) return;
  const t = now();
  const ult = await d.prepare('SELECT id, k, t, s, fim FROM watch_log WHERE mac = ? ORDER BY id DESC LIMIT 1').bind(mac).first();
  const mesmo = ult && ult.t === p.t && ult.s === (p.s || '') && t - ult.fim < 600;
  const pos = Math.floor(p.pos || 0);
  if (mesmo) {
    if (!p.paused) await d.prepare('UPDATE watch_log SET fim = ?, pos = ?, dur = ? WHERE id = ?').bind(t, pos, Math.floor(p.dur || 0), ult.id).run();
    const x = await d.prepare('SELECT tr, visto, la, lp, pz FROM watch_tr WHERE id = ?').bind(ult.id).first();
    if (x) {
      const r = trecho(x, pos, t, !!p.paused, p.k === 'live');
      await d.prepare('UPDATE watch_tr SET tr = ?, visto = ?, la = ?, lp = ?, pz = ? WHERE id = ?').bind(JSON.stringify(r.tr), r.visto, t, pos, p.paused ? 1 : 0, ult.id).run();
    }
  } else {
    const r = await d.prepare('INSERT INTO watch_log (mac, k, t, s, ini, fim, pos, dur) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(mac, p.k || '', p.t, p.s || '', t, t, pos, Math.floor(p.dur || 0)).run();
    const id = r.meta?.last_row_id;
    if (id) await d.prepare('INSERT OR REPLACE INTO watch_tr (id, pos0, tr, visto, la, lp, pz) VALUES (?, ?, ?, 0, ?, ?, ?)').bind(id, pos, JSON.stringify([[pos, pos, t]]), t, pos, p.paused ? 1 : 0).run();
    if (Math.random() < 0.02) {
      await d.prepare('DELETE FROM watch_log WHERE ini < ?').bind(t - 90 * 86400).run();
      await d.prepare('DELETE FROM watch_tr WHERE id NOT IN (SELECT id FROM watch_log)').run();
    }
  }
}

// Trechos assistidos (minutagem do vídeo). O app manda a posição ~1×/min e ao pausar/voltar.
// Cada trecho = [de, até, hora, modo], comparando quanto o vídeo andou com quanto o relógio andou desde o aviso anterior:
//   modo 0 = normal (até 1,4×) · 2 = velocidade 2× (1,4× a 2,4×) · 9 = pulando (setas/toque duplo: 2,4× a 12×).
//   Mais que 12× = salto (arrastou a barra): começa trecho novo no ponto novo e o meio fica sem marcar.
//   Voltou para trás ou voltou de pausa em outro ponto = trecho novo.
// visto = segundos tocando de verdade (pausa não conta). Canal ao vivo: só o tempo, sem minutagem.
function trecho(x, pos, t, pausado, vivo) {
  let tr = [];
  try { tr = JSON.parse(x.tr || '[]'); } catch { tr = []; }
  const passou = Math.max(0, t - (x.la || t));
  let visto = x.visto || 0;
  if (!x.pz) visto += Math.min(passou, 900); // estava tocando desde o último aviso
  if (vivo) return { tr: [], visto };
  const u = tr[tr.length - 1];
  const lp = x.lp || 0, delta = pos - lp;
  const novo = (de, ate, m) => tr.push([de, ate, t, m]);
  const esticar = (m, de, ate) => {
    if (u && (u[3] || 0) === m && Math.abs(u[1] - de) <= 15) u[1] = Math.max(u[1], ate);
    else novo(de, ate, m);
  };
  if (!u) novo(pos, pos, 0);
  else if (x.pz) { if (Math.abs(pos - u[1]) <= 15) u[1] = Math.max(u[1], pos); else novo(pos, pos, 0); } // mexeu na barra pausado = salto
  else if (delta < -5) novo(pos, pos, 0);                                // voltou para trás
  else if (delta <= passou * 1.4 + 10) esticar(0, lp, pos);              // normal
  else if (delta <= passou * 2.4 + 10) esticar(2, lp, pos);              // 2×
  else if (delta <= passou * 12 + 30) esticar(9, lp, pos);               // pulando
  else novo(pos, pos, 0);                                                // salto (arrastou)
  if (tr.length > 60) tr = tr.slice(-60);
  return { tr, visto };
}
