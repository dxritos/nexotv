// GET /api/device?mac=&key=  — usado pela TV: registra no 1º acesso e devolve as listas.
import { assinaturaLista } from '../../src/provedor.js';
import { db, json, fail, normalizeMac, validKey, hashKey, now, tooManyAttempts, recordAttempt, listPlaylists, deviceAuth, logEvent } from '../../src/lib.js';

// DELETE /api/device?mac=&key= — o próprio aparelho apaga o cadastro (listas, backups, diagnóstico)
export async function onRequestDelete({ request, env }) {
  const q = new URL(request.url).searchParams;
  const a = await deviceAuth(env, request, q.get('mac'), q.get('key') || '');
  if (a.error) return a.error;
  const d = await db(env);
  await d.batch(['playlists', 'backups', 'restores', 'device_meta', 'sessions', 'diag', 'device_status', 'devices']
    .map((t) => d.prepare(`DELETE FROM ${t} WHERE mac = ?`).bind(a.mac)));
  return json({ ok: true });
}

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const mac = normalizeMac(q.get('mac'));
  const key = q.get('key') || '';
  if (!mac || !validKey(key)) return fail('Parâmetros inválidos.');

  const d = await db(env);
  const h = await hashKey(env, mac, key);
  const row = await d.prepare('SELECT key_hash FROM devices WHERE mac = ?').bind(mac).first();

  if (!row) {
    await d.prepare('INSERT INTO devices (mac, key_hash, created_at, last_seen) VALUES (?, ?, ?, ?)').bind(mac, h, now(), now()).run();
    await logEvent(env, request, 'aparelho', 'Aparelho novo apareceu', mac, 'aparelho');
  } else if (row.key_hash !== h) {
    if (await tooManyAttempts(env, request)) return fail('Muitas tentativas. Aguarde alguns minutos.', 429);
    await recordAttempt(env, request);
    return fail('Senha do dispositivo não confere.', 403);
  } else {
    // gravação opcional: se o limite diário do D1 acabou, o app abre mesmo assim
    await d.prepare('UPDATE devices SET last_seen = ? WHERE mac = ? AND last_seen < ?').bind(now(), mac, now() - 120).run().catch(() => {});
  }
  // app de celular/computador: aparece como "Celular" ou "Computador" no painel (sem trocar o nome que o dono deu)
  const kind = ['celular', 'pc'].includes(q.get('kind')) ? q.get('kind') : '';
  if (kind) {
    await d.prepare(`INSERT INTO device_meta (mac, kind) VALUES (?, ?) ON CONFLICT(mac) DO UPDATE SET kind = excluded.kind WHERE device_meta.kind <> excluded.kind`).bind(mac, kind).run().catch(() => {});
  }
  // bloqueio de conteúdo adulto definido no painel (o celular esconde tudo e tira as opções)
  const f = await d.prepare('SELECT adult_block FROM device_flags WHERE mac = ?').bind(mac).first();
  // categorias de canais bloqueadas no painel para as listas deste aparelho
  const pls = await listPlaylists(env, mac);
  const sigs = pls.map((p) => assinaturaLista(p));
  let categoriasBloqueadas = [];
  if (sigs.length) {
    const { results } = await d.prepare(`SELECT sig, tipo, cat_id, cat FROM cat_block WHERE sig IN (${sigs.map(() => '?').join(',')})`).bind(...sigs).all();
    categoriasBloqueadas = results;
    // categorias ocultas só neste aparelho (painel > aparelho > Categorias): canais, filmes e séries
    const { results: doAparelho } = await d.prepare('SELECT sig, tipo, cat_id, cat FROM device_cat_block WHERE mac = ?').bind(mac).all();
    categoriasBloqueadas = categoriasBloqueadas.concat(doAparelho.filter((b) => sigs.includes(b.sig)));
  }
  // a TV recebe junto de cada lista os ids das categorias de canais bloqueadas nela
  // canais ocultados no painel (inativos): id do canal no Xtream ou o link na M3U
  let ocultos = [];
  if (sigs.length) ocultos = (await d.prepare(`SELECT sig, stream_id FROM chan_hide WHERE sig IN (${sigs.map(() => '?').join(',')})`).bind(...sigs).all()).results;
  const playlists = pls.map((p) => ({ ...p,
    bloqueios: categoriasBloqueadas.filter((b) => b.sig === assinaturaLista(p) && b.tipo === 'live').map((b) => String(b.cat_id)),
    bloqueiosVod: categoriasBloqueadas.filter((b) => b.sig === assinaturaLista(p) && b.tipo === 'vod').map((b) => String(b.cat_id)),
    bloqueiosSeries: categoriasBloqueadas.filter((b) => b.sig === assinaturaLista(p) && b.tipo === 'series').map((b) => String(b.cat_id)),
    ocultos: ocultos.filter((o) => o.sig === assinaturaLista(p)).map((o) => String(o.stream_id)) }));
  return json({ mac, playlists, bloqueioAdulto: !!f?.adult_block, categoriasBloqueadas });
}
