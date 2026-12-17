// GET /api/legenda?mac&key&type=tv|movie&title=&s=&e=           -> { itens: [{ id, nome, lang }] } (busca no SubDL, em português)
// GET /api/legenda?mac&key&baixar=<id>&s=&e=&formato=json|vtt    -> legenda pronta (json: { cues: [[ini, fim, texto]] } ou WebVTT)
// A chave do SubDL fica no segredo SUBDL_KEY (o app nunca vê). Tudo fica no cache da Cloudflare (não gasta o banco D1).
// &hash=<16 hex>&bytes=<tamanho>: "impressão digital" do arquivo de vídeo (calculada no aparelho). Com os segredos
// OPENSUBTITLES_KEY (+ OPENSUBTITLES_USER / OPENSUBTITLES_PASS para a cota de downloads), busca no OpenSubtitles a legenda
// feita para ESTE arquivo e põe primeiro na lista (exato: true). Sem os segredos, segue só com o SubDL.
import { json, fail, deviceAuth } from '../../src/lib.js';
import { cleanTitle, tmdbId } from './meta.js';

const API = 'https://api.subdl.com/api/v1/subtitles';
const DL = 'https://dl.subdl.com';
const LANGS = 'BR_PT'; // só português do Brasil
const BUSCA_TTL = 3 * 86400;
const ARQ_TTL = 30 * 86400;

export async function onRequestGet({ request, env, ctx }) {
  const q = new URL(request.url).searchParams;
  const a = await deviceAuth(env, request, q.get('mac'), q.get('key') || '');
  if (a.error) return a.error;
  if (!env.SUBDL_KEY) return fail('Legendas ainda não configuradas no site.', 503);
  const s = Math.max(0, Number(q.get('s')) || 0), e = Math.max(0, Number(q.get('e')) || 0);
  if (q.get('baixar')?.startsWith('os:')) return baixarOs(env, q.get('baixar'), q.get('formato') === 'json' ? 'json' : 'vtt', ctx);
  if (q.get('baixar')) return baixar(env, q.get('baixar'), s, e, q.get('formato') === 'json' ? 'json' : 'vtt', ctx);
  const resp = await buscar(env, q.get('type') === 'tv' ? 'tv' : 'movie', q.get('title') || '', s, e, ctx);
  const hash = (q.get('hash') || '').toLowerCase();
  if (!/^[0-9a-f]{16}$/.test(hash)) return resp;
  // junta as legendas feitas para este arquivo (OpenSubtitles) na frente das do SubDL
  const { itens: exatas, info } = await porHash(env, hash, ctx);
  if (!resp.ok && !exatas.length) return resp;
  let j = {};
  if (resp.ok) { try { j = await resp.clone().json(); } catch { /* segue só com as exatas */ } }
  const ex = new Set(exatas.map((x) => x.id));
  return json({ ...j, itens: [...exatas, ...(j.itens || []).filter((x) => !ex.has(x.id))], hashInfo: info || undefined });
}

