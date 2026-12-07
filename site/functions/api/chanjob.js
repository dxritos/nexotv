// Teste de canais feito pelo celular (internet de casa), quando o provedor recusa o teste vindo do site.
// GET  /api/chanjob?mac&key           -> { job: { pid, itens: [{ id, u: [urls] }] } } (só o que falta testar) ou { job: null }
// POST /api/chanjob { mac, key, res: [{ id, ok, ms, d }], fim } -> grava em chan_test; { parar }
import { db, json, fail, readJson, now, deviceAuth } from '../../src/lib.js';
import { contaDe } from '../../src/provedor.js';

const MAX_LOTE = 400; // canais entregues por pedido (o app pede de novo quando termina)

function urlsDo(p, id) {
  if (/^https?:\/\//i.test(id)) return [id];
  const c = contaDe(p);
  if (!c) return [];
  const b = `${c.base}/live/${encodeURIComponent(c.user)}/${encodeURIComponent(c.pass)}/${encodeURIComponent(id)}`;
  return [b + '.ts', b + '.m3u8']; // .ts primeiro: 1 pedido só (o .m3u8 precisa de 2)
}

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const a = await deviceAuth(env, request, q.get('mac'), String(q.get('key') ?? ''));
  if (a.error) return a.error;
  const d = await db(env);
  // "sinal de vida" do app aberto (grava no máximo a cada 40 s: o D1 grátis tem limite de gravações por dia)
  const v = Number(q.get('v')) || 0;
  await d.prepare('INSERT INTO tester_seen (mac, at, v) VALUES (?, ?, ?) ON CONFLICT(mac) DO UPDATE SET at = excluded.at, v = excluded.v WHERE tester_seen.at < excluded.at - 40 OR tester_seen.v <> excluded.v').bind(a.mac, now(), v).run();
  await d.prepare('UPDATE devices SET last_seen = ? WHERE mac = ? AND last_seen < ?').bind(now(), a.mac, now() - 120).run();
  // "Testar telas" pedido no painel para este aparelho (ainda sem resposta dele)
  let telas = null;
  if (v >= 4) {
    const t = await d.prepare("SELECT id, sig, inicio, res, n FROM screen_test WHERE inicio > ? AND macs LIKE ? ORDER BY id DESC LIMIT 1").bind(now() - 40, `%"${a.mac}"%`).first();
    if (t && !(a.mac in JSON.parse(t.res || '{}'))) telas = { id: t.id, sig: t.sig, em: t.inicio - now(), dur: 30, n: t.n || 1 };
  }
  const resp = (o) => json(telas ? { ...o, telas } : o);
  const j = await d.prepare('SELECT * FROM chan_job WHERE mac = ? AND fim = 0 AND parar = 0').bind(a.mac).first();
  if (!j) return resp({ job: null });
  const p = await d.prepare('SELECT * FROM playlists WHERE id = ?').bind(j.pid).first();
  if (!p) { await d.prepare('UPDATE chan_job SET fim = 1 WHERE mac = ?').bind(a.mac).run(); return resp({ job: null }); }
  let ids = [];
  try { ids = JSON.parse(j.ids); } catch { /* vazio */ }
  const resto = ids.slice(j.feitos, j.feitos + MAX_LOTE);
  if (!resto.length) { await d.prepare('UPDATE chan_job SET fim = 1, updated_at = ? WHERE mac = ?').bind(now(), a.mac).run(); return resp({ job: null }); }
  await d.prepare('UPDATE chan_job SET updated_at = ? WHERE mac = ?').bind(now(), a.mac).run();
  return resp({ job: { jid: j.created_at, pid: j.pid, total: j.total, feitos: j.feitos, itens: resto.map((id) => ({ id, u: urlsDo(p, id) })) } });
}

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const a = await deviceAuth(env, request, body.mac, String(body.key ?? ''));
  if (a.error) return a.error;
  const d = await db(env);
  // resultado do "Testar telas": grava a resposta deste aparelho (json_set: dois aparelhos ao mesmo tempo não se apagam)
  if (body.telas && body.telas.id) {
    const o = body.telas;
    const r = JSON.stringify({ ok: !!o.ok, d: String(o.d || '').slice(0, 120), bytes: Math.max(0, Number(o.bytes) || 0), status: Number(o.status) || 0, n: Math.max(1, Number(o.n) || 1), okN: Math.max(0, Number(o.okN ?? (o.ok ? 1 : 0)) || 0), at: now() });
    await d.prepare('UPDATE screen_test SET res = json_set(res, ?, json(?)) WHERE id = ? AND macs LIKE ?').bind(`$."${a.mac}"`, r, Number(o.id), `%"${a.mac}"%`).run();
    return json({ ok: true });
  }
  const j = await d.prepare('SELECT * FROM chan_job WHERE mac = ?').bind(a.mac).first();
  if (!j) return fail('Nenhum teste pendente.', 404);
  // resultado de um teste antigo (o painel já pediu outro): descarta e manda o celular parar esse
  if (body.jid && Number(body.jid) !== j.created_at) return json({ ok: false, parar: true });
  const res = (Array.isArray(body.res) ? body.res : []).slice(0, 200);
  const t = now();
  // "recusado" (401/403...) não é gravado: não prova que o canal caiu
  const st = res.filter((r) => r && r.id != null && r.estado !== 'indisponivel').map((r) =>
    d.prepare('INSERT INTO chan_test (pid, stream_id, ok, ms, detalhe, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(pid, stream_id) DO UPDATE SET ok = excluded.ok, ms = excluded.ms, detalhe = excluded.detalhe, at = excluded.at')
      .bind(j.pid, String(r.id).slice(0, 500), r.ok ? 1 : 0, Math.max(0, Number(r.ms) || 0), String(r.d || '').slice(0, 120) + ' (celular)', t));
  for (let i = 0; i < st.length; i += 50) await d.batch(st.slice(i, i + 50));
  const feitos = Math.min(j.total, j.feitos + res.length);
  await d.prepare('UPDATE chan_job SET feitos = ?, fim = ?, updated_at = ? WHERE mac = ?').bind(feitos, body.fim || feitos >= j.total ? 1 : 0, t, a.mac).run();
  return json({ ok: true, parar: !!j.parar });
}
