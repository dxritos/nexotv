// Catálogo da lista: API Xtream direto do celular (sem passar pelo site). M3U simples vira "ao vivo".
import { cache, type Item, type Lista, type Tipo } from './armazem';
import { bloqueadasDa, ocultosDa } from './bloqueios';
import { anotar, limparRastro } from './rastro';
import { logErro } from './log';

export type Conta = { base: string; user: string; pass: string } | null;
export type Categoria = { id: string; nome: string };

// Xtream ou link get.php de servidor Xtream (bem mais leve que baixar a M3U inteira)
export function contaDa(l: Lista | null | undefined): Conta {
  if (!l) return null; // lista ainda carregando / acabou de mudar
  if (l.type === 'xtream' && l.dns && l.user) return { base: l.dns.replace(/\/+$/, ''), user: l.user, pass: l.pass };
  try {
    const u = new URL(l.url || '');
    const user = u.searchParams.get('username');
    const pass = u.searchParams.get('password');
    if (user && pass && /get\.php$/i.test(u.pathname)) return { base: `${u.protocol}//${u.host}${u.pathname.replace(/\/get\.php$/i, '')}`, user, pass };
  } catch { /* não é URL */ }
  return null;
}

const api = (c: NonNullable<Conta>, acao = '') =>
  `${c.base}/player_api.php?username=${encodeURIComponent(c.user)}&password=${encodeURIComponent(c.pass)}${acao ? '&action=' + acao : ''}`;

async function json(url: string, ms = 30000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': 'NexoTV/1.0' } });
    if (!r.ok) throw new Error(`O servidor respondeu ${r.status}`);
    return await r.json();
  } catch (e: any) {
    // só o servidor e a ação (nunca usuário/senha)
    let onde = '?';
    try { const u = new URL(url); onde = `${u.host} ${u.searchParams.get('action') || 'login'}`; } catch { /* ok */ }
    logErro('lista', `Servidor da lista falhou (${onde}): ${e?.name === 'AbortError' ? `não respondeu em ${ms / 1000} s` : e?.message || e}`);
    throw new Error(e?.name === 'AbortError' ? 'O servidor da lista demorou demais para responder.' : 'Não foi possível falar com o servidor da lista.');
  } finally {
    clearTimeout(t);
  }
}

const ACAO_CAT: Record<Tipo, string> = { live: 'get_live_categories', vod: 'get_vod_categories', series: 'get_series_categories' };
const ACAO_ITENS: Record<Tipo, string> = { live: 'get_live_streams', vod: 'get_vod_streams', series: 'get_series' };

export async function conta(l: Lista) {
  const c = contaDa(l);
  if (!c) return null;
  const j = await json(api(c));
  const ui = j?.user_info || {};
  return { exp: Number(ui.exp_date) || 0, ativas: Number(ui.active_cons) || 0, max: Number(ui.max_connections) || 0, ok: String(ui.auth) === '1' };
}

// Vídeo falhou: se a conta já está com todas as telas em uso, devolve o aviso (senão null)
export async function avisoLimite(l: Lista | null | undefined): Promise<string | null> {
  if (!l) return null;
  try {
    const c = await conta(l);
    if (c?.ok && c.max > 0 && c.ativas >= c.max) return `Limite de telas atingido: ${c.ativas} de ${c.max} em uso. Pare de assistir em outro aparelho e tente de novo.`;
  } catch { /* sem resposta: segue o fluxo normal */ }
  return null;
}

export async function categorias(l: Lista, tipo: Tipo): Promise<Categoria[]> {
  // categorias bloqueadas no painel somem (por id; na M3U o "id" é o nome do grupo)
  const bloq = await bloqueadasDa(l, tipo);
  const todas = await categoriasTodas(l, tipo);
  return bloq.size ? todas.filter((x) => !bloq.has(String(x.id)) && !bloq.has(x.nome)) : todas;
}
async function categoriasTodas(l: Lista, tipo: Tipo): Promise<Categoria[]> {
  const c = contaDa(l);
  if (!c) return tipo === 'live' ? (await m3u(l)).cats : [];
  return cache(`${l.id}_cat_${tipo}`, 6, async () => {
    const j = await json(api(c, ACAO_CAT[tipo]));
    return (Array.isArray(j) ? j : []).map((x: any) => ({ id: String(x.category_id), nome: String(x.category_name || '').trim() }));
  });
}

