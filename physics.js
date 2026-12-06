// physics.js — 설계서 3절 계산부 (M1: 3.1, 3.2)
// 단위: μ0/4π = 1, 전류 I는 무차원.
// ES 모듈: 브라우저(메인·워커)와 Node 양쪽에서 그대로 import 한다.
//
// 도선 표현: Float64Array 평탄 배열, 조각당 7개 값
//   [ax, ay, az, bx, by, bz, I,  ax, ay, ...]
// 전류는 a → b 방향으로 흐른다.

export const SEG_STRIDE = 7;
export const DEFAULT_EPS = 1e-3; // 도선 반지름 ε (3.1, 3.2의 자르기)

// 3.1: A = I û ln((Ra+Rb+L)/(Ra+Rb−L)).
// 같은 식을 asinh 꼴로 계산한다: ln((Ra+Rb+L)/(Ra+Rb−L)) = asinh(ta/ρ) − asinh(tb/ρ),
//   ta = û·(r−a), tb = û·(r−b), ρ = |û×(r−a)| (장점에서 조각 직선까지 거리).
// 이유 두 가지:
//  (1) 긴 조각(길이 2000의 "무한 도선")에서 Ra+Rb−L ≈ ρ²/H 라 빼기에서 자릿수가 크게 날아간다.
//  (2) 자르기를 3.2와 같은 기준(ρ < ε, 즉 도선 반지름)으로 맞춘다. 도선 안에서는
//      반지름 ε 도선에 전류가 고르게 흐르는 모형을 쓰고, A와 B가 같은 모형을 따르게 해서
//      도선 안에서도 ∇×A = B가 성립한다(테스트 참고).
//      설계서 원안 "Ra+Rb−L < ε 이면 ε"는 길이 L 조각에서 실제 거리 ρ ≈ √(εL/2)까지 잘라 버린다
//      (L=2000, ε=1e−3이면 ρ ≈ 1까지 A가 틀어짐).
// 모든 조각의 합을 out[0..2]에 쓴다. 할당 없음.
export function fieldA(segs, x, y, z, out, eps = DEFAULT_EPS) {
  let Ax = 0, Ay = 0, Az = 0;
  const eps2 = eps * eps;
  const n = segs.length;
  for (let i = 0; i < n; i += SEG_STRIDE) {
    const ax = segs[i], ay = segs[i + 1], az = segs[i + 2];
    const I = segs[i + 6];
    let ux = segs[i + 3] - ax, uy = segs[i + 4] - ay, uz = segs[i + 5] - az;
    const L = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (L === 0 || I === 0) continue;
    ux /= L; uy /= L; uz /= L;
    const dx = x - ax, dy = y - ay, dz = z - az; // r − a
    const ta = ux * dx + uy * dy + uz * dz;
    const tb = ta - L;
    const cx = uy * dz - uz * dy;
    const cy = uz * dx - ux * dz;
    const cz = ux * dy - uy * dx;
    const rho2true = cx * cx + cy * cy + cz * cz;
    let f;
    if (rho2true >= eps2) {
      const rho = Math.sqrt(rho2true);
      f = I * (Math.asinh(ta / rho) - Math.asinh(tb / rho));
    } else {
      // 도선 안(ρ < ε): 반지름 ε 도선에 전류가 고르게 흐르는 모형. ρ = ε 값에
      // I·g·(1 − ρ²/ε²)/2 를 더해 ∇×A가 fieldB의 안쪽 값과 맞게 한다.
      const Ra = Math.sqrt(ta * ta + rho2true), Rb = Math.sqrt(tb * tb + rho2true);
      const g = (Ra > 0 ? ta / Ra : 0) - (Rb > 0 ? tb / Rb : 0);
      f = I * (Math.asinh(ta / eps) - Math.asinh(tb / eps) + 0.5 * g * (1 - rho2true / eps2));
    }
    Ax += f * ux; Ay += f * uy; Az += f * uz;
  }
  out[0] = Ax; out[1] = Ay; out[2] = Az;
  return out;
}

