// POST /api/migrar — celular novo (mac/key) puxa tudo do celular antigo (oldMac/oldKey):
// copia as listas, entrega o último backup (histórico, favoritos, preferências) e tira o aparelho antigo do painel.
// Se o antigo for uma TV, ou se o novo for o computador, só copia as listas e o backup (o antigo continua cadastrado).
import { db, json, fail, readJson, now, deviceAuth, saveBackup, BACKUP_MAX } from '../../src/lib.js';

const listSig = (l) => (l.type === 'xtream' ? `x|${String(l.dns).toLowerCase()}|${String(l.username ?? l.user).toLowerCase()}` : `m|${String(l.url).toLowerCase()}`);

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const novo = await deviceAuth(env, request, body.mac, String(body.key ?? ''));
  if (novo.error) return novo.error;
  const velho = await deviceAuth(env, request, body.oldMac, String(body.oldKey ?? ''));
  if (velho.error) return fail(velho.error.status === 404 ? 'ID do aparelho antigo não encontrado. Confira o que está no painel.' : 'ID ou senha do aparelho antigo não conferem.', velho.error.status);
  if (velho.mac === novo.mac) return fail('Esse é o próprio aparelho.');
  const d = await db(env);

  // listas: copia as que o novo ainda não tem
  const { results: deste } = await d.prepare('SELECT type, url, dns, username FROM playlists WHERE mac = ?').bind(novo.mac).all();
  const tem = new Set(deste.map(listSig));
  const { results: dele } = await d.prepare('SELECT * FROM playlists WHERE mac = ? ORDER BY id').bind(velho.mac).all();
  let copiadas = 0;
  for (const p of dele) {
    if (tem.has(listSig(p))) continue;
    await d.prepare('INSERT INTO playlists (mac, name, type, url, dns, username, password, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(novo.mac, p.name, p.type, p.url, p.dns, p.username, p.password, now(), now()).run();
    copiadas++;
  }

  // último backup do antigo vira o primeiro do novo
  const b = await d.prepare('SELECT data FROM backups WHERE mac = ? ORDER BY id DESC LIMIT 1').bind(velho.mac).first();
  if (b && b.data.length <= BACKUP_MAX) await saveBackup(env, novo.mac, b.data, true);

  // o novo herda o nome que o antigo tinha no painel
  const meta = await d.prepare('SELECT label, kind FROM device_meta WHERE mac = ?').bind(velho.mac).first();
  const eraCelular = meta?.kind === 'celular';
  if (meta?.label && eraCelular && !body.manter) {
    await d.prepare(`INSERT INTO device_meta (mac, label, kind) VALUES (?, ?, 'celular') ON CONFLICT(mac) DO UPDATE SET label = excluded.label`).bind(novo.mac, meta.label).run();
  }
  // o bloqueio de conteúdo adulto vai junto para o celular novo
  const flag = await d.prepare('SELECT adult_block FROM device_flags WHERE mac = ?').bind(velho.mac).first();
  if (flag?.adult_block) await d.prepare('INSERT INTO device_flags (mac, adult_block) VALUES (?, 1) ON CONFLICT(mac) DO UPDATE SET adult_block = 1').bind(novo.mac).run();
  // só é "troca de celular" (e o antigo sai do painel) quando o novo também é celular; o PC só copia
  const novoKind = (await d.prepare('SELECT kind FROM device_meta WHERE mac = ?').bind(novo.mac).first())?.kind || 'celular';
  const trocaDeCelular = eraCelular && novoKind === 'celular' && !body.manter;
  if (trocaDeCelular) {
    await d.batch(['playlists', 'backups', 'restores', 'device_meta', 'device_flags', 'sessions', 'diag', 'device_status', 'devices']
      .map((t) => d.prepare(`DELETE FROM ${t} WHERE mac = ?`).bind(velho.mac)));
  }
  return json({ ok: true, copiadas, removido: trocaDeCelular, backup: b ? JSON.parse(b.data) : null });
}

// GET /api/migrar?mac=&key= — data do último backup deste aparelho (para mostrar em Ajustes)
export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const a = await deviceAuth(env, request, q.get('mac'), q.get('key') || '');
  if (a.error) return a.error;
  const r = await (await db(env)).prepare('SELECT created_at, size FROM backups WHERE mac = ? ORDER BY id DESC LIMIT 1').bind(a.mac).first();
  return json({ ultimo: r ? r.created_at : 0, tamanho: r ? r.size : 0 });
}