const paraItem = (tipo: Tipo) => (x: any): Item => ({
  id: String(tipo === 'series' ? x.series_id : x.stream_id),
  tipo,
  nome: String(x.name || '').trim(),
  img: String((tipo === 'series' ? x.cover : x.stream_icon) || ''),
  cat: String(x.category_id ?? ''),
  ext: x.container_extension ? String(x.container_extension) : undefined,
  nota: Number(x.rating) || undefined,
  adicionado: Number(tipo === 'series' ? x.last_modified : x.added) || undefined,
  num: Number(x.num) || undefined,
});
export const chaveItens = (l: Lista, tipo: Tipo) => `${l.id}_itens_${tipo}`;

/** catálogo inteiro da seção (pesado em listas grandes: milhares de títulos) */
export async function itens(l: Lista, tipo: Tipo): Promise<Item[]> {
  return semOcultos(l, tipo, await itensTodos(l, tipo));
}
// tira os canais ocultados no painel
async function semOcultos(l: Lista, tipo: Tipo, lista: Item[]) {
  if (tipo !== 'live') return lista;
  const oc = await ocultosDa(l);
  return oc.size ? lista.filter((x) => !oc.has(String(x.id))) : lista;
}
async function itensTodos(l: Lista, tipo: Tipo): Promise<Item[]> {
  const c = contaDa(l);
  if (!c) return tipo === 'live' ? (await m3u(l)).itens : [];
  return cache(chaveItens(l, tipo), 6, async () => {
    const j = await json(api(c, ACAO_ITENS[tipo]), 90000);
    return (Array.isArray(j) ? j : []).map(paraItem(tipo));
  });
}

/** só uma categoria (como o Smarters): resposta pequena; fica guardada por categoria (arquivo pequeno) */
export async function itensDaCategoria(l: Lista, tipo: Tipo, cat: string): Promise<Item[]> {
  const c = contaDa(l);
  if (!c) return (await itens(l, tipo)).filter((x) => x.cat === cat); // M3U: lista única
  return semOcultos(l, tipo, await cache(`${chaveItens(l, tipo)}_c${cat}`, 6, async () => {
    const j = await json(api(c, ACAO_ITENS[tipo]) + `&category_id=${encodeURIComponent(cat)}`, 45000);
    return (Array.isArray(j) ? j : []).map(paraItem(tipo)).map((x) => ({ ...x, cat: x.cat || cat }));
  }));
}