// 3.2: B = I (û×d)/ρ² · (û·(r−a)/Ra − û·(r−b)/Rb), d = r − a.
// ρ < ε(도선 안)이면 분모 ρ²만 ε²로 바꾸고 분자 û×d는 그대로 둔다. 그러면 |B|가 ρ에 비례해
// 반지름 ε 도선에 전류가 고르게 흐를 때의 안쪽 장(긴 도선에서 2Iρ/ε²)이 된다.
export function fieldB(segs, x, y, z, out, eps = DEFAULT_EPS) {
  let Bx = 0, By = 0, Bz = 0;
  const eps2 = eps * eps;
  const n = segs.length;
  for (let i = 0; i < n; i += SEG_STRIDE) {
    const ax = segs[i], ay = segs[i + 1], az = segs[i + 2];
    const bx = segs[i + 3], by = segs[i + 4], bz = segs[i + 5];
    const I = segs[i + 6];
    let ux = bx - ax, uy = by - ay, uz = bz - az;
    const L = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (L === 0 || I === 0) continue;
    ux /= L; uy /= L; uz /= L;
    const dx = x - ax, dy = y - ay, dz = z - az;      // r − a
    const ex = x - bx, ey = y - by, ez = z - bz;      // r − b
    const Ra = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const Rb = Math.sqrt(ex * ex + ey * ey + ez * ez);
    // û × d
    const cx = uy * dz - uz * dy;
    const cy = uz * dx - ux * dz;
    const cz = ux * dy - uy * dx;
    let rho2 = cx * cx + cy * cy + cz * cz;
    if (rho2 < eps2) rho2 = eps2;
    const ta = Ra > 0 ? (ux * dx + uy * dy + uz * dz) / Ra : 0;
    const tb = Rb > 0 ? (ux * ex + uy * ey + uz * ez) / Rb : 0;
    const f = I * (ta - tb) / rho2;
    Bx += f * cx; By += f * cy; Bz += f * cz;
  }
  out[0] = Bx; out[1] = By; out[2] = Bz;
  return out;
}

// A와 B를 한 번의 조각 순회로 같이 계산한다(격자 계산용). out[0..2] = A, out[3..5] = B.
// 식과 자르기는 fieldA, fieldB와 같다.
export function fieldAB(segs, x, y, z, out, eps = DEFAULT_EPS) {
  let Ax = 0, Ay = 0, Az = 0, Bx = 0, By = 0, Bz = 0;
  const eps2 = eps * eps;
  const n = segs.length;
  for (let i = 0; i < n; i += SEG_STRIDE) {
    const ax = segs[i], ay = segs[i + 1], az = segs[i + 2];
    const I = segs[i + 6];
    let ux = segs[i + 3] - ax, uy = segs[i + 4] - ay, uz = segs[i + 5] - az;
    const L = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (L === 0 || I === 0) continue;
    ux /= L; uy /= L; uz /= L;
    const dx = x - ax, dy = y - ay, dz = z - az;
    const ta = ux * dx + uy * dy + uz * dz;
    const tb = ta - L;
    const cx = uy * dz - uz * dy;
    const cy = uz * dx - ux * dz;
    const cz = ux * dy - uy * dx;
    const rho2true = cx * cx + cy * cy + cz * cz;
    const inside = rho2true < eps2;
    const rho2 = inside ? eps2 : rho2true;
    const rho = Math.sqrt(rho2);
    const Ra = Math.sqrt(ta * ta + rho2true);
    const Rb = Math.sqrt(tb * tb + rho2true);
    const g = (Ra > 0 ? ta / Ra : 0) - (Rb > 0 ? tb / Rb : 0);
    let fA = I * (Math.asinh(ta / rho) - Math.asinh(tb / rho));
    if (inside) fA += 0.5 * I * g * (1 - rho2true / eps2);
    Ax += fA * ux; Ay += fA * uy; Az += fA * uz;
    const fB = I * g / rho2;
    Bx += fB * cx; By += fB * cy; Bz += fB * cz;
  }
  out[0] = Ax; out[1] = Ay; out[2] = Az;
  out[3] = Bx; out[4] = By; out[5] = Bz;
  return out;
}

