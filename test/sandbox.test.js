// M6: 샌드박스 도형 도선. 타원·직사각형·직선 도선이 닫힌 고리이고, 프리셋과 같은 장을 만들며, 바꾸면 A가 따라온다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldAB, fieldB } from '../physics.js';
import { PRESETS, sandboxWire, wiresToSegments } from '../presets.js';

const at = (segs, p) => fieldAB(segs, p[0], p[1], p[2], new Float64Array(6));
const close = (a, b, tol) => a.every((x, i) => Math.abs(x - b[i]) <= tol * (1 + Math.abs(b[i])));

test('샌드박스 원(타원 a = b) = 원형 고리 프리셋', () => {
  const ring = wiresToSegments(PRESETS.find((p) => p.key === 'ring').build({}));
  const sb = wiresToSegments([sandboxWire({ type: 'ellipse', c: [0, 0, 0], a: 1, b: 1, theta: 0, phi: 0, I: 1 })]);
  for (const p of [[0.3, 0.2, 0.1], [1.5, -0.4, 0.6], [0, 0, 2]]) assert.ok(close(at(sb, p), at(ring, p), 1e-9), String(p));
});

test('샌드박스 직선 도선: 거리 s에서 |B| = 2I/s (μ0/4π = 1), 기울여도 같음', () => {
  for (const [theta, phi] of [[0, 0], [60, 30], [90, -45]]) {
    const sh = { type: 'line', c: [0.2, -0.1, 0.3], a: 1, b: 1, theta, phi, I: 1.5 };
    const segs = wiresToSegments([sandboxWire(sh)]);
    // 도선에 수직인 방향으로 s만큼 떨어진 점
    const ph = phi * Math.PI / 180;
    const v = [-Math.sin(ph), Math.cos(ph), 0]; // e_φ ⟂ 도선 방향
    for (const s of [0.3, 1]) {
      const p = sh.c.map((x, k) => x + s * v[k]);
      const B = fieldB(segs, p[0], p[1], p[2], [0, 0, 0]);
      const want = 2 * sh.I / s;
      assert.ok(Math.abs(Math.hypot(...B) - want) / want < 2e-3, `θ=${theta} s=${s}: ${Math.hypot(...B)} vs ${want}`);
    }
  }
});

test('직사각형: 닫힌 네 변, 법선 둘레 오른손 방향이면 가운데 B가 +n', () => {
  const w = sandboxWire({ type: 'rect', c: [0, 0, 0], a: 0.8, b: 0.5, theta: 90, phi: 0, I: 1 }); // 법선 +x
  assert.equal(w.points.length, 4);
  assert.ok(w.closed);
  const B = fieldB(wiresToSegments([w]), 0, 0, 0, [0, 0, 0]);
  assert.ok(B[0] > 0 && Math.abs(B[1]) < 1e-9 && Math.abs(B[2]) < 1e-9, String(B));
});

test('도선 두 개를 놓고 하나를 옮기면 A가 따라온다 (M6 완료 기준)', () => {
  const sb = PRESETS.find((p) => p.key === 'sandbox');
  const list = [
    { type: 'ellipse', c: [0, 0, 0], a: 1, b: 0.6, theta: 0, phi: 0, I: 1 },
    { type: 'rect', c: [0, 0, 0.8], a: 0.5, b: 0.5, theta: 0, phi: 0, I: -1 },
  ];
  const p = [0.4, 0.3, 0.4];
  const before = at(wiresToSegments(sb.build({ sandbox: list })), p);
  // 합 = 각각의 합 (선형)
  const a1 = at(wiresToSegments([sandboxWire(list[0])]), p), a2 = at(wiresToSegments([sandboxWire(list[1])]), p);
  assert.ok(close(before, a1.map((x, i) => x + a2[i]), 1e-12));
  list[1].c = [0.5, 0, 0.8];
  const after = at(wiresToSegments(sb.build({ sandbox: list })), p);
  assert.ok(Math.hypot(after[0] - before[0], after[1] - before[1], after[2] - before[2]) > 1e-3);
});
