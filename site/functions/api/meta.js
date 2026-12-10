// GET /api/meta?mac=&key=&type=movie|tv&title=  — sinopse, nota e imagens do TMDB (em português).
// A chave do TMDB fica no segredo TMDB_KEY (o app nunca vê). Resultado guardado por 30 dias.
import { db, json, fail, now, deviceAuth } from '../../src/lib.js';
import { corDaCapa } from '../../src/cor.js';

const TTL = 30 * 86400;

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const a = await deviceAuth(env, request, q.get('mac'), q.get('key') || '');
  if (a.error) return a.error;
  if (!env.TMDB_KEY) return fail('TMDB não configurado.', 503);
  if (q.get('lista')) return listaTmdb(env, q.get('lista'));
  const type = q.get('type') === 'tv' ? 'tv' : 'movie';
  const { title, year } = cleanTitle(q.get('title') || '');
  if (title.length < 2) return fail('Título inválido.');

  const season = type === 'tv' ? Number(q.get('season')) || 0 : 0;
  const d = await db(env);
  await d.prepare('CREATE TABLE IF NOT EXISTS meta_cache (k TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL)').run();
  // v2: também traz trailer e recomendações
  const k = `v2|${type}|${title.toLowerCase()}|${year}${season ? '|s' + season : ''}`;
  const c = await d.prepare('SELECT at, data FROM meta_cache WHERE k = ?').bind(k).first();
  if (c && now() - c.at < TTL) {
    const data = JSON.parse(c.data);
    // guardado antes da cor da capa existir: calcula uma vez e atualiza o cache (mantém a data)
    if (data.found && data.poster && data.cor === undefined) {
      data.cor = await corDaCapa(data.poster.replace('/w500/', '/w185/'));
      await d.prepare('UPDATE meta_cache SET data = ? WHERE k = ?').bind(JSON.stringify(data), k).run();
    }
    return json(data);
  }

  let data = { found: false };
  try { data = season ? await lookupSeason(env, title, year, season) : await lookup(env, type, title, year); } catch (e) { console.error(e); return fail('TMDB indisponível.', 502); }
  // cor principal da capa (fundo dos detalhes no app); capa pequena basta
  if (data.found && data.poster) data.cor = await corDaCapa(data.poster.replace('/w500/', '/w185/'));
  await d.prepare('INSERT INTO meta_cache (k, at, data) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET at = excluded.at, data = excluded.data')
    .bind(k, now(), JSON.stringify(data)).run();
  return json(data);
}

// Tira marcações comuns de listas IPTV: [4K], (2023), "- DUBLADO", "| LEG", "FHD"...
export function cleanTitle(raw) {
  let t = String(raw);
  const ym = t.match(/\b(19[2-9]\d|20[0-4]\d)\b/);
  const year = ym ? ym[1] : '';
  t = t.replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, ' ');
  t = t.replace(/\s[-|–]\s.*$/, ' ');
  t = t.replace(/\b(4k|uhd|fhd|full ?hd|hd|sd|1080p|720p|2160p|h\.?26[45]|hevc|dublado|dub|legendado|leg|dual|nacional|cinema|cam|ts|hdr|multi)\b/gi, ' ');
  t = t.replace(/\b(19[2-9]\d|20[0-4]\d)\b/g, ' ');
  t = t.replace(/\bS\d+\s*E\d+\b.*$/i, ' ');
  t = t.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
  return { title: t, year };
}