// 꼭짓점 목록 [[x,y,z], ...]을 조각 배열로. closed면 마지막→처음 조각을 붙인다(3.5 전류 보존).
export function polylineToSegs(points, I = 1, closed = true) {
  const m = points.length;
  const count = closed ? m : m - 1;
  const segs = new Float64Array(count * SEG_STRIDE);
  for (let k = 0; k < count; k++) {
    const p = points[k], q = points[(k + 1) % m];
    segs.set([p[0], p[1], p[2], q[0], q[1], q[2], I], k * SEG_STRIDE);
  }
  return segs;
}

// 여러 조각 배열을 하나로 합친다.
export function concatSegs(...list) {
  let len = 0;
  for (const s of list) len += s.length;
  const out = new Float64Array(len);
  let o = 0;
  for (const s of list) { out.set(s, o); o += s.length; }
  return out;
}

// ---------------------------------------------------------------------------
// 무한장 솔레노이드 (해석해). 조각 합으로는 끝이 있는 솔레노이드만 만들 수 있어 바깥에 되돌이 자기장이 남는다.
// 아하로노프-봄 장면(1절 6번)에서 "바깥 B = 0"을 정확히 보이려고 닫힌 식을 따로 둔다.
// 표현: Float64Array, 솔레노이드당 8개 [cx, cy, cz, ax, ay, az, R, nI]
//   (c: 축 위 한 점, a: 축 방향 단위벡터, R: 반지름, nI: 단위 길이당 감은 수 × 전류. a 방향으로 오른손 감기)
// μ0 = 4π (μ0/4π = 1 단위).
//   안쪽 s < R:  A = (μ0 nI s / 2) φ̂,       B = μ0 nI â
//   바깥 s > R:  A = (μ0 nI R² / (2s)) φ̂,   B = 0
// A는 쿨롱 게이지(∇·A = 0)를 만족한다(φ̂ 방향이고 크기가 s에만 의존). 전류(φ̂ 방향 면전류)도 보존된다(3.5).
// 장은 선형이라 조각 도선의 장에 그대로 더하면 된다.
export const SOL_STRIDE = 8;