// ---------- OpenSubtitles pela impressão digital do arquivo ----------
const OS = 'https://api.opensubtitles.com/api/v1';
const osCab = (env, token) => ({ 'Api-Key': env.OPENSUBTITLES_KEY, 'User-Agent': 'NexoTV v1.0', accept: 'application/json', 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) });
async function porHash(env, hash, ctx) {
  if (!env.OPENSUBTITLES_KEY) return { itens: [], info: 'OpenSubtitles não configurado no site' };
  const k = `h1|${hash}`;
  const c = await doCache(k);
  if (c) { try { return await c.json(); } catch { /* refaz */ } }
  let out = { itens: [], info: '' };
  try {
    const u = `${OS}/subtitles?${new URLSearchParams({ moviehash: hash, languages: 'pt-br' })}`;
    const r = await fetch(u, { headers: osCab(env), signal: AbortSignal.timeout(10000) });
    if (!r.ok) return { itens: [], info: `OpenSubtitles respondeu ${r.status}` }; // erro: não guarda
    const j = await r.json();
    const lista = (Array.isArray(j?.data) ? j.data : []).filter((x) => x?.attributes?.moviehash_match && x.attributes.files?.[0]?.file_id);
    out = {
      itens: lista.slice(0, 4).map((x) => ({ id: `os:${x.attributes.files[0].file_id}`, nome: String(x.attributes.release || x.attributes.files[0].file_name || 'Legenda').slice(0, 100), lang: x.attributes.language === 'pt-br' ? 'pt-BR' : 'pt', exato: true })),
      info: lista.length ? '' : (Array.isArray(j?.data) && j.data.length ? `${j.data.length} legenda(s) parecida(s), nenhuma deste arquivo` : 'OpenSubtitles não conhece este arquivo'),
    };
  } catch { return { itens: [], info: 'OpenSubtitles não respondeu' }; }
  guardar(ctx, k, json(out), out.itens.length ? BUSCA_TTL : 86400);
  return out;
}
async function osPorEpisodio(env, type, tmdb, s, e) {
  if (!env.OPENSUBTITLES_KEY || !tmdb) return { itens: [], info: '' };
  const q = type === 'tv' ? { parent_tmdb_id: String(tmdb), ...(s ? { season_number: String(s) } : {}), ...(e ? { episode_number: String(e) } : {}) } : { tmdb_id: String(tmdb) };
  try {
    const r = await fetch(`${OS}/subtitles?${new URLSearchParams({ ...q, languages: 'pt-br' })}`, { headers: osCab(env), signal: AbortSignal.timeout(10000) });
    if (!r.ok) return { itens: [], info: `OpenSubtitles: ${r.status}` };
    const j = await r.json();
    const vistos = new Set();
    const itens = (Array.isArray(j?.data) ? j.data : [])
      .filter((x) => x?.attributes?.files?.[0]?.file_id)
      // série: só o episódio certo (a API às vezes devolve outros da temporada)
      .filter((x) => type !== 'tv' || !e || !x.attributes.feature_details?.episode_number || Number(x.attributes.feature_details.episode_number) === e)
      .map((x) => ({ id: `os:${x.attributes.files[0].file_id}`, nome: String(x.attributes.release || x.attributes.files[0].file_name || 'Legenda').slice(0, 100), lang: x.attributes.language === 'pt-br' ? 'pt-BR' : 'pt', baixados: Number(x.attributes.download_count) || 0 }))
      .filter((x) => (vistos.has(x.id) ? false : vistos.add(x.id)))
      .sort((a, b) => (a.lang === b.lang ? b.baixados - a.baixados : a.lang === 'pt-BR' ? -1 : 1))
      .slice(0, 6)
      .map(({ baixados, ...x }) => x);
    return { itens, info: `OpenSubtitles: ${itens.length} leg` };
  } catch { return { itens: [], info: 'OpenSubtitles: sem resposta' }; }
}

