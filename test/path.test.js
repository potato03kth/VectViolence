// M4: 경로 적분 (3.7). 닫힌 고리 ∮A·dl = 고리가 감싸는 면의 ∫B·da, 솔레노이드 바깥 고리 = 내부 선속 (9절).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeScene, lineIntegral, loopPieces, loopFlux, polylineToSegs, concatSegs } from '../physics.js';

const R = 0.6, nI = 20 / 3, mu0 = 4 * Math.PI;
const SOL = new Float64Array([0, 0, 0, 0, 0, 1, R, nI]);
const PHI = mu0 * nI * Math.PI * R * R;
const rel = (a, b) => Math.abs(a - b) / Math.max(1e-12, Math.abs(b));

test('무한장 솔레노이드 바깥 고리: ∮A·dl = 면 ∫B·da = μ0 nI πR² (모양·크기·기울기와 무관)', () => {
  const sc = makeScene({ sols: SOL });
  for (const loop of [
    { shape: 'ellipse', c: [0, 0, 0], a: 1.5, b: 1.5, theta: 0, phi: 0 },
    { shape: 'ellipse', c: [0.3, -0.2, 1], a: 2.2, b: 1.1, theta: 25, phi: 40 },
    { shape: 'rect', c: [0.1, 0.2, -0.5], a: 1.4, b: 0.9, theta: 15, phi: -60 },
  ]) {
    const line = lineIntegral(sc, loopPieces(loop)).total;
    const flux = loopFlux(sc, loop);
    assert.ok(rel(line, PHI) < 1e-6, `∮A·dl ${line} vs ${PHI}`);
    assert.ok(rel(flux, PHI) < 1e-5, `∫B·da ${flux} vs ${PHI}`);
  }
});

test('솔레노이드를 감싸지 않는 바깥 고리: ∮A·dl = 0 = ∫B·da', () => {
  const sc = makeScene({ sols: SOL });
  const loop = { shape: 'ellipse', c: [2, 0, 0], a: 0.8, b: 0.5, theta: 0, phi: 0 };
  assert.ok(Math.abs(lineIntegral(sc, loopPieces(loop)).total) < 1e-8);
  assert.ok(Math.abs(loopFlux(sc, loop)) < 1e-12);
});

test('조각 도선(원형 고리, 평행 도선): ∮A·dl = 면 ∫B·da', () => {
  const pts = [];
  for (let k = 0; k < 64; k++) { const t = (2 * Math.PI * k) / 64; pts.push([Math.cos(t), Math.sin(t), 0]); }
  const ringSegs = polylineToSegs(pts, 1, true);
  const wire = (x, I) => polylineToSegs([[x, 0, -1000], [x, 0, 1000], [x + Math.sign(x) * 4000, 0, 1000], [x + Math.sign(x) * 4000, 0, -1000]], I, true);
  const cases = [
    [{ segs: ringSegs }, { shape: 'ellipse', c: [0, 0, 0.3], a: 0.6, b: 0.6, theta: 0, phi: 0 }],
    [{ segs: ringSegs }, { shape: 'rect', c: [0.2, 0, 0.4], a: 0.5, b: 0.3, theta: 30, phi: 10 }],
    // 도선을 감싸지 않는 고리 (yz 면, x = 0 사이)
    [{ segs: concatSegs(wire(0.6, 1), wire(-0.6, -1)) }, { shape: 'rect', c: [0, 0.5, 0], a: 0.4, b: 0.4, theta: 90, phi: 0 }],
  ];
  for (const [parts, loop] of cases) {
    const sc = makeScene(parts);
    const line = lineIntegral(sc, loopPieces(loop)).total;
    const flux = loopFlux(sc, loop, 96, 192);
    assert.ok(Math.abs(line - flux) < 2e-3 * Math.max(Math.abs(line), 1e-3), `${line} vs ${flux}`);
  }
});

test('도선이 고리 면 위에 놓이면 알린다, 면을 뚫으면 알리지 않는다', async () => {
  const { wireNearSurface } = await import('../physics.js');
  const pts = [];
  for (let k = 0; k < 64; k++) { const t = (2 * Math.PI * k) / 64; pts.push([Math.cos(t), Math.sin(t), 0]); }
  const sc = makeScene({ segs: polylineToSegs(pts, 1, true) });
  assert.equal(wireNearSurface(sc, { shape: 'ellipse', c: [0, 0, 0], a: 1.5, b: 1.5, theta: 0, phi: 0 }, 0.03), true);
  assert.equal(wireNearSurface(sc, { shape: 'ellipse', c: [0, 0, 0.3], a: 1.5, b: 1.5, theta: 0, phi: 0 }, 0.03), false);
  assert.equal(wireNearSurface(sc, { shape: 'ellipse', c: [1, 0, 0], a: 0.5, b: 0.5, theta: 90, phi: 90 }, 0.03), false);
});
