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
