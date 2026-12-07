#!/usr/bin/env bash
# Gera as telas do app de PC (export web de mobile/) + manifest.json com o hash de cada arquivo.
# Uso: tools/pc-web.sh <pasta de saída>
#  - CI do instalador: tools/pc-web.sh desktop/web
#  - Deploy do site (Cloudflare): roda pelo "build" do wrangler e publica em site/public/pc/app,
#    de onde o app de PC baixa as atualizações sozinho. Se falhar, o site sobe mesmo assim (sem atualizar o PC).
set -u
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
SAIDA="${1:?pasta de saída}"
case "$SAIDA" in /*) ;; *) SAIDA="$RAIZ/$SAIDA" ;; esac

gerar() {
  cd "$RAIZ/mobile" || return 1
  [ -d node_modules ] || npm ci --no-audit --no-fund || return 1
  rm -rf "$SAIDA.tmp"
  npx expo export -p web --output-dir "$SAIDA.tmp" || return 1
  node - "$SAIDA.tmp" "$RAIZ" <<'EOF' || return 1
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const raiz = process.argv[2]; const arquivos = {};
(function andar(d) { for (const n of fs.readdirSync(d)) { const f = path.join(d, n); if (fs.statSync(f).isDirectory()) andar(f); else arquivos[path.relative(raiz, f).split(path.sep).join('/')] = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); } })(raiz);
const sha = (process.env.WORKERS_CI_COMMIT_SHA || process.env.GITHUB_SHA || '').slice(0, 7);
// shell: versão mínima do app instalado que entende estas telas (desktop/package.json → "telasPrecisam").
// Só sobe quando as telas passam a depender de algo novo do Electron; funções novas são opcionais nas telas.
const pk = require(path.join(process.argv[3], 'desktop', 'package.json'));
const shell = pk.telasPrecisam || '1.1.0';
fs.writeFileSync(path.join(raiz, 'manifest.json'), JSON.stringify({ versao: `${Date.now()}${sha ? '-' + sha : ''}`, gerado: Date.now(), shell, arquivos }));
console.log('telas do PC:', Object.keys(arquivos).length, 'arquivos');
EOF
  rm -rf "$SAIDA" && mv "$SAIDA.tmp" "$SAIDA"
}

if [ -n "${WORKERS_CI:-}" ] || [ "${PC_WEB_FORCAR:-}" = 1 ] || [ "$SAIDA" = "$RAIZ/desktop/web" ]; then
  if ! gerar; then
    echo "::warning::não deu para gerar as telas do PC"
    rm -rf "$SAIDA.tmp"
    [ "$SAIDA" = "$RAIZ/desktop/web" ] && exit 1 # no instalador é obrigatório
  fi
else
  echo "pc-web: fora do deploy (WORKERS_CI vazio): pulei"
fi
exit 0
