// worker.js — 단면 격자 위 A′, B 계산 (설계서 7절: 계산은 웹 워커에서).
// 여러 워커가 격자의 행을 나눠 맡는다. 카메라 회전은 이 계산을 다시 부르지 않는다.
// M3: 게이지 언덕(λ)을 더한 A′ = A + ∇λ, 요청하면 수치 미분으로 ∇·A′와 |∇×A′ − B| (3.3, 3.4).
// M4: 경로 적분 (3.7) — 고리 ∮A′·dl 과 면 ∫B·da, 열린 경로 ∫A′·dl 과 λ(끝) − λ(시작).
import {
  makeScene, sceneAB, numericDivCurl, nearSolenoidWall, lambdaAt,
  lineIntegral, loopPieces, openPathPieces, loopFlux, wireNearSurface,
} from './physics.js';
import { traceLines, fieldFn, boxMeanA, layerSamples, jitterSamples } from './fieldlines.js';

// 유선 묶음을 전송용 평평한 배열로
function packLines(res) {
  const L = res.lines;
  let n = 0;
  for (const l of L) n += l.mag.length;
  const pts = new Float32Array(n * 3), mag = new Float32Array(n), off = new Int32Array(L.length + 1), closed = new Uint8Array(L.length);
  let k = 0;
  L.forEach((l, i) => { pts.set(l.pts, k * 3); mag.set(l.mag, k); k += l.mag.length; off[i + 1] = k; closed[i] = l.closed ? 1 : 0; });
  return { pts, mag, off, closed, ref: res.ref };
}

