// fieldlines.js — 공간 보기용 3D 유선과 흩뿌린 점 (설계서 2.3, M5를 A 중심으로 앞당김).
// A′(게이지 언덕 포함) 또는 B를 따라가는 선을 상자 안에 고르게 깐다. 브라우저 워커와 Node 양쪽에서 돈다.
import { sceneA, sceneB } from './physics.js';

// 결정적 의사난수 (같은 장면이면 같은 그림)
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 장 함수: out[0..2]에 벡터를 쓴다. shift(상수 벡터, 게이지)를 뺀다.
export function fieldFn(sc, which, shift = null) {
  const f = which === 'B' ? sceneB : sceneA;
  return (x, y, z, out) => {
    f(sc, x, y, z, out);
    if (shift) { out[0] -= shift[0]; out[1] -= shift[1]; out[2] -= shift[2]; }
    return out;
  };
}

// 상자 겉면 점들에서 A의 평균. 평행 도선처럼 큰 상수가 얹힌 A에서 빼 줄 상수(λ = c·r 게이지).
export function boxMeanA(sc, half) {
  const out = new Float64Array(3), m = [0, 0, 0];
  let n = 0;
  const f = fieldFn(sc, 'A');
  for (const x of [-half, half]) for (const y of [-half, 0, half]) for (const z of [-half, 0, half]) {
    for (const [px, py] of [[x, y], [y, x]]) {
      f(px, py, z, out);
      m[0] += out[0]; m[1] += out[1]; m[2] += out[2]; n++;
    }
  }
  return m.map((v) => v / n);
}

// 지터 격자 점과 그 점의 장 벡터: Float32Array [x,y,z,vx,vy,vz] * n
export function jitterSamples(f, half, n, seed = 7, jitter = 0.35) {
  const R = rng(seed), out = new Float64Array(3);
  const buf = new Float32Array(n * n * n * 6);
  const step = (2 * half) / n;
  let k = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let l = 0; l < n; l++) {
    const x = -half + (i + 0.5 + (R() - 0.5) * 2 * jitter) * step;
    const y = -half + (j + 0.5 + (R() - 0.5) * 2 * jitter) * step;
    const z = -half + (l + 0.5 + (R() - 0.5) * 2 * jitter) * step;
    f(x, y, z, out);
    buf[k++] = x; buf[k++] = y; buf[k++] = z;
    buf[k++] = out[0]; buf[k++] = out[1]; buf[k++] = out[2];
  }
  return buf;
}

// 수평 층(z = zs[k]) 위 규칙 격자 n×n 점과 장 벡터: Float32Array [x,y,z,vx,vy,vz] * (n·n·층 수)
// 교과서의 2D 벡터장 그림을 몇 장 쌓은 모양. 위치를 흔들면(지터) 눈이 흐름을 못 읽는다.
export function layerSamples(f, half, n, zs) {
  const out = new Float64Array(3), buf = new Float32Array(n * n * zs.length * 6);
  const step = (2 * half) / n;
  let k = 0;
  for (const z of zs) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -half + (i + 0.5) * step, y = -half + (j + 0.5) * step;
    f(x, y, z, out);
    buf[k++] = x; buf[k++] = y; buf[k++] = z;
    buf[k++] = out[0]; buf[k++] = out[1]; buf[k++] = out[2];
  }
  return buf;
}

