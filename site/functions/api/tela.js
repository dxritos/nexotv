// /api/tela — controle das telas simultâneas de cada conta (o "em uso" do provedor costuma ficar em 0 ou desatualizado,
// então o NexoTV conta as próprias telas). Cada player pega uma vaga ao começar, renova a cada ~30 s e solta ao parar.
//   POST { mac, key, pid, sid, op: 'abrir' | 'manter' | 'fechar', t }  → { ok, uso, max } ou { ok: false, uso, max, quem, error }
//   GET  ?mac&key&pid                                                 → { uso, max, srv } (para o "Conexões" do app)
import { db, json, fail, readJson, now, deviceAuth } from '../../src/lib.js';
import { contaDe, assinaturaLista } from '../../src/provedor.js';

export const TELA_TTL = 75; // sem renovar por 75 s = vaga livre (app fechado, sem internet, travou)

/** chave da conta: a mesma conta Xtream em vários aparelhos/listas divide as mesmas telas */
export function contaChave(p) {
  const c = contaDe(p);
  if (c) { try { return `x|${new URL(c.base).host.toLowerCase()}|${String(c.user).toLowerCase()}`; } catch { /* segue */ } }
  return assinaturaLista(p);
}

/** limite da conta: o que o servidor da lista informa; sem resposta, o maior já visto em qualquer lista da mesma conta */
async function limiteDa(d, p) {
  const l = await limiteDaLista(d, p);
  if (l.max > 0) return l;
  const acc = contaChave(p);
  const { results } = await d.prepare('SELECT p.*, s.max AS smax FROM playlists p JOIN list_status s ON s.playlist_id = p.id WHERE s.max > 0').all();
  const max = Math.max(0, ...results.filter((x) => contaChave(x) === acc).map((x) => x.smax));
  return { max, srv: l.srv };
}
async function limiteDaLista(d, p) {
  const s = await d.prepare('SELECT ok, max, active, checked_at FROM list_status WHERE playlist_id = ?').bind(p.id).first();
  if (s && s.ok && now() - s.checked_at < 6 * 3600) return { max: s.max || 0, srv: s.active || 0 };
  const c = contaDe(p);
  if (!c) return { max: s ? s.max || 0 : 0, srv: 0 };
  try {
    const r = await fetch(`${c.base}/player_api.php?username=${encodeURIComponent(c.user)}&password=${encodeURIComponent(c.pass)}`, { headers: { 'user-agent': 'NexoTV/1.0' }, signal: AbortSignal.timeout(6000) });
    const ui = r.ok ? (await r.json())?.user_info : null;
    if (ui && String(ui.auth) === '1') {
      const v = { exp: Number(ui.exp_date) || 0, status: String(ui.status || ''), active: Number(ui.active_cons) || 0, max: Number(ui.max_connections) || 0 };
      await d.prepare(`INSERT INTO list_status (playlist_id, checked_at, ok, exp, status, active, max, error) VALUES (?, ?, 1, ?, ?, ?, ?, '')
        ON CONFLICT(playlist_id) DO UPDATE SET checked_at = excluded.checked_at, ok = 1, exp = excluded.exp, status = excluded.status, active = excluded.active, max = excluded.max, error = ''`)
        .bind(p.id, now(), v.exp, v.status, v.active, v.max).run();
      return { max: v.max, srv: v.active };
    }
  } catch { /* servidor fora: usa o último limite conhecido */ }
  return { max: s ? s.max || 0 : 0, srv: 0 };
}

/** telas em uso da conta agora (vagas renovadas nos últimos 75 s) */
export async function telasDa(d, acc, menosSid = '') {
  const { results } = await d.prepare(`SELECT l.sid, l.mac, l.t, COALESCE(m.label, '') AS label, COALESCE(m.kind, 'tv') AS kind
    FROM screen_lease l LEFT JOIN device_meta m ON m.mac = l.mac WHERE l.acc = ? AND l.at > ? AND l.sid <> ? ORDER BY l.inicio`)
    .bind(acc, now() - TELA_TTL, menosSid).all();
  return results;
}
const nomeAp = (x) => x.label || ({ celular: 'Celular', pc: 'Computador' }[x.kind] || 'TV') + ' ' + x.mac.slice(-5);