let sc = makeScene();
let hasWires = false;
const out = new Float64Array(6);
const dc = new Float64Array(4);

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'wires') {
    sc = makeScene({ segs: m.segs, sols: m.sols || new Float64Array(0), hills: sc.hills, eps: m.eps ?? sc.eps });
    hasWires = m.segs.length > 0 || sc.sols.length > 0; // 샌드박스에서 도선을 다 지우면 장이 0
    return;
  }
  if (m.type === 'gauge') {
    sc = makeScene({ ...sc, hills: m.hills });
    return;
  }
  if (m.type === 'section') {
    const { id, origin, u, v, half, N, row0, row1, eps, deriv, h } = m;
    sc.eps = eps;
    const buf = new Float32Array((row1 - row0) * N * 6);
    // deriv: 점마다 [∇·A′, |∇×A′ − B|]. 솔레노이드 벽 근처(B가 끊기는 곳)는 오차를 NaN으로 (검증에서 뺀다)
    const dbuf = deriv ? new Float32Array((row1 - row0) * N * 2) : null;
    const step = N > 1 ? (2 * half) / (N - 1) : 0;
    let k = 0, kd = 0;
    for (let j = row0; j < row1; j++) {
      const t = -half + j * step;
      for (let i = 0; i < N; i++) {
        const s = -half + i * step;
        const x = origin[0] + s * u[0] + t * v[0];
        const y = origin[1] + s * u[1] + t * v[1];
        const z = origin[2] + s * u[2] + t * v[2];
        if (hasWires) sceneAB(sc, x, y, z, out); else out.fill(0);
        buf[k++] = out[0]; buf[k++] = out[1]; buf[k++] = out[2];
        buf[k++] = out[3]; buf[k++] = out[4]; buf[k++] = out[5];
        if (dbuf) {
          numericDivCurl(sc, x, y, z, h, dc);
          dbuf[kd++] = dc[0];
          // 오차 / |B| (그 점의 |B|가 기준값보다 작으면 기준값으로 나눈다: 메인 스레드에서)
          dbuf[kd++] = sc.sols.length && nearSolenoidWall(sc.sols, x, y, z, 2 * h)
            ? NaN
            : Math.hypot(dc[1] - out[3], dc[2] - out[4], dc[3] - out[5]);
        }
      }
    }
    const transfer = [buf.buffer];
    if (dbuf) transfer.push(dbuf.buffer);
    self.postMessage({ type: 'section', id, row0, row1, buf, dbuf }, transfer);
    return;
  }
  if (m.type === 'space') {
    // 공간 보기 (M5 앞당김): A′ 유선, B 자기력선, 흩뿌린 화살표용 점
    const t0 = performance.now();
    sc.eps = m.eps ?? sc.eps;
    const res = { type: 'space', id: m.id };
    const shift = hasWires && m.shiftA ? boxMeanA(sc, m.half) : null;
    res.shift = shift;
    const fA = fieldFn(sc, 'A', shift);
    if (hasWires) {
      res.A = packLines(traceLines(fA, { half: m.half, dsep: m.dsepA, maxLines: m.maxA, seedGrid: m.seedGrid }));
      // 자기력선은 다른 선에 가까워져도 멈추지 않고(끊김 방지) 공 바깥 1.5배까지 따라간다. 바깥 부분은 그릴 때 흐려진다.
      if (m.wantB) res.B = packLines(traceLines(fieldFn(sc, 'B'), { half: m.half, dsep: m.dsepB, maxLines: m.maxB, seedGrid: m.seedGrid, seed: 5, stopNear: false, outer: m.half * 1.5 }));
      // 화살표 배치: 'scatter' 공간 전체 지터 격자 | 'layers' 수평 층 위 규칙 격자
      // 같은 시드라서 A와 B 화살표는 같은 점에 놓인다
      const samples = (f) => (m.arrowMode === 'layers'
        ? layerSamples(f, m.arrowHalf, m.arrowsN, m.arrowZs)
        : jitterSamples(f, m.half, m.arrowsN));
      if (m.arrowsN && m.arrowsA !== false) res.arrows = samples(fA);
      if (m.arrowsN && m.arrowsB) {
        res.arrowsB = samples(fieldFn(sc, 'B'));
        // B 화살표 기준값: 점들의 |B| 95% 값 (B = 0인 곳이 대부분이면 0)
        const mags = [];
        for (let k = 0; k < res.arrowsB.length; k += 6) mags.push(Math.hypot(res.arrowsB[k + 3], res.arrowsB[k + 4], res.arrowsB[k + 5]));
        mags.sort((a, b) => a - b);
        res.refB = mags.length ? mags[Math.floor(0.95 * (mags.length - 1))] : 0;
        if (!(res.refB > 1e-9)) res.refB = mags.length ? mags[mags.length - 1] : 0;
      }
      res.arrowMode = m.arrowMode;
    }
    res.ms = performance.now() - t0;
    self.postMessage(res);
    return;
  }
  if (m.type === 'paths') {
    // 경로 적분. 조각 수에 맞춰 면 적분 칸 수를 정한다 (조각 1280개에서 ~100 ms 정도).
    const t0 = performance.now();
    const res = { type: 'paths', id: m.id };
    sc.eps = m.eps ?? sc.eps;
    if (m.loop) {
      const line = lineIntegral(sc, loopPieces(m.loop), 256);
      const nSeg = sc.segs.length / 7;
      const cells = Math.max(1024, Math.min(8192, Math.round(3e6 / Math.max(1, nSeg))));
      const nr = Math.max(16, Math.round(Math.sqrt(cells / 2)));
      const flux = loopFlux(sc, m.loop, nr, 2 * nr);
      // 칸 크기 정도 안에 면과 나란한 도선이 있으면 면 적분을 믿을 수 없다고 알린다
      const cellSize = Math.max(m.loop.a, m.loop.b) / nr;
      res.loop = { ...line, flux, cells: nr * 2 * nr, wireOnSurface: wireNearSurface(sc, m.loop, Math.max(0.01, cellSize)) };
    }
    if (m.path) {
      const line = lineIntegral(sc, openPathPieces(m.path), 256);
      const dLambda = sc.hills.length ? lambdaAt(sc.hills, ...m.path.p1) - lambdaAt(sc.hills, ...m.path.p0) : 0;
      res.path = { ...line, dLambda };
    }
    res.ms = performance.now() - t0;
    self.postMessage(res);
  }
};
