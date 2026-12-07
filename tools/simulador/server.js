// Simulador local do NexoTV (Roku) — node server.js  ->  http://localhost:6502
// - Serve o emulador brs-engine + extensão SceneGraph com os headers COOP/COEP exigidos.
// - Empacota o app do repositório na hora (/app.zip), apontando a API para este servidor.
// - Modo "demo": servidor Xtream/M3U falso com canais, filmes, séries e vídeos de teste.
// - Modo "real": repassa a API para https://nexotv.farias.app.br (sua conta de verdade).
// - /proxy/<url>: proxy CORS para listas/imagens/vídeos de servidores externos.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { zipSync } = require('fflate');

const PORT = Number(process.env.PORT) || 6502;
const ORIGIN = `http://localhost:${PORT}`;
const REPO = path.resolve(__dirname, '..', '..');
const NM = path.join(__dirname, 'node_modules');
const PUBLIC = path.join(__dirname, 'public');
const REAL_API = 'https://nexotv.farias.app.br';

const STATIC = {
  '/lib/brs.api.js': path.join(NM, 'brs-engine/lib/brs.api.js'),
  '/lib/brs.worker.js': path.join(NM, 'brs-engine/lib/brs.worker.js'),
  '/lib/brs-sg.js': path.join(NM, 'brs-scenegraph/lib/brs-sg.js'),
  '/assets/common.zip': path.join(NM, 'brs-scenegraph/assets/common.zip'),
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.zip': 'application/zip', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };

// ---------------------------------------------------------------- helpers
function isolation(res) {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Expose-Headers', '*');
}
function send(res, status, body, type = 'text/plain; charset=utf-8', extra = {}) {
  isolation(res);
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(body);
}
const json = (res, data, status = 200) => send(res, status, JSON.stringify(data), 'application/json; charset=utf-8');

// ---------------------------------------------------------------- app.zip
function walk(dir, base, out) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = path.posix.join(base, name);
    if (fs.statSync(full).isDirectory()) walk(full, rel, out);
    else out[rel] = new Uint8Array(fs.readFileSync(full));
  }
}
function buildApp(mode) {
  const files = { manifest: new Uint8Array(fs.readFileSync(path.join(REPO, 'manifest'))) };
  for (const d of ['source', 'components', 'images', 'fonts', 'sounds']) walk(path.join(REPO, d), d, files);
  const utils = 'components/Utils.brs';
  let code = Buffer.from(files[utils]).toString('utf8');
  code = code.replace('return "https://nexotv.farias.app.br"', `return "${ORIGIN}/${mode}"`);
  code = code.replace(/function MediaProxy\(\) as String\s*\n\s*return ""/, `function MediaProxy() as String\n    return "${ORIGIN}/proxy/"`);
  // cada modo guarda os dados num lugar separado (senão o modo real reabre a última lista da demo)
  code = code.split('roRegistrySection", "nexotv"').join(`roRegistrySection", "nexotv_${mode}"`);
  files[utils] = new TextEncoder().encode(code);
  return Buffer.from(zipSync(files, { level: 1 }));
}