// token de login (cota maior de downloads); fica 12 h no cache
async function osToken(env, ctx) {
  if (!env.OPENSUBTITLES_USER || !env.OPENSUBTITLES_PASS) return '';
  const c = await doCache('os-token');
  if (c) { try { return (await c.json()).t || ''; } catch { /* refaz */ } }
  try {
    const r = await fetch(`${OS}/login`, { method: 'POST', headers: osCab(env), body: JSON.stringify({ username: env.OPENSUBTITLES_USER, password: env.OPENSUBTITLES_PASS }), signal: AbortSignal.timeout(10000) });
    const j = await r.json().catch(() => ({}));
    if (j?.token) guardar(ctx, 'os-token', json({ t: j.token }), 12 * 3600);
    return j?.token || '';
  } catch { return ''; }
}
async function baixarOs(env, id, formato, ctx) {
  const fileId = Number(id.slice(3));
  if (!env.OPENSUBTITLES_KEY || !(fileId > 0)) return fail('Legenda inválida.');
  const k = `o1|${fileId}|${formato}`;
  const c = await doCache(k);
  if (c) return semCache(c);
  let texto;
  try {
    const token = await osToken(env, ctx);
    const r = await fetch(`${OS}/download`, { method: 'POST', headers: osCab(env, token), body: JSON.stringify({ file_id: fileId, sub_format: 'srt' }), signal: AbortSignal.timeout(12000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.link) return fail(r.status === 406 ? 'Limite diário de downloads do OpenSubtitles atingido. Escolha outra.' : 'Não deu para baixar essa legenda. Escolha outra.', 502);
    const a = await fetch(j.link, { signal: AbortSignal.timeout(15000) });
    if (!a.ok) return fail('Não deu para baixar essa legenda. Escolha outra.', 502);
    texto = decodificar(new Uint8Array(await a.arrayBuffer()));
  } catch { return fail('Não deu para baixar essa legenda. Escolha outra.', 502); }
  const cues = parseSrt(texto);
  if (!cues.length) return fail('Legenda vazia ou em formato desconhecido. Escolha outra.', 502);
  const resp = formato === 'json' ? json({ cues, arquivo: `opensubtitles-${fileId}.srt` }) : new Response(paraVtt(cues), { headers: { 'content-type': 'text/vtt; charset=utf-8', 'access-control-allow-origin': '*' } });
  guardar(ctx, k, resp, ARQ_TTL);
  return resp;
}

// ---------- cache da Cloudflare (por data center) ----------
const chave = (k) => new Request('https://cache.nexotv/legenda/' + encodeURIComponent(k));
async function doCache(k) { try { return await caches.default.match(chave(k)); } catch { return null; } }
function guardar(ctx, k, resp, ttl) {
  const c = resp.clone();
  const h = new Headers(c.headers); h.set('cache-control', `public, max-age=${ttl}`);
  const p = caches.default.put(chave(k), new Response(c.body, { status: 200, headers: h })).catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(p);
}
const semCache = (r) => { const h = new Headers(r.headers); h.set('cache-control', 'no-store'); return new Response(r.body, { status: r.status, headers: h }); };

// ---------- busca ----------
async function buscar(env, type, titulo, s, e, ctx) {
  const { title, year } = cleanTitle(titulo);
  if (title.length < 2) return fail('Título inválido.');
  const k = `b5|${type}|${title.toLowerCase()}|${year}|${s}|${e}`;
  const c = await doCache(k);
  if (c) return semCache(c);

  let tmdb = 0;
  try { tmdb = await tmdbId(env, type, title, year); } catch { /* busca pelo nome */ }
  const diag = [];
  // várias tentativas, da mais exata para a mais aberta; para na primeira que achar legenda em português
  const tentativas = [];
  const base = { type, ...(tmdb ? { tmdb_id: String(tmdb) } : { film_name: title, ...(year ? { year } : {}) }) };
  const ep = type === 'tv' && s ? { season_number: String(s), ...(e ? { episode_number: String(e) } : {}) } : {};
  tentativas.push({ ...base, ...ep, languages: LANGS });
  if (type === 'tv' && e) tentativas.push({ ...base, season_number: String(s), languages: LANGS }); // pacote da temporada
  if (tmdb) tentativas.push({ type, film_name: title, ...ep, languages: LANGS });
  tentativas.push({ ...base, ...ep }); // sem filtro de idioma: filtra aqui
  let itens = [], erroRede = false;
  for (const t of tentativas) {
    let j;
    try {
      const r = await fetch(`${API}?${new URLSearchParams({ api_key: env.SUBDL_KEY, subs_per_page: '30', ...t })}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      j = await r.json().catch(() => ({}));
      diag.push(`${Object.keys(t).filter((x) => x !== 'type').join('+')}: ${r.status} ${j?.status === false ? 'erro ' + (j.error || j.message || '') : ''}${Array.isArray(j?.subtitles) ? j.subtitles.length + ' leg [' + [...new Set(j.subtitles.map((x) => x.lang || x.language))].slice(0, 6).join(',') + ']' : 'sem lista'}`.slice(0, 160));
    } catch { erroRede = true; diag.push('sem resposta'); continue; }
    itens = filtrar(j?.subtitles, type, e);
    if (itens.length) break;
    // achou legenda mas o filtro descartou: mostra um exemplo (para ajustar o filtro)
    const ex = (Array.isArray(j?.subtitles) ? j.subtitles : []).find(ehPt);
    if (ex) diag.push('ex: ' + JSON.stringify({ lang: ex.lang, language: ex.language, season: ex.season, episode: ex.episode, from: ex.episode_from, end: ex.episode_end, full: ex.full_season }).slice(0, 220));
  }
  // 2ª fonte: OpenSubtitles pelo episódio (mesma chave da impressão digital); entra depois das do SubDL
  const os = await osPorEpisodio(env, type, tmdb, s, e);
  if (os.info) diag.push(os.info);
  const ids = new Set(itens.map((x) => x.id));
  itens = [...itens, ...os.itens.filter((x) => !ids.has(x.id))];
  if (!itens.length && erroRede && diag.every((x) => x === 'sem resposta')) return fail('O site de legendas não respondeu agora. Tente de novo.', 502);
  const resp = json({ itens, tmdb, diag: itens.length ? undefined : diag.join(' | ').replace(/api_key=[^&"\s]*/gi, 'api_key=***') });
  if (itens.length) guardar(ctx, k, resp, BUSCA_TTL); // resultado vazio não fica guardado
  return resp;
}

// só português do Brasil (o de Portugal ficava de fora do pedido do usuário)
const ehPt = (x) => /br_?pt|pt_?br|brazil/i.test(`${x.lang || ''} ${x.language || ''}`);
function filtrar(lista, type, e) {
  const vistos = new Set();
  return (Array.isArray(lista) ? lista : [])
    .filter((x) => x && x.url && ehPt(x))
    .map((x) => ({ ...x, url: '/' + String(x.url).replace(/^https?:\/\/[^/]+/i, '').replace(/[?#].*$/, '').replace(/^\/+/, '') })) // sem a query (o SubDL põe a chave nela)
    .filter((x) => /^\/subtitle\/[\w.\-]+$/i.test(x.url))
    // série: aceita o episódio certo ou o pacote da temporada
    .filter((x) => type !== 'tv' || !e || !Number(x.episode) || Number(x.episode) === e || (Number(x.episode_from) <= e && e <= Number(x.episode_end)))
    .map((x) => ({ id: x.url, nome: String(x.release_name || x.name || 'Legenda').slice(0, 120), lang: /br|brazil/i.test(`${x.lang} ${x.language}`) ? 'pt-BR' : 'pt', pacote: !!x.full_season }))
    .filter((x) => (vistos.has(x.id) ? false : vistos.add(x.id)))
    .sort((x, y) => (x.lang === y.lang ? Number(x.pacote) - Number(y.pacote) : x.lang === 'pt-BR' ? -1 : 1))
    .slice(0, 12);
}

// ---------- download: zip -> .srt -> WebVTT/JSON ----------
async function baixar(env, id, s, e, formato, ctx) {
  if (!/^\/subtitle\/[\w.\-]+$/i.test(id)) return fail('Legenda inválida.');
  const k = `a1|${id}|${s}|${e}|${formato}`;
  const c = await doCache(k);
  if (c) return semCache(c);
  let bytes;
  try {
    const r = await fetch(`${DL}${id}?api_key=${encodeURIComponent(env.SUBDL_KEY)}`, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) return fail('Não deu para baixar essa legenda. Escolha outra.', 502);
    bytes = new Uint8Array(await r.arrayBuffer());
  } catch { return fail('Não deu para baixar essa legenda. Escolha outra.', 502); }
  if (bytes.length > 8 * 1024 * 1024) return fail('Arquivo de legenda grande demais.', 502);

  let arquivos;
  try { arquivos = await unzip(bytes); } catch { return fail('Arquivo de legenda com defeito. Escolha outra.', 502); }
  const srt = escolherArquivo(arquivos, s, e);
  if (!srt) return fail('Esse pacote não tem a legenda deste episódio. Escolha outra.', 404);
  const cues = parseSrt(decodificar(srt.data));
  if (!cues.length) return fail('Legenda vazia ou em formato desconhecido. Escolha outra.', 502);
  const resp = formato === 'json'
    ? json({ cues, arquivo: srt.nome })
    : new Response(paraVtt(cues), { headers: { 'content-type': 'text/vtt; charset=utf-8', 'access-control-allow-origin': '*' } });
  guardar(ctx, k, resp, ARQ_TTL);
  return resp;
}

// lê o zip pelo diretório central (stored ou deflate)
export async function unzip(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('zip');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = [];
  for (let i = 0; i < n && out.length < 200; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const metodo = dv.getUint16(p + 10, true), tam = dv.getUint32(p + 20, true);
    const ln = dv.getUint16(p + 28, true), lx = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const nome = new TextDecoder().decode(b.subarray(p + 46, p + 46 + ln));
    p += 46 + ln + lx + lc;
    if (!/\.(srt|vtt)$/i.test(nome) || /(^|\/)__MACOSX\//.test(nome)) continue;
    const ini = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const crua = b.subarray(ini, ini + tam);
    let data;
    if (metodo === 0) data = crua;
    else if (metodo === 8) data = new Uint8Array(await new Response(new Blob([crua]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else continue;
    out.push({ nome, data });
  }
  return out;
}

// pacote de temporada: pega o arquivo do episódio (S01E02, 1x02, E02...)
export function escolherArquivo(arqs, s, e) {
  if (!arqs.length) return null;
  if (arqs.length === 1 || !e) return arqs.find((a) => /\.srt$/i.test(a.nome)) || arqs[0];
  const ep = String(e).padStart(2, '0');
  const re = [new RegExp(`s0*${s || '\\d+'}[ ._-]*e0*${e}(?!\\d)`, 'i'), new RegExp(`(?<!\\d)${s || '\\d+'}x${ep}(?!\\d)`, 'i'), new RegExp(`e(p|pisode)?[ ._-]*0*${e}(?!\\d)`, 'i')];
  for (const r of re) { const a = arqs.find((x) => r.test(x.nome.split('/').pop())); if (a) return a; }
  return null;
}

// UTF-8 quando válido; senão Windows-1252 (comum em legendas brasileiras antigas)
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
export function decodificar(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { /* não é UTF-8 */ }
  let s = '';
  for (const x of b) s += x >= 0x80 && x < 0xa0 ? CP1252[x - 0x80] : String.fromCharCode(x);
  return s;
}

const ts = (h, m, s, ms) => Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(String(ms).padEnd(3, '0').slice(0, 3)) / 1000;
// [[início (s), fim (s), texto]] — tira tags (<i>, {\an8}...) e mantém as quebras de linha
export function parseSrt(txt) {
  const out = [];
  const blocos = String(txt).replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const b of blocos) {
    const linhas = b.split('\n');
    const i = linhas.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const m = linhas[i].match(/(\d+):(\d{1,2}):(\d{1,2})[,.](\d{1,3})\s*-->\s*(\d+):(\d{1,2}):(\d{1,2})[,.](\d{1,3})/);
    if (!m) continue;
    const texto = linhas.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').replace(/\{\\[^}]*\}/g, '').trim();
    if (!texto) continue;
    out.push([ts(m[1], m[2], m[3], m[4]), ts(m[5], m[6], m[7], m[8]), texto]);
    if (out.length >= 6000) break;
  }
  return out.sort((a, b) => a[0] - b[0]);
}
const vt = (x) => { const h = Math.floor(x / 3600), m = Math.floor((x % 3600) / 60), s = x % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${s.toFixed(3).padStart(6, '0')}`; };
export const paraVtt = (cues) => 'WEBVTT\n\n' + cues.map(([a, b, t]) => `${vt(a)} --> ${vt(b)}\n${t}`).join('\n\n') + '\n';