async function listaDo(d, mac, pid) {
  // a lista é do aparelho ou de um aparelho vinculado a ele (celular ↔ computador)
  return d.prepare(`SELECT * FROM playlists WHERE id = ? AND (mac = ? OR mac IN (SELECT b FROM device_link WHERE a = ?) OR mac IN (SELECT a FROM device_link WHERE b = ?))`)
    .bind(Number(pid) || 0, mac, mac, mac).first();
}

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const a = await deviceAuth(env, request, q.get('mac'), String(q.get('key') ?? ''));
  if (a.error) return a.error;
  const d = await db(env);
  const p = await listaDo(d, a.mac, q.get('pid'));
  if (!p) return json({ uso: 0, max: 0, srv: 0, semControle: true });
  const lim = await limiteDa(d, p);
  const quem = await telasDa(d, contaChave(p));
  return json({ uso: quem.length, max: lim.max, srv: lim.srv, quem: quem.map((x) => ({ nome: nomeAp(x), t: x.t, eu: x.mac === a.mac })) });
}

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const a = await deviceAuth(env, request, body.mac, String(body.key ?? ''));
  if (a.error) return a.error;
  const sid = String(body.sid ?? '').slice(0, 64);
  if (!/^[\w:.-]{4,64}$/.test(sid)) return fail('Parâmetros inválidos.');
  const d = await db(env);
  const op = String(body.op || 'abrir');
  if (op === 'fechar') {
    await d.prepare('DELETE FROM screen_lease WHERE sid = ? AND mac = ?').bind(sid, a.mac).run();
    return json({ ok: true });
  }
  const p = await listaDo(d, a.mac, body.pid);
  if (!p) return json({ ok: true, semControle: true }); // lista que o site não conhece (antiga/local): não bloqueia
  const acc = contaChave(p);
  const t = String(body.t ?? '').slice(0, 120);
  // renovação da própria vaga: não consulta o provedor (1 gravação a cada ~30 s)
  if (op === 'manter') {
    const r = await d.prepare('UPDATE screen_lease SET at = ?, t = ? WHERE sid = ? AND mac = ? AND acc = ? AND at > ?').bind(now(), t, sid, a.mac, acc, now() - TELA_TTL).run();
    if (r.meta && r.meta.changes) return json({ ok: true });
    // a vaga venceu (ficou sem internet): tenta pegar de novo
  }
  if (Math.random() < 0.05) await d.prepare('DELETE FROM screen_lease WHERE at < ?').bind(now() - 3600).run();
  const lim = await limiteDa(d, p);
  const outras = await telasDa(d, acc, sid);
  if (lim.max > 0 && outras.length >= lim.max) {
    const quem = outras.map((x) => ({ nome: nomeAp(x), t: x.t, eu: x.mac === a.mac }));
    const lista = quem.map((x) => (x.eu ? 'outra tela deste aparelho' : x.nome)).join(', ');
    return json({ ok: false, uso: outras.length, max: lim.max, quem,
      error: `Limite de telas atingido: ${outras.length} de ${lim.max} em uso (${lista}). Pare de assistir em outro aparelho e tente de novo.` });
  }
  await d.prepare(`INSERT INTO screen_lease (sid, acc, mac, pid, t, inicio, at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(sid) DO UPDATE SET acc = excluded.acc, mac = excluded.mac, pid = excluded.pid, t = excluded.t, at = excluded.at,
      inicio = CASE WHEN screen_lease.acc = excluded.acc THEN screen_lease.inicio ELSE excluded.inicio END`)
    .bind(sid, acc, a.mac, p.id, t, now(), now()).run();
  return json({ ok: true, uso: outras.length + 1, max: lim.max });
}