// Catálogo completo montado categoria por categoria, com pausa entre elas: nunca processa um bloco
// gigante de uma vez, então a tela continua respondendo ao toque enquanto carrega (como o Smarters).
const completos = new Map<string, { ids: string; itens: Item[] }>();
const montando = new Map<string, Promise<Item[]>>();
const folga = () => new Promise<void>((r) => setTimeout(r, 0));
export const completoNaMemoria = (l: Lista, tipo: Tipo) => completos.get(chaveItens(l, tipo))?.itens || null;
// teto de itens por tipo na memória: acima disso celulares mais simples fecham o app (o resto segue por categoria)
export const TETO_ITENS = 60000;
let montagens = 0;
export function catalogoCompleto(l: Lista, tipo: Tipo, cats: Categoria[], aoAvancar?: (feitas: number, total: number) => void, teto = TETO_ITENS): Promise<Item[]> {
  const k = chaveItens(l, tipo);
  const ids = cats.map((c) => c.id).join(','); // mudou o conjunto de categorias (ex.: mostrar adulto): monta de novo
  const pronto = completos.get(k);
  if (pronto && pronto.ids === ids) return Promise.resolve(pronto.itens);
  const mk = k + '|' + ids.length + '|' + cats.length + '|' + teto;
  if (montando.has(mk)) return montando.get(mk)!;
  let contou = false;
  const p = (async () => {
    try {
      if (!contaDa(l)) return itens(l, tipo);
      const todos: Item[] = [];
      let feitas = 0, cortou = false;
      const nomeTipo = tipo === 'vod' ? 'filmes' : tipo === 'series' ? 'séries' : 'canais';
      montagens += 1; contou = true;
      anotar({ lista: String(l.id), nome: l.name, etapa: `${nomeTipo}, começando`, itens: 0 }, true);
      // 3 pedidos por vez na rede; o processamento de cada um é pequeno e intercalado com pausas
      for (let i = 0; i < cats.length && !cortou; i += 3) {
        const lote = await Promise.all(cats.slice(i, i + 3).map((c) => itensDaCategoria(l, tipo, c.id).catch(() => [] as Item[])));
        for (const it of lote) {
          for (const x of it) { if (todos.length >= teto) { cortou = true; break; } todos.push(x); }
          feitas += 1; aoAvancar?.(feitas, cats.length); await folga();
        }
        anotar({ lista: String(l.id), nome: l.name, etapa: `${nomeTipo}, categoria ${feitas} de ${cats.length}`, itens: todos.length });
      }
      if (cortou) aoAvancar?.(cats.length, cats.length);
      if (teto === TETO_ITENS) completos.set(k, { ids, itens: todos }); // com teto menor (Início) não vira o "Todos"
      return todos;
    } finally {
      montando.delete(mk);
      if (contou) { montagens -= 1; if (montagens <= 0) { montagens = 0; limparRastro(); } }
    }
  })();
  montando.set(mk, p);
  return p;
}
export const esquecerCompletos = () => completos.clear();

export function urlDe(l: Lista, it: Item): string {
  const c = contaDa(l);
  if (!c) return it.id; // M3U: o id já é a URL
  const u = `${encodeURIComponent(c.user)}/${encodeURIComponent(c.pass)}`;
  if (it.tipo === 'live') return `${c.base}/live/${u}/${it.id}.m3u8`;
  return `${c.base}/movie/${u}/${it.id}.${it.ext || 'mp4'}`;
}

// Muitos servidores mandam "Sem sinopse", "N/A", "..." no lugar da sinopse: trata como vazio (aí o TMDB completa)
export function sinopseDe(v: unknown) {
  const t = String(v ?? '').trim();
  if (t.length < 12 || /^(sem\s+(sinopse|descri)|sinopse\s+(n[aã]o\s+)?dispon|n\/?a$|null$|undefined$|no\s+(plot|overview|description)|em\s+breve|[-.\s]+$)/i.test(t)) return '';
  return t;
}

