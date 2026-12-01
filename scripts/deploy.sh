#!/usr/bin/env bash
# Confere o projeto localmente e envia a main ao GitHub. Uso: npm run deploy
# A publicação em si é feita pelo GitHub Actions (.github/workflows/deploy.yml) a cada push na main.
set -euo pipefail
cd "$(dirname "$0")/.."
npm test
npm run validate:content
# usa o login do GitHub CLI (que tem a permissão "workflow") só neste envio
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin main
echo "Enviado. O GitHub publica em ~2 min em https://pedroaverbach.github.io/geotraverse/ (acompanhe com: gh run watch)"
