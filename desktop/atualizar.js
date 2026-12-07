// Atualização automática das telas: o site publica o export web a cada push (pc/app/manifest.json com o hash de
// cada arquivo); aqui baixamos só o que mudou para uma pasta nova (telas-<versão>) e, ao reiniciar, a janela passa a usá-la.
// Sem instalador e sem o aviso do Windows. Mudanças no próprio Electron (raras) ainda pedem instalador novo.
const { app, net } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REMOTO = process.env.NEXO_TELAS_URL || 'https://nexotv.farias.app.br/pc/app/'; // variável só para teste local
const EMBUTIDA = path.join(__dirname, 'web');
const base = () => app.getPath('userData');
const ponteiro = () => path.join(base(), 'telas.json');

function manifesto(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch { return null; } }
function versaoMenor(a, b) { // a < b (1.2.0 x 1.10.0)
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); }
  return false;
}
function serve(m) { return m && m.arquivos && !versaoMenor(app.getVersion(), m.shell || '0'); }

// pasta escolhida ao abrir; fica a mesma até reiniciar (não mistura arquivos de duas versões)
let ativa = null, nova = null;
function escolher() {
  const emb = manifesto(EMBUTIDA);
  try {
    const { pasta } = JSON.parse(fs.readFileSync(ponteiro(), 'utf8'));
    const dir = path.join(base(), path.basename(pasta));
    const m = manifesto(dir);
    if (serve(m) && fs.existsSync(path.join(dir, 'index.html')) && (!emb || m.gerado > emb.gerado)) return dir;
  } catch { /* sem atualização baixada */ }
  return EMBUTIDA;
}
function pasta() { if (!ativa) { ativa = escolher(); limparVelhas(); } return ativa; }
function limparVelhas() {
  try {
    for (const n of fs.readdirSync(base())) {
      const f = path.join(base(), n);
      if (/^telas-/.test(n) && f !== ativa && f !== nova) fs.rmSync(f, { recursive: true, force: true });
    }
  } catch { /* ok */ }
}

async function buscar(url) {
  const r = await net.fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${r.status} em ${url}`);
  return Buffer.from(await r.arrayBuffer());
}

let rodando = false;
async function verificar(aoPronto) {
  if (rodando || nova) return;
  rodando = true;
  try {
    const atual = manifesto(pasta()) || {};
    const m = JSON.parse((await buscar(`${REMOTO}manifest.json?t=${Date.now()}`)).toString('utf8'));
    if (!serve(m) || m.versao === atual.versao || (atual.gerado && m.gerado <= atual.gerado)) return;
    const destino = path.join(base(), `telas-${String(m.versao).replace(/[^\w.-]/g, '')}`);
    const tmp = `${destino}.baixando`;
    fs.rmSync(tmp, { recursive: true, force: true });
    for (const [rel, hash] of Object.entries(m.arquivos)) {
      if (rel.startsWith('/') || rel.split('/').includes('..')) throw new Error(`caminho inválido: ${rel}`);
      const ali = path.join(pasta(), rel);
      // arquivo igual ao que já temos: copia daqui; senão baixa do site
      let buf = atual.arquivos && atual.arquivos[rel] === hash && fs.existsSync(ali)
        ? fs.readFileSync(ali)
        : await buscar(REMOTO + rel.split('/').map(encodeURIComponent).join('/'));
      let ok = crypto.createHash('sha256').update(buf).digest('hex') === hash;
      // HTML com o script do Cloudflare Web Analytics injetado no caminho: tira o script e confere de novo
      if (!ok && /\.html$/.test(rel)) {
        const limpo = Buffer.from(buf.toString('utf8').replace(/<script[^>]*cloudflareinsights[\s\S]*?<\/script>\s*/gi, ''), 'utf8');
        if (crypto.createHash('sha256').update(limpo).digest('hex') === hash) { buf = limpo; ok = true; }
      }
      if (!ok) throw new Error(`arquivo diferente do esperado: ${rel}`);
      const f = path.join(tmp, rel);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, buf);
    }
    fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(m));
    fs.rmSync(destino, { recursive: true, force: true });
    fs.renameSync(tmp, destino);
    fs.writeFileSync(ponteiro(), JSON.stringify({ pasta: path.basename(destino), versao: m.versao }));
    nova = destino;
    if (aoPronto) aoPronto();
  } catch (e) {
    console.log('atualização das telas:', e.message);
  } finally { rodando = false; }
}

/** passa a usar a versão baixada (a janela recarrega em seguida) */
function aplicar() { if (!nova) return false; ativa = nova; nova = null; limparVelhas(); return true; }
const pendente = () => !!nova;

module.exports = { pasta, verificar, aplicar, pendente };
