// GET /api/abertura?mac&key&title=&s=&e=&dur=  -> { intro: [ini, fim] | null, recap, credits } em segundos
// Fonte: TheIntroDB (marcações da comunidade, por episódio). Resultado fica no cache da Cloudflare (não usa o D1).
import { json, fail, deviceAuth } from '../../src/lib.js';
import { cleanTitle, tmdbId } from './meta.js';

const API = 'https://api.theintrodb.org/v4/media';
const TTL_OK = 7 * 86400, TTL_VAZIO = 86400;

const chave = (k) => new Request('https://cache.nexotv/abertura/' + encodeURIComponent(k));
async function doCache(k) { try { const r = await caches.default.match(chave(k)); return r ? r.json() : null; } catch { return null; } }
function guardar(ctx, k, obj, ttl) {
  const p = caches.default.put(chave(k), new Response(JSON.stringify(obj), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttl}` } })).catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(p);
}

// trecho [ini, fim] em segundos; ini nulo = começo do vídeo, fim nulo = até o fim
function trecho(lista, dur) {
  const x = Array.isArray(lista) && lista[0];
  if (!x) return null;
  const ini = x.start_ms == null ? 0 : x.start_ms / 1000;
  const fim = x.end_ms == null ? (dur || 0) : x.end_ms / 1000;
  if (!(fim > ini) || fim - ini < 3) return null;
  return [Math.round(ini * 10) / 10, Math.round(fim * 10) / 10];
}

export async function onRequestGet({ request, env, ctx }) {
  const q = new URL(request.url).searchParams;
  const a = await deviceAuth(env, request, q.get('mac'), q.get('key') || '');
  if (a.error) return a.error;
  const s = Number(q.get('s')), e = Number(q.get('e'));
  if (!(s >= 0) || !(e >= 0) || q.get('s') === '' || q.get('e') === '') return fail('Episódio inválido.');
  const { title, year } = cleanTitle(q.get('title') || '');
  if (title.length < 2) return fail('Título inválido.');
  const dur = Math.max(0, Number(q.get('dur')) || 0);
  const k = `a1|${title.toLowerCase()}|${year}|${s}|${e}|${Math.round(dur / 60)}`;
  const c = await doCache(k);
  if (c) return json(c);

  let out = { intro: null, recap: null, credits: null };
  const id = await tmdbId(env, 'tv', title, year).catch(() => null);
  if (id) {
    const u = `${API}?tmdb_id=${id}&season=${s}&episode=${e}${dur > 60 ? `&duration_ms=${Math.round(dur * 1000)}` : ''}`;
    try {
      const r = await fetch(u, { headers: { 'user-agent': 'NexoTV/1.0' }, signal: AbortSignal.timeout(8000) });
      if (r.ok) {
        const j = await r.json();
        out = { intro: trecho(j.intro, dur), recap: trecho(j.recap, dur), credits: trecho(j.credits, dur) };
      } else if (r.status !== 404) {
        return json(out); // limite/erro da base: não guarda, tenta de novo depois
      }
    } catch { return json(out); }
  }
  guardar(ctx, k, out, out.intro || out.recap || out.credits ? TTL_OK : TTL_VAZIO);
  return json(out);
}
