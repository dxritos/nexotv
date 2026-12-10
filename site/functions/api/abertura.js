// GET /api/abertura?mac&key&title=&s=&e=&dur=  -> { intro: [ini, fim] | null, recap, credits } em segundos
// Fonte: TheIntroDB (marcações da comunidade, por episódio). Resultado fica no cache da Cloudflare e no D1 (tabela marcas):
// quando a TheIntroDB limita (429) ou cai, devolve a última marcação guardada em vez de deixar o episódio sem botão.
import { json, fail, deviceAuth, termLog, db, now } from '../../src/lib.js';
import { cleanTitle, tmdbId } from './meta.js';

const API = 'https://api.theintrodb.org/v4/media';
// sem a abertura marcada: guarda pouco (a comunidade marca depois e o botão passa a aparecer no mesmo dia)
const TTL_COMPLETO = 90 * 86400, TTL_OK = 7 * 86400, TTL_PARCIAL = 6 * 3600, TTL_VAZIO = 6 * 3600; // completo = abertura e créditos (quase nunca muda)

const chave = (k) => new Request('https://cache.nexotv/abertura/' + encodeURIComponent(k));
async function doCache(k) { try { const r = await caches.default.match(chave(k)); return r ? r.json() : null; } catch { return null; } }
function guardar(ctx, k, obj, ttl, env) {
  const p = caches.default.put(chave(k), new Response(JSON.stringify(obj), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttl}` } })).catch(() => {});
  const q = env ? db(env).then((d) => d.prepare('INSERT OR REPLACE INTO marcas (k, j, at, ttl) VALUES (?, ?, ?, ?)').bind(k, JSON.stringify(obj), now(), ttl).run()).catch(() => {}) : null;
  if (ctx?.waitUntil) { ctx.waitUntil(p); if (q) ctx.waitUntil(q); }
}
// marcação guardada no D1: { obj, fresca } ou null
async function doD1(env, k) {
  try {
    const r = await (await db(env)).prepare('SELECT j, at, ttl FROM marcas WHERE k = ?').bind(k).first();
    return r ? { obj: JSON.parse(r.j), fresca: now() - r.at < r.ttl } : null;
  } catch { return null; }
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
  const d0 = Number(q.get('dur'));
  const dur = Number.isFinite(d0) && d0 > 0 ? d0 : 0; // vídeo sem duração conhecida (Infinity) não vai para a TheIntroDB
  const k = `a3|${title.toLowerCase()}|${year}|${s}|${e}|${Math.round(dur / 60)}`;
  const c = await doCache(k);
  if (c) return json(c);
  const g = await doD1(env, k);
  if (g?.fresca) { guardar(ctx, k, g.obj, 3600); return json(g.obj); }
  const velha = g && (g.obj.intro || g.obj.recap || g.obj.credits) ? g.obj : null;

  let out = { intro: null, recap: null, credits: null };
  const ep = `${title} T${s} E${e}`;
  const log = (nivel, msg, info) => termLog(env, a.mac, 'site', [{ nivel, cat: 'abertura', msg: `${ep}: ${msg}`, ctx: info }]);
  let id;
  try { id = await tmdbId(env, 'tv', title, year); }
  catch (err) {
    // TMDB fora/lento: não guarda o "vazio" (antes ficava 24 h sem botão de pular por uma falha de segundos)
    await log('erro', `TMDB falhou (${err?.message || err}) — tenta de novo no próximo episódio`, { year });
    return json(velha || out);
  }
  if (!id) {
    await log(env.TMDB_KEY ? 'aviso' : 'erro', env.TMDB_KEY ? 'série não encontrada no TMDB (sem marcações)' : 'segredo TMDB_KEY não configurado no Cloudflare', { year });
    guardar(ctx, k, out, TTL_VAZIO);
    return json(out);
  }
  const u = `${API}?tmdb_id=${id}&season=${s}&episode=${e}${dur > 60 ? `&duration_ms=${Math.round(dur * 1000)}` : ''}`;
  try {
    const r = await fetch(u, { headers: { 'user-agent': 'NexoTV/1.0' }, signal: AbortSignal.timeout(8000) });
    if (r.ok) {
      const j = await r.json();
      out = { intro: trecho(j.intro, dur), recap: trecho(j.recap, dur), credits: trecho(j.credits, dur) };
      // marcação da comunidade grande demais (ex.: Grimm T4 E6 com "abertura" de 176 s) pula cena do episódio: melhor sem botão
      if (out.intro && out.intro[1] - out.intro[0] > 120) { await log('aviso', `abertura marcada com ${Math.round(out.intro[1] - out.intro[0])} s (${out.intro[0]}–${out.intro[1]} s): parece errada, botão desligado`, { tmdb: id, dur }); out.intro = null; }
      if (out.recap && out.recap[1] - out.recap[0] > 240) { await log('aviso', `resumo marcado com ${Math.round(out.recap[1] - out.recap[0])} s: parece errado, botão desligado`, { tmdb: id, dur }); out.recap = null; }
    } else if (r.status !== 404) {
      await log(velha ? 'aviso' : 'erro', `TheIntroDB respondeu ${r.status} — ${velha ? 'usando a marcação guardada' : 'não guardado, tenta de novo depois'}`, { tmdb: id, dur });
      return json(velha || out); // limite/erro da base: não guarda, tenta de novo depois
    }
  } catch (err) {
    await log(velha ? 'aviso' : 'erro', `TheIntroDB não respondeu (${err?.name === 'TimeoutError' ? 'tempo esgotado' : err?.message || err})${velha ? ' — usando a marcação guardada' : ''}`, { tmdb: id, dur });
    return json(velha || out);
  }
  const tem = out.intro || out.recap || out.credits;
  const f = (t) => (t ? `${t[0]}–${t[1]} s` : '—');
  await log(tem ? 'info' : 'aviso', tem ? `marcações: abertura ${f(out.intro)} · resumo ${f(out.recap)} · créditos ${f(out.credits)}` : 'episódio sem marcação no TheIntroDB', { tmdb: id, dur });
  guardar(ctx, k, out, out.intro && out.credits ? TTL_COMPLETO : out.intro ? TTL_OK : tem ? TTL_PARCIAL : TTL_VAZIO, env);
  return json(out);
}