// out[0..2] += A, out[3..5] += B
export function addSolenoidAB(sols, x, y, z, out) {
  const n = sols.length;
  const mu0 = 4 * Math.PI;
  for (let i = 0; i < n; i += SOL_STRIDE) {
    const ax = sols[i + 3], ay = sols[i + 4], az = sols[i + 5];
    const R = sols[i + 6], nI = sols[i + 7];
    const dx = x - sols[i], dy = y - sols[i + 1], dz = z - sols[i + 2];
    const t = ax * dx + ay * dy + az * dz;
    // 축에서 장점까지의 수직 벡터 ρ
    const px = dx - t * ax, py = dy - t * ay, pz = dz - t * az;
    const s2 = px * px + py * py + pz * pz;
    const s = Math.sqrt(s2);
    if (s < R) {
      // A = (μ0 nI / 2) (â × ρ)   (크기 μ0 nI s / 2, φ̂ 방향)
      const k = (mu0 * nI) / 2;
      out[0] += k * (ay * pz - az * py);
      out[1] += k * (az * px - ax * pz);
      out[2] += k * (ax * py - ay * px);
      out[3] += mu0 * nI * ax; out[4] += mu0 * nI * ay; out[5] += mu0 * nI * az;
    } else {
      // A = (μ0 nI R² / 2) (â × ρ) / s²
      const k = (mu0 * nI * R * R) / (2 * s2);
      out[0] += k * (ay * pz - az * py);
      out[1] += k * (az * px - ax * pz);
      out[2] += k * (ax * py - ay * px);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3.6 게이지 변환: λ = Σ k exp(−|r−c|²/(2w²))  (3D 가우스 언덕들의 합)
// 표현: Float64Array, 언덕당 5개 [cx, cy, cz, k, w]
// A′ = A + ∇λ, ∇·A′ = ∇·A + ∇²λ. λ는 시간에 안 변하므로 V는 그대로(정적 게이지 변환).
export const HILL_STRIDE = 5;

// 언덕은 중심에서 6w 밖이면 exp(−18) ≈ 1.5e−8 이라 건너뛴다(계산량 절약, 상대 1e−8 이하).
const HILL_CUT2 = 36;

export function lambdaAt(hills, x, y, z) {
  let s = 0;
  for (let i = 0; i < hills.length; i += HILL_STRIDE) {
    const dx = x - hills[i], dy = y - hills[i + 1], dz = z - hills[i + 2];
    const w2 = hills[i + 4] * hills[i + 4];
    const q = (dx * dx + dy * dy + dz * dz) / w2;
    if (q > HILL_CUT2) continue;
    s += hills[i + 3] * Math.exp(-0.5 * q);
  }
  return s;
}

// out[0..2] += ∇λ.   ∇λ = −λ_i (r − c_i)/w_i²
export function addGradLambda(hills, x, y, z, out) {
  for (let i = 0; i < hills.length; i += HILL_STRIDE) {
    const dx = x - hills[i], dy = y - hills[i + 1], dz = z - hills[i + 2];
    const w2 = hills[i + 4] * hills[i + 4];
    const q = (dx * dx + dy * dy + dz * dz) / w2;
    if (q > HILL_CUT2) continue;
    const f = -hills[i + 3] * Math.exp(-0.5 * q) / w2;
    out[0] += f * dx; out[1] += f * dy; out[2] += f * dz;
  }
  return out;
}

// ∇²λ = λ_i (|r−c|²/w⁴ − 3/w²)
export function laplacianLambda(hills, x, y, z) {
  let s = 0;
  for (let i = 0; i < hills.length; i += HILL_STRIDE) {
    const dx = x - hills[i], dy = y - hills[i + 1], dz = z - hills[i + 2];
    const w2 = hills[i + 4] * hills[i + 4];
    const q = (dx * dx + dy * dy + dz * dz) / w2;
    if (q > HILL_CUT2) continue;
    s += hills[i + 3] * Math.exp(-0.5 * q) * (q - 3) / w2;
  }
  return s;
}

// ---------------------------------------------------------------------------
// 장면: 조각 도선 + 무한장 솔레노이드 + 게이지 언덕을 한데 묶는다.
//   { segs, sols, hills, eps }  (없는 것은 길이 0 배열)
// 화면과 경로 적분은 모두 이 함수들을 부른다.
const EMPTY = new Float64Array(0);
export function makeScene({ segs = EMPTY, sols = EMPTY, hills = EMPTY, eps = DEFAULT_EPS } = {}) {
  return { segs, sols, hills, eps };
}

// out[0..2] = A (쿨롱 게이지, 게이지 언덕 없음), out[3..5] = B
export function sceneAB0(sc, x, y, z, out) {
  if (sc.segs.length) fieldAB(sc.segs, x, y, z, out, sc.eps);
  else { out[0] = out[1] = out[2] = out[3] = out[4] = out[5] = 0; }
  if (sc.sols.length) addSolenoidAB(sc.sols, x, y, z, out);
  return out;
}

// out[0..2] = A′ = A + ∇λ, out[3..5] = B (B는 게이지와 무관, 3.2 닫힌 식)
export function sceneAB(sc, x, y, z, out) {
  sceneAB0(sc, x, y, z, out);
  if (sc.hills.length) addGradLambda(sc.hills, x, y, z, out);
  return out;
}

// out[0..2] = A′ 만 (B 계산을 건너뛴다)
const _sol6 = new Float64Array(6);
export function sceneA(sc, x, y, z, out) {
  if (sc.segs.length) fieldA(sc.segs, x, y, z, out, sc.eps);
  else { out[0] = out[1] = out[2] = 0; }
  if (sc.sols.length) {
    _sol6.fill(0);
    addSolenoidAB(sc.sols, x, y, z, _sol6);
    out[0] += _sol6[0]; out[1] += _sol6[1]; out[2] += _sol6[2];
  }
  if (sc.hills.length) addGradLambda(sc.hills, x, y, z, out);
  return out;
}

// out[0..2] = B
export function sceneB(sc, x, y, z, out) {
  if (sc.segs.length) fieldB(sc.segs, x, y, z, out, sc.eps);
  else { out[0] = out[1] = out[2] = 0; }
  if (sc.sols.length) {
    _sol6.fill(0);
    addSolenoidAB(sc.sols, x, y, z, _sol6);
    out[0] += _sol6[3]; out[1] += _sol6[4]; out[2] += _sol6[5];
  }
  return out;
}

// 3.3, 3.4: A′에서 세 방향 중심차분(±h)으로 ∇·A′와 ∇×A′를 계산한다. 점마다 A′를 6번 더 부른다.
// out = [div, curlx, curly, curlz]
const _p = new Float64Array(3), _m = new Float64Array(3);
export function numericDivCurl(sc, x, y, z, h, out) {
  // ∂/∂x
  sceneA(sc, x + h, y, z, _p); sceneA(sc, x - h, y, z, _m);
  const dxAx = _p[0] - _m[0], dxAy = _p[1] - _m[1], dxAz = _p[2] - _m[2];
  sceneA(sc, x, y + h, z, _p); sceneA(sc, x, y - h, z, _m);
  const dyAx = _p[0] - _m[0], dyAy = _p[1] - _m[1], dyAz = _p[2] - _m[2];
  sceneA(sc, x, y, z + h, _p); sceneA(sc, x, y, z - h, _m);
  const dzAx = _p[0] - _m[0], dzAy = _p[1] - _m[1], dzAz = _p[2] - _m[2];
  const k = 1 / (2 * h);
  out[0] = (dxAx + dyAy + dzAz) * k;
  out[1] = (dyAz - dzAy) * k;
  out[2] = (dzAx - dxAz) * k;
  out[3] = (dxAy - dyAx) * k;
  return out;
}

// 점이 무한장 솔레노이드 벽(반지름 R 원기둥면)에서 d 안쪽에 있는가.
// 벽에서는 B가 끊기므로(안 μ0nI, 밖 0) 중심차분 ∇×A가 맞을 수 없다. 검증과 면 적분에서 따로 다룬다.
export function nearSolenoidWall(sols, x, y, z, d) {
  for (let i = 0; i < sols.length; i += SOL_STRIDE) {
    const ax = sols[i + 3], ay = sols[i + 4], az = sols[i + 5];
    const dx = x - sols[i], dy = y - sols[i + 1], dz = z - sols[i + 2];
    const t = ax * dx + ay * dy + az * dz;
    const px = dx - t * ax, py = dy - t * ay, pz = dz - t * az;
    if (Math.abs(Math.sqrt(px * px + py * py + pz * pz) - sols[i + 6]) < d) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 3.7 경로 적분
// 경로는 매끈한 조각들의 모음. 조각 = { r(t, out), dr(t, out) }, t ∈ [0, 1].
// 각 조각을 합성 심프슨으로 적분한다(매끈한 피적분함수에서 사다리꼴보다 훨씬 정확).

// 고리: { shape: 'ellipse' | 'rect', c: [x,y,z], a, b, theta, phi }
//   theta, phi(도)는 고리 법선 n의 방향(단면과 같은 약속). u = e_θ, v = e_φ, u × v = n.
//   타원: c + a cos s u + b sin s v.  직사각형: 가로 2a(u 방향) × 세로 2b(v 방향).
//   n 둘레로 오른손 방향으로 돈다. 그래서 ∮A·dl = n 방향 선속.
export function loopBasis(loop) {
  const th = (loop.theta * Math.PI) / 180, ph = (loop.phi * Math.PI) / 180;
  const st = Math.sin(th), ct = Math.cos(th), sp = Math.sin(ph), cp = Math.cos(ph);
  return { n: [st * cp, st * sp, ct], u: [ct * cp, ct * sp, -st], v: [-sp, cp, 0] };
}

export function loopPieces(loop) {
  const { u, v } = loopBasis(loop);
  const c = loop.c, a = loop.a, b = loop.b;
  if (loop.shape === 'rect') {
    const corners = [[a, -b], [a, b], [-a, b], [-a, -b]].map(([p, q]) =>
      [c[0] + p * u[0] + q * v[0], c[1] + p * u[1] + q * v[1], c[2] + p * u[2] + q * v[2]]);
    return corners.map((P, i) => linePiece(P, corners[(i + 1) % 4]));
  }
  const T = 2 * Math.PI;
  return [{
    r(t, o) {
      const cs = Math.cos(T * t), sn = Math.sin(T * t);
      o[0] = c[0] + a * cs * u[0] + b * sn * v[0];
      o[1] = c[1] + a * cs * u[1] + b * sn * v[1];
      o[2] = c[2] + a * cs * u[2] + b * sn * v[2];
      return o;
    },
    dr(t, o) {
      const cs = Math.cos(T * t), sn = Math.sin(T * t);
      o[0] = T * (-a * sn * u[0] + b * cs * v[0]);
      o[1] = T * (-a * sn * u[1] + b * cs * v[1]);
      o[2] = T * (-a * sn * u[2] + b * cs * v[2]);
      return o;
    },
  }];
}

function linePiece(P, Q) {
  return {
    r(t, o) { for (let k = 0; k < 3; k++) o[k] = P[k] + t * (Q[k] - P[k]); return o; },
    dr(t, o) { for (let k = 0; k < 3; k++) o[k] = Q[k] - P[k]; return o; },
  };
}

// 열린 경로: { p0, m, p1 }. 곡선은 p0 → p1, t = 1/2에서 m을 지나는 2차 베지에.
// (m이 두 끝의 가운데면 직선.) 제어점 q = 2m − (p0 + p1)/2.
export function openPathPieces(path) {
  const { p0, m, p1 } = path;
  const q = [0, 1, 2].map((k) => 2 * m[k] - 0.5 * (p0[k] + p1[k]));
  return [{
    r(t, o) {
      const s = 1 - t;
      for (let k = 0; k < 3; k++) o[k] = s * s * p0[k] + 2 * s * t * q[k] + t * t * p1[k];
      return o;
    },
    dr(t, o) {
      for (let k = 0; k < 3; k++) o[k] = 2 * (1 - t) * (q[k] - p0[k]) + 2 * t * (p1[k] - q[k]);
      return o;
    },
  }];
}

// 경로 조각들을 따라 점 목록(그리기용). 조각당 n개.
export function samplePieces(pieces, n) {
  const pts = [], o = [0, 0, 0];
  for (const pc of pieces) for (let j = 0; j < n; j++) { pc.r(j / n, o); pts.push([o[0], o[1], o[2]]); }
  return pts;
}

// ∫A·dl 을 쿨롱 부분 ∫A·dl 과 게이지 부분 ∫∇λ·dl 로 나눠 돌려준다. ∫A′·dl = coulomb + gauge.
// n: 조각당 구간 수(짝수).
export function lineIntegral(sc, pieces, n = 512) {
  if (n % 2) n++;
  const A = new Float64Array(6), r = [0, 0, 0], d = [0, 0, 0];
  let coulomb = 0, gauge = 0;
  for (const pc of pieces) {
    for (let j = 0; j <= n; j++) {
      const t = j / n;
      const wgt = (j === 0 || j === n ? 1 : j % 2 ? 4 : 2) / (3 * n);
      pc.r(t, r); pc.dr(t, d);
      sceneAB0(sc, r[0], r[1], r[2], A);
      coulomb += wgt * (A[0] * d[0] + A[1] * d[1] + A[2] * d[2]);
      if (sc.hills.length) {
        A[0] = A[1] = A[2] = 0;
        addGradLambda(sc.hills, r[0], r[1], r[2], A);
        gauge += wgt * (A[0] * d[0] + A[1] * d[1] + A[2] * d[2]);
      }
    }
  }
  return { coulomb, gauge, total: coulomb + gauge };
}

// 고리가 감싸는 평면 면에서 ∫B·da (n 방향). 수치 적분(중점 규칙).
//   조각 도선의 B: 칸 가운데 한 점.
//   무한장 솔레노이드의 B: 벽(반지름 R)에서 끊기므로 벽을 걸친 칸만 4등분을 depth번 되풀이해 잘게 나누고,
//   가장 작은 칸에서는 벽까지의 거리를 직선으로 보고 칸 안쪽 비율을 센다.
// nr × nt: 타원은 (반지름 방향 × 둘레 방향), 직사각형은 (가로 × 세로) 칸 수.
export function loopFlux(sc, loop, nr = 64, nt = 128, depth = 6) {
  const { n, u, v } = loopBasis(loop);
  const c = loop.c, a = loop.a, b = loop.b;
  const B = new Float64Array(3), S = new Float64Array(6);
  const rect = loop.shape === 'rect';
  // (p, q) ∈ [0,1]² → 면 위 점. 돌려주는 값 = 넓이 밀도 |∂r/∂p × ∂r/∂q|
  const at = (p, q, o) => {
    let x, y, J;
    if (rect) { x = a * (2 * p - 1); y = b * (2 * q - 1); J = 4 * a * b; }
    else { const s = 2 * Math.PI * q; x = a * p * Math.cos(s); y = b * p * Math.sin(s); J = 2 * Math.PI * a * b * p; }
    o[0] = c[0] + x * u[0] + y * v[0];
    o[1] = c[1] + x * u[1] + y * v[1];
    o[2] = c[2] + x * u[2] + y * v[2];
    return J;
  };
  const P = [0, 0, 0], Q = [0, 0, 0];
  const sols = sc.sols, ns = sols.length / SOL_STRIDE;
  // 솔레노이드 k의 축 거리 − R (안쪽 음수)
  const wallDist = (k, x, y, z) => {
    const i = k * SOL_STRIDE;
    const ax = sols[i + 3], ay = sols[i + 4], az = sols[i + 5];
    const dx = x - sols[i], dy = y - sols[i + 1], dz = z - sols[i + 2];
    const t = ax * dx + ay * dy + az * dz;
    const px = dx - t * ax, py = dy - t * ay, pz = dz - t * az;
    return Math.sqrt(px * px + py * py + pz * pz) - sols[i + 6];
  };
  // 솔레노이드 k 안쪽의 B·n (균일)
  const inBn = (k) => {
    const i = k * SOL_STRIDE, mu0 = 4 * Math.PI;
    return mu0 * sols[i + 7] * (sols[i + 3] * n[0] + sols[i + 4] * n[1] + sols[i + 5] * n[2]);
  };
  // 칸 [p0,p1]×[q0,q1] 안에서 솔레노이드 k 안쪽 넓이
  const insideArea = (k, p0, p1, q0, q1, lvl) => {
    const pm = 0.5 * (p0 + p1), qm = 0.5 * (q0 + q1);
    const J = at(pm, qm, P);
    const area = J * (p1 - p0) * (q1 - q0);
    const dc = wallDist(k, P[0], P[1], P[2]);
    // 칸 모서리에서 거리가 가운데와 얼마나 다른지 (= 칸이 벽 방향으로 얼마나 넓은지)
    let spread = 0;
    for (const [pp, qq] of [[p0, q0], [p1, q0], [p0, q1], [p1, q1]]) {
      at(pp, qq, Q);
      spread = Math.max(spread, Math.abs(wallDist(k, Q[0], Q[1], Q[2]) - dc));
    }
    if (Math.abs(dc) > spread * 1.05 + 1e-12) return dc < 0 ? area : 0; // 벽을 걸치지 않음
    if (lvl >= depth) return area * Math.min(1, Math.max(0, 0.5 - dc / (2 * spread + 1e-300)));
    return insideArea(k, p0, pm, q0, qm, lvl + 1) + insideArea(k, pm, p1, q0, qm, lvl + 1)
      + insideArea(k, p0, pm, qm, q1, lvl + 1) + insideArea(k, pm, p1, qm, q1, lvl + 1);
  };
  let flux = 0;
  for (let i = 0; i < nr; i++) {
    for (let j = 0; j < nt; j++) {
      const p0 = i / nr, p1 = (i + 1) / nr, q0 = j / nt, q1 = (j + 1) / nt;
      if (sc.segs.length) {
        const J = at(0.5 * (p0 + p1), 0.5 * (q0 + q1), P);
        fieldB(sc.segs, P[0], P[1], P[2], B, sc.eps);
        flux += (B[0] * n[0] + B[1] * n[1] + B[2] * n[2]) * J / (nr * nt);
      }
      for (let k = 0; k < ns; k++) flux += inBn(k) * insideArea(k, p0, p1, q0, q1, 0);
    }
  }
  return flux;
}

// 조각 도선이 고리 면(평면 영역) 위에 놓여 있거나 아주 가까운가.
// 그러면 B가 면 안에서 1/ρ로 커져 부호가 바뀌므로 칸 나누기로는 ∫B·da를 맞게 셀 수 없다(면을 뚫는 도선은 괜찮다).
// tol: 면까지 거리 기준.
export function wireNearSurface(sc, loop, tol) {
  const { n, u, v } = loopBasis(loop);
  const c = loop.c, a = loop.a, b = loop.b, segs = sc.segs;
  for (let i = 0; i < segs.length; i += SEG_STRIDE) {
    if (segs[i + 6] === 0) continue;
    // 조각을 몇 점으로 나눠 확인 (조각이 면과 나란히 놓일 때만 문제가 된다)
    for (let j = 0; j <= 8; j++) {
      const t = j / 8;
      const x = segs[i] + t * (segs[i + 3] - segs[i]) - c[0];
      const y = segs[i + 1] + t * (segs[i + 4] - segs[i + 1]) - c[1];
      const z = segs[i + 2] + t * (segs[i + 5] - segs[i + 2]) - c[2];
      if (Math.abs(x * n[0] + y * n[1] + z * n[2]) > tol) continue;
      const p = (x * u[0] + y * u[1] + z * u[2]) / a, q = (x * v[0] + y * v[1] + z * v[2]) / b;
      const inside = loop.shape === 'rect' ? Math.abs(p) <= 1.02 && Math.abs(q) <= 1.02 : p * p + q * q <= 1.04;
      if (inside) {
        // 면과 거의 나란한 조각만 (면을 뚫는 조각은 B_n이 작아 괜찮다)
        const dx = segs[i + 3] - segs[i], dy = segs[i + 4] - segs[i + 1], dz = segs[i + 5] - segs[i + 2];
        const L = Math.hypot(dx, dy, dz) || 1;
        if (Math.abs(dx * n[0] + dy * n[1] + dz * n[2]) / L < 0.5) return true;
      }
    }
  }
  return false;
}
