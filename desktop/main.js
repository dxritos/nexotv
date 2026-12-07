// NexoTV para Windows: janela Electron com as mesmas telas do app do celular (export web do Expo).
// Vídeo: o próprio Chromium toca HLS/mp4/mkv; o que ele não toca (.ts, som AC3, HEVC) vai para o mpv embutido.
const { app, BrowserWindow, protocol, net, ipcMain, shell, Menu, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const netNode = require('net');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { Readable } = require('stream');
const atualizar = require('./atualizar');
const downloads = require('./baixar');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('enable-blink-features', 'AudioVideoTracks'); // para saber se o vídeo tem som que o Chromium não decodifica
// modo de vídeo (Ajustes → Modo de vídeo): placas antigas (Intel HD 4000 etc.) travam o vídeo em alguns modos.
// Lido do arquivo de config antes de a janela abrir; trocar reinicia o app.
const MODOS = {
  auto: [['ignore-gpu-blocklist'], ['enable-features', 'PlatformHEVCDecoderSupport']],
  processador: [['disable-accelerated-video-decode']],                                      // decodifica no processador
  d3d9: [['use-angle', 'd3d9'], ['disable-direct-composition'], ['disable-accelerated-video-decode']], // desenho antigo (placas de 2012–2015)
  opengl: [['use-angle', 'gl'], ['disable-direct-composition']],
  semplaca: [['disable-gpu'], ['disable-gpu-compositing']],                                  // tudo no processador
};
const modoVideo = (() => { try { const m = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'janela.json'), 'utf8')).modoVideo; return MODOS[m] ? m : 'auto'; } catch { return 'auto'; } })();
for (const [k, v] of MODOS[modoVideo]) app.commandLine.appendSwitch(k, v);
// alguns servidores IPTV recusam navegadores "estranhos": tira Electron/NexoTV do user-agent
app.userAgentFallback = app.userAgentFallback.replace(/\s(Electron|nexotv-pc|NexoTV)\/\S+/gi, '');
app.setAppUserModelId('br.app.farias.nexotv');

const CONFIG = () => path.join(app.getPath('userData'), 'janela.json');
let win = null;
const avisar = () => { if (win && !win.isDestroyed()) win.webContents.send('atualizacao-pronta'); };

function lerConfig() { try { return JSON.parse(fs.readFileSync(CONFIG(), 'utf8')); } catch { return {}; } }
function gravarConfig(c) { try { fs.writeFileSync(CONFIG(), JSON.stringify(c)); } catch { /* sem disco: ignora */ } }

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

