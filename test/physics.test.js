// 설계서 9절 테스트 앞 4개 + 3.1/3.2 닫힌 식 자체 검사.
// 실행: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldA, fieldB, fieldAB, polylineToSegs, concatSegs, SEG_STRIDE } from '../physics.js';

const MU0 = 4 * Math.PI; // μ0/4π = 1

function relClose(actual, expected, rel, msg) {
  const err = Math.abs(actual - expected) / Math.abs(expected);
  assert.ok(err <= rel, `${msg}: 실제 ${actual}, 기대 ${expected}, 상대오차 ${err.toExponential(2)} > ${rel}`);
}

// 3.5: 긴 직선 도선(z축, 길이 2H)을 아주 먼 곳(x = D)에서 되돌아오는 직사각형으로 닫는다.
// 닫는 조각들이 만드는 상대오차는 약 s/H, s/D 이므로 테스트는 H = D = 1e5로 둔다.
function longWire(I = 1, H = 1e5, D = 1e5) {
  return polylineToSegs([[0, 0, -H], [0, 0, H], [D, 0, H], [D, 0, -H]], I, true);
}

// 원형 고리: xy 평면, 중심 (0,0,z0), 반지름 R, n조각, +z에서 볼 때 반시계(법선 +z).
function ring(R, n, z0 = 0, I = 1) {
  const pts = [];
  for (let k = 0; k < n; k++) {
    const t = (2 * Math.PI * k) / n;
    pts.push([R * Math.cos(t), R * Math.sin(t), z0]);
  }
  return polylineToSegs(pts, I, true);
}

// 솔레노이드: 4절대로 고리를 쌓는다. N회, 길이 ℓ, z = −ℓ/2..ℓ/2.
function solenoid(R, N, ell, nSeg, I = 1) {
  const rings = [];
  for (let k = 0; k < N; k++) {
    const z = -ell / 2 + (ell * (k + 0.5)) / N;
    rings.push(ring(R, nSeg, z, I));
  }
  return concatSegs(...rings);
}

// 수치 적분(중점 규칙)으로 직선 조각 하나의 A, B. 닫힌 식 확인용.
function numericSeg(a, b, I, r, steps = 200000) {
  const A = [0, 0, 0], B = [0, 0, 0];
  const dl = [(b[0] - a[0]) / steps, (b[1] - a[1]) / steps, (b[2] - a[2]) / steps];
  for (let k = 0; k < steps; k++) {
    const t = (k + 0.5) / steps;
    const sx = r[0] - (a[0] + t * (b[0] - a[0]));
    const sy = r[1] - (a[1] + t * (b[1] - a[1]));
    const sz = r[2] - (a[2] + t * (b[2] - a[2]));
    const d = Math.hypot(sx, sy, sz);
    for (let j = 0; j < 3; j++) A[j] += (I * dl[j]) / d;
    const d3 = d * d * d;
    B[0] += (I * (dl[1] * sz - dl[2] * sy)) / d3;
    B[1] += (I * (dl[2] * sx - dl[0] * sz)) / d3;
    B[2] += (I * (dl[0] * sy - dl[1] * sx)) / d3;
  }
  return { A, B };
}

test('3.1·3.2 닫힌 식 = 수치 적분 (조각 하나)', () => {
  const cases = [
    { a: [0, 0, 0], b: [1, 0, 0], r: [0.3, 0.7, -0.2], I: 1 },
    { a: [-0.5, 1, 2], b: [1.5, -0.3, 0.4], r: [2, 2, -1], I: -2.5 },
    { a: [0.1, 0.2, 0.3], b: [0.1, 0.2, 3.3], r: [0.15, 0.25, 1.0], I: 0.7 },
  ];
  const out = new Float64Array(3);
  for (const c of cases) {
    const segs = polylineToSegs([c.a, c.b], c.I, false);
    const num = numericSeg(c.a, c.b, c.I, c.r);
    fieldA(segs, ...c.r, out, 1e-12);
    for (let j = 0; j < 3; j++) assert.ok(Math.abs(out[j] - num.A[j]) < 1e-6 * (1 + Math.abs(num.A[j])), `A[${j}]`);
    fieldB(segs, ...c.r, out, 1e-12);
    for (let j = 0; j < 3; j++) assert.ok(Math.abs(out[j] - num.B[j]) < 1e-6 * (1 + Math.abs(num.B[j])), `B[${j}]`);
  }
});

