#!/usr/bin/env bash
# Publica o build em GitHub Pages (ramo gh-pages). Uso: npm run deploy
set -euo pipefail
cd "$(dirname "$0")/.."
npm test
npm run validate:content
PAGES_BASE=/geotraverse/ npm run build
touch dist/.nojekyll
REMOTE=$(git remote get-url origin)
EMAIL=$(git config user.email)
TMP=$(mktemp -d)
cp -R dist/. "$TMP"
cd "$TMP"
git init -q -b gh-pages
git add -A
git -c user.name="pedroaverbach" -c user.email="$EMAIL" commit -q -m "Publicação $(date -u +%Y-%m-%dT%H:%MZ)"
git push -q -f "$REMOTE" gh-pages
rm -rf "$TMP"
echo "Publicado: https://pedroaverbach.github.io/geotraverse/"
