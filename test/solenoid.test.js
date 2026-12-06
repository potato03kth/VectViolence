// 무한장 솔레노이드 해석해 (physics.js addSolenoidAB)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addSolenoidAB, fieldAB, polylineToSegs, concatSegs } from '../physics.js';

const R = 0.6, nI = 20 / 3;
const sol = new Float64Array([0, 0, 0, 0, 0, 1, R, nI]);
const mu0 = 4 * Math.PI;

function AB(x, y, z) { const o = new Float64Array(6); return addSolenoidAB(sol, x, y, z, o); }
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);

test('안쪽 B = μ0 nI, 바깥 B = 0', () => {
  const inside = AB(0.2, -0.1, 3.7);
  close(inside[5], mu0 * nI, 1e-12, 'Bz inside');
  close(Math.hypot(inside[3], inside[4]), 0, 1e-12, 'B⊥ inside');
  const outside = AB(1.5, 0.4, -2);
  assert.deepEqual([...outside.slice(3)], [0, 0, 0]);
});

test('바깥 고리의 ∮A·dl = 내부 선속 μ0 nI πR² (고리 크기·모양과 무관)', () => {
  const flux = mu0 * nI * Math.PI * R * R;
  for (const [rx, ry, cx, cy] of [[1, 1, 0, 0], [2.5, 1.2, 0.3, -0.2], [0.9, 3, -0.1, 0.4]]) {
    const N = 4000;
    let sum = 0;
    for (let k = 0; k < N; k++) {
      const t0 = (2 * Math.PI * k) / N, t1 = (2 * Math.PI * (k + 1)) / N;
      const p0 = [cx + rx * Math.cos(t0), cy + ry * Math.sin(t0)];
      const p1 = [cx + rx * Math.cos(t1), cy + ry * Math.sin(t1)];
      const m = AB((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, 0.3);
      sum += m[0] * (p1[0] - p0[0]) + m[1] * (p1[1] - p0[1]);
    }
    close(sum, flux, 1e-5, `loop ${rx}x${ry}`);
  }
});

test('수치 ∇×A = B, ∇·A = 0 (안쪽·바깥)', () => {
  const h = 1e-5;
  for (const p of [[0.2, 0.1, 0], [1.1, -0.7, 2], [-0.3, 0.35, -1]]) {
    const d = (i, j) => { // ∂A_i/∂x_j
      const a = [...p], b = [...p]; a[j] += h; b[j] -= h;
      return (AB(...a)[i] - AB(...b)[i]) / (2 * h);
    };
    const curl = [d(2, 1) - d(1, 2), d(0, 2) - d(2, 0), d(1, 0) - d(0, 1)];
    const B = AB(...p).slice(3);
    for (let i = 0; i < 3; i++) close(curl[i], B[i], 1e-5, `curl ${i} at ${p}`);
    close(d(0, 0) + d(1, 1) + d(2, 2), 0, 1e-6, `div at ${p}`);
  }
});

test('아주 긴 고리 쌓기(조각 합)와 가운데에서 일치', () => {
  // 길이 40, 감은 수 nI·40개 고리. 가운데 근처에서 해석해와 1% 이내
  const L = 40, N = Math.round(nI * L), parts = [];
  for (let k = 0; k < N; k++) {
    const z = -L / 2 + (L * (k + 0.5)) / N, pts = [];
    for (let j = 0; j < 64; j++) { const t = (2 * Math.PI * j) / 64; pts.push([R * Math.cos(t), R * Math.sin(t), z]); }
    parts.push(polylineToSegs(pts, 1, true));
  }
  const segs = concatSegs(...parts);
  const o = new Float64Array(6);
  // 안쪽 B
  fieldAB(segs, 0.1, 0, 0.02, o);
  close(o[5], AB(0.1, 0, 0.02)[5], 0.01, 'Bz inside vs stack');
  // 바깥 A (방위 성분)
  fieldAB(segs, 1.2, 0, 0.02, o);
  close(o[1], AB(1.2, 0, 0.02)[1], 0.01, 'Aφ outside vs stack');
});
