// charge.js — 시험 전하 궤적 (설계서 3.8, M8). 브라우저와 Node 양쪽에서 돈다 (테스트: test/charge.test.js).
// 정자기장만 있으므로 F = q v × B. 보리스(Boris) 방식은 자기력만 있을 때 속력 |v|를 정확히(반올림 오차까지) 보존한다.
//
// 상태 s = { x: [3], v: [3] }. v는 반 걸음 어긋난 속도(도약 개구리 방식): x(n+1) = x(n) + v(n+½)·dt.
// Bfn(x, y, z, out) → out[0..2] = B.  qm = q/m.

const _B = [0, 0, 0];

// 보리스 한 걸음. E = 0: v⁻ = v, t = (q/m)B dt/2, v′ = v⁻ + v⁻×t, v⁺ = v⁻ + v′×(2t/(1+t²)).
export function borisStep(Bfn, s, dt, qm, B = _B) {
  Bfn(s.x[0], s.x[1], s.x[2], B);
  const h = 0.5 * qm * dt;
  const tx = h * B[0], ty = h * B[1], tz = h * B[2];
  const t2 = tx * tx + ty * ty + tz * tz;
  const k = 2 / (1 + t2);
  const [vx, vy, vz] = s.v;
  // v′ = v + v × t
  const px = vx + (vy * tz - vz * ty), py = vy + (vz * tx - vx * tz), pz = vz + (vx * ty - vy * tx);
  // v⁺ = v + v′ × s,  s = k t
  const nx = vx + k * (py * tz - pz * ty), ny = vy + k * (pz * tx - px * tz), nz = vz + k * (px * ty - py * tx);
  s.v[0] = nx; s.v[1] = ny; s.v[2] = nz;
  s.x[0] += nx * dt; s.x[1] += ny * dt; s.x[2] += nz * dt;
  return B;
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
