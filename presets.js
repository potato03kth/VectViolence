// presets.js — 프리셋 도선 형상 (설계서 4절). 프리셋은 도선 형상과 기본 단면·레이어만 정한다.
// 도선: { points: [[x,y,z], ...], closed: true, I }  (닫힌 고리만 쓴다: 3.5 전류 보존 규칙)

export const SEG_STRIDE = 7;

// 닫힌 꺾은선 목록을 physics.js 조각 배열로 바꾼다.
export function wiresToSegments(wires) {
  let n = 0;
  for (const w of wires) n += w.closed ? w.points.length : w.points.length - 1;
  const segs = new Float64Array(n * SEG_STRIDE);
  let o = 0;
  for (const w of wires) {
    const P = w.points, m = P.length, last = w.closed ? m : m - 1;
    for (let i = 0; i < last; i++) {
      const a = P[i], b = P[(i + 1) % m];
      segs[o++] = a[0]; segs[o++] = a[1]; segs[o++] = a[2];
      segs[o++] = b[0]; segs[o++] = b[1]; segs[o++] = b[2];
      segs[o++] = w.I;
    }
  }
  return segs;
}

function ring(R, z, n = 64, I = 1, cx = 0, cy = 0) {
  const points = [];
  for (let k = 0; k < n; k++) {
    const t = (2 * Math.PI * k) / n;
    points.push([cx + R * Math.cos(t), cy + R * Math.sin(t), z]);
  }
  return { points, closed: true, I };
}

// 무한 직선 도선 근사: z축에 나란한 길이 2H의 직선, 바깥쪽 아주 먼 곳(거리 far)에서 되돌아와 닫는다.
function longWire(x, I, H = 1000, far = 4000) {
  const s = Math.sign(x) || 1;
  const xr = x + s * far;
  return {
    points: [[x, 0, -H], [x, 0, H], [xr, 0, H], [xr, 0, -H]],
    closed: true,
    I,
  };
}

// 단면: theta(법선의 z축 기울기, 도), phi(방위각, 도), offset(법선 방향 위치)
export const SECTION_XY = { theta: 0, phi: 0, offset: 0 };
export const SECTION_YZ = { theta: 90, phi: 0, offset: 0 };
export const SECTION_ZX = { theta: 90, phi: 90, offset: 0 };

export const PRESETS = [
  {
    key: 'parallel',
    name: '평행 도선',
    options: { opposite: false },
    build(opt) {
      const d = 0.6;
      return [longWire(+d, 1), longWire(-d, opt.opposite ? -1 : 1)];
    },
    section: SECTION_XY,
    layers: { aArrow: false, bArrow: true, color: 'An' },
  },
  {
    key: 'ring',
    name: '원형 고리',
    build() { return [ring(1, 0, 64, 1)]; },
    section: SECTION_XY,
    layers: { aArrow: true, bArrow: false, color: 'Bn' },
  },
  {
    key: 'solenoid',
    name: '솔레노이드',
    build() {
      const N = 20, R = 0.6, len = 3;
      const wires = [];
      for (let k = 0; k < N; k++) wires.push(ring(R, -len / 2 + (len * (k + 0.5)) / N, 64, 1));
      return wires;
    },
    section: SECTION_XY,
    layers: { aArrow: true, bArrow: false, color: 'Bn' },
  },
  {
    key: 'helmholtz',
    name: '헬름홀츠 코일',
    build() { return [ring(1, -0.5, 64, 1), ring(1, 0.5, 64, 1)]; },
    section: SECTION_ZX,
    layers: { aArrow: false, bArrow: true, color: 'none' },
  },
];
