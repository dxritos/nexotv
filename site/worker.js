// Entrada para Cloudflare Workers (static assets + API). Reaproveita os handlers de functions/.
import * as device from './functions/api/device.js';
import * as auth from './functions/api/auth.js';
import * as playlists from './functions/api/playlists.js';
import * as backup from './functions/api/backup.js';
import * as admin from './functions/api/admin.js';
import * as meta from './functions/api/meta.js';
import * as diag from './functions/api/diag.js';
import * as status from './functions/api/status.js';
import * as migrar from './functions/api/migrar.js';
import * as chanjob from './functions/api/chanjob.js';
import * as legenda from './functions/api/legenda.js';
import * as abertura from './functions/api/abertura.js';
import * as vinculo from './functions/api/vinculo.js';
import * as tela from './functions/api/tela.js';
import * as log from './functions/api/log.js';
import * as trechos from './functions/api/trechos.js';

const routes = { '/api/device': device, '/api/auth': auth, '/api/playlists': playlists, '/api/backup': backup, '/api/admin': admin, '/api/meta': meta, '/api/diag': diag, '/api/status': status, '/api/migrar': migrar, '/api/chanjob': chanjob, '/api/legenda': legenda, '/api/abertura': abertura, '/api/vinculo': vinculo, '/api/tela': tela, '/api/log': log, '/api/trechos': trechos };

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // http:// → https:// (o login usa cookie "Secure", que o navegador recusa sem https)
    const proto = request.headers.get('x-forwarded-proto') || url.protocol.replace(':', '');
    if (proto === 'http' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
      url.protocol = 'https:';
      return Response.redirect(url.toString(), request.method === 'GET' || request.method === 'HEAD' ? 301 : 308);
    }
    const res = await responder(request, env, ctx, url);
    // navegador passa a abrir sempre em https, mesmo digitando sem
    if (url.protocol === 'https:') {
      const r = new Response(res.body, res);
      r.headers.set('strict-transport-security', 'max-age=31536000');
      return r;
    }
    return res;
  },
};

async function responder(request, env, ctx, url) {
  {
    const mod = routes[url.pathname.replace(/\/+$/, '')];
    if (!mod) {
      if (url.pathname.startsWith('/api/')) return Response.json({ error: 'Não encontrado.' }, { status: 404 });
      const res = await env.ASSETS.fetch(request);
      // telas do app de PC: a Cloudflare não pode mexer nos arquivos (o Web Analytics injetava um script no HTML
      // e o app recusava a atualização por não bater o hash)
      if (url.pathname.startsWith('/pc/')) {
        const r = new Response(res.body, res);
        r.headers.set('cache-control', url.pathname.endsWith('manifest.json') ? 'no-cache, no-transform' : 'public, max-age=300, no-transform');
        return r;
      }
      return res;
    }
    const m = request.method.charAt(0) + request.method.slice(1).toLowerCase();
    const handler = mod[`onRequest${m}`] || mod.onRequest;
    if (!handler) return Response.json({ error: 'Método não permitido.' }, { status: 405 });
    try {
      return await handler({ request, env, ctx });
    } catch (e) {
      console.error(e);
      return Response.json({ error: 'Erro interno. Tente novamente.' }, { status: 500 });
    }
  }
}