async function tmdb(env, path, params) {
  const u = new URL('https://api.themoviedb.org/3' + path);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  const key = env.TMDB_KEY;
  const headers = { accept: 'application/json' };
  // aceita a chave curta (v3) ou o token de leitura (v4, longo)
  if (key.length > 40) headers.authorization = `Bearer ${key}`; else u.searchParams.set('api_key', key);
  const r = await fetch(u, { headers, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`TMDB ${r.status}`);
  return r.json();
}

// Semelhança entre o título da lista e o do TMDB (0..1), sem acentos/pontuação
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['o', 'a', 'os', 'as', 'the', 'de', 'da', 'do', 'e', 'and', 'of', 'um', 'uma']);
export function similarity(a, b) {
  a = norm(a); b = norm(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ta = a.split(' ').filter((w) => !STOP.has(w)), tb = new Set(b.split(' ').filter((w) => !STOP.has(w)));
  if (!ta.length || !tb.size) return 0;
  const hit = ta.filter((w) => tb.has(w)).length;
  return (2 * hit) / (ta.length + tb.size);
}
// Melhor resultado aceitável: nome parecido (com ano, aceita um pouco menos)
function pick(results, title, year, type) {
  let best = null, score = 0;
  for (const r of (results || []).slice(0, 8)) {
    const names = [r.title, r.name, r.original_title, r.original_name];
    let s = Math.max(...names.map((n) => similarity(title, n)));
    const ry = String(r.release_date || r.first_air_date || '').slice(0, 4);
    if (year && ry === year) s += 0.15;
    if (s > score) { score = s; best = r; }
  }
  return score >= (year ? 0.6 : 0.75) ? best : null;
}

// Só o código do TMDB (usado pela busca de legendas)
export async function tmdbId(env, type, title, year) {
  if (!env.TMDB_KEY) return 0;
  const yearKey = type === 'movie' ? 'year' : 'first_air_date_year';
  let s = await tmdb(env, `/search/${type}`, { query: title, language: 'pt-BR', [yearKey]: year, include_adult: 'false' });
  if ((!s.results || !s.results.length) && year) s = await tmdb(env, `/search/${type}`, { query: title, language: 'pt-BR', include_adult: 'false' });
  return pick(s.results, title, year, type)?.id || 0;
}

async function lookup(env, type, title, year) {
  const yearKey = type === 'movie' ? 'year' : 'first_air_date_year';
  let s = await tmdb(env, `/search/${type}`, { query: title, language: 'pt-BR', [yearKey]: year, include_adult: 'false' });
  if ((!s.results || !s.results.length) && year) s = await tmdb(env, `/search/${type}`, { query: title, language: 'pt-BR', include_adult: 'false' });
  const hit = pick(s.results, title, year, type);
  if (!hit) return { found: false };
  const det = await tmdb(env, `/${type}/${hit.id}`, { language: 'pt-BR', append_to_response: 'videos,recommendations', include_video_language: 'pt,en,null' });
  let overview = det.overview || hit.overview || '';
  if (!overview) {
    const en = await tmdb(env, `/${type}/${hit.id}`, { language: 'en-US' }).catch(() => ({}));
    overview = en.overview || '';
  }
  const date = det.release_date || det.first_air_date || '';
  const runtime = det.runtime || (Array.isArray(det.episode_run_time) ? det.episode_run_time[0] : 0) || 0;
  return {
    found: true,
    title: det.title || det.name || '',
    overview,
    rating: det.vote_average ? Math.round(det.vote_average * 10) / 10 : 0,
    votes: det.vote_count || 0, // nota com poucos votos (curta desconhecida com 10,0) não vai para o destaque
    year: date.slice(0, 4),
    runtime,
    genres: (det.genres || []).map((g) => g.name).slice(0, 3).join(', '),
    poster: det.poster_path ? `https://image.tmdb.org/t/p/w500${det.poster_path}` : '',
    backdrop: det.backdrop_path ? `https://image.tmdb.org/t/p/w1280${det.backdrop_path}` : '',
    trailer: trailerDe(det.videos?.results),
    // títulos parecidos (o app procura quais existem na lista)
    recs: (det.recommendations?.results || []).slice(0, 20).map((r) => [r.title || r.name, r.original_title || r.original_name].filter(Boolean)),
  };
}

// Trailer no YouTube: dublado/legendado em português primeiro, senão o oficial em inglês
function trailerDe(v) {
  const yt = (v || []).filter((x) => x.site === 'YouTube' && x.key && /trailer|teaser/i.test(x.type || ''));
  const melhor = yt.find((x) => x.iso_639_1 === 'pt' && x.type === 'Trailer') || yt.find((x) => x.iso_639_1 === 'pt') || yt.find((x) => x.type === 'Trailer' && x.official) || yt.find((x) => x.type === 'Trailer') || yt[0];
  return melhor ? `https://www.youtube.com/watch?v=${melhor.key}` : '';
}

// Episódios de uma temporada: imagem (cena), sinopse e duração de cada um
async function lookupSeason(env, title, year, season) {
  let s = await tmdb(env, '/search/tv', { query: title, language: 'pt-BR', first_air_date_year: year });
  if ((!s.results || !s.results.length) && year) s = await tmdb(env, '/search/tv', { query: title, language: 'pt-BR' });
  const hit = pick(s.results, title, year, 'tv');
  if (!hit) return { found: false };
  let se;
  try { se = await tmdb(env, `/tv/${hit.id}/season/${season}`, { language: 'pt-BR' }); } catch { return { found: false }; }
  const episodes = (se.episodes || []).map((e) => ({
    n: e.episode_number,
    name: e.name || '',
    overview: e.overview || '',
    runtime: e.runtime || 0,
    still: e.still_path ? `https://image.tmdb.org/t/p/w300${e.still_path}` : '',
  }));
  return { found: true, season, episodes };
}

// Listas prontas do TMDB (para as fileiras da Início quando o servidor da lista não traz nota/data):
// ?lista=top_movie | top_tv | novos_movie | novos_tv | semana_movie | semana_tv | br_movie | br_tv  → { titles: [[título, original], ...] } (guardado 1 dia)
// br_*: os mais populares nos streamings do Brasil agora (Top 10 Filmes / Top 10 Séries no app; muda sozinho)
const STREAM_BR = { watch_region: 'BR', with_watch_monetization_types: 'flatrate', sort_by: 'popularity.desc' };
const LISTAS = {
  top_movie: '/movie/top_rated', top_tv: '/tv/top_rated',
  novos_movie: '/movie/now_playing', novos_tv: '/tv/on_the_air',
  semana_movie: '/trending/movie/week', semana_tv: '/trending/tv/week',
  br_movie: ['/discover/movie', STREAM_BR], br_tv: ['/discover/tv', STREAM_BR],
};
async function listaTmdb(env, nome) {
  const [path, extra] = [].concat(LISTAS[nome] || []);
  if (!path) return fail('Lista inválida.');
  const d = await db(env);
  await d.prepare('CREATE TABLE IF NOT EXISTS meta_cache (k TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL)').run();
  const k = `lista|${nome}`;
  const c = await d.prepare('SELECT at, data FROM meta_cache WHERE k = ?').bind(k).first();
  if (c && now() - c.at < 86400) return json(JSON.parse(c.data));
  const titles = [];
  try {
    for (const page of [1, 2, 3, 4]) {
      const r = await tmdb(env, path, { language: 'pt-BR', region: 'BR', ...extra, page: String(page) });
      for (const x of r.results || []) titles.push([x.title || x.name, x.original_title || x.original_name].filter(Boolean));
    }
  } catch (e) { console.error(e); if (!titles.length) return fail('TMDB indisponível.', 502); }
  const data = { titles };
  await d.prepare('INSERT INTO meta_cache (k, at, data) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET at = excluded.at, data = excluded.data').bind(k, now(), JSON.stringify(data)).run();
  return json(data);
}
