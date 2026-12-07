// /api/vinculo — aparelhos vinculados (celular ↔ computador) acompanham o histórico um do outro.
// POST { mac, key, outroMac, outroKey }       vincula (precisa do ID e da senha dos dois; vale nos dois sentidos)
// POST { mac, key, desvincular: outroMac }    desfaz
// GET  ?mac=&key=&ja=<mac=hash,...>           aparelhos vinculados + o último backup de cada um (só se mudou)
import { db, json, fail, readJson, now, deviceAuth, logEvent } from '../../src/lib.js';

async function hash(txt) {
  const h = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(txt));
  return [...new Uint8Array(h)].slice(0, 8).map((x) => x.toString(16).padStart(2, '0')).join('');
}
const MAX_VINCULOS = 5;

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const eu = await deviceAuth(env, request, body.mac, String(body.key ?? ''));
  if (eu.error) return eu.error;
  const d = await db(env);
  if (body.desvincular) {
    const o = String(body.desvincular).toUpperCase();
    await d.batch([d.prepare('DELETE FROM device_link WHERE a = ? AND b = ?').bind(eu.mac, o), d.prepare('DELETE FROM device_link WHERE a = ? AND b = ?').bind(o, eu.mac)]);
    return json({ ok: true });
  }
  const outro = await deviceAuth(env, request, body.outroMac, String(body.outroKey ?? '').replace(/\D/g, ''));
  if (outro.error) return fail(outro.error.status === 404 ? 'ID do outro aparelho não encontrado. Confira em Ajustes nele.' : 'ID ou senha do outro aparelho não conferem.', outro.error.status);
  if (outro.mac === eu.mac) return fail('Esse é o próprio aparelho.');
  const n = await d.prepare('SELECT COUNT(*) AS n FROM device_link WHERE a = ?').bind(eu.mac).first();
  if ((n?.n || 0) >= MAX_VINCULOS) return fail(`Dá para vincular até ${MAX_VINCULOS} aparelhos.`);
  await d.batch([
    d.prepare('INSERT OR IGNORE INTO device_link (a, b, at) VALUES (?, ?, ?)').bind(eu.mac, outro.mac, now()),
    d.prepare('INSERT OR IGNORE INTO device_link (a, b, at) VALUES (?, ?, ?)').bind(outro.mac, eu.mac, now()),
  ]);
  await logEvent(env, request, 'aparelho', 'Vinculou dois aparelhos para sincronizar o histórico', eu.mac, 'aparelho').catch(() => {});
  const m = await d.prepare('SELECT label, kind FROM device_meta WHERE mac = ?').bind(outro.mac).first();
  return json({ ok: true, outro: { mac: outro.mac, label: m?.label || '', kind: m?.kind || 'tv' } });
}

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const eu = await deviceAuth(env, request, q.get('mac'), q.get('key') || '');
  if (eu.error) return eu.error;
  const d = await db(env);
  // o que este aparelho já aplicou (mac=hash): só manda o backup de quem mudou
  const ja = new Map(String(q.get('ja') || '').split(',').filter(Boolean).map((x) => x.split('=')));
  const { results } = await d.prepare(`SELECT l.b AS mac, m.label, m.kind, s.at AS visto
    FROM device_link l LEFT JOIN device_meta m ON m.mac = l.b LEFT JOIN device_status s ON s.mac = l.b WHERE l.a = ? ORDER BY l.at`).bind(eu.mac).all();
  const vinculados = [];
  for (const v of results) {
    const b = await d.prepare('SELECT created_at, data FROM backups WHERE mac = ? ORDER BY id DESC LIMIT 1').bind(v.mac).first();
    const o = { mac: v.mac, label: v.label || '', kind: v.kind || 'tv', visto: v.visto || 0, backupEm: b?.created_at || 0 };
    if (b) { o.hash = await hash(b.data); if (ja.get(v.mac) !== o.hash) o.data = b.data; }
    vinculados.push(o);
  }
  return json({ vinculados });
}