function criarJanela() {
  const c = lerConfig();
  const area = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(c.w || 1280, area.width), height: Math.min(c.h || 780, area.height), x: c.x, y: c.y,
    minWidth: 900, minHeight: 560, backgroundColor: '#08090D', title: 'NexoTV', show: false, autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      // listas IPTV são http e não mandam CORS: sem isto nada carrega (o app só abre as próprias telas)
      webSecurity: false, allowRunningInsecureContent: true,
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false,
      zoomFactor: c.zoom || 1.15, // letras um pouco maiores que no celular: tela vista mais de longe
    },
  });
  if (c.max) win.maximize();
  win.once('ready-to-show', () => win.show());
  const salvar = () => {
    if (!win || win.isDestroyed() || win.isFullScreen()) return;
    const b = win.getNormalBounds();
    gravarConfig({ ...lerConfig(), w: b.width, h: b.height, x: b.x, y: b.y, max: win.isMaximized() });
  };
  win.on('close', salvar);

  // atalhos da janela: F11 tela cheia, Ctrl +/-/0 tamanho das letras
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return;
    if (i.key === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); return; }
    if (i.control && ['=', '+', '-', '0'].includes(i.key)) {
      e.preventDefault();
      const z = win.webContents.getZoomFactor();
      const n = i.key === '0' ? 1.15 : Math.max(0.8, Math.min(1.8, z + (i.key === '-' ? -0.1 : 0.1)));
      win.webContents.setZoomFactor(n); gravarConfig({ ...lerConfig(), zoom: n });
    }
    if (i.control && i.shift && i.key.toLowerCase() === 'i') win.webContents.toggleDevTools();
  });
  win.on('enter-full-screen', () => win.webContents.send('tela-cheia', true));
  win.on('leave-full-screen', () => win.webContents.send('tela-cheia', false));

  // só as telas do próprio app abrem na janela; links (trailer, site) vão para o navegador
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });

  win.loadURL('app://nexo/');
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  // telas do app: arquivo existe → serve; senão → index.html (rotas do expo-router)
  protocol.handle('app', (req) => {
    const WEB = atualizar.pasta(); // telas embutidas ou a última atualização baixada do site
    const p = decodeURIComponent(new URL(req.url).pathname);
    // vídeos baixados (Vídeos\NexoTV): o player toca daqui, sem internet
    if (p.startsWith('/_baixados/')) {
      const f = downloads.dentro(path.join(downloads.pasta(), path.basename(p)));
      if (!f || !fs.existsSync(f)) return new Response('', { status: 404 });
      return servirVideo(f, req.headers.get('range'));
    }
    let f = path.normalize(path.join(WEB, p));
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(WEB, 'index.html');
    return net.fetch(pathToFileURL(f).toString());
  });
  criarJanela();
  downloads.ligarDownloads(() => win);
  // procura telas novas no site 10 s depois de abrir e a cada 4 h
  setTimeout(() => atualizar.verificar(avisar), 10000);
  setInterval(() => atualizar.verificar(avisar), 4 * 3600e3);
});
app.on('window-all-closed', () => app.quit());

