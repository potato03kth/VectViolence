// M8: 설계서 9절 "시험 전하 궤적(보리스), 균일 B 영역: 속력 보존, 원운동 반지름 mv/(qB)".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { borisStep, stepSize, wireDistance, solenoidWallDistance } from '../charge.js';
import { makeScene, sceneB, polylineToSegs } from '../physics.js';

function run(Bfn, x0, v0, qm, T) {
  const s = { x: [...x0], v: [...v0] };
  const pts = [];
  const B = [0, 0, 0];
  let t = 0;
  while (t < T) {
    Bfn(...s.x, B);
    const dt = stepSize(Math.hypot(...B), qm, Math.hypot(...s.v));
    borisStep(Bfn, s, dt, qm);
    t += dt;
    pts.push([...s.x]);
  }
  return { s, pts };
}

// 원운동 중심: x + (v × B̂)·r 방향이 아니라 F = q v×B 쪽. q/m > 0이면 중심 = x + (v × B)/(q/m · |B|²)
function check(Bfn, Bvec, x0, v0, qm, T, tol) {
  const B = Math.hypot(...Bvec), v = Math.hypot(...v0);
  const r = v / (Math.abs(qm) * B);
  const { s, pts } = run(Bfn, x0, v0, qm, T);
  // 속력 보존 (반올림 오차 수준)
  assert.ok(Math.abs(Math.hypot(...s.v) - v) / v < 1e-12, `속력 ${Math.hypot(...s.v)} vs ${v}`);
  // 반지름: 궤적 점들의 중심(평균)에서의 거리 (여러 바퀴 돈 뒤 평균 = 원 중심)
  const c = [0, 1, 2].map((k) => pts.reduce((a, p) => a + p[k], 0) / pts.length);
  let worst = 0;
  for (const p of pts) worst = Math.max(worst, Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) - r) / r);
  assert.ok(worst < tol, `반지름 상대오차 ${worst} (r = ${r})`);
  return r;
}

test('9절: 균일 B에서 보리스 궤적은 속력을 보존하고 반지름 mv/(qB)인 원', () => {
  const Bv = [0, 0, 2];
  const Bfn = (x, y, z, o) => { o[0] = Bv[0]; o[1] = Bv[1]; o[2] = Bv[2]; return o; };
  for (const qm of [0.5, -1.3]) {
    const T = 10 * (2 * Math.PI) / (Math.abs(qm) * 2); // 10바퀴
    check(Bfn, Bv, [0.3, -0.2, 0], [0.8, 0.4, 0], qm, T, 2e-3);
  }
});

test('9절: 무한장 솔레노이드 안(균일 B = μ0 nI)에서 같은 검사', () => {
  const nI = 20 / 3, R = 0.6;
  const sc = makeScene({ sols: new Float64Array([0, 0, 0, 0, 0, 1, R, nI]) });
  const Bfn = (x, y, z, o) => sceneB(sc, x, y, z, o);
  const Bin = 4 * Math.PI * nI; // μ0 nI, μ0/4π = 1
  const qm = 0.05, v0 = [0.4, 0, 0];
  const r = check(Bfn, [0, 0, Bin], [0, 0, 0], v0, qm, 5 * (2 * Math.PI) / (qm * Bin), 2e-3);
  assert.ok(r < 0.5 * R, '원이 솔레노이드 안에 머문다');
});

test('축 방향 속도는 그대로 (나선 운동), 속력 보존', () => {
  const Bfn = (x, y, z, o) => { o[0] = 0; o[1] = 0; o[2] = 3; return o; };
  const { s } = run(Bfn, [0, 0, 0], [1, 0, 0.5], 0.7, 20);
  assert.ok(Math.abs(s.v[2] - 0.5) < 1e-12);
  assert.ok(Math.abs(Math.hypot(...s.v) - Math.hypot(1, 0.5)) < 1e-12);
});

test('도선·솔레노이드 벽까지 거리', () => {
  const segs = polylineToSegs([[0, 0, -1], [0, 0, 1], [5, 0, 1], [5, 0, -1]], 1, true);
  assert.ok(Math.abs(wireDistance(segs, 0.3, 0.4, 0) - 0.5) < 1e-12);
  const sols = new Float64Array([0, 0, 0, 0, 0, 1, 0.6, 1]);
  assert.ok(Math.abs(solenoidWallDistance(sols, 1, 0, 7) - 0.4) < 1e-12);
});

// 3.9 전류 끄기: 정지한 무거운 전하가 받는 충격량 Δp = q∫E dt = qA(쿨롱). 게이지 붓을 써도 A′가 아니라 A.
import { rampF, rampStep } from '../charge.js';
import { sceneAB0 } from '../physics.js';

function rampRun(sc, x0, q, qm, tau, dir, n = 2000) {
  const s = { x: [...x0], v: [0, 0, 0] };
  const AB = (x, y, z, o) => sceneAB0(sc, x, y, z, o);
  const dt = tau / n;
  for (let i = 0; i < n; i++) {
    const [f, fd] = rampF((i + 0.5) * dt, tau, dir);
    rampStep(AB, s, dt, q * qm, f, fd);
  }
  return s;
}
function ringSegs() {
  const pts = [];
  for (let k = 0; k < 64; k++) { const t = 2 * Math.PI * k / 64; pts.push([Math.cos(t), Math.sin(t), 0]); }
  return polylineToSegs(pts, 1, true);
}

test('3.9 전류 끄기: 정지한 전하의 Δp = qA(쿨롱), 게이지 붓과 무관', () => {
  const hills = new Float64Array([0.5, 0.2, 0.1, 3, 0.4, -0.2, 0.6, 0, -2, 0.3]);
  const x0 = [0.6, 0.3, 0.2];
  for (const [sc, name] of [[makeScene({ segs: ringSegs() }), '쿨롱'], [makeScene({ segs: ringSegs(), hills }), '붓질 후']]) {
    for (const q of [1, -1]) {
      const qm = 1e-5; // 아주 무거움: 끄는 동안 거의 안 움직인다
      const s = rampRun(sc, x0, q, qm, 1, -1);
      const dp = s.v.map((v) => v / qm); // p = m v, m = 1/qm (|q| = 1)
      const A = sceneAB0(sc, ...x0, new Float64Array(6));
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(dp[k] - q * A[k]) < 1e-4 * Math.hypot(A[0], A[1], A[2]), `${name} q=${q} k=${k}: ${dp[k]} vs ${q * A[k]}`);
    }
  }
});

test('3.9 전류 켜기는 반대 충격량 −qA', () => {
  const sc = makeScene({ segs: ringSegs() });
  const x0 = [0.3, -0.5, 0.4], qm = 1e-5;
  const on = rampRun(sc, x0, 1, qm, 0.7, +1);
  const A = sceneAB0(sc, ...x0, new Float64Array(6));
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(on.v[k] / qm + A[k]) < 1e-4 * Math.hypot(A[0], A[1], A[2]));
  assert.deepEqual(rampF(0, 1, -1), [1, 0]);
  assert.deepEqual(rampF(1, 1, -1)[0], 0);
});
