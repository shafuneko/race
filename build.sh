#!/bin/sh
set -e
cd "$(dirname "$0")"
mkdir -p dist
npx esbuild src/game/main.js --bundle --format=esm --minify --target=es2020 --outfile=dist/game.js
cp index.html dist/index.html
for f in assets/*.json; do cp "$f" dist/; done
node tools/gt86-wheels.mjs
ls -la dist
