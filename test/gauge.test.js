// M3: 게이지 변환(3.6), 발산(3.4), 수치 회전 검증(3.3). 설계서 9절의 "쿨롱 게이지 ∇·A", "게이지 붓 후 ∇×A′ vs B", "게이지 붓 후 열린 경로 적분 차".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lambdaAt, addGradLambda, laplacianLambda, makeScene, sceneAB, sceneB, numericDivCurl,
  polylineToSegs, concatSegs, lineIntegral, openPathPieces, loopPieces,
} from '../physics.js';

function ring(R, z, n = 64, I = 1) {
  const pts = [];
  for (let k = 0; k < n; k++) { const t = (2 * Math.PI * k) / n; pts.push([R * Math.cos(t), R * Math.sin(t), z]); }
  return polylineToSegs(pts, I, true);
}
function longWire(x, I, H = 1000, far = 4000) {
  const xr = x + Math.sign(x) * far;
  return polylineToSegs([[x, 0, -H], [x, 0, H], [xr, 0, H], [xr, 0, -H]], I, true);
}
// 붓질 몇 번: 세기 부호가 섞이고 폭이 다른 언덕들
const HILLS = new Float64Array([
  0.3, 0.2, 0.1, 1.5, 0.4,
  -0.6, 0.5, -0.2, -2.0, 0.3,
  0.9, -0.7, 0.4, 0.8, 0.6,
]);

test('∇λ, ∇²λ 닫힌 식 = λ의 수치 미분', () => {
  const h = 1e-4;
  for (const p of [[0.1, 0.3, 0], [-0.4, 0.6, -0.1], [1.2, -0.5, 0.7]]) {
    const g = addGradLambda(HILLS, ...p, [0, 0, 0]);
    let lap = 0;
    for (let k = 0; k < 3; k++) {
      const a = [...p], b = [...p]; a[k] += h; b[k] -= h;
      const la = lambdaAt(HILLS, ...a), lb = lambdaAt(HILLS, ...b), l0 = lambdaAt(HILLS, ...p);
      assert.ok(Math.abs((la - lb) / (2 * h) - g[k]) < 1e-6, `grad ${k}`);
      lap += (la - 2 * l0 + lb) / (h * h);
    }
    assert.ok(Math.abs(lap - laplacianLambda(HILLS, ...p)) < 1e-4, `laplacian at ${p}: ${lap}`);
  }
});

const SCENES = {
  '원형 고리': { segs: ring(1, 0) },
  '평행 도선': { segs: concatSegs(longWire(0.6, 1), longWire(-0.6, -1)) },
  '무한장 솔레노이드': { sols: new Float64Array([0, 0, 0, 0, 0, 1, 0.6, 20 / 3]) },
};
const POINTS = [[0.3, 0.2, 0.1], [-0.5, 0.45, -0.2], [1.4, -0.3, 0.3], [0.05, -1.1, 0.6]];

for (const [name, parts] of Object.entries(SCENES)) {
  test(`쿨롱 게이지 ∇·A = 수치 잡음 수준 (${name})`, () => {
    const sc = makeScene(parts);
    const o = new Float64Array(4), B = new Float64Array(3);
    for (const p of POINTS) {
      numericDivCurl(sc, ...p, 1e-4, o);
      const Bm = Math.hypot(...sceneB(sc, ...p, B));
      const scale = Math.max(Bm, 1); // 미분의 크기 기준
      assert.ok(Math.abs(o[0]) < 1e-6 * scale, `div ${o[0]} at ${p}`);
    }
  });

  test(`게이지 붓 후 수치 ∇×A′ = 닫힌 식 B, ∇·A′ = ∇²λ (${name})`, () => {
    const sc = makeScene({ ...parts, hills: HILLS });
    const o = new Float64Array(4), B = new Float64Array(3);
    for (const p of POINTS) {
      numericDivCurl(sc, ...p, 1e-4, o);
      sceneB(sc, ...p, B);
      const ref = Math.max(Math.hypot(...B), 1);
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(o[k + 1] - B[k]) < 1e-5 * ref, `curl ${k} at ${p}: ${o[k + 1]} vs ${B[k]}`);
      const lap = laplacianLambda(HILLS, ...p);
      assert.ok(Math.abs(o[0] - lap) < 1e-5 * Math.max(1, Math.abs(lap)), `div ${o[0]} vs ∇²λ ${lap}`);
    }
  });

  test(`게이지 붓 후 열린 경로 적분 차 = λ(끝) − λ(시작) (${name})`, () => {
    const before = makeScene(parts), after = makeScene({ ...parts, hills: HILLS });
    for (const path of [
      { p0: [-1, -0.5, 0], m: [0, 0, 0.1], p1: [1, 0.4, 0.2] },
      { p0: [0.2, 0.9, -0.3], m: [0.4, -0.2, 0.3], p1: [-0.8, 0.1, 0.5] },
    ]) {
      const pcs = openPathPieces(path);
      const I0 = lineIntegral(before, pcs).total, I1 = lineIntegral(after, pcs).total;
      const dl = lambdaAt(HILLS, ...path.p1) - lambdaAt(HILLS, ...path.p0);
      assert.ok(Math.abs(I1 - I0 - dl) < 1e-8, `${I1 - I0} vs ${dl}`);
    }
  });

  test(`게이지 붓 후 닫힌 고리 적분은 그대로 (${name})`, () => {
    const before = makeScene(parts), after = makeScene({ ...parts, hills: HILLS });
    for (const loop of [
      { shape: 'ellipse', c: [0.1, 0, 0.1], a: 1.3, b: 0.9, theta: 10, phi: 30 },
      { shape: 'rect', c: [0.2, 0.3, 0], a: 0.8, b: 0.5, theta: 70, phi: -20 },
    ]) {
      const pcs = loopPieces(loop);
      const I0 = lineIntegral(before, pcs).total, I1 = lineIntegral(after, pcs).total;
      assert.ok(Math.abs(I1 - I0) < 1e-8, `${I0} → ${I1}`);
    }
  });
}

test('sceneAB의 B는 게이지 언덕과 무관', () => {
  const parts = { segs: ring(1, 0) };
  const o0 = sceneAB(makeScene(parts), 0.3, 0.2, 0.1, new Float64Array(6));
  const o1 = sceneAB(makeScene({ ...parts, hills: HILLS }), 0.3, 0.2, 0.1, new Float64Array(6));
  assert.deepEqual([...o0.slice(3)], [...o1.slice(3)]);
  assert.notDeepEqual([...o0.slice(0, 3)], [...o1.slice(0, 3)]);
});
