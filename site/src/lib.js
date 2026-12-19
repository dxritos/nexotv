// Utilitários compartilhados pelas Functions (Cloudflare Pages + D1).
export const MAX_PLAYLISTS = 20;
const SESSION_TTL = 60 * 60 * 24 * 30;
const COOKIE = 'nexo_s';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS devices (mac TEXT PRIMARY KEY, key_hash TEXT NOT NULL, created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS playlists (id INTEGER PRIMARY KEY AUTOINCREMENT, mac TEXT NOT NULL REFERENCES devices(mac) ON DELETE CASCADE, name TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('m3u','xtream')), url TEXT NOT NULL DEFAULT '', dns TEXT NOT NULL DEFAULT '', username TEXT NOT NULL DEFAULT '', password TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_playlists_mac ON playlists(mac)`,
  `CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, mac TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS attempts (ip TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_attempts_ip ON attempts(ip)`,
  `CREATE TABLE IF NOT EXISTS backups (id INTEGER PRIMARY KEY AUTOINCREMENT, mac TEXT NOT NULL, created_at INTEGER NOT NULL, size INTEGER NOT NULL, data TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_backups_mac ON backups(mac, id)`,
  `CREATE TABLE IF NOT EXISTS restores (mac TEXT PRIMARY KEY, data TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS device_meta (mac TEXT PRIMARY KEY, label TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'tv', model TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS admin_sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS diag (id INTEGER PRIMARY KEY AUTOINCREMENT, mac TEXT NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL, msg TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_diag_mac ON diag(mac, id)`,
  `CREATE TABLE IF NOT EXISTS device_status (mac TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS list_status (playlist_id INTEGER PRIMARY KEY, checked_at INTEGER NOT NULL, ok INTEGER NOT NULL, exp INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 0, max INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS device_flags (mac TEXT PRIMARY KEY, adult_block INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS device_link (a TEXT NOT NULL, b TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (a, b))`,
  `CREATE TABLE IF NOT EXISTS screen_test (id INTEGER PRIMARY KEY AUTOINCREMENT, pid INTEGER NOT NULL, sig TEXT NOT NULL, inicio INTEGER NOT NULL, macs TEXT NOT NULL, res TEXT NOT NULL DEFAULT '{}', srv TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, n INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS chan_cat (pid INTEGER NOT NULL, chave TEXT NOT NULL, cat_id TEXT NOT NULL DEFAULT '', cat TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (pid, chave))`,
  `CREATE TABLE IF NOT EXISTS cat_block (sig TEXT NOT NULL, tipo TEXT NOT NULL DEFAULT 'live', cat_id TEXT NOT NULL, cat TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (sig, tipo, cat_id))`,
  `CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, origem TEXT NOT NULL DEFAULT 'painel', mac TEXT NOT NULL DEFAULT '', msg TEXT NOT NULL, ip TEXT NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS idx_events_at ON events(at)`,
  `CREATE TABLE IF NOT EXISTS chan_hide (sig TEXT NOT NULL, stream_id TEXT NOT NULL, nome TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (sig, stream_id))`,
  `CREATE TABLE IF NOT EXISTS tester_seen (mac TEXT PRIMARY KEY, at INTEGER NOT NULL, v INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS chan_job (mac TEXT PRIMARY KEY, pid INTEGER NOT NULL, ids TEXT NOT NULL, total INTEGER NOT NULL, feitos INTEGER NOT NULL DEFAULT 0, parar INTEGER NOT NULL DEFAULT 0, fim INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS watch_log (id INTEGER PRIMARY KEY AUTOINCREMENT, mac TEXT NOT NULL, k TEXT NOT NULL DEFAULT '', t TEXT NOT NULL DEFAULT '', s TEXT NOT NULL DEFAULT '', ini INTEGER NOT NULL, fim INTEGER NOT NULL, pos INTEGER NOT NULL DEFAULT 0, dur INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS idx_watch_mac ON watch_log(mac, id)`,
  `CREATE INDEX IF NOT EXISTS idx_watch_ini ON watch_log(ini)`,
  // trechos de cada sessão do watch_log (id = watch_log.id): tr = [[de, até, hora], ...] em segundos do vídeo; visto = segundos tocando de verdade
  // sessão exata do celular/PC (código gerado pelo app) → linha do watch_log + eventos de pulo [hora, de, para, como, pulando]
  `CREATE TABLE IF NOT EXISTS watch_sid (sid TEXT PRIMARY KEY, id INTEGER NOT NULL, mac TEXT NOT NULL, ev TEXT NOT NULL DEFAULT '[]')`,
  `CREATE TABLE IF NOT EXISTS watch_tr (id INTEGER PRIMARY KEY, pos0 INTEGER NOT NULL DEFAULT 0, tr TEXT NOT NULL DEFAULT '[]', visto INTEGER NOT NULL DEFAULT 0, la INTEGER NOT NULL DEFAULT 0, lp INTEGER NOT NULL DEFAULT 0, pz INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS device_cat_block (mac TEXT NOT NULL, sig TEXT NOT NULL, tipo TEXT NOT NULL, cat_id TEXT NOT NULL, cat TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (mac, sig, tipo, cat_id))`,
  `CREATE TABLE IF NOT EXISTS chan_test (pid INTEGER NOT NULL, stream_id TEXT NOT NULL, ok INTEGER NOT NULL, ms INTEGER NOT NULL DEFAULT 0, detalhe TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (pid, stream_id))`,
  `CREATE TABLE IF NOT EXISTS screen_lease (sid TEXT PRIMARY KEY, acc TEXT NOT NULL, mac TEXT NOT NULL, pid INTEGER NOT NULL DEFAULT 0, t TEXT NOT NULL DEFAULT '', inicio INTEGER NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_lease_acc ON screen_lease(acc, at)`,
  // terminal de logs: erros, avisos e eventos dos apps (celular, PC, TV) e do próprio site. Guarda 7 dias.
  `CREATE TABLE IF NOT EXISTS term_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, mac TEXT NOT NULL DEFAULT '', origem TEXT NOT NULL DEFAULT 'site', nivel TEXT NOT NULL DEFAULT 'info', cat TEXT NOT NULL DEFAULT '', msg TEXT NOT NULL, ctx TEXT NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS idx_term_at ON term_log(at)`,
  `CREATE TABLE IF NOT EXISTS marcas (k TEXT PRIMARY KEY, j TEXT NOT NULL, at INTEGER NOT NULL, ttl INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS admin_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, ok INTEGER NOT NULL, ip TEXT NOT NULL, country TEXT NOT NULL DEFAULT '', ua TEXT NOT NULL DEFAULT '')`,
];
export const BACKUP_KEEP = 10;
export const BACKUP_MAX = 256 * 1024;
let schemaReady = false;

export async function db(env) {
  if (!env.DB) throw new Error('Binding D1 "DB" não configurado.');
  if (!schemaReady) {
    await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
    // índice à parte: se o limite diário de gravações do D1 acabou, não derruba o resto
    try { await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_chan_test_at ON chan_test(pid, at)').run(); } catch { /* tenta de novo depois */ }
    schemaReady = true;
  }
  return env.DB;
}

export const now = () => Math.floor(Date.now() / 1000);

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}
export const fail = (msg, status = 400) => json({ error: msg }, status);

export async function readJson(request) {
  if (!(request.headers.get('content-type') || '').includes('application/json')) return fail('Content-Type inválido.', 415);
  try {
    const d = await request.json();
    return d && typeof d === 'object' ? d : {};
  } catch {
    return {};
  }
}

export function normalizeMac(s) {
  const hex = String(s ?? '').replace(/[^0-9a-f]/gi, '').toUpperCase();
  return hex.length === 12 ? hex.match(/../g).join(':') : null;
}
export const validKey = (k) => /^\d{6}$/.test(String(k ?? ''));
export function normalizeUrl(u, stripSlash) {
  u = String(u ?? '').trim();
  if (u && !/^https?:\/\//i.test(u)) u = 'http://' + u;
  return stripSlash ? u.replace(/\/+$/, '') : u;
}
export function isUrl(u) {
  try { const x = new URL(u); return x.protocol === 'http:' || x.protocol === 'https:'; } catch { return false; }
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export async function hashKey(env, mac, key) {
  const data = new TextEncoder().encode(`${mac}:${key}:${env.KEY_PEPPER || ''}`);
  return hex(await crypto.subtle.digest('SHA-256', data));
}

export const clientIp = (request) => request.headers.get('CF-Connecting-IP') || '0.0.0.0';

export async function tooManyAttempts(env, request) {
  const d = await db(env);
  await d.prepare('DELETE FROM attempts WHERE at < ?').bind(now() - 900).run();
  const r = await d.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ?').bind(clientIp(request)).first();
  return (r?.n ?? 0) >= 10;
}
export async function recordAttempt(env, request) {
  await (await db(env)).prepare('INSERT INTO attempts (ip, at) VALUES (?, ?)').bind(clientIp(request), now()).run();
}

// ---------- Sessão (cookie HttpOnly + tabela sessions) ----------
function readCookie(request, name) {
  const m = (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : null;
}
export async function createSession(env, mac) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const d = await db(env);
  await d.prepare('DELETE FROM sessions WHERE expires < ?').bind(now()).run();
  await d.prepare('INSERT INTO sessions (token, mac, expires) VALUES (?, ?, ?)').bind(token, mac, now() + SESSION_TTL).run();
  return `${COOKIE}=${token}; Path=/; Max-Age=${SESSION_TTL}; HttpOnly; Secure; SameSite=Lax`;
}
export async function destroySession(env, request) {
  const t = readCookie(request, COOKIE);
  if (t) await (await db(env)).prepare('DELETE FROM sessions WHERE token = ?').bind(t).run();
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}
export async function sessionMac(env, request) {
  const t = readCookie(request, COOKIE);
  if (!t || !/^[0-9a-f]{64}$/.test(t)) return null;
  const r = await (await db(env))
    .prepare('SELECT s.mac FROM sessions s JOIN devices d ON d.mac = s.mac WHERE s.token = ? AND s.expires > ?')
    .bind(t, now()).first();
  return r?.mac ?? null;
}

export async function listPlaylists(env, mac) {
  const { results } = await (await db(env)).prepare('SELECT * FROM playlists WHERE mac = ? ORDER BY id').bind(mac).all();
  return results.map((r) => ({
    id: r.id, name: r.name, type: r.type, url: r.url, dns: r.dns, user: r.username, pass: r.password, updatedAt: r.updated_at,
  }));
}

// ---------- Aparelho (TV/celular) autenticado por MAC + senha ----------
export async function deviceAuth(env, request, mac, key) {
  mac = normalizeMac(mac);
  if (!mac || !validKey(key)) return { error: fail('Parâmetros inválidos.') };
  const row = await (await db(env)).prepare('SELECT key_hash FROM devices WHERE mac = ?').bind(mac).first();
  if (!row) return { error: fail('Dispositivo não encontrado.', 404) };
  if (row.key_hash !== (await hashKey(env, mac, key))) {
    if (await tooManyAttempts(env, request)) return { error: fail('Muitas tentativas. Aguarde alguns minutos.', 429) };
    await recordAttempt(env, request);
    return { error: fail('Senha do dispositivo não confere.', 403) };
  }
  return { mac };
}

// Guarda no máximo um backup a cada 30 min por aparelho: dentro da janela, atualiza o mais recente
// (a TV manda a cada mudança — sem isso a lista enchia de versões de 1 em 1 minuto).
const BACKUP_JANELA = 30 * 60;
export async function saveBackup(env, mac, data, novaVersao = false) {
  const d = await db(env);
  const ult = await d.prepare('SELECT id, created_at FROM backups WHERE mac = ? ORDER BY id DESC LIMIT 1').bind(mac).first();
  if (!novaVersao && ult && now() - ult.created_at < BACKUP_JANELA) {
    await d.prepare('UPDATE backups SET data = ?, size = ? WHERE id = ?').bind(data, data.length, ult.id).run();
    return;
  }
  await d.prepare('INSERT INTO backups (mac, created_at, size, data) VALUES (?, ?, ?, ?)').bind(mac, now(), data.length, data).run();
  await d.prepare('DELETE FROM backups WHERE mac = ? AND id NOT IN (SELECT id FROM backups WHERE mac = ? ORDER BY id DESC LIMIT ?)')
    .bind(mac, mac, BACKUP_KEEP).run();
}

// ---------- Administrador (uma conta; senha no segredo ADMIN_PASSWORD) ----------
const ADMIN_COOKIE = 'nexo_admin';
const ADMIN_TTL = 60 * 60 * 24 * 7;
const ADMIN_IDLE = 60 * 60 * 12; // sem uso por 12 h: sessão expira
export const adminUser = (env) => env.ADMIN_USER || 'mario.farias';

async function sha(s) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}
export const adminPasswordOk = (env) => typeof env.ADMIN_PASSWORD === 'string' && env.ADMIN_PASSWORD.length >= 8;
export async function checkAdmin(env, user, pass) {
  if (!adminPasswordOk(env)) return false;
  // compara os resumos (tempo constante na prática)
  const a = await sha(`${user}\n${pass}`);
  const b = await sha(`${adminUser(env)}\n${env.ADMIN_PASSWORD}`);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
export async function createAdminSession(env) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const d = await db(env);
  await d.prepare('DELETE FROM admin_sessions WHERE expires < ?').bind(now()).run();
  await d.prepare('INSERT INTO admin_sessions (token, expires) VALUES (?, ?)').bind(token, now() + ADMIN_IDLE).run();
  return `${ADMIN_COOKIE}=${token}; Path=/; Max-Age=${ADMIN_TTL}; HttpOnly; Secure; SameSite=Strict`;
}
export async function destroyAdminSession(env, request) {
  const t = readCookie(request, ADMIN_COOKIE);
  if (t) await (await db(env)).prepare('DELETE FROM admin_sessions WHERE token = ?').bind(t).run();
  return `${ADMIN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}
export async function isAdmin(env, request) {
  const t = readCookie(request, ADMIN_COOKIE);
  if (!t || !/^[0-9a-f]{64}$/.test(t)) return false;
  const d = await db(env);
  const r = await d.prepare('SELECT 1 AS ok FROM admin_sessions WHERE token = ? AND expires > ?').bind(t, now()).first();
  if (!r) return false;
  // renova a janela de inatividade a cada uso
  await d.prepare('UPDATE admin_sessions SET expires = ? WHERE token = ?').bind(now() + ADMIN_IDLE, t).run();
  return true;
}
export async function destroyAllAdminSessions(env) {
  await (await db(env)).prepare('DELETE FROM admin_sessions').run();
}

// Tentativas de login do painel: 5 por IP em 15 min e 20 no total por hora (trava geral)
export async function adminLocked(env, request) {
  const d = await db(env);
  const ip = clientIp(request);
  const a = await d.prepare('SELECT COUNT(*) AS n FROM admin_log WHERE ok = 0 AND ip = ? AND at > ?').bind(ip, now() - 900).first();
  const b = await d.prepare('SELECT COUNT(*) AS n FROM admin_log WHERE ok = 0 AND at > ?').bind(now() - 3600).first();
  return (a?.n ?? 0) >= 5 || (b?.n ?? 0) >= 20;
}
export async function logAdmin(env, request, ok) {
  const d = await db(env);
  await d.prepare('INSERT INTO admin_log (at, ok, ip, country, ua) VALUES (?, ?, ?, ?, ?)')
    .bind(now(), ok ? 1 : 0, clientIp(request), request.headers.get('CF-IPCountry') || '', (request.headers.get('user-agent') || '').slice(0, 160)).run();
  await d.prepare('DELETE FROM admin_log WHERE at < ?').bind(now() - 60 * 60 * 24 * 90).run();
}
// Registro de eventos para os logs do painel (ações do admin, do site do usuário e dos aparelhos). Guarda 90 dias.
export async function logEvent(env, request, kind, msg, mac = '', origem = 'painel') {
  try {
    const d = await db(env);
    await d.prepare('INSERT INTO events (at, kind, origem, mac, msg, ip) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(now(), kind, origem, mac || '', String(msg).slice(0, 400), request ? clientIp(request) : '').run();
    if (Math.random() < 0.05) await d.prepare('DELETE FROM events WHERE at < ?').bind(now() - 60 * 60 * 24 * 90).run();
  } catch { /* log nunca derruba a ação */ }
}

// Linhas do terminal de logs do painel. linhas: [{ at?, nivel, cat, msg, ctx? }]
export const NIVEIS = ['erro', 'aviso', 'info'];
export async function termLog(env, mac, origem, linhas) {
  try {
    const d = await db(env);
    const t = now();
    const ok = linhas.filter((l) => l && l.msg).slice(0, 40);
    if (!ok.length) return;
    await d.batch(ok.map((l) => {
      let at = Number(l.at) || t;
      if (at > t + 300 || at < t - 7 * 86400) at = t;
      const nivel = NIVEIS.includes(l.nivel) ? l.nivel : 'info';
      const ctx = typeof l.ctx === 'string' ? l.ctx : l.ctx ? JSON.stringify(l.ctx) : '';
      return d.prepare('INSERT INTO term_log (at, mac, origem, nivel, cat, msg, ctx) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(at, mac || '', String(origem || 'site').slice(0, 12), nivel, String(l.cat || '').slice(0, 20), String(l.msg).slice(0, 400), ctx.slice(0, 1500));
    }));
    if (Math.random() < 0.03) await d.prepare('DELETE FROM term_log WHERE at < ?').bind(t - 7 * 86400).run();
  } catch { /* log nunca derruba a ação */ }
}

// Só aceita ações vindas do próprio site (bloqueia formulários de outros sites)
export function sameOrigin(request) {
  const o = request.headers.get('origin');
  if (!o) return request.headers.get('sec-fetch-site') === 'same-origin';
  try { return new URL(o).host === new URL(request.url).host; } catch { return false; }
}
