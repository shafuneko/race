#!/bin/sh
set -e
cd "$(dirname "$0")"
node tools/build-launch.mjs
cp tools/ns-gyro-check.html dist/ns-gyro-check.html
for f in assets/*.json; do cp "$f" dist/; done
mkdir -p dist/town && cp assets/town/* dist/town/
mkdir -p dist/sky dist/tex && cp assets/sky/*.hdr dist/sky/ && cp assets/tex/*.jpg assets/tex/*.webp dist/tex/
node tools/gt86-wheels.mjs
ls -la dist
node tools/gt86-windshield.mjs
