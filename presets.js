// presets.js — 프리셋 도선 형상 (설계서 4절). 프리셋은 도선 형상과 기본 단면·레이어만 정한다.
// 도선: { points: [[x,y,z], ...], closed: true, I }  (닫힌 고리만 쓴다: 3.5 전류 보존 규칙)
import { loopBasis } from './physics.js';

export const SEG_STRIDE = 7;

// 닫힌 꺾은선 목록을 physics.js 조각 배열로 바꾼다.
export function wiresToSegments(wires) {
  let n = 0;
  wires = wires.filter((w) => !w.displayOnly); // 그리기 전용 도선은 계산에서 뺀다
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

// 프리셋의 해석해 솔레노이드 목록을 physics.js 배열로
export function presetSolenoids(preset, opt) {
  const list = preset.solenoids ? preset.solenoids(opt) : [];
  return new Float64Array(list.flat());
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

// ---------------------------------------------------------------- 샌드박스 도형 도선 (4절, M6)
// 도형: { type: 'ellipse' | 'rect' | 'line', c: [x,y,z], a, b, theta, phi, I }
//   theta, phi(도) = 고리 법선(직선 도선은 도선 방향). 고리 도구·단면과 같은 약속(physics.js loopBasis).
//   ellipse: 반지름 a(u 방향), b(v 방향).  rect: 가로 2a × 세로 2b.  전류는 법선 둘레 오른손 방향이 +.
//   line: c를 지나 법선 방향으로 뻗은 아주 긴 직선. 먼 곳(u 방향)에서 되돌아와 닫는다(3.5).
export const SANDBOX_DEFAULT = [
  { type: 'ellipse', c: [0, 0, 0], a: 1, b: 0.6, theta: 0, phi: 0, I: 1 },
  { type: 'line', c: [1.7, 0, 0], a: 1, b: 1, theta: 0, phi: 0, I: 1 },
];
export function sandboxWire(sh, nEllipse = 64) {
  const { n, u, v } = loopBasis(sh);
  const at = (p, q, r = 0) => [0, 1, 2].map((k) => sh.c[k] + p * u[k] + q * v[k] + r * n[k]);
  if (sh.type === 'line') {
    const H = 1000, far = 4000;
    return { points: [at(0, 0, -H), at(0, 0, H), at(far, 0, H), at(far, 0, -H)], closed: true, I: sh.I };
  }
  if (sh.type === 'rect') {
    return { points: [at(sh.a, -sh.b), at(sh.a, sh.b), at(-sh.a, sh.b), at(-sh.a, -sh.b)], closed: true, I: sh.I };
  }
  const points = [];
  for (let k = 0; k < nEllipse; k++) {
    const t = (2 * Math.PI * k) / nEllipse;
    points.push(at(sh.a * Math.cos(t), sh.b * Math.sin(t)));
  }
  return { points, closed: true, I: sh.I };
}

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
    // 고리 도구 기본 위치: 도선 고리와 같은 면에 두면 면 적분이 도선을 스쳐 부정확하다. 조금 띄워 둔다 (보이기 여부는 그대로).
    loop: { shape: 'circle', c: [0, 0, 0.4], a: 0.7, theta: 0, phi: 0 },
    section: SECTION_XY,
    layers: { aArrow: true, bArrow: false, color: 'Bn' },
  },
  {
    key: 'solenoid',
    name: '솔레노이드',
    // 기본은 무한장 솔레노이드(해석해, physics.js addSolenoidAB): 바깥 B가 정확히 0.
    // 옵션 finite: 고리 20개를 쌓은 유한 솔레노이드(조각 합). 바깥에 되돌이 자기장이 남는다.
    options: { finite: false },
    build(opt) {
      const R = 0.6, nPerLen = 20 / 3;
      if (opt.finite) {
        const N = 20, len = 3, wires = [];
        for (let k = 0; k < N; k++) wires.push(ring(R, -len / 2 + (len * (k + 0.5)) / N, 64, 1));
        return wires;
      }
      // 그리기 전용 고리: 화면 상자 높이만큼 같은 간격으로 (계산에는 쓰지 않는다)
      // 그림은 실제 감은 수보다 성기게(간격 0.3): 촘촘하면 안쪽 단면이 가려진다
      const H = 4.5, gap = 0.3, wires = [];
      const count = Math.floor((2 * H) / gap);
      for (let k = 0; k < count; k++) {
        const w = ring(R, -H + (k + 0.5) * gap, 48, 1);
        w.displayOnly = true;
        wires.push(w);
      }
      return wires;
    },
    // [cx, cy, cz, ax, ay, az, R, nI] (physics.js SOL_STRIDE)
    solenoids(opt) {
      return opt.finite ? [] : [[0, 0, 0, 0, 0, 1, 0.6, 20 / 3]];
    },
    section: SECTION_XY,
    layers: { aArrow: true, bArrow: false, color: 'Bn' },
    // 6번 장면(아하로노프-봄): 솔레노이드 바깥 고리 (B = 0인 곳). ∮A·dl = 내부 선속
    loop: { show: true, shape: 'circle', c: [0, 0, 0], a: 1.5, theta: 0, phi: 0 },
    wireOpacity: 0.4, // 고리가 많아 단면을 가리기 쉬워 처음엔 흐리게 (슬라이더로 조절)
  },
  {
    key: 'helmholtz',
    name: '헬름홀츠 코일',
    build() { return [ring(1, -0.5, 64, 1), ring(1, 0.5, 64, 1)]; },
    section: SECTION_ZX,
    layers: { aArrow: false, bArrow: true, color: 'none' },
  },
  {
    key: 'sandbox',
    name: '샌드박스',
    // 사용자가 놓은 도형 도선 (state.options.sandbox). 프리셋을 오가도 목록은 남는다.
    build(opt) { return (opt.sandbox || SANDBOX_DEFAULT).map((sh) => sandboxWire(sh)); },
    section: SECTION_XY,
    layers: { aArrow: true, bArrow: false, color: 'Bn' },
  },
];