// trailer que o servidor manda (às vezes só o código do YouTube, às vezes o link inteiro)
export function trailerDe(v: unknown) {
  const t = String(v ?? '').trim();
  if (!t) return '';
  if (/^https?:\/\//i.test(t)) return t;
  return /^[\w-]{8,15}$/.test(t) ? `https://www.youtube.com/watch?v=${t}` : '';
}

export type Episodio = { id: string; num: string; nome: string; sinopse: string; img: string; dur: number; url: string; adicionado?: number };
export type InfoSerie = { trailer: string; sinopse: string; ano: string; genero: string; capa: string; fundo: string; temporadas: { num: string; eps: Episodio[] }[] };

export async function serie(l: Lista, id: string): Promise<InfoSerie> {
  const c = contaDa(l);
  if (!c) throw new Error('Esta lista não tem séries.');
  const j = await json(api(c, 'get_series_info') + `&series_id=${id}`);
  const info = j?.info || {};
  const eps = j?.episodes || {};
  const u = `${encodeURIComponent(c.user)}/${encodeURIComponent(c.pass)}`;
  const temporadas = Object.keys(eps).sort((a, b) => Number(a) - Number(b)).map((num) => ({
    num,
    eps: (eps[num] as any[]).map((e): Episodio => ({
      id: String(e.id),
      num: String(e.episode_num),
      nome: String(e.title || '').replace(/^.*S\d+\s*E\d+\s*-\s*/i, '').trim() || `Episódio ${e.episode_num}`,
      sinopse: sinopseDe(e.info?.plot),
      img: String(e.info?.movie_image || ''),
      dur: Number(e.info?.duration_secs) || 0,
      url: `${c.base}/series/${u}/${e.id}.${e.container_extension || 'mp4'}`,
      adicionado: Number(e.added) || 0,
    })),
  })).filter((t) => t.eps.length);
  const fundo = Array.isArray(info.backdrop_path) ? String(info.backdrop_path[0] || '') : '';
  return { trailer: trailerDe(info.youtube_trailer), sinopse: sinopseDe(info.plot || info.description), ano: String(info.releaseDate || info.release_date || '').slice(0, 4), genero: String(info.genre || ''), capa: String(info.cover || ''), fundo, temporadas };
}

export type InfoFilme = { trailer: string; sinopse: string; ano: string; duracao: number; nota: number; genero: string; direcao: string; elenco: string; capa: string; fundo: string };
export async function filme(l: Lista, id: string): Promise<InfoFilme | null> {
  const c = contaDa(l);
  if (!c) return null;
  try {
    const j = await json(api(c, 'get_vod_info') + `&vod_id=${id}`, 20000);
    const i = j?.info || {};
    return {
      trailer: trailerDe(i.youtube_trailer || i.trailer), sinopse: sinopseDe(i.plot || i.description), ano: String(i.releasedate || '').slice(0, 4), duracao: Number(i.duration_secs) || hms(String(i.duration || '')),
      nota: Number(i.rating) || 0, genero: String(i.genre || ''), direcao: String(i.director || ''), elenco: String(i.cast || ''),
      capa: String(i.movie_image || ''), fundo: Array.isArray(i.backdrop_path) ? String(i.backdrop_path[0] || '') : '',
    };
  } catch { return null; }
}

export type Programa = { titulo: string; inicio: number; fim: number };
export async function agora(l: Lista, streamId: string): Promise<Programa[]> {
  const c = contaDa(l);
  if (!c) return [];
  try {
    const j = await json(api(c, 'get_short_epg') + `&stream_id=${streamId}&limit=3`, 10000);
    const b64 = (s: string) => { try { return decodeURIComponent(escape(atob(s))); } catch { return s; } };
    return (j?.epg_listings || []).map((e: any) => ({ titulo: b64(String(e.title || '')), inicio: Number(e.start_timestamp), fim: Number(e.stop_timestamp) }));
  } catch { return []; }
}

// ---------- M3U simples ----------
async function m3u(l: Lista): Promise<{ cats: Categoria[]; itens: Item[] }> {
  return cache(`${l.id}_m3u`, 6, async () => {
    const r = await fetch(l.url);
    const txt = await r.text();
    const cats = new Map<string, string>();
    const out: Item[] = [];
    let atual: { nome: string; img: string; grupo: string } | null = null;
    for (const linha of txt.split(/\r?\n/)) {
      if (linha.startsWith('#EXTINF')) {
        const img = /tvg-logo="([^"]*)"/.exec(linha)?.[1] || '';
        const grupo = /group-title="([^"]*)"/.exec(linha)?.[1] || 'Outros';
        atual = { nome: linha.split(',').slice(1).join(',').trim(), img, grupo };
      } else if (atual && linha && !linha.startsWith('#')) {
        if (!cats.has(atual.grupo)) cats.set(atual.grupo, String(cats.size + 1));
        out.push({ id: linha.trim(), tipo: 'live', nome: atual.nome, img: atual.img, cat: cats.get(atual.grupo) });
        atual = null;
      }
    }
    return { cats: [...cats].map(([nome, id]) => ({ id, nome })), itens: out };
  });
}

// Conteúdo adulto: nunca aparece sem querer
// mesmas palavras da TV (Utils.brs IsAdultName) + as que já existiam aqui; "18+" e "+18" com ou sem espaço
export const adulto = (nome: string) => /(\+\s?18(?!\d)|(^|\D)18\s?\+|adult|xxx|porn|hot\b|sexy|er[oó]tic|playboy|hentai|brasileirinhas)/i.test(nome);

// "01:58:00" -> segundos
function hms(t: string) {
  const p = t.split(':').map(Number);
  if (p.length !== 3 || p.some(isNaN)) return 0;
  return p[0] * 3600 + p[1] * 60 + p[2];
}
