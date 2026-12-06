// charge.js — 시험 전하 궤적 (설계서 3.8, M8). 브라우저와 Node 양쪽에서 돈다 (테스트: test/charge.test.js).
// 정자기장에서는 F = q v × B. 보리스(Boris) 방식은 자기력만 있을 때 속력 |v|를 정확히(반올림 오차까지) 보존한다.
// 전류 끄기·켜기(3.9) 동안에는 유도 전기장 E = −∂A/∂t도 더한다.
//
// 상태 s = { x: [3], v: [3] }. v는 반 걸음 어긋난 속도(도약 개구리 방식): x(n+1) = x(n) + v(n+½)·dt.
// Bfn(x, y, z, out) → out[0..2] = B.  qm = q/m.

const _B = [0, 0, 0], _E = [0, 0, 0], _AB = new Float64Array(6);

// 보리스 한 걸음 (B, E는 x(n)에서의 값). E 반 걸음 차기 → B 둘레 회전 → E 반 걸음 차기.
//   v⁻ = v + (q/m)E dt/2, t = (q/m)B dt/2, v′ = v⁻ + v⁻×t, v⁺ = v⁻ + v′×(2t/(1+t²)), v = v⁺ + (q/m)E dt/2.
// E = 0이면 속력 |v|를 정확히 보존한다.
function borisCore(s, dt, qm, B, E) {
  const e = 0.5 * qm * dt;
  let vx = s.v[0], vy = s.v[1], vz = s.v[2];
  if (E) { vx += e * E[0]; vy += e * E[1]; vz += e * E[2]; }
  const tx = e * B[0], ty = e * B[1], tz = e * B[2];
  const k = 2 / (1 + tx * tx + ty * ty + tz * tz);
  const px = vx + (vy * tz - vz * ty), py = vy + (vz * tx - vx * tz), pz = vz + (vx * ty - vy * tx);
  vx += k * (py * tz - pz * ty); vy += k * (pz * tx - px * tz); vz += k * (px * ty - py * tx);
  if (E) { vx += e * E[0]; vy += e * E[1]; vz += e * E[2]; }
  s.v[0] = vx; s.v[1] = vy; s.v[2] = vz;
  s.x[0] += vx * dt; s.x[1] += vy * dt; s.x[2] += vz * dt;
}

// 정자기장만: Bfn(x, y, z, out) → out[0..2] = B
export function borisStep(Bfn, s, dt, qm, B = _B) {
  Bfn(s.x[0], s.x[1], s.x[2], B);
  borisCore(s, dt, qm, B, null);
  return B;
}

// 전류 끄기·켜기 (3.9): 모든 전류가 I₀·f(t)로 바뀐다. dir = −1 끄기(f: 1 → 0), +1 켜기(f: 0 → 1). τ = 걸리는 시간.
// f = ½(1 ± cos πt/τ). 반환 [f, df/dt].
export function rampF(t, tau, dir) {
  const u = Math.min(1, Math.max(0, t / tau));
  const c = Math.cos(Math.PI * u), sn = Math.sin(Math.PI * u);
  const f = dir < 0 ? 0.5 * (1 + c) : 0.5 * (1 - c);
  const fd = u > 0 && u < 1 ? (dir < 0 ? -1 : 1) * 0.5 * Math.PI * sn / tau : 0;
  return [f, fd];
}

// 전류가 f배일 때 한 걸음. ABfn(x, y, z, out6): 전류가 다 흐를 때의 A(쿨롱 게이지, 게이지 언덕 없이)와 B.
// B(t) = f·B, E = −∂A/∂t = −ḟ·A. 게이지 붓의 ∇λ는 시간에 안 변하므로 E에 들어가지 않는다 (A′가 아니라 A).
// f, fdot은 걸음 가운데 시각의 값을 넘긴다. 반환: 이 걸음에서 쓴 E (out 배열)
export function rampStep(ABfn, s, dt, qm, f, fdot) {
  ABfn(s.x[0], s.x[1], s.x[2], _AB);
  _B[0] = f * _AB[3]; _B[1] = f * _AB[4]; _B[2] = f * _AB[5];
  _E[0] = -fdot * _AB[0]; _E[1] = -fdot * _AB[1]; _E[2] = -fdot * _AB[2];
  borisCore(s, dt, qm, _B, _E);
  return _E;
}

// 시간 간격: 그 자리의 자이로 진동수 ω = |q/m|·|B|에 맞춰 ω·dt ≤ 0.05 (3.8). 한 걸음 이동 거리도 maxLen 이하로.
export function stepSize(Bmag, qm, speed, { maxDt = 0.02, maxLen = 0.02, omegaDt = 0.05 } = {}) {
  let dt = maxDt;
  const w = Math.abs(qm) * Bmag;
  if (w > 0) dt = Math.min(dt, omegaDt / w);
  if (speed > 0) dt = Math.min(dt, maxLen / speed);
  return dt;
}

// 점에서 가장 가까운 도선 조각까지의 거리 (segs: physics.js [ax,ay,az,bx,by,bz,I]*n)
export function wireDistance(segs, x, y, z) {
  let best = Infinity;
  for (let o = 0; o < segs.length; o += 7) {
    const ax = segs[o], ay = segs[o + 1], az = segs[o + 2];
    const dx = segs[o + 3] - ax, dy = segs[o + 4] - ay, dz = segs[o + 5] - az;
    const L2 = dx * dx + dy * dy + dz * dz;
    let t = L2 > 0 ? ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = x - ax - t * dx, ey = y - ay - t * dy, ez = z - az - t * dz;
    const d = ex * ex + ey * ey + ez * ez;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

// 무한장 솔레노이드 벽(감은 도선 면)까지의 거리 (sols: physics.js [cx,cy,cz,ax,ay,az,R,nI]*n, 축은 단위벡터)
export function solenoidWallDistance(sols, x, y, z) {
  let best = Infinity;
  for (let o = 0; o < sols.length; o += 8) {
    const rx = x - sols[o], ry = y - sols[o + 1], rz = z - sols[o + 2];
    const ax = sols[o + 3], ay = sols[o + 4], az = sols[o + 5];
    const p = rx * ax + ry * ay + rz * az;
    const rho = Math.hypot(rx - p * ax, ry - p * ay, rz - p * az);
    best = Math.min(best, Math.abs(rho - sols[o + 6]));
  }
  return best;
}