// arquivo de vídeo com suporte a pedaços (Range): sem isso o player não consegue avançar/voltar
function servirVideo(f, range) {
  const tam = fs.statSync(f).size;
  const tipo = { mp4: 'video/mp4', m4v: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', ts: 'video/mp2t', mov: 'video/quicktime', avi: 'video/x-msvideo' }[path.extname(f).slice(1).toLowerCase()] || 'application/octet-stream';
  const m = /bytes=(\d*)-(\d*)/.exec(range || '');
  if (!m) return new Response(Readable.toWeb(fs.createReadStream(f)), { status: 200, headers: { 'content-type': tipo, 'content-length': String(tam), 'accept-ranges': 'bytes' } });
  let ini = m[1] ? Number(m[1]) : Math.max(0, tam - Number(m[2] || 0));
  let fim = m[1] && m[2] ? Math.min(Number(m[2]), tam - 1) : tam - 1;
  if (ini >= tam || ini > fim) return new Response('', { status: 416, headers: { 'content-range': `bytes */${tam}` } });
  return new Response(Readable.toWeb(fs.createReadStream(f, { start: ini, end: fim })), {
    status: 206, headers: { 'content-type': tipo, 'content-length': String(fim - ini + 1), 'content-range': `bytes ${ini}-${fim}/${tam}`, 'accept-ranges': 'bytes' },
  });
}

// ---------- ponte com as telas ----------
ipcMain.handle('tela-cheia', (_e, ligar) => { if (win) win.setFullScreen(ligar == null ? !win.isFullScreen() : !!ligar); return win ? win.isFullScreen() : false; });
ipcMain.handle('versao', () => app.getVersion());
ipcMain.handle('modo-video', () => modoVideo);
ipcMain.handle('definir-modo-video', (_e, m) => {
  if (!MODOS[m] || m === modoVideo) return false;
  gravarConfig({ ...lerConfig(), modoVideo: m });
  app.relaunch(); app.exit(0); // as opções da placa de vídeo só valem ao abrir
  return true;
});
ipcMain.handle('atualizacao-pendente', () => atualizar.pendente());
ipcMain.handle('procurar-atualizacao', async () => { await atualizar.verificar(avisar); return atualizar.pendente() ? 'pronta' : 'nada'; });
ipcMain.handle('aplicar-atualizacao', () => { if (atualizar.aplicar() && win) win.loadURL('app://nexo/'); });
// diagnóstico do player (tecla I): o que a placa de vídeo está fazendo
ipcMain.handle('gpu', async () => {
  const st = app.getGPUFeatureStatus();
  let placa = '';
  try { const i = await app.getGPUInfo('basic'); const g = (i.gpuDevice || []).find((x) => x.active) || (i.gpuDevice || [])[0]; placa = g ? `${g.vendorId}:${g.deviceId} driver ${g.driverVersion || '?'}` : ''; } catch { /* sem info */ }
  return { decodificacao: st.video_decode, composicao: st.gpu_compositing, webgl: st.webgl, placa };
});

// ---------- mpv (player completo) ----------
function caminhoMpv() {
  const exe = process.platform === 'win32' ? 'mpv.exe' : 'mpv';
  const cands = [path.join(process.resourcesPath || '', 'mpv', exe), path.join(__dirname, 'mpv', exe)];
  if (process.platform !== 'win32') cands.push('/usr/bin/mpv', '/usr/local/bin/mpv'); // só para testar fora do Windows
  return cands.find((c) => fs.existsSync(c)) || null;
}
ipcMain.handle('mpv-disponivel', () => !!caminhoMpv());

let mpvAtual = null;
ipcMain.handle('mpv', (_e, o) => new Promise((resolve) => {
  const exe = caminhoMpv();
  if (!exe) return resolve({ ok: false, erro: 'O player completo não veio nesta instalação.' });
  if (!o || typeof o.url !== 'string' || !/^(https?|file):/i.test(o.url)) return resolve({ ok: false, erro: 'Endereço inválido.' });
  if (mpvAtual) { try { mpvAtual.kill(); } catch { /* já fechou */ } }
  const nome = `nexotv-mpv-${process.pid}-${Date.now()}`;
  const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\${nome}` : path.join(require('os').tmpdir(), `${nome}.sock`);
  const titulo = String(o.titulo || 'NexoTV').replace(/[\r\n]/g, ' ').slice(0, 200);
  const args = [
    '--fs', '--force-window=immediate', '--keep-open=no', '--osc=yes', '--hwdec=auto-safe',
    `--title=${titulo}`, `--force-media-title=${titulo}`, `--input-ipc-server=${pipe}`,
    '--slang=pt-BR,pt,por', '--alang=pt-BR,pt,por', '--sub-auto=fuzzy',
    '--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  ];
  if (o.inicio > 0) args.push(`--start=${Math.floor(o.inicio)}`);
  if (typeof o.legenda === 'string' && /^(https?|file):/i.test(o.legenda)) args.push(`--sub-file=${o.legenda}`);
  args.push('--', o.url);
  const filho = spawn(exe, args, { windowsHide: false, stdio: 'ignore' });
  mpvAtual = filho;
  let pos = 0, dur = 0, sock = null, buf = '';
  // pergunta a posição a cada 2 s pelo pipe do mpv (para salvar "onde parou")
  const tick = setInterval(() => {
    if (!sock) {
      sock = netNode.connect(pipe);
      sock.on('data', (d) => {
        buf += d.toString();
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const linha = buf.slice(0, i); buf = buf.slice(i + 1);
          try { const m = JSON.parse(linha); if (m.request_id === 1 && typeof m.data === 'number') pos = m.data; if (m.request_id === 2 && typeof m.data === 'number') dur = m.data; } catch { /* linha parcial */ }
        }
      });
      sock.on('error', () => { sock = null; });
      sock.on('close', () => { sock = null; });
      return;
    }
    sock.write('{"command":["get_property","time-pos"],"request_id":1}\n{"command":["get_property","duration"],"request_id":2}\n');
  }, 2000);
  filho.on('error', (err) => { clearInterval(tick); mpvAtual = null; resolve({ ok: false, erro: err.message }); });
  filho.on('exit', () => {
    clearInterval(tick); if (sock) sock.destroy(); mpvAtual = null;
    if (win) { win.show(); win.focus(); }
    resolve({ ok: true, pos, dur });
  });
}));