// ---------------------------------------------------------------- dados de demonstração
const pick = (arr, i) => arr[i % arr.length];
const COLORS = ['7C5CFF', 'FF4D6D', '12B5A6', 'FF8A3D', '4B6BFF', 'E2B714', '2BD47E', '00C2FF'];
const LIVE_CATS = ['Abertos', 'Esportes', 'Notícias', 'Filmes e Séries', 'Infantil', 'Documentários', 'Música', 'Variedades', 'Religiosos', 'Internacionais', 'Regionais', '24 Horas', 'Adultos +18'];
const VOD_CATS = ['Lançamentos', 'Ação', 'Aventura', 'Animação', 'Comédia', 'Drama', 'Ficção Científica', 'Suspense', 'Terror', 'Nacionais'];
const SERIES_CATS = ['Animes', 'Desenhos', 'Doramas', 'Drama', 'Comédia', 'Policial', 'Novelas BR', 'Documentários'];
const W1 = ['A Última', 'O Grande', 'Código', 'Operação', 'Horizonte', 'Cidade', 'Noite', 'Zona', 'Linha', 'Fogo', 'Sombras', 'O Retorno', 'Alvo', 'Missão', 'Terra', 'Projeto'];
const W2 = ['Fuga', 'Vermelho', 'Final', 'Oculta', 'Proibida', 'de Frente', 'Cruzado', 'do Passado', 'Duplo', 'Secreta', 'Perdida', 'Sem Volta', 'Infinita', 'Selvagem'];
const STREAMS = {
  live: ['https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8'],
  vod: ['https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8', 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'],
};
const logo = (text, i) => process.env.DEMO_LOCAL_IMG ? `${ORIGIN}/demo/img/logo.png` : `https://placehold.co/320x200/${pick(COLORS, i)}/FFFFFF/png?font=montserrat&text=${encodeURIComponent(text)}`;
// DEMO_LOCAL_POSTERS=/pasta (p0..p15.png e e0..e7.png): capas locais, para rodar sem internet
const hashN = (t, n) => { let h = 0; for (const ch of String(t)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % n; };
const poster = (seed) => process.env.DEMO_LOCAL_POSTERS ? `${ORIGIN}/demo/img/p${hashN(seed, 16)}.png` : `https://picsum.photos/seed/${seed}/400/600.jpg`;
const wide = (seed, w, h) => process.env.DEMO_LOCAL_POSTERS ? `${ORIGIN}/demo/img/e${hashN(seed, 8)}.png` : `https://picsum.photos/seed/${seed}/${w}/${h}.jpg`;
const title = (i) => `${pick(W1, i * 7 + 3)} ${pick(W2, i * 5 + 1)}`;

const VOD_EXT = process.env.DEMO_VIDEO ? 'mp4' : 'm3u8';
const DEMO = { live: [], vod: [], series: [] };
LIVE_CATS.forEach((c, ci) => { for (let k = 0; k < 18; k++) { const id = ci * 100 + k + 1; const short = `${c.split(' ')[0]} ${k + 1}`; DEMO.live.push({ num: DEMO.live.length + 1, name: k % 3 === 0 ? `${c} Rede Regional Amazônia Ocidental ${k + 1} FHD` : `${c} ${k + 1}${k % 4 === 0 ? ' HD' : ''}`, stream_id: id, stream_icon: logo(short, id), category_id: String(ci + 1) }); } });
VOD_CATS.forEach((c, ci) => { for (let k = 0; k < 24; k++) { const id = 5000 + ci * 100 + k; DEMO.vod.push({ name: k === 0 ? `Aaa Jogos Vorazes: Amanhecer na Colheita - CINEMA (${2010 + (id % 16)})` : `${title(id)} (${2010 + (id % 16)})`, stream_id: id, stream_icon: poster('vod' + id), category_id: String(ci + 1), container_extension: VOD_EXT, rating: (5 + (id % 50) / 10).toFixed(1), added: String(1767000000 - ((id * 7919) % 400) * 3600) }); } });
SERIES_CATS.forEach((c, ci) => { for (let k = 0; k < 18; k++) { const id = 9000 + ci * 100 + k; DEMO.series.push({ name: `${title(id)} (${2012 + (id % 14)})`, series_id: id, cover: k % 7 === 3 ? '' : poster('serie' + id), category_id: String(ci + 1), last_modified: String(1767000000 - ((id * 104729) % 500) * 3600), rating: (6 + (id % 40) / 10).toFixed(1) }); } });

function demoApi(q, res) {
  // "demo2": outra lista do mesmo servidor com só parte dos títulos (testa histórico entre listas)
  const outra = q.get('username') === 'demo2';
  if ((q.get('username') !== 'demo' && !outra) || q.get('password') !== 'demo') return json(res, { user_info: { auth: 0 } });
  const a = q.get('action') || '';
  const cat = q.get('category_id');
  const byCat = (list) => (cat ? list.filter((x) => x.category_id === cat) : list).filter((x, i) => !outra || (Number(x.stream_id || x.series_id) % 3 !== 0));
  const cats = (names) => names.map((n, i) => ({ category_id: String(i + 1), category_name: n, parent_id: 0 }));
  switch (a) {
    case '': return json(res, { user_info: { username: 'demo', auth: 1, status: 'Active', exp_date: String(Math.floor(Date.now() / 1000) + 86400 * (Number(process.env.DEMO_EXP_DAYS) || 180) + 3600), max_connections: '2', active_cons: process.env.DEMO_FULL ? '2' : '0' }, server_info: { url: 'localhost' } });
    case 'get_live_categories': return json(res, cats(LIVE_CATS));
    case 'get_vod_categories': return json(res, cats(VOD_CATS));
    case 'get_series_categories': return json(res, cats(SERIES_CATS));
    case 'get_live_streams': return json(res, byCat(DEMO.live));
    case 'get_vod_streams': return json(res, byCat(DEMO.vod));
    case 'get_series': return json(res, byCat(DEMO.series));
    case 'get_simple_data_table':
    case 'get_short_epg': {
      const id = Number(q.get('stream_id')) || 1;
      const PROGS = ['Jornal da Manhã', 'Bom Dia Cidade', 'Esporte Total', 'Sessão da Tarde', 'Novela das Seis', 'Jornal Local', 'Novela das Sete', 'Jornal Nacional', 'Novela das Nove', 'Futebol Ao Vivo', 'Programa de Auditório', 'Filme da Noite', 'Corujão', 'Documentário'];
      const b64 = (t) => Buffer.from(t, 'utf8').toString('base64');
      const now = Math.floor(Date.now() / 1000);
      const start0 = now - (now % 3600) - 6 * 3600;
      const list = [];
      for (let k = 0; k < 20; k++) {
        const st = start0 + k * 3600 + (k % 3 === 1 ? 1800 : 0) * 0;
        const t = PROGS[(id + k) % PROGS.length];
        list.push({ id: String(k), title: b64(t), description: b64(`${t}: programa de exemplo do modo demo, com sinopse curta para testar o guia.`), start_timestamp: String(st), stop_timestamp: String(st + 3600), now_playing: st <= now && now < st + 3600 ? 1 : 0, has_archive: 0 });
      }
      return json(res, { epg_listings: list });
    }
    case 'get_vod_info': {
      const v = DEMO.vod.find((x) => String(x.stream_id) === q.get('vod_id')) || DEMO.vod[0];
      return json(res, { info: { plot: 'Um ex-piloto é forçado a atravessar o país em uma única noite para salvar a filha, enquanto é perseguido por uma organização que sabe cada um dos seus passos.', releasedate: '2025-03-14', duration: '01:58:00', rating: v.rating, genre: 'Ação, Suspense', cast: 'R. Costa, L. Prado, J. Mendes', director: 'M. Andrade', movie_image: v.stream_icon, backdrop_path: [wide('bd' + v.stream_id, 1920, 1080)] } });
    }
    case 'get_series_info': {
      const s = DEMO.series.find((x) => String(x.series_id) === q.get('series_id')) || DEMO.series[0];
      const episodes = {};
      for (let se = 1; se <= 3; se++) episodes[se] = Array.from({ length: 8 }, (_, e) => ({ id: String(s.series_id * 100 + se * 10 + e), episode_num: e + 1, title: `${pick(W1, e + se)} ${pick(W2, e * 3 + se)}`, container_extension: VOD_EXT, info: { movie_image: wide(`ep${s.series_id}${se}${e}`, 640, 360), duration_secs: 2400 + ((e * 137) % 900), plot: `${pick(W1, e + se)} leva a equipe a um caso que mexe com o passado de todos. Enquanto isso, uma descoberta muda os planos para o resto da temporada.` } }));
      return json(res, { info: { name: s.name, plot: 'Uma detetive volta à cidade natal para investigar o desaparecimento do irmão e descobre uma rede de segredos que liga as famílias mais poderosas da região.', cover: s.cover, genre: 'Drama, Suspense', releaseDate: '2024-01-10' }, episodes });
    }
    default: return json(res, []);
  }
}

function demoM3U() {
  let out = '#EXTM3U\n';
  DEMO.live.forEach((c) => { out += `#EXTINF:-1 tvg-logo="${c.stream_icon}" group-title="${LIVE_CATS[Number(c.category_id) - 1]}",${c.name}\n${ORIGIN}/demo/xt/live/demo/demo/${c.stream_id}.m3u8\n`; });
  return out;
}

// ---------------------------------------------------------------- proxy CORS
async function proxy(req, res, target) {
  if (req.method === 'OPTIONS') return send(res, 204, '');
  const ac = new AbortController();
  res.on('close', () => ac.abort()); // navegador cancelou (seek/troca de vídeo): para o download
  try {
    const headers = { 'User-Agent': 'NexoTV/1.0 (Roku)' };
    if (req.headers.range) headers.Range = req.headers.range;
    const r = await fetch(target, { headers, redirect: 'follow', signal: ac.signal });
    const type = r.headers.get('content-type') || 'application/octet-stream';
    const finalUrl = r.url || target;
    const isPlaylist = /mpegurl/i.test(type) || /\.m3u8(\?|$)/i.test(new URL(finalUrl).pathname);
    if (isPlaylist && r.ok) {
      const text = await r.text();
      const abs = (u) => `${ORIGIN}/proxy/${new URL(u, finalUrl).href}`;
      const body = text.split('\n').map((line) => {
        const l = line.trim();
        if (!l) return line;
        if (l.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_, u) => `URI="${abs(u)}"`);
        return abs(l);
      }).join('\n');
      return send(res, r.status, body, 'application/vnd.apple.mpegurl');
    }
    const extra = {};
    for (const h of ['content-range', 'accept-ranges', 'content-length']) if (r.headers.get(h)) extra[h] = r.headers.get(h);
    if (!extra['accept-ranges'] && r.status === 200) extra['accept-ranges'] = 'bytes';
    isolation(res);
    res.writeHead(r.status, { 'Content-Type': type, ...extra });
    if (!r.body) return res.end();
    const { Readable } = require('stream');
    const stream = Readable.fromWeb(r.body);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  } catch (e) {
    if (res.headersSent || res.writableEnded) { res.destroy(); return; }
    if (e.name === 'AbortError') { res.destroy(); return; }
    send(res, 502, `Proxy: ${e.message}`);
  }
}

// ---------------------------------------------------------------- servidor
async function forwardReal(req, res, apiPath) {
  try {
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await new Promise((ok) => { const b = []; req.on('data', (c) => b.push(c)); req.on('end', () => ok(Buffer.concat(b))); });
    const r = await fetch(REAL_API + apiPath, { method: req.method, headers: { 'Content-Type': req.headers['content-type'] || 'application/json' }, body });
    send(res, r.status, Buffer.from(await r.arrayBuffer()), r.headers.get('content-type') || 'application/json');
  } catch (e) {
    json(res, { error: `Sem acesso a ${REAL_API}: ${e.message}` }, 502);
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN);
  const p = url.pathname;
  if (req.method === 'OPTIONS') return send(res, 204, '');

  if (p.startsWith('/proxy/')) return proxy(req, res, req.url.slice('/proxy/'.length));
  if (p === '/app.zip') {
    try { return send(res, 200, buildApp(url.searchParams.get('mode') === 'real' ? 'real' : 'demo'), 'application/zip'); }
    catch (e) { return send(res, 500, `Erro ao empacotar o app: ${e.message}`); }
  }
  if (p.startsWith('/real/api/')) return forwardReal(req, res, p.slice('/real'.length) + url.search);

  // ---- demo
  const li = p.match(/^\/demo\/img\/([pe]\d+)\.png$/);
  if (li && process.env.DEMO_LOCAL_POSTERS) return send(res, 200, fs.readFileSync(path.join(process.env.DEMO_LOCAL_POSTERS, `${li[1]}.png`)), 'image/png');
  if (p === '/demo/api/meta') return json(res, { found: false, titles: [] });
  if (p === '/demo/img/logo.png') return send(res, 200, fs.readFileSync(path.join(__dirname, '../../images/logo.png')), 'image/png');
  if (p === '/demo/api/device') {
    if (process.env.DEMO_ONE) return json(res, { mac: '', playlists: [{ id: 3, name: 'Uma lista get.php', type: 'm3u', url: `${ORIGIN}/demo/xt/get.php?username=demo&password=demo&type=m3u_plus`, dns: '', user: '', pass: '', updatedAt: 0 }] });
    // DEMO_BLOCK=1: simula bloqueios do painel (adulto no aparelho + categoria "Esportes" na lista 1)
    const blk = !!process.env.DEMO_BLOCK;
    return json(res, { mac: '00:00:00:00:00:00', bloqueioAdulto: blk, playlists: [
      { id: 1, name: 'Demo Xtream (canais, filmes e séries)', type: 'xtream', url: '', dns: `${ORIGIN}/demo/xt`, user: 'demo', pass: 'demo', updatedAt: 0, bloqueios: blk ? ['2'] : [], ocultos: (process.env.DEMO_HIDE || '').split(',').filter(Boolean) },
      { id: 4, name: 'Demo Xtream 2 (parte dos títulos)', type: 'xtream', url: '', dns: `${ORIGIN}/demo/xt`, user: 'demo2', pass: 'demo', updatedAt: 0 },
      { id: 2, name: 'Demo lista M3U', type: 'm3u', url: `${ORIGIN}/demo/lista.m3u`, dns: '', user: '', pass: '', updatedAt: 0 },
      { id: 3, name: 'Demo M3U via get.php (vira Xtream)', type: 'm3u', url: `${ORIGIN}/demo/xt/get.php?username=demo&password=demo&type=m3u_plus`, dns: '', user: '', pass: '', updatedAt: 0 },
    ] });
  }
  if (p === '/demo/lista.m3u' || p === '/demo/xt/get.php') return send(res, 200, demoM3U(), 'audio/x-mpegurl');
  if (p === '/demo/xt/player_api.php') return demoApi(url.searchParams, res);
  const media = p.match(/^\/demo\/xt\/(live|movie|series)\/demo2?\/demo\/(\d+)\.\w+$/);
  // DEMO_FULL=1: simula a conta com todas as telas em uso (stream recusado)
  if (media && process.env.DEMO_FULL) { res.writeHead(403); return res.end(); }
  if (media && process.env.DEMO_VIDEO && fs.existsSync(process.env.DEMO_VIDEO)) {
    // vídeo local (testes offline): DEMO_VIDEO=/caminho/video.mp4
    const file = process.env.DEMO_VIDEO;
    const size = fs.statSync(file).size;
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    isolation(res);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : size - 1;
      res.writeHead(206, { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': size });
    return fs.createReadStream(file).pipe(res);
  }
  if (media) {
    const list = media[1] === 'live' ? STREAMS.live : STREAMS.vod;
    isolation(res);
    res.writeHead(302, { Location: `${ORIGIN}/proxy/${pick(list, Number(media[2]))}` });
    return res.end();
  }

  // ---- arquivos estáticos
  const file = STATIC[p] || path.join(PUBLIC, p === '/' ? 'index.html' : p);
  if (!file.startsWith(PUBLIC) && !Object.values(STATIC).includes(file)) return send(res, 403, 'Proibido');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Não encontrado');
    send(res, 200, data, TYPES[path.extname(file)] || 'application/octet-stream');
  });
});

process.on('uncaughtException', (e) => console.error('  [aviso]', e.message));
process.on('unhandledRejection', (e) => console.error('  [aviso]', e && e.message));

server.listen(PORT, () => {
  console.log(`\n  NexoTV — simulador de TV rodando em ${ORIGIN}\n`);
  console.log('  Abra esse endereço no Chrome/Edge. Ctrl+C para parar.\n');
});
