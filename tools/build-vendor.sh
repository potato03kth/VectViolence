#!/usr/bin/env bash
# three.js에서 app.js가 쓰는 이름만 골라 하나의 압축 파일 vendor/three.min.js로 만든다.
# 앱 자체에는 빌드 단계가 없다. 이 스크립트는 three.js 버전을 바꾸거나 app.js가 새 THREE.* 이름을 쓸 때만 돌린다.
# 필요: node, npm (인터넷). 사용: tools/build-vendor.sh [three 버전]
set -euo pipefail
cd "$(dirname "$0")/.."
VER="${1:-0.187.0}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
( cd "$WORK" && npm init -y >/dev/null && npm i --no-save "three@$VER" esbuild@0.25 >/dev/null )
NAMES=$(grep -ohE 'THREE\.[A-Za-z0-9_]+' app.js | sort -u | sed 's/THREE\.//' | paste -sd, -)
cat > "$WORK/entry.js" <<JS
export { ${NAMES} } from 'three';
export { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
JS
"$WORK/node_modules/.bin/esbuild" "$WORK/entry.js" --bundle --format=esm --minify \
  --legal-comments=inline --target=es2020 --outfile=vendor/three.min.js
cp "$WORK/node_modules/three/LICENSE" vendor/three.LICENSE
echo "three@$VER  ($NAMES, OrbitControls)" > vendor/three.VERSION
ls -la vendor/
