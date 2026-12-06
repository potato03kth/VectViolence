// M4b: 설계서 9절 "평행 도선 xy 단면, A_z 등고선 = B 자기력선 (각 점에서 등고선 접선 ∥ B)"와 3.10 등고선 한 줄.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { polylineToSegs, concatSegs, fieldA, fieldB } from '../physics.js';
import { isoSegments, contourThrough, contourLevels, bilinear } from '../contour.js';

const H = 1e5, D = 1e5, d = 0.6;
function longWire(x, I) {
  const xr = x + Math.sign(x) * D;
  return polylineToSegs([[x, 0, -H], [x, 0, H], [xr, 0, H], [xr, 0, -H]], I, true);
}
const HALF = 2.5, N = 121;
const gridStep = (n) => (2 * HALF) / (n - 1);
const step = gridStep(N);
const toXY = (gi, gj, n = N) => [-HALF + gi * gridStep(n), -HALF + gj * gridStep(n)];

function azGrid(segs, n = N) {
  const vals = new Float64Array(n * n), out = [0, 0, 0];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const [x, y] = toXY(i, j, n);
    fieldA(segs, x, y, 0, out);
    vals[j * n + i] = out[2];
  }
  return vals;
}

// 등고선 선분마다 접선과 B(평면 안)의 사이각 sin. 도선에서 0.15보다 가까운 선분은 뺀다(격자 몇 칸 안, 1/ρ로 휘는 곳).
function sinAngles(segs, n) {
  const vals = azGrid(segs, n);
  let lo = Infinity, hi = -Infinity;
  for (const v of vals) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const { seg, levels } = contourLevels(vals, n, (hi - lo) / 40, 0);
  const B = [0, 0, 0], res = [];
  for (let k = 0; k < seg.length; k += 4) {
    const [x0, y0] = toXY(seg[k], seg[k + 1], n), [x1, y1] = toXY(seg[k + 2], seg[k + 3], n);
    const mx = 0.5 * (x0 + x1), my = 0.5 * (y0 + y1);
    if (Math.min(Math.hypot(mx - d, my), Math.hypot(mx + d, my)) < 0.15) continue;
    const tx = x1 - x0, ty = y1 - y0, tl = Math.hypot(tx, ty);
    if (tl < 1e-3 * gridStep(n)) continue;
    fieldB(segs, mx, my, 0, B);
    res.push(Math.abs(tx * B[1] - ty * B[0]) / (tl * Math.hypot(B[0], B[1])));
  }
  res.sort((a, b) => a - b);
  return { levels, n: res.length, mean: res.reduce((a, b) => a + b, 0) / res.length, p95: res[Math.floor(0.95 * res.length)] };
}

for (const [name, I2] of [['같은 방향', 1], ['반대 방향', -1]]) {
  test(`9절: 평행 도선(${name}) xy 단면, A_z 등고선 접선 ∥ B`, () => {
    const segs = concatSegs(longWire(d, 1), longWire(-d, I2));
    // 격자 121×121 (화면 기본 60보다 촘촘), 값 범위의 1/40 간격
    const a = sinAngles(segs, N);
    assert.ok(a.levels > 10 && a.n > 1000, `선 ${a.levels}개, 선분 ${a.n}개`);
    // 마칭 스퀘어는 곡선을 칸마다 곧은 선분으로 잇기 때문에 접선이 격자 간격만큼 어긋난다 (B는 닫힌 식, 정확).
    assert.ok(a.mean < 0.015, `평균 sin(사이각) = ${a.mean}`);
    assert.ok(a.p95 < 0.05, `95% sin(사이각) = ${a.p95}`);
    // 격자를 두 배로 촘촘하게 하면 어긋남이 줄어든다 = 남은 차이는 격자 탓, 물리는 일치
    const b = sinAngles(segs, 2 * N - 1);
    assert.ok(b.mean < 0.6 * a.mean, `촘촘한 격자 평균 ${b.mean} vs ${a.mean}`);
  });
}

test('3.10 등고선 한 줄: 같은 값의 곡선이 여러 조각이면 클릭한 점을 지나는 조각만', () => {
  // 같은 방향 평행 도선: 도선 가까이의 A_z 등고선은 도선마다 따로 도는 닫힌 곡선 둘
  const segs = concatSegs(longWire(d, 1), longWire(-d, 1));
  const vals = azGrid(segs);
  const gi = (d - 0.2 + HALF) / step, gj = HALF / step; // 오른쪽 도선 안쪽 0.2 (값이 두 도선 사이 안장점보다 커서 도선마다 따로 도는 곡선)
  const { level, seg } = contourThrough(vals, N, gi, gj);
  assert.ok(seg.length > 0);
  assert.ok(Math.abs(level - bilinear(vals, N, gi, gj)) < 1e-12);
  // 고른 조각은 모두 오른쪽 도선 둘레 (x > 0), 왼쪽 도선 둘레의 같은 값 곡선은 빠진다
  for (let k = 0; k < seg.length; k += 2) {
    const [x, y] = toXY(seg[k], seg[k + 1]);
    assert.ok(x > 0, `x = ${x}`);
  }
  // 같은 값의 전체 등고선에는 왼쪽 조각도 있다
  const all = isoSegments(vals, N, level).seg;
  let left = 0;
  for (let k = 0; k < all.length; k += 2) if (toXY(all[k], all[k + 1])[0] < 0) left++;
  assert.ok(left > 0);
});

test('등고선은 닫힌 곡선으로 이어진다 (조각 끝이 서로 맞물림)', () => {
  const segs = concatSegs(longWire(d, 1), longWire(-d, -1));
  const vals = azGrid(segs);
  const { seg } = contourThrough(vals, N, (d + 0.5 + HALF) / step, HALF / step);
  // 모든 끝점이 정확히 두 번 나온다 (닫힘)
  const count = new Map();
  for (let k = 0; k < seg.length; k += 2) {
    const key = `${seg[k].toFixed(4)},${seg[k + 1].toFixed(4)}`;
    count.set(key, (count.get(key) || 0) + 1);
  }
  for (const [key, c] of count) assert.equal(c, 2, key);
});
