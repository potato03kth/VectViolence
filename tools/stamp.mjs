// sw.js의 VERSION을 앱 파일 내용의 해시로 바꾼다. 앱 파일을 고친 뒤 `npm run stamp`.
// 테스트(test/sw-version.test.js)가 VERSION이 최신인지 확인한다.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function swFiles(swSrc) {
  const m = swSrc.match(/const FILES = \[([\s\S]*?)\];/);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).filter((f) => f !== './');
}

export function computeVersion() {
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const h = createHash('sha256');
  for (const f of swFiles(sw)) { h.update(f); h.update(readFileSync(join(root, f))); }
  return h.digest('hex').slice(0, 12);
}

export function currentVersion() {
  return readFileSync(join(root, 'sw.js'), 'utf8').match(/const VERSION = '([^']*)'/)[1];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const v = computeVersion();
  const p = join(root, 'sw.js');
  writeFileSync(p, readFileSync(p, 'utf8').replace(/const VERSION = '[^']*'/, `const VERSION = '${v}'`));
  console.log(`sw.js VERSION = ${v}`);
}