// 유선 깔기 (Jobard–Lefer 방식의 3D판). 영역은 반지름 half인 공.
// 후보 씨앗을 세기 순으로 훑으면서, 이미 있는 선과 간격보다 가까우면 버린다.
// 간격은 세기에 따라 넓어진다: dsep·(ref/|F|)^sepPow (최대 sepMax배). 그래서 센 곳은 촘촘하고 약한 곳은 성기다
// (B 자기력선 그림처럼 선의 밀도로도 세기가 보인다).
// 선은 다른 선에 dsep·0.5보다 가까워지거나, 상자를 나가거나, 처음 점으로 돌아오면(닫힘) 멈춘다.
// 반환: { lines: [{ pts: Float32Array(3n), mag: Float32Array(n), closed }], ref }
export function traceLines(f, {
  half = 2.4, dsep = 0.35, maxLines = 120, h = 0.04, maxSteps = 900,
  minRel = 3e-3, seedGrid = 16, seed = 11, avoid = null, sepPow = 0.5, sepMax = 3.5,
  stopNear = true, outer = half,
} = {}) {
  const R = rng(seed), v = new Float64Array(3);
  // 1) 후보 씨앗과 세기
  const cand = [];
  const step = (2 * half) / seedGrid;
  for (let i = 0; i < seedGrid; i++) for (let j = 0; j < seedGrid; j++) for (let l = 0; l < seedGrid; l++) {
    const x = -half + (i + R()) * step, y = -half + (j + R()) * step, z = -half + (l + R()) * step;
    f(x, y, z, v);
    cand.push([x, y, z, Math.hypot(v[0], v[1], v[2])]);
  }
  const mags = cand.map((c) => c[3]).sort((a, b) => a - b);
  const ref = mags[Math.floor(mags.length * 0.99)] || 1; // 기준 세기: 99% 백분위수 (도선 바로 옆 뾰족한 값 제외)
  cand.sort((a, b) => b[3] - a[3]);

  const sepAt = (m) => dsep * Math.min(sepMax, Math.max(1, Math.pow(ref / Math.max(m, 1e-30), sepPow)));
  // 2) 점 격자 (이웃 칸만 검사)
  const cell = dsep * sepMax, G = Math.ceil((2 * half) / cell) + 2;
  const grid = new Map();
  const key = (x, y, z) => {
    const i = Math.floor((x + half) / cell) + 1, j = Math.floor((y + half) / cell) + 1, l = Math.floor((z + half) / cell) + 1;
    return (i * G + j) * G + l;
  };
  const near = (x, y, z, d, self) => {
    const i0 = Math.floor((x + half) / cell) + 1, j0 = Math.floor((y + half) / cell) + 1, l0 = Math.floor((z + half) / cell) + 1;
    const d2 = d * d;
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (let l = l0 - 1; l <= l0 + 1; l++) {
      const list = grid.get((i * G + j) * G + l);
      if (!list) continue;
      for (let q = 0; q < list.length; q += 4) {
        if (list[q + 3] === self) continue;
        const dx = list[q] - x, dy = list[q + 1] - y, dz = list[q + 2] - z;
        if (dx * dx + dy * dy + dz * dz < d2) return true;
      }
    }
    return false;
  };
  const addPoint = (x, y, z, id) => {
    const k = key(x, y, z);
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(x, y, z, id);
  };

  // 방향장 (단위 벡터)과 RK4 한 걸음
  const k1 = new Float64Array(3), k2 = new Float64Array(3), k3 = new Float64Array(3), k4 = new Float64Array(3);
  const dir = (x, y, z, o, sgn) => {
    f(x, y, z, o);
    const m = Math.hypot(o[0], o[1], o[2]);
    if (!(m > ref * minRel * 0.3)) return 0;
    o[0] *= sgn / m; o[1] *= sgn / m; o[2] *= sgn / m;
    return m;
  };
  const inside = (x, y, z) => x * x + y * y + z * z <= outer * outer;

  // 한 방향으로 따라가기. 점 목록과 닫힘 여부.
  function follow(x0, y0, z0, sgn, id) {
    const P = [], M = [];
    let x = x0, y = y0, z = z0, len = 0, closed = false;
    for (let s = 0; s < maxSteps; s++) {
      if (!dir(x, y, z, k1, sgn)) break;
      if (!dir(x + 0.5 * h * k1[0], y + 0.5 * h * k1[1], z + 0.5 * h * k1[2], k2, sgn)) break;
      if (!dir(x + 0.5 * h * k2[0], y + 0.5 * h * k2[1], z + 0.5 * h * k2[2], k3, sgn)) break;
      if (!dir(x + h * k3[0], y + h * k3[1], z + h * k3[2], k4, sgn)) break;
      const nx = x + (h / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
      const ny = y + (h / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
      const nz = z + (h / 6) * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]);
      if (!inside(nx, ny, nz)) break;
      x = nx; y = ny; z = nz; len += h;
      if (avoid && avoid(x, y, z)) break;
      f(x, y, z, v);
      const mm = Math.hypot(v[0], v[1], v[2]);
      if (stopNear && near(x, y, z, 0.5 * sepAt(mm), id)) break;
      P.push(x, y, z); M.push(mm);
      if (len > 6 * h && Math.hypot(x - x0, y - y0, z - z0) < 1.05 * h) { closed = true; break; }
    }
    return { P, M, closed };
  }

  const lines = [];
  let id = 0;
  for (const [x, y, z, m] of cand) {
    if (lines.length >= maxLines) break;
    if (m < ref * minRel) break;
    if (avoid && avoid(x, y, z)) continue;
    if (x * x + y * y + z * z > half * half) continue;
    if (near(x, y, z, sepAt(m), -1)) continue;
    id++;
    const fw = follow(x, y, z, +1, id);
    let pts, mg, closed = fw.closed;
    f(x, y, z, v);
    const m0 = Math.hypot(v[0], v[1], v[2]);
    if (closed) {
      pts = [x, y, z, ...fw.P]; mg = [m0, ...fw.M];
      pts.length -= 3; mg.length -= 1; // 마지막 점 ≈ 첫 점
    } else {
      const bw = follow(x, y, z, -1, id);
      const n = bw.M.length;
      pts = []; mg = [];
      for (let q = n - 1; q >= 0; q--) { pts.push(bw.P[3 * q], bw.P[3 * q + 1], bw.P[3 * q + 2]); mg.push(bw.M[q]); }
      pts.push(x, y, z, ...fw.P); mg.push(m0, ...fw.M);
    }
    if (mg.length < 4) continue;
    for (let q = 0; q < mg.length; q++) addPoint(pts[3 * q], pts[3 * q + 1], pts[3 * q + 2], id);
    lines.push({ pts: new Float32Array(pts), mag: new Float32Array(mg), closed });
  }
  return { lines, ref };
}
