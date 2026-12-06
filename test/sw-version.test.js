// 앱 파일을 고치고 `npm run stamp`를 잊으면, 이미 접속한 폰은 옛 파일을 계속 쓴다. 그걸 막는 테스트.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { computeVersion, currentVersion, swFiles } from '../tools/stamp.mjs';
import { readFileSync } from 'node:fs';

test('sw.js가 미리 받는 파일이 모두 있다', () => {
  const files = swFiles(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'));
  for (const f of files) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
});

test('sw.js VERSION이 앱 파일 내용과 맞다 (틀리면 npm run stamp)', () => {
  assert.equal(currentVersion(), computeVersion());
});