test('3.2 부호: 전류 +x, 장점 +y 쪽이면 B는 +z', () => {
  const segs = polylineToSegs([[-1, 0, 0], [1, 0, 0]], 1, false);
  const out = fieldB(segs, 0, 1, 0, new Float64Array(3));
  assert.ok(out[2] > 0 && Math.abs(out[0]) < 1e-15 && Math.abs(out[1]) < 1e-15);
});

test('ε 자르기는 도선 반지름 기준: 길이 2000 조각도 s ≫ ε에서는 안 잘림', () => {
  // 설계서 3.5의 "길이 2000" 도선. s = 0.05에서 A_z 차가 해석해와 맞아야 한다.
  const segs = polylineToSegs([[0, 0, -1000], [0, 0, 1000]], 1, false);
  const o1 = new Float64Array(3), o2 = new Float64Array(3);
  fieldA(segs, 0.05, 0, 0, o1);
  fieldA(segs, 0.5, 0, 0, o2);
  relClose(o2[2] - o1[2], -2 * Math.log(10), 1e-6, 'A 차');
});

test('도선 안(ρ < ε): 고른 전류 모형, B = 2Iρ/ε², ∇×A = B, ρ = ε에서 연속', () => {
  const eps = 1e-2, I = 1.5, h = 1e-5;
  const segs = polylineToSegs([[0, 0, -1000], [0, 0, 1000]], I, false);
  const o = new Float64Array(3), p = new Float64Array(3), m = new Float64Array(3);
  for (const r of [0.002, 0.006, 0.0099, 0.0101, 0.03]) {
    fieldB(segs, r, 0, 0, o, eps);
    const expected = r < eps ? (2 * I * r) / (eps * eps) : (2 * I) / r;
    relClose(o[1], expected, 1e-6, `B_φ at ρ=${r}`);
    // 수치 회전: B_y = −∂A_z/∂x
    fieldA(segs, r + h, 0, 0, p, eps);
    fieldA(segs, r - h, 0, 0, m, eps);
    relClose(-(p[2] - m[2]) / (2 * h), expected, 1e-4, `(∇×A)_y at ρ=${r}`);
  }
  // ρ = ε 양쪽에서 A 연속
  fieldA(segs, eps * (1 - 1e-9), 0, 0, p, eps);
  fieldA(segs, eps * (1 + 1e-9), 0, 0, m, eps);
  assert.ok(Math.abs(p[2] - m[2]) < 1e-6);
});

test('ε 자르기: 도선 위에서도 유한값', () => {
  const segs = polylineToSegs([[0, 0, -1], [0, 0, 1]], 1, false);
  const out = new Float64Array(3);
  fieldA(segs, 0, 0, 0, out, 1e-3);
  assert.ok(Number.isFinite(out[2]));
  fieldB(segs, 0, 0, 0, out, 1e-3);
  assert.ok(out.every(Number.isFinite));
});

test('9절-1 긴 직선 도선, 거리 s에서 |B| = μ0 I/(2πs)', () => {
  const I = 1.7;
  const segs = longWire(I);
  const out = new Float64Array(3);
  for (const s of [0.5, 1, 2, 5]) {
    for (const phi of [0, 1.1, 2.5, 4]) {
      const x = s * Math.cos(phi), y = s * Math.sin(phi);
      fieldB(segs, x, y, 0, out);
      const expected = (MU0 * I) / (2 * Math.PI * s);
      // 방향: φ̂ = (−sinφ, cosφ, 0) (전류 +z, 오른손)
      const Bphi = -out[0] * Math.sin(phi) + out[1] * Math.cos(phi);
      relClose(Bphi, expected, 1e-4, `s=${s}, φ=${phi}`);
      assert.ok(Math.abs(out[2]) < 1e-9, 'B_z ≈ 0');
    }
  }
});

