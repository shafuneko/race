#!/bin/sh
set -e
cd "$(dirname "$0")"
node tools/build-launch.mjs
for f in assets/*.json; do cp "$f" dist/; done
ls -la dist
