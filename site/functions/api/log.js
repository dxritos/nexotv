// POST /api/log { mac, key, origem: 'android'|'pc'|'tv', linhas: [{ at, nivel, cat, msg, ctx }] }
// Terminal de logs do painel (sem usuário/senha das listas: o app já manda sem).
import { json, readJson, deviceAuth, termLog } from '../../src/lib.js';

const ORIGENS = ['android', 'pc', 'tv'];

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const a = await deviceAuth(env, request, body.mac, String(body.key ?? ''));
  if (a.error) return a.error;
  const linhas = Array.isArray(body.linhas) ? body.linhas.slice(-40) : [];
  if (linhas.length) await termLog(env, a.mac, ORIGENS.includes(body.origem) ? body.origem : 'app', linhas);
  return json({ ok: true });
}
