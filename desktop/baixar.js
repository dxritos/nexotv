// Downloads do app de PC (filmes/episódios para ver sem internet). Arquivos em Vídeos\NexoTV.
// Um por vez (quem decide a fila são as telas, em mobile/lib/downloads.ts); retoma de onde parou (Range).
const { app, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const pasta = () => { const p = path.join(app.getPath('videos'), 'NexoTV'); fs.mkdirSync(p, { recursive: true }); return p; };
/** só mexe em arquivos dentro da pasta de downloads */
function dentro(f) { const p = path.resolve(String(f || '')); return p.startsWith(pasta() + path.sep) ? p : null; }

const ativos = new Map(); // id -> { req, parar }

function baixar(enviar, id, url, destino, redirecionamentos = 0) {
  const parte = `${destino}.parte`;
  const ja = fs.existsSync(parte) ? fs.statSync(parte).size : 0;
  const lib = url.startsWith('https:') ? https : http;
  const req = lib.get(url, { headers: { 'user-agent': UA, ...(ja > 0 ? { range: `bytes=${ja}-` } : {}) }, timeout: 30000 }, (res) => {
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirecionamentos < 5) {
      res.resume();
      return baixar(enviar, id, new URL(res.headers.location, url).toString(), destino, redirecionamentos + 1);
    }
    if (res.statusCode !== 200 && res.statusCode !== 206) { res.resume(); ativos.delete(id); return enviar({ id, tipo: 'error', erro: `HTTP ${res.statusCode}` }); }
    const continua = res.statusCode === 206 && ja > 0;
    const inicio = continua ? ja : 0;
    const total = inicio + (Number(res.headers['content-length']) || 0);
    enviar({ id, tipo: 'begin', total });
    const out = fs.createWriteStream(parte, { flags: continua ? 'a' : 'w' });
    let bytes = inicio, ultimo = 0;
    res.on('data', (c) => {
      bytes += c.length;
      const t = Date.now();
      if (t - ultimo > 1000) { ultimo = t; enviar({ id, tipo: 'progress', bytes, total }); }
    });
    res.pipe(out);
    out.on('finish', () => {
      const a = ativos.get(id);
      if (!a || a.req !== req) return; // pausado/cancelado no meio
      ativos.delete(id);
      if (total > inicio && bytes < total) return enviar({ id, tipo: 'error', erro: 'Conexão caiu no meio do download.' });
      try { fs.renameSync(parte, destino); } catch (e) { return enviar({ id, tipo: 'error', erro: e.message }); }
      enviar({ id, tipo: 'done', bytes });
    });
    res.on('error', (e) => { ativos.delete(id); enviar({ id, tipo: 'error', erro: e.message }); });
  });
  req.on('timeout', () => req.destroy(new Error('O servidor parou de responder.')));
  req.on('error', (e) => { const a = ativos.get(id); if (a && a.req === req) { ativos.delete(id); enviar({ id, tipo: 'error', erro: e.message }); } });
  ativos.set(id, { req });
}

function parar(id) { const a = ativos.get(id); ativos.delete(id); if (a) try { a.req.destroy(); } catch { /* já parou */ } }

function ligarDownloads(pegarJanela) {
  const enviar = (ev) => { const w = pegarJanela(); if (w && !w.isDestroyed()) w.webContents.send('dl-evento', ev); };
  ipcMain.handle('dl-pasta', () => pasta());
  ipcMain.handle('dl-iniciar', (_e, o) => {
    const destino = dentro(o && o.destino);
    if (!destino || typeof o.url !== 'string' || !/^https?:/i.test(o.url)) return false;
    parar(o.id);
    baixar(enviar, String(o.id), o.url, destino);
    return true;
  });
  ipcMain.handle('dl-pausar', (_e, id) => { parar(id); return true; });           // o .parte fica: continua depois
  ipcMain.handle('dl-cancelar', (_e, id, destino) => {
    parar(id);
    const f = dentro(destino);
    if (f) for (const x of [f, `${f}.parte`]) fs.rm(x, { force: true }, () => {});
    return true;
  });
  ipcMain.handle('dl-existe', (_e, destino) => { const f = dentro(destino); return !!f && fs.existsSync(f); });
  ipcMain.handle('dl-espaco', () => {
    try { const s = fs.statfsSync(pasta()); return { livre: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { return { livre: 0, total: 0 }; }
  });
}

module.exports = { ligarDownloads, pasta, dentro };