test('9절-2 긴 직선 도선, A(s2) − A(s1) = −(μ0 I/2π) ln(s2/s1)', () => {
  const I = 1.3;
  const segs = longWire(I);
  const o1 = new Float64Array(3), o2 = new Float64Array(3);
  for (const [s1, s2] of [[1, 2], [0.5, 4], [1, 10]]) {
    fieldA(segs, s1, 0, 0, o1);
    fieldA(segs, 0, -s2, 0, o2);
    const expected = -((MU0 * I) / (2 * Math.PI)) * Math.log(s2 / s1);
    relClose(o2[2] - o1[2], expected, 1e-4, `s1=${s1}, s2=${s2}`);
  }
});

test('9절-3 원형 고리 축 위 B = μ0 I R² / [2(R²+z²)^{3/2}]', () => {
  const I = 1, R = 1.5;
  const fine = ring(R, 4096, 0, I);
  const preset = ring(R, 64, 0, I); // 4절 프리셋 조각 수
  const out = new Float64Array(3);
  for (const z of [0, 0.5, 1.5, -2, 4]) {
    const expected = (MU0 * I * R * R) / (2 * Math.pow(R * R + z * z, 1.5));
    fieldB(fine, 0, 0, z, out);
    relClose(out[2], expected, 1e-5, `4096조각 z=${z}`);
    assert.ok(Math.hypot(out[0], out[1]) < 1e-9 * expected, '축 위 B는 z 방향');
    // 64조각 내접 다각형은 둘레가 조금 짧아 약간 작다. 1% 이내.
    fieldB(preset, 0, 0, z, out);
    relClose(out[2], expected, 1e-2, `64조각 z=${z}`);
  }
});

test('9절-4 긴 솔레노이드 내부 B = μ0 n I', () => {
  const I = 1, R = 1, N = 1000, ell = 100;
  const segs = solenoid(R, N, ell, 256, I);
  assert.equal(segs.length / SEG_STRIDE, N * 256);
  const n = N / ell;
  const expected = MU0 * n * I;
  const out = new Float64Array(3);
  for (const [x, y, z] of [[0, 0, 0], [0.5, 0, 0], [0, -0.3, 5], [0.2, 0.4, -10]]) {
    fieldB(segs, x, y, z, out);
    relClose(out[2], expected, 2e-3, `(${x},${y},${z})`);
    assert.ok(Math.hypot(out[0], out[1]) < 1e-2 * expected, '내부 B는 축 방향');
  }
  // 바깥은 거의 0 (6번 장면의 전제)
  fieldB(segs, 2, 0, 0, out);
  assert.ok(Math.hypot(out[0], out[1], out[2]) < 1e-2 * expected, '바깥 B ≈ 0');
});

test('fieldAB = fieldA + fieldB', () => {
  const segs = concatSegs(ring(1, 64, 0.3, 1.2), polylineToSegs([[0, 0, -5], [0, 0, 5], [3, 0, 5], [3, 0, -5]], -0.8));
  const a = new Float64Array(3), b = new Float64Array(3), ab = new Float64Array(6);
  for (const p of [[0.2, 0.1, 0], [1, 0, 0.3], [0, 0, 0], [5, -2, 1], [1e-4, 0, 1]]) {
    fieldA(segs, ...p, a); fieldB(segs, ...p, b); fieldAB(segs, ...p, ab);
    for (let j = 0; j < 3; j++) {
      assert.ok(Math.abs(ab[j] - a[j]) <= 1e-12 * (1 + Math.abs(a[j])), `A[${j}] at ${p}`);
      assert.ok(Math.abs(ab[3 + j] - b[j]) <= 1e-9 * (1 + Math.abs(b[j])), `B[${j}] at ${p}`);
    }
  }
});
