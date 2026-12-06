// app.js — 3D 장면과 단면 모드 (설계서 2, 4, 6.2, 7절, M2).
// 계산은 worker.js(웹 워커 여러 개)가 하고, 여기서는 그리기와 조작만 한다.
// 카메라 회전은 재계산을 부르지 않는다. 재계산은 도선·단면·격자가 바뀔 때만.
import * as THREE from './vendor/three.min.js';
import { OrbitControls } from './vendor/three.min.js';
import { PRESETS, wiresToSegments, presetSolenoids, SECTION_XY, SECTION_YZ, SECTION_ZX, SANDBOX_DEFAULT } from './presets.js';
import { loopPieces, openPathPieces, samplePieces, loopBasis, makeScene, sceneAB, sceneAB0, sceneB } from './physics.js';
import { stepSize, wireDistance, solenoidWallDistance, rampF, rampStep } from './charge.js';
import { contourThrough, contourLevels } from './contour.js';

// ---------------------------------------------------------------- 상수
const HALF = 2.5;            // 단면 사각형 반너비 (장면 단위)
const VIEW_BOX = 4.5;        // 도선을 그리는 상자 반너비 (먼 곳 되돌이 도선은 그리지 않음)
const WIRE_RADIUS = 0.022;
const EPS = 1e-3;            // 도선 반지름 ε (3.1, 3.2)
const ARROW_DECADES = 2.5;   // 화살표 불투명도: 기준값 아래 몇 자릿수까지 보이게 할지
const COLOR_DECADES = 3;     // 색: 대칭 로그 선형 구간 = vmax·10^-3
const DOT_SPACING = 0.3;
const DOT_RADIUS = 0.02;      // 도선 반지름(0.022)과 비슷하게: 화살표를 가리지 않게
const DIR_SPACING = 1.0;      // 전류 방향 화살표 간격 (애니메이션을 껐을 때)
const DOT_SPEED = 0.6;       // 전류 1일 때 점의 속도 (장면 단위/초)
const A_COLOR = new THREE.Color('#f2f2f2');
const B_COLOR = new THREE.Color('#5dff7a');
const HOME = { pos: new THREE.Vector3(4.2, -5.6, 3.4), target: new THREE.Vector3(0, 0, 0) };

const isSmall = Math.min(window.innerWidth, window.innerHeight) < 600;
// 세로 화면(폰)에서는 처음 시점을 뒤로 물려 장면이 잘리지 않게
if (window.innerWidth < window.innerHeight) HOME.pos.multiplyScalar(Math.min(1.8, 0.4 + window.innerHeight / window.innerWidth * 0.7));

// ---------------------------------------------------------------- 상태
const state = {
  view: 'space',      // 'space': A만 3D로 (기본) | 'section': 단면 모드
  space: { aLines: true, aFlow: true, aArrows: false, bLines: false, density: 2, arrowMode: 'scatter', layers: 3, layerSpan: 1.5, lineOpacity: 1, arrowOpacity: 0.85,
    bArrows: false, fog: false, fogAmount: 0.75 }, // M5 나머지: B 화살표, 깊이 흐림(안개)
  overlay: false,     // 공간 보기 위에 단면 겹쳐 보기 (설계서 2.0: 둘을 겹쳐 켤 수도 있다)
  presetIndex: 0,
  options: { opposite: false, finite: false, sandbox: JSON.parse(JSON.stringify(SANDBOX_DEFAULT)) },
  sandboxSel: 0,      // 샌드박스에서 고른 도선 번호 (M6)
  section: { ...SECTION_XY },
  layers: { aArrow: false, bArrow: true, color: 'An', plane: true },
  grid: isSmall ? 40 : 60,
  wireOpacity: 1,     // 도선 불투명도 (슬라이더). 무한장 솔레노이드는 처음 0.4
  currentAnim: true, // 전류 흐름 애니메이션 (끄면 고정 방향 화살표)
  // M3, M4 (설계서 5, 6.1절)
  mode: 'view',       // 'view': 드래그 = 카메라 회전, 'edit': 드래그 = 도구
  tool: 'brush',      // 'brush' 게이지 붓 | 'loop' 고리 | 'path' 열린 경로
  brush: { k: 2, w: 0.3 },
  hills: [],          // 게이지 언덕 [cx, cy, cz, k, w] (3.6)
  strokes: [],        // 붓질마다 찍힌 언덕 수 (되돌리기용)
  curlCheck: false,   // 수치 회전 검증 (3.3)
  loop: { show: false, shape: 'circle', c: [0, 0, 0], a: 1.5, b: 1.0, theta: 0, phi: 0 },
  path: { show: false, p0: [-1.6, -1.2, 0], m: [0, -0.6, 0], p1: [1.6, -1.2, 0] },
  // M4b (설계서 3.10): 값 읽기, A_n 등고선
  probe: true,        // 호버 값 읽기 (폰은 길게 누르기)
  contour: { all: false, n: 16, opacity: 0.8, pick: null }, // pick = 한 줄이 지나는 단면 좌표 [s, t]
  // M8 (설계서 3.8, 3.9): 시험 전하. x0, v0 = 놓은 위치와 속도. q = 부호(±1), qm = |q|/m
  charge: { placed: false, x0: [0, 0, 0], v0: [0.8, 0, 0], q: 1, qm: 0.3, speed: 1, impulse: false },
  playing: false,     // 재생/정지 (전역, Enter)
  // 전류 끄기·켜기 애니메이션 (3.9): 모든 전류 = I₀·f. ramp = { dir: −1 끄기 | +1 켜기, t, tau, start }
  current: { f: 1, ramp: null, tau: 1.5, last: null },
};
const PATH_HOME = JSON.parse(JSON.stringify(state.path));
const DERIV_H = 1e-4; // 수치 미분 간격 (3.3, 3.4)
const MAX_HILLS = 400;
const CURL_TOL = 1e-3; // 수치 회전 검증 허용치 (M3 완료 기준)

// ---------------------------------------------------------------- 지원 확인
function fail() { document.getElementById('fallback').hidden = false; }
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (e) { fail(); throw e; }

// ---------------------------------------------------------------- 장면, 카메라
const container = document.getElementById('scene');
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 1);
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.05, 200);
camera.up.set(0, 0, 1); // z축이 위 (솔레노이드·코일 축)
camera.position.copy(HOME.pos);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.minDistance = 1.5;
controls.maxDistance = 30;
controls.target.copy(HOME.target);
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
controls.update();

// 좌표축 (짧게, 흐리게): x 빨강, y 초록, z 파랑
{
  const axes = new THREE.AxesHelper(0.6);
  axes.material.transparent = true;
  axes.material.opacity = 0.6;
  scene.add(axes);
}

// ---------------------------------------------------------------- 도선 그리기
const wireGroup = new THREE.Group();
scene.add(wireGroup);
const wireMat = new THREE.MeshBasicMaterial({ color: 0xc98a52 });
const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
cylGeo.rotateX(Math.PI / 2); // 축을 z로
const dotGeo = new THREE.SphereGeometry(1, 10, 8);
const dotMat = new THREE.MeshBasicMaterial({ color: 0xfff1b0, transparent: true, opacity: 0.6, depthWrite: false });
// 전류 방향 화살표: 도선 위의 작은 원뿔, +z가 앞
const dirGeo = new THREE.ConeGeometry(0.04, 0.1, 10).rotateX(Math.PI / 2);
const dirMat = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.85 });
let dirMesh = null;
// 도선·전류 표시는 단면과 화살표 다음에 그린다(renderOrder 3): 반투명이어도 화살표에 덮이지 않고 그 위에 겹쳐 보인다.
// 단면 아래(뒤)에 있는 도선은 색 단면이 쓰는 깊이에 가려진다.
// 카메라 바로 옆(NEAR_FADE 안)의 도선·전류 표시는 흐리게: 원근 때문에 화면을 크게 가리고 방향이 엉뚱해 보인다.
const NEAR_FADE = [0.6, 1.6]; // 카메라에서의 거리: 이 안쪽은 투명 → 바깥쪽은 원래 불투명도
function addNearFade(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'varying float vCamDist;\nvoid main() {')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCamDist = -mvPosition.z;');
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'varying float vCamDist;\nvoid main() {')
      .replace('#include <opaque_fragment>',
        `#include <opaque_fragment>\ngl_FragColor.a *= smoothstep(${NEAR_FADE[0].toFixed(2)}, ${NEAR_FADE[1].toFixed(2)}, vCamDist);`);
  };
  mat.transparent = true;
}
addNearFade(wireMat); addNearFade(dotMat); addNearFade(dirMat);
function applyWireOpacity() {
  const a = state.wireOpacity;
  wireMat.opacity = a; wireMat.depthWrite = false; wireMat.needsUpdate = true; // 흐려진 가까운 도선이 뒤를 가리지 않게 깊이는 쓰지 않는다
  dotMat.opacity = 0.6 * Math.max(0.4, a);
  dirMat.opacity = Math.max(0.5, a);
}
let wireMesh = null, dotMesh = null;
let dotPaths = []; // { pts: Float32Array(3n), cum: Float32Array(n), length, closed, I, count }
let dotPhase = 0;

// 선분을 상자 [-B, B]^3 안으로 자른다 (Liang–Barsky). 없으면 null.
function clipSegment(a, b, B) {
  let t0 = 0, t1 = 1;
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  for (let k = 0; k < 3; k++) {
    for (const [p, q] of [[-d[k], a[k] + B], [d[k], B - a[k]]]) {
      if (p === 0) { if (q < 0) return null; continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
      else { if (r < t0) return null; if (r < t1) t1 = r; }
    }
  }
  return {
    a: [a[0] + t0 * d[0], a[1] + t0 * d[1], a[2] + t0 * d[2]],
    b: [a[0] + t1 * d[0], a[1] + t1 * d[1], a[2] + t1 * d[2]],
    clippedStart: t0 > 0, clippedEnd: t1 < 1,
  };
}

let lastWires = [];
function buildWires(wires) {
  lastWires = wires;
  const WR = WIRE_RADIUS * lineScale();
  if (wireMesh) { wireGroup.remove(wireMesh); wireMesh.dispose(); }
  if (dotMesh) { wireGroup.remove(dotMesh); dotMesh.dispose(); }
  // 그리기 전용 도선(무한장 솔레노이드의 고리)은 반투명하게: 안쪽 단면이 가려지지 않게
  if (dirMesh) { wireGroup.remove(dirMesh); dirMesh.dispose(); }
  applyWireOpacity();

  // 화면 상자 안의 조각을 이어 붙여 경로를 만든다.
  const pieces = [];
  dotPaths = [];
  for (const w of wires) {
    const P = w.points, m = P.length, last = w.closed ? m : m - 1;
    let path = null, allInside = true;
    const paths = [];
    for (let i = 0; i < last; i++) {
      const c = clipSegment(P[i], P[(i + 1) % m], VIEW_BOX);
      if (!c) { allInside = false; path = null; continue; }
      if (c.clippedStart || c.clippedEnd) allInside = false;
      pieces.push(c);
      if (!path || c.clippedStart) { path = [c.a]; paths.push(path); }
      path.push(c.b);
      if (c.clippedEnd) path = null;
    }
    // 열린 상태로 잘린 고리: 마지막 경로가 첫 경로로 이어지면 합친다
    if (!allInside && paths.length > 1) {
      const f = paths[0], l = paths[paths.length - 1];
      const e = l[l.length - 1], s = f[0];
      if (Math.hypot(e[0] - s[0], e[1] - s[1], e[2] - s[2]) < 1e-9) {
        paths[0] = l.concat(f.slice(1));
        paths.pop();
      }
    }
    for (const p of paths) {
      const closed = allInside && w.closed;
      if (closed) p.pop(); // 마지막 점 = 첫 점
      addDotPath(p, closed, w.I);
    }
  }

  // 조각마다 원기둥 하나 (인스턴싱)
  wireMesh = new THREE.InstancedMesh(cylGeo, wireMat, Math.max(1, pieces.length));
  wireMesh.count = pieces.length;
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), z = new THREE.Vector3(0, 0, 1);
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), dir = new THREE.Vector3(), mid = new THREE.Vector3();
  pieces.forEach((c, i) => {
    va.fromArray(c.a); vb.fromArray(c.b);
    dir.subVectors(vb, va);
    const len = dir.length();
    dir.normalize();
    q.setFromUnitVectors(z, dir);
    mid.addVectors(va, vb).multiplyScalar(0.5);
    // 이음매가 벌어지지 않게 살짝 길게
    s.set(WR, WR, len + WR * 0.8);
    mtx.compose(mid, q, s);
    wireMesh.setMatrixAt(i, mtx);
  });
  wireMesh.instanceMatrix.needsUpdate = true;
  wireMesh.renderOrder = 3;
  wireGroup.add(wireMesh);

  let nDots = 0;
  for (const p of dotPaths) nDots += p.count;
  dotMesh = new THREE.InstancedMesh(dotGeo, dotMat, Math.max(1, nDots));
  dotMesh.count = nDots;
  dotMesh.frustumCulled = false;
  dotMesh.renderOrder = 3;
  wireGroup.add(dotMesh);
  updateDots(0);

  // 애니메이션을 껐을 때 쓰는 고정 방향 화살표
  const dirs = [];
  for (const p of dotPaths) {
    const n = p.closed ? Math.max(2, Math.round(p.length / DIR_SPACING)) : Math.floor(p.length / DIR_SPACING);
    const step = p.closed ? p.length / n : DIR_SPACING;
    const start = p.closed ? 0 : (p.length - (n - 1) * step) / 2;
    for (let j = 0; j < n; j++) dirs.push([p, start + j * step]);
  }
  dirMesh = new THREE.InstancedMesh(dirGeo, dirMat, Math.max(1, dirs.length));
  dirMesh.count = dirs.length;
  const pos = new THREE.Vector3(), tan = new THREE.Vector3(), dq = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), zAxis = new THREE.Vector3(0, 0, 1), m4 = new THREE.Matrix4();
  dirs.forEach(([p, sArc], i) => {
    pathPoint(p, sArc, pos, tan);
    if (p.I < 0) tan.negate();
    dq.setFromUnitVectors(zAxis, tan);
    m4.compose(pos, dq, one);
    dirMesh.setMatrixAt(i, m4);
  });
  dirMesh.instanceMatrix.needsUpdate = true;
  dirMesh.renderOrder = 3;
  wireGroup.add(dirMesh);
  applyCurrentStyle();
}

// 경로 위 호 길이 sArc의 점과 (조각) 접선
function pathPoint(p, sArc, pos, tan) {
  let lo = 0, hi = p.segs - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (p.cum[mid] <= sArc) lo = mid; else hi = mid - 1; }
  const a = lo * 3, b = ((lo + 1) % p.n) * 3;
  const segLen = p.cum[lo + 1] - p.cum[lo];
  const t = segLen > 0 ? Math.min(1, (sArc - p.cum[lo]) / segLen) : 0;
  pos.set(
    p.pts[a] + t * (p.pts[b] - p.pts[a]),
    p.pts[a + 1] + t * (p.pts[b + 1] - p.pts[a + 1]),
    p.pts[a + 2] + t * (p.pts[b + 2] - p.pts[a + 2]),
  );
  if (tan) tan.set(p.pts[b] - p.pts[a], p.pts[b + 1] - p.pts[a + 1], p.pts[b + 2] - p.pts[a + 2]).normalize();
}

// 전류 표시: 흐르는 점(애니메이션) 또는 고정 화살표
function applyCurrentStyle() {
  if (dotMesh) dotMesh.visible = state.currentAnim;
  if (dirMesh) dirMesh.visible = !state.currentAnim;
}

function addDotPath(points, closed, I) {
  const n = points.length;
  if (n < 2 || I === 0) return;
  const pts = new Float32Array(points.flat());
  const segs = closed ? n : n - 1;
  const cum = new Float32Array(segs + 1);
  for (let i = 0; i < segs; i++) {
    const a = i * 3, b = ((i + 1) % n) * 3;
    cum[i + 1] = cum[i] + Math.hypot(pts[b] - pts[a], pts[b + 1] - pts[a + 1], pts[b + 2] - pts[a + 2]);
  }
  const length = cum[segs];
  if (length < 1e-6) return;
  const count = closed ? Math.max(1, Math.round(length / DOT_SPACING)) : Math.ceil(length / DOT_SPACING);
  dotPaths.push({ pts, cum, n, segs, length, closed, I, count, spacing: closed ? length / count : DOT_SPACING });
}

const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
function updateDots(dt) {
  if (!dotMesh || !dotMesh.visible) return;
  dotPhase += dt * DOT_SPEED * state.current.f; // 전류 끄기 중에는 느려진다
  let k = 0;
  for (const p of dotPaths) {
    const period = p.closed ? p.length : p.count * p.spacing;
    const shift = dotPhase * Math.sign(p.I) * Math.min(2, Math.abs(p.I));
    for (let j = 0; j < p.count; j++) {
      let sArc = (j * p.spacing + shift) % period;
      if (sArc < 0) sArc += period;
      const r = sArc > p.length ? 0 : DOT_RADIUS * lineScale(); // 열린 경로의 끝을 넘은 점은 숨김
      pathPoint(p, sArc, _v, null);
      _m.makeScale(r, r, r);
      _m.setPosition(_v);
      dotMesh.setMatrixAt(k++, _m);
    }
  }
  dotMesh.instanceMatrix.needsUpdate = true;
}

// 단면(색·화살표·도구)이 화면에 있는가: 단면 보기, 또는 공간 보기 + 단면 겹쳐 보기
function sectionShown() { return state.view === 'section' || state.overlay; }

// ---------------------------------------------------------------- 단면 평면
// 법선 n = (sinθcosφ, sinθsinφ, cosθ), 평면 안 기저 u = e_θ, v = e_φ (u × v = n)
function sectionBasis(sec) {
  const th = THREE.MathUtils.degToRad(sec.theta), ph = THREE.MathUtils.degToRad(sec.phi);
  const st = Math.sin(th), ct = Math.cos(th), sp = Math.sin(ph), cp = Math.cos(ph);
  const n = [st * cp, st * sp, ct];
  const u = [ct * cp, ct * sp, -st];
  const v = [-sp, cp, 0];
  const origin = [n[0] * sec.offset, n[1] * sec.offset, n[2] * sec.offset];
  return { n, u, v, origin };
}

const sectionGroup = new THREE.Group(); // 평면 좌표계: x = u, y = v, z = n
scene.add(sectionGroup);

// 색 평면
const MAX_GRID = 100;
let colorTex = null;
// 색은 격자점의 값(값/vmax ∈ [−1, 1])을 텍스처로 올려 픽셀마다 보간하고, 대칭 로그와 색표(LUT)는 셰이더에서 적용한다.
// 색을 먼저 칠하고 보간하면 부호가 바뀌는 경계(노랑↔파랑)가 격자 칸 모양 계단으로 보인다.
// s는 8비트 두 채널(상위·하위)에 나눠 담는다. 선형 보간은 채널마다 따로 해도 합이 같다(16비트 정밀도).
const LUT_N = 512;
const colorLut = new THREE.DataTexture(new Uint8Array(LUT_N * 4), LUT_N, 1, THREE.RGBAFormat);
colorLut.magFilter = THREE.LinearFilter; colorLut.minFilter = THREE.LinearFilter;
let lutFilled = false;
function fillLut() { // 색 지도(colorFor)가 아래에 정의되므로 처음 칠할 때 채운다
  const data = colorLut.image.data, rgb = [0, 0, 0];
  for (let i = 0; i < LUT_N; i++) {
    colorFor(-1 + (2 * i) / (LUT_N - 1), rgb, 0);
    data[i * 4] = rgb[0]; data[i * 4 + 1] = rgb[1]; data[i * 4 + 2] = rgb[2]; data[i * 4 + 3] = 255;
  }
  colorLut.needsUpdate = true;
  lutFilled = true;
}
const colorMat = new THREE.ShaderMaterial({
  uniforms: { map: { value: null }, lut: { value: colorLut }, opacity: { value: 0.88 } },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D map, lut;
    uniform float opacity;
    varying vec2 vUv;
    void main() {
      vec4 t = texture2D(map, vUv);
      float v = (t.r * 255.0 * 256.0 + t.g * 255.0) / 65535.0 * 2.0 - 1.0; // 값 / vmax, [−1, 1]
      // 대칭 로그 (app.js symlog와 같은 식): 값을 먼저 보간하고 색은 그다음에 정한다
      float v0 = ${Math.pow(10, -COLOR_DECADES).toExponential()};
      float s = sign(v) * log(1.0 + abs(v) / v0) / log(1.0 + 1.0 / v0);
      float x = ((s + 1.0) * 0.5 * ${LUT_N - 1}.0 + 0.5) / ${LUT_N}.0;
      gl_FragColor = vec4(texture2D(lut, vec2(x, 0.5)).rgb, opacity);   // LUT 값이 곧 화면 sRGB 값
    }`,
  transparent: true, side: THREE.DoubleSide, depthWrite: true, // 깊이를 써서 단면 뒤 도선을 가린다
  // 단면 위 화살표가 양면 어디서 봐도 보이게, 색 평면의 깊이를 살짝 뒤로 민다 (화살표는 평면과 같은 높이에 그린다)
  polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4,
});
const colorMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), colorMat);
colorMesh.renderOrder = 1;
sectionGroup.add(colorMesh);

// 색이 꺼졌을 때 보이는 옅은 판
const ghostMat = new THREE.MeshBasicMaterial({
  color: 0x8899bb, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false,
});
const ghostMesh = new THREE.Mesh(new THREE.PlaneGeometry(2 * HALF, 2 * HALF), ghostMat);
ghostMesh.renderOrder = 1;
sectionGroup.add(ghostMesh);

// 테두리
const frame = new THREE.LineLoop(
  new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-HALF, -HALF, 0), new THREE.Vector3(HALF, -HALF, 0),
    new THREE.Vector3(HALF, HALF, 0), new THREE.Vector3(-HALF, HALF, 0),
  ]),
  new THREE.LineBasicMaterial({ color: 0x9aa6bd, transparent: true, opacity: 0.55 }),
);
sectionGroup.add(frame);

// 법선 손잡이: 모서리에서 법선 방향으로 선 + 구. 끌면 단면이 법선 방향으로 움직인다.
const handle = new THREE.Group();
{
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 8).rotateX(Math.PI / 2).translate(0, 0, 0.25),
    new THREE.MeshBasicMaterial({ color: 0xdddddd }));
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 12).rotateX(Math.PI / 2).translate(0, 0, 0.56),
    new THREE.MeshBasicMaterial({ color: 0xdddddd }));
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const hit = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
  hit.name = 'handle-hit';
  handle.add(stem, cone, knob, hit);
  handle.position.set(-HALF, -HALF, 0);
}
sectionGroup.add(handle);

// 장 표시 밝기 = 전류 비율 f (전류 끄기·켜기 애니메이션, 3.9). 모든 장이 f에 비례하므로 그림도 f배로 흐려진다.
const fadeU = { value: 1 };

// 화살표 (인스턴싱, 길이 고정, 인스턴스마다 불투명도)
function arrowGeometry() {
  // 평면 안(xy)에 놓인 납작한 화살표, x 방향, 길이 1, 중심이 원점
  const w = 0.07, hw = 0.24, hl = 0.38;
  const x0 = -0.5, x1 = 0.5 - hl, x2 = 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(x0, -w); shape.lineTo(x1, -w); shape.lineTo(x1, -hw); shape.lineTo(x2, 0);
  shape.lineTo(x1, hw); shape.lineTo(x1, w); shape.lineTo(x0, w); shape.closePath();
  return new THREE.ShapeGeometry(shape);
}
const arrowGeo = arrowGeometry();
function arrowMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: color.clone() }, uFade: fadeU },
    vertexShader: /* glsl */`
      attribute float aAlpha;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 color;
      uniform float uFade;
      varying float vAlpha;
      void main() {
        if (vAlpha < 0.02) discard;
        gl_FragColor = vec4(color, vAlpha * uFade);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}
function makeArrowMesh(color, lift) {
  const geo = arrowGeo.clone();
  const alpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GRID * MAX_GRID), 1);
  alpha.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aAlpha', alpha);
  const mesh = new THREE.InstancedMesh(geo, arrowMaterial(color), MAX_GRID * MAX_GRID);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  // 화살표는 단면과 같은 높이(양면에서 보이게). 색 평면은 polygonOffset으로 깊이를 뒤로 민다.
  // A·B 화살표가 겹칠 때 그리는 순서만 lift로 나눈다 (B가 위).
  mesh.renderOrder = 2 + lift;
  sectionGroup.add(mesh);
  return mesh;
}
const aArrows = makeArrowMesh(A_COLOR, 0);
const bArrows = makeArrowMesh(B_COLOR, 0.1);

// A_n 등고선 (M4b): 단면 위 납작한 띠(사각형 인스턴싱). 1픽셀 선은 프로젝터에서 안 보인다.
const CONTOUR_ALL_COLOR = 0xfff0b0, CONTOUR_ONE_COLOR = 0xffffff;
const contourQuad = new THREE.PlaneGeometry(1, 1);
function makeContourMesh(color, max, order) {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(contourQuad, mat, max);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = order;
  mesh.userData.max = max;
  sectionGroup.add(mesh);
  return mesh;
}
let contourAll = makeContourMesh(CONTOUR_ALL_COLOR, 20000, 2.2);
let contourOne = makeContourMesh(CONTOUR_ONE_COLOR, 4000, 2.3);
// seg: 격자 번호 좌표 선분 [i0,j0,i1,j1,...] → 단면 좌표 띠
function setContourMesh(mesh, seg, spacing, width) {
  const n = seg.length / 4;
  if (n > mesh.userData.max) {
    sectionGroup.remove(mesh); mesh.dispose();
    mesh = makeContourMesh(mesh.material.color.getHex(), Math.ceil(n * 1.3), mesh.renderOrder);
  }
  const mat = mesh.instanceMatrix.array;
  let c = 0;
  for (let k = 0; k < n; k++) {
    const x0 = -HALF + seg[4 * k] * spacing, y0 = -HALF + seg[4 * k + 1] * spacing;
    const x1 = -HALF + seg[4 * k + 2] * spacing, y1 = -HALF + seg[4 * k + 3] * spacing;
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
    if (L < 1e-9) continue;
    const ex = dx / L, ey = dy / L, Lw = L + width; // 이음매가 벌어지지 않게 띠 너비만큼 길게
    const p = c * 16;
    mat[p] = ex * Lw; mat[p + 1] = ey * Lw; mat[p + 2] = 0; mat[p + 3] = 0;
    mat[p + 4] = -ey * width; mat[p + 5] = ex * width; mat[p + 6] = 0; mat[p + 7] = 0;
    mat[p + 8] = 0; mat[p + 9] = 0; mat[p + 10] = 1; mat[p + 11] = 0;
    mat[p + 12] = 0.5 * (x0 + x1); mat[p + 13] = 0.5 * (y0 + y1); mat[p + 14] = 0; mat[p + 15] = 1;
    c++;
  }
  mesh.count = c;
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

// ---------------------------------------------------------------- 게이지 언덕 표시, 고리·열린 경로 (M3, M4)
// 언덕 중심: 작은 공. k > 0 주황, k < 0 하늘. 크기는 폭 w에 비례.
const hillGeo = new THREE.SphereGeometry(1, 12, 8);
const hillMats = [
  // 언덕은 단면 위에 찍히므로 단면 색에 묻히지 않게 깊이 검사 없이 그린다
  new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.6, depthWrite: false, depthTest: false }),
  new THREE.MeshBasicMaterial({ color: 0x50b8ff, transparent: true, opacity: 0.6, depthWrite: false, depthTest: false }),
];
const hillMeshes = hillMats.map((mat) => {
  const m = new THREE.InstancedMesh(hillGeo, mat, MAX_HILLS);
  m.count = 0; m.frustumCulled = false; m.renderOrder = 3;
  scene.add(m);
  return m;
});
function buildHillMarkers() {
  const cnt = [0, 0];
  const mtx = new THREE.Matrix4();
  for (const h of state.hills) {
    const which = h[3] >= 0 ? 0 : 1;
    const r = 0.03 + 0.05 * h[4];
    mtx.makeScale(r, r, r);
    mtx.setPosition(h[0], h[1], h[2]);
    hillMeshes[which].setMatrixAt(cnt[which]++, mtx);
  }
  hillMeshes.forEach((m, i) => { m.count = cnt[i]; m.instanceMatrix.needsUpdate = true; });
}

// 굵은 선(원기둥 이어 붙이기). 프로젝터에서 1픽셀 선은 안 보인다.
const TUBE_MAX = 600;
function makeTube(color, radius) {
  const mat = new THREE.MeshBasicMaterial({ color });
  const mesh = new THREE.InstancedMesh(cylGeo, mat, TUBE_MAX);
  mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 3;
  mesh.userData.radius = radius;
  scene.add(mesh);
  return mesh;
}
function setTube(mesh, pts, closed) {
  const r = mesh.userData.radius * lineScale();
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), mid = new THREE.Vector3(), z = new THREE.Vector3(0, 0, 1);
  const n = closed ? pts.length : pts.length - 1;
  let c = 0;
  const cap = mesh.instanceMatrix.count;
  for (let i = 0; i < n && c < cap; i++) {
    a.fromArray(pts[i]); b.fromArray(pts[(i + 1) % pts.length]);
    d.subVectors(b, a);
    const len = d.length();
    if (len < 1e-9) continue;
    q.setFromUnitVectors(z, d.multiplyScalar(1 / len));
    mid.addVectors(a, b).multiplyScalar(0.5);
    sc.set(r, r, len + r * 0.8);
    mtx.compose(mid, q, sc);
    mesh.setMatrixAt(c++, mtx);
  }
  mesh.count = c;
  mesh.instanceMatrix.needsUpdate = true;
}
// 방향 표시 원뿔 (경로를 도는 방향 = 적분 방향)
function makeCones(color, count) {
  const geo = new THREE.ConeGeometry(0.06, 0.18, 12).rotateX(Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color }), count);
  mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 3;
  scene.add(mesh);
  return mesh;
}
function setCones(mesh, pieces, fractions) {
  const o = [0, 0, 0], d = [0, 0, 0], pos = new THREE.Vector3(), dir = new THREE.Vector3(), q = new THREE.Quaternion();
  const z = new THREE.Vector3(0, 0, 1), one = new THREE.Vector3(1, 1, 1), m = new THREE.Matrix4();
  let c = 0;
  for (const f of fractions) {
    const x = f * pieces.length, k = Math.min(pieces.length - 1, Math.floor(x));
    pieces[k].r(x - k, o); pieces[k].dr(x - k, d);
    pos.fromArray(o); dir.fromArray(d).normalize();
    q.setFromUnitVectors(z, dir);
    m.compose(pos, q, one);
    mesh.setMatrixAt(c++, m);
  }
  mesh.count = c;
  mesh.instanceMatrix.needsUpdate = true;
}
function makeKnob(color, radius) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 12), new THREE.MeshBasicMaterial({ color })));
  const hit = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.2, radius * 2.5), 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
  hit.name = 'hit';
  g.add(hit);
  g.renderOrder = 3;
  scene.add(g);
  return g;
}

const LOOP_COLOR = 0x4fd8ec, PATH_COLOR = 0xff6fcf;
const loopTube = makeTube(LOOP_COLOR, 0.018);
const loopCones = makeCones(LOOP_COLOR, 4);
const loopKnob = makeKnob(LOOP_COLOR, 0.07);
const loopNormal = new THREE.Mesh(
  new THREE.CylinderGeometry(0.012, 0.012, 0.45, 8).rotateX(Math.PI / 2).translate(0, 0, 0.225),
  new THREE.MeshBasicMaterial({ color: LOOP_COLOR }));
loopNormal.renderOrder = 3;
loopKnob.add(loopNormal);
const pathTube = makeTube(PATH_COLOR, 0.018);
const pathCones = makeCones(PATH_COLOR, 3);
const pathKnobs = { p0: makeKnob(PATH_COLOR, 0.07), m: makeKnob(0xffc0ea, 0.05), p1: makeKnob(PATH_COLOR, 0.07) };

function buildLoop() {
  const L = state.loop;
  const show = L.show && sectionShown();
  for (const o of [loopTube, loopCones, loopKnob]) o.visible = show;
  if (!show) return;
  const lp = loopSpec();
  const pcs = loopPieces(lp);
  setTube(loopTube, samplePieces(pcs, lp.shape === 'rect' ? 1 : 160), true);
  setCones(loopCones, pcs, [0.125, 0.375, 0.625, 0.875]);
  loopKnob.position.fromArray(L.c);
  const { n } = loopBasis(lp);
  loopNormal.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...n));
}
function buildPath() {
  const P = state.path;
  const show = P.show && sectionShown();
  for (const o of [pathTube, pathCones, ...Object.values(pathKnobs)]) o.visible = show;
  if (!show) return;
  const pcs = openPathPieces(P);
  const pts = samplePieces(pcs, 120);
  pts.push([...P.p1]);
  setTube(pathTube, pts, false);
  setCones(pathCones, pcs, [0.25, 0.5, 0.75]);
  for (const k of ['p0', 'm', 'p1']) pathKnobs[k].position.fromArray(P[k]);
}
// 화면의 고리 설정 → physics.js 고리 { shape, c, a, b, theta, phi }
function loopSpec() {
  const L = state.loop;
  return { shape: L.shape === 'rect' ? 'rect' : 'ellipse', c: L.c, a: L.a, b: L.shape === 'circle' ? L.a : L.b, theta: L.theta, phi: L.phi };
}

function placeSectionGroup(sec) {
  const { n, u, v, origin } = sectionBasis(sec);
  const m = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(...u), new THREE.Vector3(...v), new THREE.Vector3(...n));
  m.setPosition(...origin);
  sectionGroup.matrixAutoUpdate = false;
  sectionGroup.matrix.copy(m);
  sectionGroup.matrixWorldNeedsUpdate = true;
}

// ---------------------------------------------------------------- 공간 보기: A만 3D로 (M5를 A 중심으로 앞당김)
// 단면 없이 A′를 공간에 그대로 그린다.
//  - A 유선: A′를 따라가는 3D 선. 밝기·굵기 = |A| (로그 척도, SPACE_DECADES 자릿수)
//  - A 흐름: 유선 위를 A 방향으로 흐르는 빛 점. 빠르기 ∝ |A|
//  - A 화살표: 지터 격자에 흩뿌린 3D 화살표. 길이 ∝ |A| (기준값에서 잘림), 밝기 = 로그
//  - B 자기력선: 초록 선 (기본 꺼짐)
// 선은 보통 알파 혼합으로 그린다. 겹친 곳은 밝아지지만 선 자신의 색보다 밝아지지 않는다(더하기 혼합처럼 하얗게 타지 않음).
// 불투명도는 슬라이더(유선·화살표 따로).
const SPACE_HALF = 2.4;
const SPACE_DECADES = 2.5;
const lineOpacityU = { value: 1 }, arrowOpacityU = { value: 0.85 }; // 메시를 다시 만들어도 같은 값을 쓰게 공유
// fadeU는 위(단면 화살표)에서 정의: 전류 비율 f만큼 장 표시를 흐리게
// 깊이 흐림 (설계서 2.3: 먼 화살표는 흐리게). 카메라에서 표시 공의 앞 끝 → 뒤 끝으로 갈수록 어두워진다. 0이면 끔.
const fogU = { value: 0 }, fogRangeU = { value: new THREE.Vector2(5, 10) };
const FOG_GLSL_V = 'varying float vDepth;';
const FOG_GLSL_F = `uniform float uFog; uniform vec2 uFogRange; varying float vDepth;
  float fogK() { return 1.0 - uFog * clamp((vDepth - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0); }`;
const FLOW_SPACING = 0.5;  // 흐름 점 간격 (장면 단위, 대략)
const FLOW_SPEED = 0.9;    // |A| = 기준값일 때 흐름 점 속도 (장면 단위/초)
const spaceGroup = new THREE.Group();
scene.add(spaceGroup);
const spaceDensity = { 1: { dsepA: 0.32, maxA: 50 }, 2: { dsepA: 0.24, maxA: 90 }, 3: { dsepA: 0.17, maxA: 180 } };

function glowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: lineOpacityU, uFog: fogU, uFogRange: fogRangeU, uFade: fadeU },
    vertexShader: /* glsl */`
      attribute vec4 aCol;
      varying vec4 vCol;
      ${FOG_GLSL_V}
      void main() {
        vCol = aCol;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uOpacity, uFade;
      varying vec4 vCol;
      ${FOG_GLSL_F}
      void main() {
        float a = vCol.a * uOpacity * uFade * fogK();
        if (a < 0.01) discard;
        gl_FragColor = vec4(vCol.rgb, a);
      }`,
    transparent: true, depthWrite: false,
  });
}
function makeGlowMesh(geo, max) {
  const g = geo.clone();
  const col = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
  g.setAttribute('aCol', col);
  const mesh = new THREE.InstancedMesh(g, glowMaterial(), max);
  mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 4;
  mesh.userData.max = max;
  spaceGroup.add(mesh);
  return mesh;
}
function growGlowMesh(mesh, n) {
  if (n <= mesh.userData.max) return mesh;
  spaceGroup.remove(mesh);
  mesh.dispose();
  const geo = mesh.geometry.deleteAttribute('aCol');
  return mesh.userData.solid ? makeSolidMesh(geo, Math.ceil(n * 1.3), mesh.userData.order) : makeGlowMesh(geo, Math.ceil(n * 1.3));
}
const tubeGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2);
const flowGeo = new THREE.SphereGeometry(1, 8, 6);
const shaftGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
const headGeo = new THREE.ConeGeometry(1, 1, 8).rotateX(Math.PI / 2).translate(0, 0, 0.5);
let aTubes = makeGlowMesh(tubeGeo, 20000);
let bTubes = makeGlowMesh(tubeGeo, 8000);
let flowMesh = makeGlowMesh(flowGeo, 3000);
// 화살표: 불투명도 슬라이더, 보통 알파 혼합, 깊이를 쓴다. 머리를 몸통보다 먼저 그려서(renderOrder)
// 머리 뒤에 가려진 몸통은 깊이 검사에서 빠진다: 한 화살표 안에서 머리와 몸통이 겹쳐 두 번 칠해지지 않는다.
// 앞면만 그린다(원기둥·원뿔은 볼록이라 한 픽셀에 한 겹).
// 면 방향에 따라 살짝 음영을 줘서 원뿔·원기둥이 입체로 읽히게 한다.
function solidMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: arrowOpacityU, uFog: fogU, uFogRange: fogRangeU, uFade: fadeU },
    transparent: true, depthWrite: true,
    vertexShader: /* glsl */`
      attribute vec4 aCol;
      varying vec3 vCol;
      varying float vShade;
      ${FOG_GLSL_V}
      void main() {
        vec3 n = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
        vShade = 0.45 + 0.55 * abs(n.z);
        vCol = aCol.rgb;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uOpacity, uFade;
      varying vec3 vCol;
      varying float vShade;
      ${FOG_GLSL_F}
      void main() { float k = fogK(); gl_FragColor = vec4(vCol * vShade * k, uOpacity * uFade * (0.35 + 0.65 * k)); }`,
  });
}
function makeSolidMesh(geo, max, order) {
  const m = makeGlowMesh(geo, max);
  m.material = solidMaterial();
  m.renderOrder = order;
  m.userData.order = order;
  m.userData.solid = true;
  return m;
}
// 공간 화살표: A(파랑·흰색)와 B(초록) 따로
const arrowSets = {
  A: { head: makeSolidMesh(headGeo, 1200, 2), shaft: makeSolidMesh(shaftGeo, 1200, 2.05) },
  B: { head: makeSolidMesh(headGeo, 1200, 2.1), shaft: makeSolidMesh(shaftGeo, 1200, 2.15) },
};

// 세기 → [0, 1] (로그)
function magT(m, ref) {
  if (!(m > 0)) return 0;
  return THREE.MathUtils.clamp(1 + Math.log10(m / ref) / SPACE_DECADES, 0, 1);
}
// A: 남색 → 파랑 → 하늘 → 흰색,  B: 진초록 → 초록 → 연초록
const A_STOPS = [[0, 0.10, 0.12, 0.45], [0.45, 0.15, 0.40, 1.0], [0.8, 0.35, 0.85, 1.0], [1, 0.95, 1.0, 1.0]];
const B_STOPS = [[0, 0.05, 0.30, 0.10], [0.6, 0.20, 0.85, 0.35], [1, 0.75, 1.0, 0.70]];
function ramp(stops, t, out) {
  let i = 1;
  while (i < stops.length - 1 && t > stops[i][0]) i++;
  const a = stops[i - 1], b = stops[i], f = (t - a[0]) / (b[0] - a[0] || 1);
  for (let k = 0; k < 3; k++) out[k] = a[k + 1] + f * (b[k + 1] - a[k + 1]);
  return out;
}

let spaceRes = null;  // 워커 결과
let flowLines = [];   // { pts, n, closed, tau: Float32Array(n+1), T, count, ts: Float32Array(n) (각 점의 t) }
let flowTime = 0;

// 유선 묶음 → 원기둥 조각 (인스턴싱)
function fillTubes(mesh, L, stops, r0, r1, alpha0) {
  const { pts, mag, off, closed, ref } = L;
  let total = 0;
  for (let i = 0; i + 1 < off.length; i++) total += off[i + 1] - off[i] + (closed[i] ? 1 : 0);
  mesh = growGlowMesh(mesh, total);
  const col = mesh.geometry.getAttribute('aCol');
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), z = new THREE.Vector3(0, 0, 1);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), mid = new THREE.Vector3(), c = [0, 0, 0];
  let k = 0;
  for (let i = 0; i + 1 < off.length; i++) {
    const i0 = off[i], i1 = off[i + 1], n = i1 - i0;
    const segs = closed[i] ? n : n - 1;
    for (let j = 0; j < segs; j++) {
      const p = i0 + j, p2 = i0 + ((j + 1) % n);
      a.set(pts[3 * p], pts[3 * p + 1], pts[3 * p + 2]);
      b.set(pts[3 * p2], pts[3 * p2 + 1], pts[3 * p2 + 2]);
      d.subVectors(b, a);
      const len = d.length();
      if (len < 1e-6) continue;
      const t = magT(0.5 * (mag[p] + mag[p2]), ref);
      // 표시 공(반지름 SPACE_HALF) 바깥으로 나간 부분은 서서히 흐리게: 선이 뚝 잘려 보이지 않게
      const rr = mid.set(0.5 * (a.x + b.x), 0.5 * (a.y + b.y), 0.5 * (a.z + b.z)).length();
      const edge = THREE.MathUtils.clamp(1 - (rr - SPACE_HALF * 0.9) / (SPACE_HALF * 0.6), 0, 1);
      const r = r0 + (r1 - r0) * t;
      q.setFromUnitVectors(z, d.multiplyScalar(1 / len));
      mid.addVectors(a, b).multiplyScalar(0.5);
      s.set(r, r, len * 1.02);
      mtx.compose(mid, q, s);
      mesh.setMatrixAt(k, mtx);
      ramp(stops, t, c);
      col.setXYZW(k, c[0], c[1], c[2], (alpha0 + (1 - alpha0) * t * t) * edge);
      k++;
    }
  }
  mesh.count = k;
  mesh.instanceMatrix.needsUpdate = true;
  col.needsUpdate = true;
  return mesh;
}

// 흐름 점: 선마다 '시간' 좌표 τ = ∫ds/v, v ∝ |A|. 점들은 τ에서 같은 간격으로 흐른다.
function buildFlow(L) {
  flowLines = [];
  const { pts, mag, off, closed, ref } = L;
  let nTotal = 0;
  for (let i = 0; i + 1 < off.length; i++) {
    const i0 = off[i], n = off[i + 1] - i0, segs = closed[i] ? n : n - 1;
    if (segs < 1) continue;
    const tau = new Float32Array(segs + 1);
    let len = 0;
    for (let j = 0; j < segs; j++) {
      const p = i0 + j, p2 = i0 + ((j + 1) % n);
      const ds = Math.hypot(pts[3 * p2] - pts[3 * p], pts[3 * p2 + 1] - pts[3 * p + 1], pts[3 * p2 + 2] - pts[3 * p + 2]);
      const v = FLOW_SPEED * Math.max(0.03, Math.min(3, 0.5 * (mag[p] + mag[p2]) / ref));
      tau[j + 1] = tau[j] + ds / v;
      len += ds;
    }
    const count = Math.max(1, Math.round(len / FLOW_SPACING));
    const tm = magT(mag.slice(i0, i0 + n).reduce((x, y) => Math.max(x, y), 0), ref);
    flowLines.push({ i0, n, segs, tau, T: tau[segs], count, tm, closed: !!closed[i] });
    nTotal += count;
  }
  flowMesh = growGlowMesh(flowMesh, nTotal);
}
const _fq = new THREE.Quaternion(), _fs = new THREE.Vector3(), _fp = new THREE.Vector3(), _fd = new THREE.Vector3(), _fz = new THREE.Vector3(0, 0, 1), _fm = new THREE.Matrix4();
function updateFlow(dt) {
  if (!spaceRes || !spaceRes.A || !flowMesh.visible) return;
  flowTime += dt;
  const { pts, mag, ref } = spaceRes.A;
  const col = flowMesh.geometry.getAttribute('aCol');
  let k = 0;
  for (const F of flowLines) {
    for (let j = 0; j < F.count; j++) {
      let t = (flowTime + (j * F.T) / F.count) % F.T;
      // τ에서 조각 찾기
      let lo = 0, hi = F.segs - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (F.tau[mid] <= t) lo = mid; else hi = mid - 1; }
      const f = (t - F.tau[lo]) / (F.tau[lo + 1] - F.tau[lo] || 1);
      const p = F.i0 + lo, p2 = F.i0 + ((lo + 1) % F.n);
      _fd.set(pts[3 * p2] - pts[3 * p], pts[3 * p2 + 1] - pts[3 * p + 1], pts[3 * p2 + 2] - pts[3 * p + 2]);
      _fp.set(pts[3 * p], pts[3 * p + 1], pts[3 * p + 2]).addScaledVector(_fd, f);
      const m = mag[p] + f * (mag[p2] - mag[p]);
      const tt = magT(m, ref);
      // 열린 선은 양 끝에서 서서히 나타나고 사라진다
      let fade = 1;
      if (!F.closed) { const u = t / F.T; fade = Math.min(1, u * 8, (1 - u) * 8); }
      const r = (0.008 + 0.014 * tt) * lineScale();
      _fq.setFromUnitVectors(_fz, _fd.normalize());
      _fs.set(r, r, r * 4);
      _fm.compose(_fp, _fq, _fs);
      flowMesh.setMatrixAt(k, _fm);
      const a = tt * tt * fade;
      col.setXYZW(k, 1.0, 0.95, 0.8, a);
      k++;
    }
  }
  flowMesh.count = k;
  flowMesh.instanceMatrix.needsUpdate = true;
  col.needsUpdate = true;
}

// 화살표 두 가지 배치 (토글):
//  scatter: 공간 전체 지터 격자. 길이 ∝ |A| (기준값에서 자름), 밝기 = 로그 |A|
//  layers : 수평 층 위 규칙 격자. 길이는 거의 고정(약한 곳도 방향이 보이게), 크기는 밝기로
function fillArrows3D(set, buf, ref, mode, stops = A_STOPS) {
  const scatter = mode !== 'layers';
  const spacing = scatter ? (2 * SPACE_HALF) / Math.cbrt(buf.length / 6) : arrowLayout().spacing;
  const n = buf.length / 6;
  const shaftMesh = set.shaft = growGlowMesh(set.shaft, n), headMesh = set.head = growGlowMesh(set.head, n);
  const cs = shaftMesh.geometry.getAttribute('aCol'), ch = headMesh.geometry.getAttribute('aCol');
  const p = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), z = new THREE.Vector3(0, 0, 1), m4 = new THREE.Matrix4(), c = [0, 0, 0];
  let k = 0;
  for (let i = 0; i < n; i++) {
    p.set(buf[6 * i], buf[6 * i + 1], buf[6 * i + 2]);
    d.set(buf[6 * i + 3], buf[6 * i + 4], buf[6 * i + 5]);
    const m = d.length();
    const t = magT(m, ref);
    if (t <= 0) continue;
    const L = scatter ? spacing * 0.85 * Math.min(1, m / ref) : spacing * 0.8 * (0.5 + 0.5 * t);
    if (scatter && L < 0.05) continue; // 너무 짧으면 화살표가 아니라 점으로 보인다
    d.multiplyScalar(1 / m);
    q.setFromUnitVectors(z, d);
    const head = L * 0.32, w = L * 0.045 * lineScale();
    const base = p.clone().addScaledVector(d, -L / 2);
    s.set(w, w, L - head); m4.compose(base, q, s); shaftMesh.setMatrixAt(k, m4);
    s.set(w * 3, w * 3, head); m4.compose(base.addScaledVector(d, L - head), q, s); headMesh.setMatrixAt(k, m4);
    ramp(stops, scatter ? t : 0.15 + 0.85 * t, c);
    cs.setXYZW(k, c[0], c[1], c[2], 1); ch.setXYZW(k, c[0], c[1], c[2], 1);
    k++;
  }
  shaftMesh.count = headMesh.count = k;
  for (const mm of [shaftMesh, headMesh]) mm.instanceMatrix.needsUpdate = true;
  cs.needsUpdate = ch.needsUpdate = true;
}

function arrowLayout() {
  const S = state.space, n = isSmall ? 9 : 13, half = 2.2;
  const zs = [];
  for (let i = 0; i < S.layers; i++) zs.push(S.layers === 1 ? 0 : -S.layerSpan + (2 * S.layerSpan * i) / (S.layers - 1));
  return { n, half, zs, spacing: (2 * half) / n };
}

function renderSpace() {
  const S = state.space, R = spaceRes;
  const on = state.view === 'space';
  spaceGroup.visible = on;
  const AS = arrowSets.A, BS = arrowSets.B;
  if (!R || !R.A) { aTubes.count = bTubes.count = flowMesh.count = AS.shaft.count = AS.head.count = BS.shaft.count = BS.head.count = 0; updateSpaceLegend(); return; }
  const ls = lineScale();
  aTubes = fillTubes(aTubes, R.A, A_STOPS, 0.004 * ls, 0.018 * ls, 0.05);
  aTubes.visible = S.aLines;
  buildFlow(R.A);
  flowMesh.visible = S.aFlow;
  if (R.B && S.bLines) { bTubes = fillTubes(bTubes, R.B, B_STOPS, 0.006 * ls, 0.02 * ls, 0.25); bTubes.visible = true; } else bTubes.visible = false;
  if (R.arrows && S.aArrows) { fillArrows3D(AS, R.arrows, R.A.ref, R.arrowMode); AS.shaft.visible = AS.head.visible = true; } else AS.shaft.visible = AS.head.visible = false;
  if (R.arrowsB && S.bArrows) { fillArrows3D(BS, R.arrowsB, R.refB, R.arrowMode, B_STOPS); BS.shaft.visible = BS.head.visible = true; } else BS.shaft.visible = BS.head.visible = false;
  updateFlow(0);
  updateSpaceLegend();
}

function updateSpaceLegend() {
  const el = document.getElementById('space-legend');
  const R = spaceRes, S = state.space;
  if (!R || !R.A) { el.innerHTML = ''; return; }
  const rows = [];
  rows.push(`<div class="sl-title">A 공간 분포 <span class="dim">(쿨롱 게이지${state.hills.length ? ' + 게이지 붓 λ' : ''})</span></div>`);
  rows.push(`<div class="sl-bar"></div><div class="sl-ticks"><span>${fmt(R.A.ref * 10 ** -SPACE_DECADES)}</span><span>${fmt(R.A.ref * 10 ** (-SPACE_DECADES / 2))}</span><span>${fmt(R.A.ref)}</span></div>`);
  rows.push('<div class="small">선의 밝기·굵기 = |A| (로그 척도)</div>');
  if (S.aFlow) rows.push('<div class="small">흐르는 빛 = A 방향, 빠를수록 |A|가 큼</div>');
  if (S.aArrows && S.arrowMode !== 'layers') rows.push('<div class="small">화살표: 공간에 흩뿌림, 길이 ∝ |A| (최대값에서 자름)</div>');
  else if (S.aArrows) rows.push(`<div class="small">화살표: 수평 층 ${S.layers}장 (z = ${arrowLayout().zs.map((v) => v.toFixed(1)).join(', ')}), 밝기 = |A|</div>`);
  if (S.bLines) rows.push(`<div class="small"><span class="sw sw-b"></span>B 자기력선${R.B && R.B.off.length > 1 ? '' : ' (이 범위에 없음)'}</div>`);
  if (S.bArrows) rows.push(`<div class="small"><span class="sw sw-b"></span>B 화살표 (초록, ${S.arrowMode === 'layers' ? '수평 층, 밝기' : '길이'} ∝ |B|, 기준 |B| = ${fmt(R.refB || 0)})${R.refB ? '' : ': 이 범위에서 B = 0'}</div>`);
  if (S.fog) rows.push('<div class="small dim">깊이 흐림: 카메라에서 먼 것일수록 어둡게</div>');
  if (R.shift && Math.hypot(...R.shift) > 1e-3 * R.A.ref) rows.push(`<div class="small dim">큰 상수 A₀ = (${R.shift.map((x) => x.toFixed(1)).join(', ')})를 뺌: 상수는 게이지(λ = A₀·r), B와 무관</div>`);
  rows.push(`<div class="small dim">유선 ${R.A.off.length - 1}개 · 계산 ${R.ms.toFixed(0)} ms</div>`);
  el.innerHTML = rows.join('');
}

function requestSpace() {
  const S = state.space;
  const dens = spaceDensity[S.density];
  pool.requestSpace({
    half: SPACE_HALF,
    dsepA: dens.dsepA * (isSmall ? 1.25 : 1), maxA: isSmall ? Math.round(dens.maxA * 0.6) : dens.maxA,
    wantB: S.bLines, dsepB: 0.3, maxB: 40,
    arrowMode: S.arrowMode,
    arrowsN: S.aArrows || S.bArrows ? (S.arrowMode === 'layers' ? arrowLayout().n : (isSmall ? 7 : 10)) : 0, arrowHalf: arrowLayout().half, arrowZs: arrowLayout().zs,
    arrowsA: S.aArrows, arrowsB: S.bArrows,
    seedGrid: isSmall ? 12 : 16,
    shiftA: hasLongWire(),
  });
}

function setView(v) {
  state.view = v;
  document.body.classList.toggle('space-view', v === 'space');
  document.body.classList.toggle('overlay', v === 'space' && state.overlay);
  sectionGroup.visible = sectionShown();
  spaceGroup.visible = v === 'space';
  buildLoop(); buildPath();
  if (!sectionShown()) { setMode('view'); hideProbe(); }
  if (v === 'space') requestSpace();
  if (sectionShown()) { requestSection(); requestPaths(); }
  syncViewUI();
}
// 공간 보기 위에 단면 겹쳐 보기 (O): 단면의 색·화살표·등고선과 게이지 붓·고리·열린 경로를 공간 보기에서도 쓴다
function setOverlay(on) {
  state.overlay = on;
  setView(state.view);
}

// ---------------------------------------------------------------- 색 지도 (검정 배경용 대칭 로그)
// 양수: 검정 → 진한 빨강 → 빨강 → 주황 → 연노랑, 음수: 검정 → 남색 → 파랑 → 하늘 → 연하늘
const POS_STOPS = [[0, 0, 0, 0], [0.25, 110, 10, 20], [0.55, 220, 40, 30], [0.8, 255, 150, 40], [1, 255, 240, 180]];
const NEG_STOPS = [[0, 0, 0, 0], [0.25, 15, 30, 120], [0.55, 40, 90, 235], [0.8, 60, 190, 255], [1, 190, 240, 255]];
function rampColor(stops, t, out, o) {
  let i = 1;
  while (i < stops.length - 1 && stops[i][0] < t) i++;
  const a = stops[i - 1], b = stops[i];
  const f = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
  out[o] = a[1] + f * (b[1] - a[1]);
  out[o + 1] = a[2] + f * (b[2] - a[2]);
  out[o + 2] = a[3] + f * (b[3] - a[3]);
}
function symlog(v, vmax) {
  const v0 = vmax * Math.pow(10, -COLOR_DECADES);
  const s = Math.log10(1 + Math.abs(v) / v0) / Math.log10(1 + vmax / v0);
  return Math.sign(v) * Math.min(1, s);
}
function colorFor(s, out, o) {
  if (s >= 0) rampColor(POS_STOPS, s, out, o); else rampColor(NEG_STOPS, -s, out, o);
}

function percentile(arr, p) {
  const a = Float32Array.from(arr).sort();
  if (!a.length) return 0;
  return a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))];
}

// ---------------------------------------------------------------- 단면 데이터 → 그림
let field = null; // { N, data: Float32Array(N*N*6), sec }
const fieldStats = { A: 0, B: 0, curl: null };
let colorShift = 0;
// 척도 고정: 켜면 지금의 색 최대값·상수·화살표 기준값을 붙잡아 둔다.
// 꺼져 있으면 매번 단면 값의 98% 백분위수로 다시 맞추므로, 단면을 기울여 값이 통째로 커지거나 작아져도 색은 같아 보인다.
let scaleLock = null; // { An: {vmax, shift}, Bn: {vmax}, A, B }

function computeStats() {
  const { N, data } = field;
  const magA = new Float32Array(N * N), magB = new Float32Array(N * N);
  for (let k = 0; k < N * N; k++) {
    const o = k * 6;
    magA[k] = Math.hypot(data[o], data[o + 1], data[o + 2]);
    magB[k] = Math.hypot(data[o + 3], data[o + 4], data[o + 5]);
  }
  // 98번째 백분위수: 도선 바로 옆의 발산값에 척도가 끌려가지 않게
  fieldStats.A = percentile(magA, 0.98) || 1;
  fieldStats.B = percentile(magB, 0.98) || 1;
  // 3.3 수치 회전 검증: max |∇×A′ − B| / (|B|의 98% 값). 솔레노이드 벽(B가 끊기는 곳)은 뺀다.
  fieldStats.curl = null;
  if (field.deriv) {
    // 점마다 |∇×A′ − B| / max(|B|, 기준값). 도선 바로 옆처럼 B가 큰 곳은 그 점의 |B|에 견준다.
    let mx = 0, skipped = 0;
    for (let k = 0; k < N * N; k++) {
      const e = field.deriv[k * 2 + 1];
      if (Number.isNaN(e)) { skipped++; continue; }
      const r = e / Math.max(magB[k], fieldStats.B);
      if (r > mx) mx = r;
    }
    fieldStats.curl = { rel: mx, skipped, n: N * N };
  }
}

function renderField() {
  if (!field) return;
  const { N, data, sec } = field;
  const { n, u, v } = sectionBasis(sec);
  placeSectionGroup(sec);

  // --- 수직 성분 색
  const which = state.layers.color;
  colorMesh.visible = which !== 'none';
  ghostMesh.visible = which === 'none';
  let vmax = 1;
  if (which !== 'none') {
    const off = which === 'An' ? 0 : 3;
    const vals = new Float32Array(N * N);
    if (which === 'div') {
      // ∇·A′ (수치 중심차분, 3.4). 쿨롱 게이지면 수치 잡음, 붓질한 곳만 ∇²λ.
      if (field.deriv) for (let k = 0; k < N * N; k++) vals[k] = field.deriv[k * 2];
    } else {
      for (let k = 0; k < N * N; k++) {
        const o = k * 6 + off;
        vals[k] = data[o] * n[0] + data[o + 1] * n[1] + data[o + 2] * n[2];
      }
    }
    // A_n에 큰 상수가 얹혀 있으면(긴 직선 도선: 로그 발산하는 기준값) 색이 한 가지로 뭉개진다.
    // 상수를 더하고 빼는 것은 게이지 자유도라 물리와 무관하므로(설계서 3.5, 13절) 중앙값을 빼고 범례에 밝힌다.
    colorShift = 0;
    const locked = scaleLock && scaleLock[which];
    if (locked) {
      colorShift = locked.shift || 0;
      if (colorShift) for (let k = 0; k < vals.length; k++) vals[k] -= colorShift;
    } else if (which === 'An') {
      const med = percentile(vals, 0.5);
      const spread = percentile(vals.map((x) => Math.abs(x - med)), 0.9);
      if (Math.abs(med) > 2 * spread) {
        colorShift = med;
        for (let k = 0; k < vals.length; k++) vals[k] -= med;
      }
    }
    const absVals = vals.map(Math.abs);
    const ref = which === 'An' ? fieldStats.A : fieldStats.B;
    // 발산의 척도 바닥 = |B| 기준값(A의 미분 크기). 쿨롱 게이지의 수치 잡음(~1e−6·|B|)이 색으로 부풀지 않게.
    vmax = locked ? locked.vmax
      : which === 'div' ? Math.max(percentile(absVals, 0.995), fieldStats.B, 1e-12)
        : Math.max(percentile(absVals, 0.98), ref * 1e-3, 1e-12);
    if (scaleLock && !locked) scaleLock[which] = { vmax, shift: colorShift };
    if (!lutFilled) fillLut();
    const rgba = new Uint8Array(N * N * 4);
    for (let k = 0; k < N * N; k++) {
      const q = Math.round(((Math.max(-1, Math.min(1, vals[k] / vmax)) + 1) / 2) * 65535);
      rgba[k * 4] = q >> 8; rgba[k * 4 + 1] = q & 255; rgba[k * 4 + 2] = 0; rgba[k * 4 + 3] = 255;
    }
    if (!colorTex || colorTex.image.width !== N) {
      if (colorTex) colorTex.dispose();
      colorTex = new THREE.DataTexture(rgba, N, N, THREE.RGBAFormat);
      colorTex.magFilter = THREE.LinearFilter;
      colorTex.minFilter = THREE.LinearFilter;
      colorMat.uniforms.map.value = colorTex;
    } else {
      colorTex.image.data.set(rgba);
    }
    colorTex.needsUpdate = true;
    // 텍셀 중심이 격자점에 오도록 평면을 반 칸 넓힌다
    const ext = N > 1 ? (2 * HALF * N) / (N - 1) : 2 * HALF;
    colorMesh.scale.set(ext, ext, 1);
  }
  updateLegend(which, vmax);

  // --- 평면 안 성분 화살표
  const spacing = N > 1 ? (2 * HALF) / (N - 1) : 1;
  if (scaleLock) { scaleLock.A ??= fieldStats.A; scaleLock.B ??= fieldStats.B; }
  fillArrows(aArrows, state.layers.aArrow, 0, scaleLock ? scaleLock.A : fieldStats.A, spacing);
  fillArrows(bArrows, state.layers.bArrow, 3, scaleLock ? scaleLock.B : fieldStats.B, spacing);
  renderContours(spacing);
  updateArrowLegend();

  function fillArrows(mesh, on, off, ref, spacing) {
    mesh.visible = on;
    if (!on) return;
    const len = spacing * 0.78, wid = len * Math.min(1.6, lineScale()); // 발표 보기: 화살표를 굵게 (길이는 그대로, 겹치지 않게)
    const mat = mesh.instanceMatrix.array;
    const alpha = mesh.geometry.getAttribute('aAlpha');
    let c = 0;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const o = (j * N + i) * 6 + off;
        const F = [data[o], data[o + 1], data[o + 2]];
        const fu = F[0] * u[0] + F[1] * u[1] + F[2] * u[2];
        const fv = F[0] * v[0] + F[1] * v[1] + F[2] * v[2];
        const m = Math.hypot(fu, fv);
        // 밝기 ∝ log|F_평면안|, 기준은 3D 크기의 98% 값 (평면 안 성분이 작으면 정직하게 흐리게)
        const a = m > 0 ? 1 + Math.log10(m / ref) / ARROW_DECADES : 0;
        if (a <= 0.02) continue;
        const du = fu / m, dv = fv / m;
        const x = -HALF + i * spacing, y = -HALF + j * spacing;
        const p = c * 16;
        // 평면 좌표계에서: 열 0 = 방향·길이, 열 1 = 옆 방향·길이, 열 2 = z, 열 3 = 위치
        mat[p] = du * len; mat[p + 1] = dv * len; mat[p + 2] = 0; mat[p + 3] = 0;
        mat[p + 4] = -dv * wid; mat[p + 5] = du * wid; mat[p + 6] = 0; mat[p + 7] = 0;
        mat[p + 8] = 0; mat[p + 9] = 0; mat[p + 10] = 1; mat[p + 11] = 0;
        mat[p + 12] = x; mat[p + 13] = y; mat[p + 14] = 0; mat[p + 15] = 1;
        alpha.array[c] = Math.min(1, a);
        c++;
      }
    }
    mesh.count = c;
    mesh.instanceMatrix.needsUpdate = true;
    alpha.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- A_n 등고선 (3.10, M4b)
// 등고선은 스칼라에만 긋는다: 여기서는 A′(게이지 포함)의 단면 수직성분 A_n.
let contourInfo = null; // { step, levels, pickLevel }
function anValues() {
  const { N, data, sec } = field;
  const { n } = sectionBasis(sec);
  const vals = new Float64Array(N * N);
  for (let k = 0; k < N * N; k++) vals[k] = data[k * 6] * n[0] + data[k * 6 + 1] * n[1] + data[k * 6 + 2] * n[2];
  return vals;
}
// 같은 값 간격: (A_n − 중앙값)의 98% 값 범위를 n칸으로. 척도 고정(K)이면 범위도 고정.
function contourStep(vals) {
  let r = scaleLock && scaleLock.contour;
  if (!r) {
    const med = percentile(vals, 0.5);
    r = { base: med, range: percentile(vals.map((x) => Math.abs(x - med)), 0.98) || 1e-12 };
    if (scaleLock) scaleLock.contour = r;
  }
  return { base: r.base, step: (2 * r.range) / state.contour.n };
}
function renderContours(spacing) {
  const C = state.contour;
  contourInfo = null;
  contourAll.visible = C.all; contourOne.visible = !!C.pick;
  contourAll.material.opacity = C.opacity * fadeU.value;
  if (!field || (!C.all && !C.pick)) return;
  const N = field.N;
  const vals = anValues();
  contourInfo = {};
  const w = lineScale();
  if (C.all) {
    const { base, step } = contourStep(vals);
    const { seg, levels } = contourLevels(vals, N, step, base);
    contourAll = setContourMesh(contourAll, seg, spacing, 0.011 * w);
    contourAll.visible = true;
    contourInfo.step = step; contourInfo.levels = levels;
  }
  if (C.pick) {
    const gi = (C.pick[0] + HALF) / spacing, gj = (C.pick[1] + HALF) / spacing;
    const { level, seg } = contourThrough(vals, N, gi, gj);
    contourOne = setContourMesh(contourOne, seg, spacing, 0.03 * w);
    contourOne.visible = true;
    contourOne.material.opacity = fadeU.value;
    contourInfo.pickLevel = level;
  }
}
// 단면 위 3D 점 → 단면 좌표 [s, t]
function planeCoords(p, sec = state.section) {
  const { u, v, origin } = sectionBasis(sec);
  const d = [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
  return [d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * v[0] + d[1] * v[1] + d[2] * v[2]];
}
// 발표 보기(P)에서는 선·화살표를 굵게 (6.2)
function lineScale() { return document.body.classList.contains('present') ? 1.8 : 1; }

// ---------------------------------------------------------------- 범례
const legendBar = document.getElementById('legend-bar');
{
  const ctx = legendBar.getContext('2d');
  const H = legendBar.height, W = legendBar.width;
  const img = ctx.createImageData(W, H);
  const rgb = [0, 0, 0];
  for (let y = 0; y < H; y++) {
    const s = 1 - (2 * y) / (H - 1); // 위 = +1
    colorFor(s, rgb, 0);
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      img.data[o] = rgb[0]; img.data[o + 1] = rgb[1]; img.data[o + 2] = rgb[2]; img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}
function fmt(x) {
  if (x === 0) return '0';
  const a = Math.abs(x);
  if (a >= 0.01 && a < 1000) return x.toPrecision(2).replace(/\.?0+$/, '');
  return x.toExponential(1).replace('e', '×10^').replace('+', '');
}
function updateLegend(which, vmax) {
  const box = document.getElementById('legend-color');
  box.style.display = which === 'none' ? 'none' : '';
  if (which === 'none') return;
  document.getElementById('legend-title').innerHTML =
    which === 'An'
      ? (colorShift ? `A<sub>n</sub> − ${fmt(colorShift)} (상수 빼기 = 게이지)` : 'A<sub>n</sub> (A의 단면 수직성분)')
      : which === 'div' ? '∇·A′ (발산, 수치 미분)'
        : 'B<sub>n</sub> (B의 단면 수직성분)';
  const ticks = document.getElementById('legend-ticks');
  ticks.innerHTML = '';
  for (const v of [vmax, vmax / 10, vmax / 100, 0, -vmax / 100, -vmax / 10, -vmax]) {
    const s = symlog(v, vmax);
    const d = document.createElement('div');
    d.style.top = `${(1 - s) * 50}%`;
    d.textContent = (v > 0 ? '+' : '') + fmt(v);
    ticks.appendChild(d);
  }
  document.getElementById('legend-lock').textContent = scaleLock ? '척도 고정됨 (K)' : '척도: 화면마다 자동 (K로 고정)';
}
function updateArrowLegend() {
  const el = document.getElementById('legend-arrows');
  const rows = [];
  if (state.layers.aArrow) rows.push(`<div><span class="sw sw-a"></span>A 평면 안 성분 · 기준 |A| = ${fmt(fieldStats.A)}</div>`);
  if (state.layers.bArrow) rows.push(`<div><span class="sw sw-b"></span>B 평면 안 성분 · 기준 |B| = ${fmt(fieldStats.B)}</div>`);
  if (rows.length) rows.push(`<div class="dim">화살표 길이 고정, 밝기 ∝ log(크기) · ${ARROW_DECADES}자릿수</div>`);
  // 짝 레이어의 관계 (B = ∇×A 를 단면에서 읽는 법)
  const c = state.layers.color;
  if (state.layers.aArrow && c === 'Bn') {
    rows.push('<div class="rel">B<sub>n</sub> = 평면 안 A의 회전 (∂<sub>u</sub>A<sub>v</sub> − ∂<sub>v</sub>A<sub>u</sub>): 흰 화살표가 도는 곳의 색이 B<sub>n</sub></div>');
  } else if (state.layers.bArrow && c === 'An') {
    const why = anContourIsBReasons();
    rows.push(why.length
      ? `<div class="rel">이 화면에서는 초록 B 화살표가 A<sub>n</sub> 색의 등고선을 따라가지 <b>않는다</b>: ${why.join(', ')}</div>`
      : '<div class="rel">초록 B 화살표는 A<sub>n</sub> 색의 등고선을 따라간다 (곧은 도선이 단면을 수직으로 뚫을 때. 게이지 붓은 이 단면 위에 찍은 것만 있을 때)</div>');
  }
  // A_n 등고선 (3.10): 무엇의 등고선인지, 언제 자기력선과 같은지
  if (contourInfo && (state.contour.all || state.contour.pick)) {
    const why = anContourIsBReasons();
    rows.push(`<div><span class="sw sw-c"></span><span>A의 단면 수직성분 A<sub>n</sub> 등고선${state.hills.length ? ' (게이지 붓 포함 A′)' : ''}</span></div>`);
    if (contourInfo.step) rows.push(`<div class="dim"><span>전체: 간격 ΔA<sub>n</sub> = ${fmt(contourInfo.step)} · ${contourInfo.levels}개 값${scaleLock ? ' · 간격 고정(K)' : ''}</span></div>`);
    if (contourInfo.pickLevel !== undefined) rows.push(`<div><span class="sw sw-c1"></span><span>한 줄: A<sub>n</sub> = ${fmt(contourInfo.pickLevel)} (누른 점을 지나는 조각만)</span></div>`);
    rows.push(why.length
      ? `<div class="rel">이 등고선은 B 자기력선이 <b>아니다</b>: ${why.join(', ')}</div>`
      : '<div class="rel">평행 도선 xy 단면: A<sub>z</sub> 등고선 = B 자기력선. 같은 간격이면 이웃 선 사이 선속이 같다 (Φ = ΔA<sub>z</sub> × 도선 방향 길이) → 촘촘한 곳이 B가 센 곳</div>');
  }
  el.innerHTML = rows.join('');
}
// 단면에서 A_n 등고선이 B 자기력선(평면 안 B의 방향)과 같지 않은 이유들. 빈 배열이면 같다.
// 평면 안 B = n̂ × ∇A_n − (∂A/∂n의 평면 안 성분의 회전 몫). 뒤 항이 0이려면 장이 단면 법선 방향으로 변하지 않아야 한다:
// 단면을 곧게 뚫는 곧은 도선(평행 도선 + xy 단면)이고 게이지 붓 자국이 없을 때만 정확하다.
// 게이지 붓의 ∇λ는 A_n을 바꾸지만 B는 안 바꾸므로, 단면 밖에 중심이 있는 언덕이 있으면 등고선과 B 화살표가 어긋난다.
function anContourIsBReasons() {
  const why = [];
  if (PRESETS[state.presetIndex].key !== 'parallel') why.push('도선이 단면을 곧게 뚫는 평행 도선이 아님');
  else if (Math.abs(state.section.theta) > 0.5 && Math.abs(state.section.theta - 180) > 0.5) why.push('단면이 도선에 수직이 아님 (θ ≠ 0)');
  // 언덕을 바로 이 단면 위에 찍었다면 단면 위에서 ∂λ/∂n = 0이라 A_n은 그대로다. 다른 단면에서 찍은 언덕만 문제.
  const { n: nn } = sectionBasis(state.section);
  const off = state.hills.some((h) => Math.abs(h[0] * nn[0] + h[1] * nn[1] + h[2] * nn[2] - state.section.offset) > 1e-3 * h[4]);
  if (off) why.push('다른 단면에서 찍은 게이지 붓 자국: 그 ∇λ가 A<sub>n</sub>을 바꾸지만 B는 그대로');
  return why;
}

// ---------------------------------------------------------------- 워커 묶음
// 격자의 행을 워커들이 나눠 계산한다. 계산 중에 새 요청이 오면 가장 최신 것만 남긴다.
class FieldPool {
  constructor(count) {
    this.workers = [];
    for (let i = 0; i < count; i++) {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => this.onPart(e.data);
      w.onerror = (e) => console.error('worker error', e);
      this.workers.push(w);
    }
    this.busy = null; // { id, N, buf, remaining, t0, sec }
    this.pending = null;
    this.nextId = 1;
    this.onResult = null;
    // 경로 적분은 워커 0 하나가 맡는다. 계산 중에 새 요청이 오면 가장 최신 것만 남긴다.
    this.pathBusy = false;
    this.pathPending = null;
    this.onPaths = null;
    // 공간 보기 계산은 마지막 워커가 맡는다 (같은 방식: 가장 최신 요청만)
    this.spaceBusy = false;
    this.spacePending = null;
    this.onSpace = null;
  }
  requestSpace(job) {
    this.spacePending = job;
    if (!this.spaceBusy) this.dispatchSpace();
  }
  dispatchSpace() {
    const job = this.spacePending;
    this.spacePending = null;
    if (!job) return;
    this.spaceBusy = true;
    this.workers[this.workers.length - 1].postMessage({ type: 'space', id: this.nextId++, eps: EPS, ...job });
  }
  setWires(segs, sols) {
    for (const w of this.workers) w.postMessage({ type: 'wires', segs, sols, eps: EPS });
  }
  setGauge(hills) {
    for (const w of this.workers) w.postMessage({ type: 'gauge', hills: new Float64Array(hills.flat()) });
  }
  request(sec, N, deriv = false) {
    this.pending = { sec: { ...sec }, N, deriv };
    if (!this.busy) this.dispatch();
  }
  requestPaths(job) {
    this.pathPending = job;
    if (!this.pathBusy) this.dispatchPaths();
  }
  dispatchPaths() {
    const job = this.pathPending;
    this.pathPending = null;
    if (!job) return;
    this.pathBusy = true;
    this.workers[0].postMessage({ type: 'paths', id: this.nextId++, eps: EPS, ...job });
  }
  dispatch() {
    const job = this.pending;
    this.pending = null;
    if (!job) return;
    const { sec, N, deriv } = job;
    const { origin, u, v } = sectionBasis(sec);
    const id = this.nextId++;
    const W = this.workers.length;
    this.busy = {
      id, N, sec, buf: new Float32Array(N * N * 6), dbuf: deriv ? new Float32Array(N * N * 2) : null,
      remaining: 0, t0: performance.now(),
    };
    for (let k = 0; k < W; k++) {
      const row0 = Math.floor((k * N) / W), row1 = Math.floor(((k + 1) * N) / W);
      if (row1 <= row0) continue;
      this.busy.remaining++;
      this.workers[k].postMessage({ type: 'section', id, origin, u, v, half: HALF, N, row0, row1, eps: EPS, deriv, h: DERIV_H });
    }
  }
  onPart(msg) {
    if (msg.type === 'space') {
      this.spaceBusy = false;
      if (this.onSpace && !this.spacePending) this.onSpace(msg);
      this.dispatchSpace();
      return;
    }
    if (msg.type === 'paths') {
      this.pathBusy = false;
      if (this.onPaths) this.onPaths(msg);
      this.dispatchPaths();
      return;
    }
    const job = this.busy;
    if (!job || msg.id !== job.id) return;
    job.buf.set(msg.buf, msg.row0 * job.N * 6);
    if (job.dbuf && msg.dbuf) job.dbuf.set(msg.dbuf, msg.row0 * job.N * 2);
    if (--job.remaining > 0) return;
    this.busy = null;
    const ms = performance.now() - job.t0;
    if (this.onResult) this.onResult({ N: job.N, data: job.buf, deriv: job.dbuf, sec: job.sec, ms });
    this.dispatch();
  }
}

const nWorkers = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
const pool = new FieldPool(nWorkers);
let lastMs = 0, segCount = 0, solCount = 0;
let interactiveTimer = 0;
pool.onResult = (res) => {
  const fullSize = res.N === state.grid;
  field = res;
  if (fullSize) lastMs = res.ms;
  computeStats();
  renderField();
  updateInfo(res);
  updateNumbers(); // 단면이 바뀌면 "단면 밖 언덕" 수도 바뀐다
};
pool.onPaths = (res) => { pathRes = res; updateNumbers(); };
pool.onSpace = (res) => { spaceRes = res; renderSpace(); };

// 슬라이더를 끄는 동안 계산이 느리면 격자를 반으로 줄여 따라가고, 손을 떼면 원래 격자로.
// 발산 레이어나 수치 회전 검증이 켜져 있으면 수치 미분도 같이 (점마다 A′ 6번 더).
function needDeriv() { return state.layers.color === 'div' || state.curlCheck; }
function requestSection(interactive = false) {
  const coarse = interactive && lastMs > 45;
  const N = coarse ? Math.max(16, Math.round(state.grid / 2)) : state.grid;
  const deriv = needDeriv();
  pool.request(state.section, N, deriv);
  clearTimeout(interactiveTimer);
  if (coarse) interactiveTimer = setTimeout(() => pool.request(state.section, state.grid, needDeriv()), 180);
}

// ---------------------------------------------------------------- 프리셋
function loadPreset(index, { keepView = true } = {}) {
  state.presetIndex = index;
  const p = PRESETS[index];
  const wires = p.build(state.options);
  const segs = wiresToSegments(wires);
  const sols = presetSolenoids(p, state.options);
  segCount = segs.length / 7; solCount = sols.length / 8;
  pool.setWires(segs, sols);
  setMainWires(segs, sols);
  buildWires(wires);
  setPlaying(false); resetRun();
  state.current.f = 1; state.current.ramp = null; state.current.last = null; applyFieldFade(); syncCurrentUI();
  state.section = { ...p.section };
  state.contour.pick = null;
  state.wireOpacity = p.wireOpacity ?? 1;
  applyWireOpacity();
  if (scaleLock) { scaleLock = null; $('l-lock').checked = false; }
  state.layers = { ...state.layers, ...p.layers };
  // 프리셋을 바꾸면 쿨롱 게이지에서 다시 시작
  state.hills = []; state.strokes = []; hillsFullWarned = false;
  pool.setGauge(state.hills);
  setMainHills();
  buildHillMarkers();
  if (p.loop) state.loop = { ...state.loop, ...JSON.parse(JSON.stringify(p.loop)) };
  buildLoop(); buildPath();
  syncUI();
  requestSection();
  if (state.view === 'space') requestSpace();
  pathRes = null;
  requestPaths();
  if (!keepView) flyTo(HOME.pos, HOME.target);
}

function updateInfo(res) {
  const p = PRESETS[state.presetIndex];
  let name = p.name;
  if (p.key === 'parallel') name += state.options.opposite ? ' (반대 방향)' : ' (같은 방향)';
  if (p.key === 'solenoid') name += state.options.finite ? ' (유한, 고리 20개)' : ' (무한장)';
  document.getElementById('info-preset').textContent = name;
  document.getElementById('info-stats').textContent =
    `${solCount ? `무한장 솔레노이드 ${solCount} (해석해) · ` : ''}조각 ${segCount} · 격자 ${res.N}×${res.N} · 계산 ${res.ms.toFixed(0)} ms (워커 ${nWorkers})`;
}

// ---------------------------------------------------------------- 카메라 이동
let fly = null;
function flyTo(pos, target) {
  fly = {
    t: 0, dur: 0.6,
    p0: camera.position.clone(), p1: pos.clone(),
    t0: controls.target.clone(), t1: target.clone(),
  };
}
function cameraPreset(name) {
  const d = camera.position.distanceTo(controls.target);
  const D = Math.max(6, Math.min(12, d));
  const t = new THREE.Vector3(0, 0, 0);
  if (name === 'front') flyTo(new THREE.Vector3(0, -D, 0), t);
  else if (name === 'side') flyTo(new THREE.Vector3(D, 0, 0), t);
  else if (name === 'top') flyTo(new THREE.Vector3(0, -0.001 * D, D), t); // 정확히 위면 회전축이 꼬인다
  else flyTo(HOME.pos, HOME.target);
}

// ---------------------------------------------------------------- 메인 스레드 장면: 한 점 계산 (값 읽기, M4b)
// 격자 계산은 워커가 하지만, 마우스 아래 한 점은 여기서 바로 계산한다 (조각 1280개여도 1 ms 미만).
let mainScene = makeScene();
function setMainWires(segs, sols) { mainScene = makeScene({ segs, sols, hills: mainScene.hills, eps: EPS }); }
function setMainHills() { mainScene = makeScene({ ...mainScene, hills: new Float64Array(state.hills.flat()) }); }

// ---------------------------------------------------------------- 값 읽기 (3.10): 호버, 폰은 길게 누르기
const probeEl = document.getElementById('probe');
const probeMark = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false }));
probeMark.renderOrder = 6; probeMark.visible = false;
scene.add(probeMark);
const _probe = new Float64Array(6);
function hideProbe() { probeEl.hidden = true; probeMark.visible = false; }
function vecText(a, b, c) { return `(${num(a)}, ${num(b)}, ${num(c)})`; }
function showProbe(clientX, clientY) {
  if (!state.probe || !sectionShown()) { hideProbe(); return; }
  setPointer({ clientX, clientY });
  raycaster.setFromCamera(pointer, camera);
  const p = sectionHit();
  if (!p) { hideProbe(); return; }
  const o = sceneAB(mainScene, p[0], p[1], p[2], _probe);
  // 전류 비율 f (끄기·켜기): A(쿨롱 부분)와 B가 f배. 게이지 붓 ∇λ는 그대로
  if (state.current.f < 1) {
    const f = state.current.f, g = [0, 0, 0];
    if (state.hills.length) { const a0 = sceneAB0(mainScene, p[0], p[1], p[2], new Float64Array(6)); for (let k = 0; k < 3; k++) g[k] = o[k] - a0[k]; }
    for (let k = 0; k < 3; k++) { o[k] = g[k] + f * (o[k] - g[k]); o[k + 3] *= f; }
  }
  const { n } = sectionBasis(state.section);
  const An = o[0] * n[0] + o[1] * n[1] + o[2] * n[2], Bn = o[3] * n[0] + o[4] * n[1] + o[5] * n[2];
  const gauge = state.hills.length > 0;
  const rows = [
    `<div class="pa"><b>${gauge ? 'A′' : 'A'}</b> = ${vecText(o[0], o[1], o[2])} · |${gauge ? 'A′' : 'A'}| = <b>${num(Math.hypot(o[0], o[1], o[2]))}</b></div>`,
    `<div class="pa">${gauge ? 'A′' : 'A'}<sub>n</sub> = <b>${num(An)}</b> <span class="dim">(단면 수직성분)</span></div>`,
    `<div class="pb"><b>B</b> = ${vecText(o[3], o[4], o[5])} · |B| = <b>${num(Math.hypot(o[3], o[4], o[5]))}</b></div>`,
    `<div class="pb">B<sub>n</sub> = <b>${num(Bn)}</b></div>`,
    `<div class="dim">위치 (${p.map((x) => x.toFixed(2)).join(', ')})${gauge ? ' · A′ = A + ∇λ (게이지 붓 포함)' : ' · 쿨롱 게이지'}</div>`,
  ];
  if (hasLongWire()) rows.push('<div class="dim">긴 직선 도선의 A에는 큰 상수가 얹혀 있음 (먼 되돌이 도선, 게이지라 B와 무관)</div>');
  probeEl.innerHTML = rows.join('');
  probeEl.hidden = false;
  const W = window.innerWidth, H = window.innerHeight, bw = probeEl.offsetWidth, bh = probeEl.offsetHeight;
  probeEl.style.left = `${Math.min(W - bw - 6, clientX + 18)}px`;
  probeEl.style.top = `${clientY + 18 + bh > H ? clientY - bh - 12 : clientY + 18}px`;
  probeMark.position.set(p[0], p[1], p[2]);
  probeMark.scale.setScalar(lineScale());
  probeMark.visible = true;
}
// 폰: 길게 누르기 (움직이지 않고 0.45초). 다음에 화면을 누를 때까지 남아 있다.
let longPress = null;
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') { hideProbe(); return; }
  hideProbe();
  clearTimeout(longPress && longPress.timer);
  if (!e.isPrimary || dragging) { longPress = null; return; }
  const x = e.clientX, y = e.clientY;
  longPress = { x, y, timer: setTimeout(() => { longPress = null; showProbe(x, y); }, 450) };
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (longPress && Math.hypot(e.clientX - longPress.x, e.clientY - longPress.y) > 10) { clearTimeout(longPress.timer); longPress = null; }
  if (e.pointerType === 'mouse' && e.buttons === 0 && !dragging) showProbe(e.clientX, e.clientY);
});
renderer.domElement.addEventListener('pointerup', () => { if (longPress) { clearTimeout(longPress.timer); longPress = null; } });
renderer.domElement.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hideProbe(); });
function setProbe(on) {
  state.probe = on;
  document.getElementById('l-probe').checked = on;
  if (!on) hideProbe();
}

// ---------------------------------------------------------------- 끌기: 단면 손잡이, 고리·경로 손잡이, 편집 도구
// 손잡이(단면 흰 공, 고리 하늘색 공, 경로 분홍 공)는 보기·편집 상태 모두에서 끈다.
// 편집 상태에서 단면 위를 누르면 현재 도구가 동작한다(6.1). 그때 카메라 회전은 잠긴다.
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let dragging = null; // { kind: 'section' | 'knob' | 'brush' | 'loop' | 'path', ... }
function setPointer(e) {
  const r = renderer.domElement.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
}
// 마우스 광선이 단면 사각형과 만나는 점 (없으면 null)
function sectionHit() {
  const { n, u, v, origin } = sectionBasis(state.section);
  const r = raycaster.ray;
  const nv = new THREE.Vector3(...n);
  const den = nv.dot(r.direction);
  if (Math.abs(den) < 1e-6) return null;
  const o = new THREE.Vector3(...origin);
  const t = o.clone().sub(r.origin).dot(nv) / den;
  if (t < 0) return null;
  const p = r.origin.clone().addScaledVector(r.direction, t);
  const d = p.clone().sub(o);
  if (Math.abs(d.dot(new THREE.Vector3(...u))) > HALF || Math.abs(d.dot(new THREE.Vector3(...v))) > HALF) return null;
  return [p.x, p.y, p.z];
}
// 카메라를 마주 보는 평면(점 P를 지남) 위의 마우스 점
function cameraPlaneHit(P) {
  const nv = camera.getWorldDirection(new THREE.Vector3());
  const r = raycaster.ray;
  const den = nv.dot(r.direction);
  if (Math.abs(den) < 1e-6) return null;
  const t = new THREE.Vector3(...P).sub(r.origin).dot(nv) / den;
  const out = r.origin.clone().addScaledVector(r.direction, t);
  return [out.x, out.y, out.z];
}
const clampBox = (p) => p.map((x) => THREE.MathUtils.clamp(x, -3, 3));

renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  // 도구를 쓰는 중에 두 번째 손가락이 닿으면(두 손가락 확대·이동) 도구를 끝낸다
  if (dragging) { if (!e.isPrimary) endDrag(); return; }
  if (!e.isPrimary) return;
  if (!sectionShown()) return; // 단면이 없는 공간 보기에는 끌 손잡이가 없다 (드래그 = 카메라)
  setPointer(e);
  raycaster.setFromCamera(pointer, camera);
  dragging = null;
  // 1) 고리·경로 손잡이 (가장 가까운 것)
  const knobs = [];
  if (state.loop.show) knobs.push(['loop', loopKnob]);
  if (state.path.show) for (const k of ['p0', 'm', 'p1']) knobs.push([k, pathKnobs[k]]);
  if (state.charge.placed && !state.playing) { knobs.push(['charge', chargeKnob]); knobs.push(['vtip', vTipKnob]); }
  let best = null;
  for (const [name, g] of knobs) {
    const hit = raycaster.intersectObject(g.getObjectByName('hit'), false);
    if (hit.length && (!best || hit[0].distance < best.d)) best = { name, d: hit[0].distance };
  }
  if (best) {
    const P = best.name === 'loop' ? state.loop.c : best.name === 'charge' ? chargePos() : best.name === 'vtip' ? vTipPos() : state.path[best.name];
    const grab = cameraPlaneHit(P);
    dragging = { kind: 'knob', name: best.name, offset: grab ? P.map((x, i) => x - grab[i]) : [0, 0, 0], anchor: [...P] };
  }
  // 2) 단면 손잡이
  if (!dragging && state.layers.plane && raycaster.intersectObject(handle.getObjectByName('handle-hit'), false).length) {
    const { n } = sectionBasis(state.section);
    const nv = new THREE.Vector3(...n);
    // 손잡이 위치 = 단면 원점 + 평면 안 모서리. 이 점을 지나는 법선 방향 직선을 따라 움직인다.
    const anchor = handle.getWorldPosition(new THREE.Vector3()).addScaledVector(nv, -state.section.offset);
    dragging = { kind: 'section', nv, anchor, startOffset: state.section.offset, startT: rayLineParam(nv, anchor) };
  }
  // 3) 편집 상태: 단면 위에서 도구
  if (!dragging && state.mode === 'edit') {
    const p = sectionHit();
    if (p) dragging = startTool(p);
  }
  if (!dragging) return;
  controls.enabled = false;
  renderer.domElement.setPointerCapture(e.pointerId);
  e.stopPropagation();
}, true);

renderer.domElement.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  setPointer(e);
  raycaster.setFromCamera(pointer, camera);
  const d = dragging;
  if (d.kind === 'section') {
    const t = rayLineParam(d.nv, d.anchor);
    const off = THREE.MathUtils.clamp(d.startOffset + (t - d.startT), -2.5, 2.5);
    state.section.offset = Math.round(off * 100) / 100;
    syncSectionUI();
    previewSection();
    requestSection(true);
  } else if (d.kind === 'knob' && (d.name === 'charge' || d.name === 'vtip')) {
    // 시험 전하와 v 화살표 끝은 단면 위에서 움직인다 (단면 밖이면 카메라 쪽 평면)
    const hit = sectionHit() || cameraPlaneHit(d.anchor);
    if (hit) moveChargeKnob(d.name, clampBox(hit));
  } else if (d.kind === 'knob') {
    const hit = cameraPlaneHit(d.anchor);
    if (!hit) return;
    moveKnob(d.name, clampBox(hit.map((x, i) => x + d.offset[i])));
  } else {
    const p = sectionHit();
    if (p) moveTool(d, p);
  }
});
function endDrag() {
  if (!dragging) return;
  const d = dragging;
  dragging = null;
  controls.enabled = true;
  if (d.kind === 'section') requestSection(false);
  else if (d.kind !== 'knob') endTool(d);
  else requestPaths();
}
renderer.domElement.addEventListener('pointerup', endDrag);
renderer.domElement.addEventListener('pointercancel', endDrag);

function moveKnob(name, P) {
  if (name === 'loop') {
    state.loop.c = P;
    syncLoopUI();
    buildLoop();
  } else {
    const path = state.path;
    if (name === 'm') path.m = P;
    else {
      // 끝점을 옮겨도 휜 정도(가운데 점 − 두 끝의 중점)는 그대로
      const bend = path.m.map((x, i) => x - 0.5 * (path.p0[i] + path.p1[i]));
      path[name] = P;
      path.m = bend.map((x, i) => x + 0.5 * (path.p0[i] + path.p1[i]));
    }
    buildPath();
  }
  requestPaths();
}

// 편집 도구
function startTool(p) {
  if (state.tool === 'brush') {
    const d = { kind: 'brush', last: p, cur: p, start: state.hills.length };
    stamp(p);
    // 누르고 있으면 계속 찍힌다 (5절)
    d.timer = setInterval(() => stamp(d.cur), 160);
    return d;
  }
  if (state.tool === 'loop') {
    state.loop.show = true;
    moveKnob('loop', p);
    syncLoopUI();
    return { kind: 'loop' };
  }
  if (state.tool === 'contour') {
    setContourPick(p);
    return { kind: 'contour' };
  }
  if (state.tool === 'charge') {
    // 누른 곳 = 위치, 누른 채 끈 방향·길이 = 속도 v (3.8)
    setPlaying(false);
    const C = state.charge;
    C.placed = true; C.x0 = p; C.v0 = [0, 0, 0];
    resetRun();
    return { kind: 'charge', p0: p };
  }
  if (state.tool === 'path') {
    const d = { kind: 'path', before: JSON.parse(JSON.stringify(state.path)), p0: p };
    state.path = { show: true, p0: p, m: p, p1: p };
    syncPathUI();
    return d;
  }
  return null;
}
function moveTool(d, p) {
  if (d.kind === 'brush') {
    d.cur = p;
    const dist = Math.hypot(p[0] - d.last[0], p[1] - d.last[1], p[2] - d.last[2]);
    if (dist > 0.4 * state.brush.w) { stamp(p); d.last = p; }
  } else if (d.kind === 'loop') {
    moveKnob('loop', p);
  } else if (d.kind === 'contour') {
    setContourPick(p);
  } else if (d.kind === 'charge') {
    state.charge.v0 = p.map((x, i) => x - d.p0[i]);
    resetRun();
  } else if (d.kind === 'path') {
    state.path.p1 = p;
    state.path.m = p.map((x, i) => 0.5 * (x + d.p0[i]));
    buildPath();
    requestPaths();
  }
}
function endTool(d) {
  if (d.kind === 'brush') {
    clearInterval(d.timer);
    const n = state.hills.length - d.start;
    if (n > 0) state.strokes.push(n);
    requestSection(false);
  } else if (d.kind === 'path') {
    const P = state.path;
    // 끌지 않고 누르기만 했으면 원래 경로로
    if (Math.hypot(P.p1[0] - P.p0[0], P.p1[1] - P.p0[1], P.p1[2] - P.p0[2]) < 0.05) state.path = d.before;
    buildPath();
    requestPaths();
  } else if (d.kind === 'charge') {
    const C = state.charge;
    if (Math.hypot(...C.v0) < 0.05) {
      // 끌지 않고 누르기만 했으면 단면의 u 방향으로 기본 속도
      const { u } = sectionBasis(state.section);
      C.v0 = u.map((x) => 0.8 * x);
      toast('누른 채 끌면 속도 v의 방향·크기를 정합니다');
    }
    resetRun();
  } else if (d.kind !== 'contour') requestPaths();
}
// 등고선 한 줄: 누른 점(단면 좌표)을 지나는 A_n 등고선
function setContourPick(p) {
  state.contour.pick = p ? planeCoords(p) : null;
  syncContourUI();
  if (field) { renderContours(field.N > 1 ? (2 * HALF) / (field.N - 1) : 1); updateArrowLegend(); }
}
function setContourAll(on) {
  state.contour.all = on;
  $('l-contour').checked = on;
  renderField();
}

// ---------------------------------------------------------------- 게이지 (3.6, 5절)
let hillsFullWarned = false;
function stamp(p) {
  if (state.brush.k === 0) return;
  if (state.hills.length >= MAX_HILLS) {
    if (!hillsFullWarned) toast(`언덕이 ${MAX_HILLS}개로 가득 찼습니다. U(하나 지우기)나 C(쿨롱으로)를 쓰세요.`);
    hillsFullWarned = true;
    return;
  }
  state.hills.push([p[0], p[1], p[2], state.brush.k, state.brush.w]);
  gaugeChanged(true);
}
function gaugeChanged(interactive = false) {
  pool.setGauge(state.hills);
  setMainHills();
  buildHillMarkers();
  requestSection(interactive);
  requestPaths();
  updateNumbers();
  if (state.view === 'space') requestSpace();
}
function resetGauge() {
  if (!state.hills.length) return;
  state.hills = []; state.strokes = []; hillsFullWarned = false;
  gaugeChanged();
  toast('쿨롱 게이지로 되돌렸습니다 (∇·A = 0)');
}
function undoStroke() {
  const n = state.strokes.pop();
  if (!n) return;
  state.hills.splice(state.hills.length - n, n);
  hillsFullWarned = false;
  gaugeChanged();
}

// ---------------------------------------------------------------- 경로 적분 (3.7)
let pathRes = null;
function requestPaths() {
  const job = {};
  if (state.loop.show) job.loop = loopSpec();
  if (state.path.show) job.path = { p0: state.path.p0, m: state.path.m, p1: state.path.p1 };
  if (!job.loop && !job.path) { updateNumbers(); return; }
  pool.requestPaths(job);
}

// 수치 패널 (6.2: 왼쪽 위)
function num(x) {
  if (Math.abs(x) < 1e-8) return '0'; // 수치 잡음
  const a = Math.abs(x);
  if (a >= 1e-3 && a < 1e5) return x.toPrecision(5).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return x.toExponential(2).replace('e', '×10^').replace('+', '');
}
function diffText(a, b) {
  const m = Math.max(Math.abs(a), Math.abs(b));
  if (m < 1e-6) return '둘 다 0';
  return `상대 차이 ${(Math.abs(a - b) / m).toExponential(1)}`;
}
function updateNumbers() {
  const rows = [];
  const nh = state.hills.length;
  // 언덕 중심이 지금 단면 위에 있으면 단면 위에서 ∂λ/∂n = 0 (A_n 그대로). 단면 밖 언덕은 A_n을 바꾼다.
  const { n: nn } = sectionBasis(state.section);
  const offPlane = state.hills.filter((h) => Math.abs(h[0] * nn[0] + h[1] * nn[1] + h[2] * nn[2] - state.section.offset) > 1e-3 * h[4]).length;
  rows.push(nh ? `<div>게이지: λ 언덕 ${nh}개 <span class="dim">(이 단면 위 ${nh - offPlane}, 단면 밖 ${offPlane} · C = 쿨롱으로)</span></div>`
    : '<div>게이지: 쿨롱 <span class="dim">(∇·A = 0)</span></div>');
  if (state.loop.show) {
    const r = pathRes && pathRes.loop;
    rows.push(r
      ? `<div class="loopc">고리 ∮A′·dl = <b>${num(r.total)}</b></div>
         <div class="loopc">면 ∫B·da = <b>${num(r.flux)}</b> <span class="dim">(${diffText(r.total, r.flux)})</span></div>
         ${r.wireOnSurface ? '<div class="warn">⚠ 도선이 고리 면 위에 놓여 있어 면 적분이 맞지 않습니다. 고리를 띄우거나 기울이세요.</div>' : ''}`
      : '<div class="loopc">고리: 계산 중…</div>');
  }
  if (state.path.show) {
    const r = pathRes && pathRes.path;
    rows.push(r
      ? `<div class="pathc">열린 경로 ∫A′·dl = <b>${num(r.total)}</b></div>
         <div class="pathc dim">= 쿨롱 부분 ${num(r.coulomb)} + 게이지 부분 ∫∇λ·dl ${num(r.gauge)}</div>
         <div class="pathc">λ(끝) − λ(시작) = <b>${num(r.dLambda)}</b></div>`
      : '<div class="pathc">열린 경로: 계산 중…</div>');
  }
  rows.push(currentNumbers());
  if (state.charge.placed) rows.push(chargeNumbers());
  if (state.curlCheck) {
    const c = fieldStats.curl;
    rows.push(c
      ? `<div>수치 회전 검증: max |∇×A′ − B| / |B| = <b>${c.rel.toExponential(1)}</b> ${c.rel < CURL_TOL ? '✓' : '✗'} <span class="dim">(허용치 ${CURL_TOL})</span>
         <span class="dim">(단면 점 ${c.n - c.skipped}개${c.skipped ? `, 솔레노이드 벽 위 ${c.skipped}개 제외` : ''}, h = ${DERIV_H})</span></div>`
      : '<div>수치 회전 검증: 계산 중…</div>');
  }
  $('numbers').innerHTML = rows.join('');
}
// 마우스 광선과 직선 (anchor + t·dir)의 가장 가까운 점의 t
function rayLineParam(dir, anchor) {
  const r = raycaster.ray;
  const w0 = new THREE.Vector3().subVectors(anchor, r.origin);
  const b = dir.dot(r.direction), d = dir.dot(w0), e = r.direction.dot(w0);
  const den = 1 - b * b;
  if (den < 1e-6) return 0;
  return (b * e - d) / den;
}
// 계산 결과가 오기 전에 평면 테두리만 먼저 옮긴다 (손에 붙어 움직이게)
function previewSection() { placeSectionGroup(state.section); }

// ---------------------------------------------------------------- 시험 전하 (3.8, 3.9, M8)
// 정지: 전하는 그 자리에 있고, v 화살표와 "재생 시 받을 힘" F = qv×B 화살표를 보인다 (정지한 전하는 실제로 힘을 받지 않는다).
// 재생: 보리스 방식으로 움직인다(charge.js). 시간 간격은 ω·dt ≤ 0.05. 궤적 꼬리를 3D로 남긴다.
// 힘은 B만 쓰므로 게이지 붓과 무관하다. 전류 끄기 충격량(3.9)은 쿨롱 게이지 A로 (A′가 아님).
const CHARGE_POS = 0xff5a4a, CHARGE_NEG = 0x4aa8ff;
const chargeKnob = makeKnob(CHARGE_POS, 0.075);
const vTipKnob = makeKnob(0xffffff, 0.045);
chargeKnob.visible = vTipKnob.visible = false;
function makeArrow3(color) {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthTest: false });
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(shaftGeo, mat), head = new THREE.Mesh(headGeo, mat);
  shaft.renderOrder = head.renderOrder = 7;
  g.add(shaft, head);
  g.visible = false;
  scene.add(g);
  return g;
}
const vArrow = makeArrow3(0xffffff), fArrow = makeArrow3(0xc58cff), pArrow = makeArrow3(0xffd24a), eArrow = makeArrow3(0x40f0d0);
const _az = new THREE.Vector3(0, 0, 1), _ad = new THREE.Vector3();
function setArrow3(g, o, d, L) {
  const m = Math.hypot(d[0], d[1], d[2]);
  if (!(L > 1e-4) || !(m > 0)) { g.visible = false; return; }
  const [shaft, head] = g.children;
  const w = 0.016 * lineScale(), hl = Math.min(0.13 * lineScale(), 0.45 * L);
  g.position.set(o[0], o[1], o[2]);
  g.quaternion.setFromUnitVectors(_az, _ad.set(d[0] / m, d[1] / m, d[2] / m));
  shaft.scale.set(w, w, Math.max(1e-4, L - hl));
  head.scale.set(w * 3.2, w * 3.2, hl);
  head.position.set(0, 0, L - hl);
  g.visible = true;
}
// 궤적 꼬리
const TRAIL_MAX = 5000;
const trailTube = new THREE.InstancedMesh(cylGeo, new THREE.MeshBasicMaterial({ color: 0xff9a8a, transparent: true, opacity: 0.75, depthWrite: false }), TRAIL_MAX);
trailTube.count = 0; trailTube.frustumCulled = false; trailTube.renderOrder = 5; trailTube.userData.radius = 0.01;
scene.add(trailTube);
const chargeLabel = document.getElementById('charge-label');

let run = null; // 재생 중이거나 재생하다 멈춘 상태: { s: {x, v}, t, trail, stop, trailDirty }
function resetRun() { run = null; trailTube.count = 0; updateNumbers(); syncChargeUI(); }
function chargePos() { return run ? run.s.x : state.charge.x0; }
function chargeVel() { return run ? run.s.v : state.charge.v0; }
function vTipPos() { const x = chargePos(), v = chargeVel(); return [x[0] + v[0], x[1] + v[1], x[2] + v[2]]; }
function moveChargeKnob(name, P) {
  const C = state.charge;
  if (name === 'charge') {
    const v = chargeVel();
    C.x0 = P; C.v0 = [...v];
  } else {
    const x = chargePos();
    C.x0 = [...x]; C.v0 = P.map((p, i) => p - x[i]);
  }
  resetRun();
}
function setPlaying(on) {
  if (on && !state.charge.placed) { toast('먼저 시험 전하를 놓으세요: "전하 놓기" 도구로 단면을 누르고 끌기'); on = false; }
  if (on && run && run.stop) resetRun(); // 멈춘 궤적에서 다시 재생하면 처음부터
  state.playing = on;
  syncChargeUI();
  updateNumbers();
}
function togglePlay() { setPlaying(!state.playing); }

const _cb = [0, 0, 0], _ca = new Float64Array(6);
const chargeB = (x, y, z, out) => sceneB(mainScene, x, y, z, out);
// 시뮬레이션 시간 T만큼 진행: 시험 전하(재생 중일 때)와 전류 끄기·켜기(ramp)를 같은 시계로.
// 전하는 rampStep: B = f·B, E = −ḟ·A(쿨롱). 전류가 일정하면 ḟ = 0이라 자기력만 (보리스, 속력 보존).
const chargeAB = (x, y, z, out) => sceneAB0(mainScene, x, y, z, out);
function advanceCharge(T) {
  const C = state.charge, Cur = state.current;
  let active = C.placed && state.playing;
  if (active) {
    if (!run) run = { s: { x: [...C.x0], v: [...C.v0] }, t: 0, trail: [[...C.x0]], stop: null, v0: Math.hypot(...C.v0), trailDirty: true };
    if (run.stop) { setPlaying(false); active = false; }
  }
  if (!active && !Cur.ramp) return;
  const qm = C.q * C.qm;
  let left = T, steps = 0;
  while (left > 1e-12 && steps < 800) {
    const R = Cur.ramp;
    let h = left;
    if (R) h = Math.min(h, R.tau - R.t, R.tau / 300);
    const [f, fd] = R ? rampF(R.t + 0.5 * h, R.tau, R.dir) : [Cur.f, 0];
    if (active) {
      const x = run.s.x;
      sceneB(mainScene, x[0], x[1], x[2], _cb);
      const sp0 = Math.hypot(...run.s.v);
      h = Math.min(h, stepSize(f * Math.hypot(..._cb), qm, sp0));
      const E = rampStep(chargeAB, run.s, h, qm, f, fd);
      // 전기력 충격량 q∫E dt (|q| = 1): 자기력 몫과 나눠서 qA와 비교한다
      if (R && R.start) for (let k = 0; k < 3; k++) R.start.impE[k] += C.q * E[k] * h;
      run.t += h;
      const sp = Math.hypot(...run.s.v);
      const last = run.trail[run.trail.length - 1];
      if (Math.hypot(x[0] - last[0], x[1] - last[1], x[2] - last[2]) > 0.015) {
        run.trail.push([...x]);
        if (run.trail.length > TRAIL_MAX) run.trail.splice(0, run.trail.length - TRAIL_MAX);
        run.trailDirty = true;
      }
      // 도선 안(ρ < ε)으로 들어가면 멈춘다 (3.8). 한 걸음에 지나쳐 버리지 않게 한 걸음 거리도 함께 본다.
      const near = Math.max(EPS, sp * h);
      if (mainScene.segs.length && wireDistance(mainScene.segs, x[0], x[1], x[2]) < near) run.stop = '도선에 닿아 멈춤 (도선 안을 지나는 궤적은 물리적으로 의미 없음)';
      else if (mainScene.sols.length && solenoidWallDistance(mainScene.sols, x[0], x[1], x[2]) < near) run.stop = '솔레노이드 벽(감은 도선)에 닿아 멈춤';
      else if (Math.hypot(x[0], x[1], x[2]) > 9) run.stop = '화면 밖 멀리 나가서 멈춤';
    }
    if (R) {
      R.t += h;
      Cur.f = rampF(R.t, R.tau, R.dir)[0];
      if (R.start && !active) R.start.paused = true; // 전하를 멈춘 채로 지나간 구간이 있으면 Δp 비교를 하지 않는다
      if (R.t >= R.tau - 1e-12) finishRamp();
    }
    left -= h; steps++;
    if (active && run.stop) break;
  }
  if (Cur.ramp) applyFieldFade();
  if (active && run.stop) { toast(run.stop); setPlaying(false); }
}

// ---- 전류 끄기·켜기 (3.9 애니메이션)
function startRamp(dir) {
  const Cur = state.current, C = state.charge;
  if (Cur.ramp) return;
  if ((dir < 0 && Cur.f <= 0) || (dir > 0 && Cur.f >= 1)) { toast(dir < 0 ? '전류가 이미 꺼져 있습니다' : '전류가 이미 켜져 있습니다'); return; }
  Cur.ramp = { dir, t: 0, tau: Cur.tau, start: null };
  Cur.last = null;
  if (C.placed) {
    // 시작할 때의 위치·운동량과 qA(쿨롱)를 기억해 두었다가 끝나면 Δp와 비교한다
    if (run && run.stop) resetRun();
    setPlaying(true);
    const x = chargePos(), v = chargeVel();
    const a = sceneAB0(mainScene, x[0], x[1], x[2], new Float64Array(6));
    Cur.ramp.start = { x: [...x], v: [...v], qA: [C.q * a[0], C.q * a[1], C.q * a[2]].map((c) => -dir * c), impE: [0, 0, 0], paused: false };
  }
  syncCurrentUI();
}
function finishRamp() {
  const Cur = state.current, R = Cur.ramp, C = state.charge;
  Cur.f = R.dir < 0 ? 0 : 1;
  Cur.ramp = null;
  if (R.start && run && !R.start.paused) {
    const v = run.s.v;
    // p = m v, |q| = 1 이므로 m = 1/(q/m)
    Cur.last = { dir: R.dir, dp: [0, 1, 2].map((k) => (v[k] - R.start.v[k]) / C.qm), impE: R.start.impE, want: R.start.qA, moved: Math.hypot(...run.s.x.map((x, k) => x - R.start.x[k])) };
  }
  applyFieldFade();
  syncCurrentUI();
  updateNumbers();
}
function applyFieldFade() {
  const f = state.current.f;
  fadeU.value = f;
  colorMat.uniforms.opacity.value = 0.88 * f;
  contourAll.material.opacity = state.contour.opacity * f;
  contourOne.material.opacity = f;
}
function syncCurrentUI() {
  const Cur = state.current;
  const badge = document.getElementById('current-badge');
  badge.hidden = Cur.f >= 1 && !Cur.ramp;
  badge.textContent = Cur.ramp ? `전류 ${Cur.ramp.dir < 0 ? '끄는' : '켜는'} 중: I = ${Math.round(Cur.f * 100)}% · E = −∂A/∂t` : `전류 꺼짐 (I = 0, A = B = 0)${Cur.f > 0 ? '' : ' · "전류 켜기"로 되돌림'}`;
  const off = document.getElementById('cur-off'), on = document.getElementById('cur-on');
  if (!off) return;
  off.disabled = !!Cur.ramp || Cur.f <= 0;
  on.disabled = !!Cur.ramp || Cur.f >= 1;
  document.getElementById('s-tau').value = Cur.tau; document.getElementById('v-tau').textContent = `${Cur.tau.toFixed(1)}`;
}
function currentNumbers() {
  const Cur = state.current, rows = [];
  if (Cur.ramp || Cur.f < 1) rows.push(`<div class="imp">전류 I = ${Math.round(Cur.f * 100)}%${Cur.ramp ? (Cur.ramp.dir < 0 ? ' (끄는 중)' : ' (켜는 중)') : ''} <span class="dim">· 장 표시 밝기 ∝ I · 경로 적분 수치는 전류가 다 흐를 때 값</span></div>`);
  if (Cur.last) {
    const L = Cur.last;
    const rel = Math.hypot(...L.impE.map((x, k) => x - L.want[k])) / Math.max(1e-12, Math.hypot(...L.want));
    rows.push(`<div class="imp">전류를 ${L.dir < 0 ? '끈' : '켠'} 동안 전기력 충격량 q∫E dt = <b>${vecText(...L.impE)}</b></div>`);
    rows.push(`<div class="imp">${L.dir < 0 ? '' : '−'}qA(쿨롱, 시작 위치) = <b>${vecText(...L.want)}</b> <span class="dim">(벡터 차이 ${rel.toExponential(1)} · 그동안 움직인 거리 ${num(L.moved)}: 전하가 움직이면 지나간 자리의 A를 따라 조금씩 달라짐)</span></div>`);
    rows.push(`<div class="imp dim">운동량 전체 변화 Δp = ${vecText(...L.dp)} (자기력 qv×B 몫 포함. 정지한 전하면 위와 같음)</div>`);
  }
  return rows.join('');
}

let chargeNumTimer = 0;
function updateCharge(dt) {
  const C = state.charge;
  const on = C.placed;
  if (state.playing || state.current.ramp) {
    advanceCharge(dt * C.speed);
    if (state.current.ramp || (chargeNumTimer -= dt) <= 0) { chargeNumTimer = 0.2; syncCurrentUI(); updateNumbers(); }
  }
  chargeKnob.visible = vTipKnob.visible = on;
  if (!on) { vArrow.visible = fArrow.visible = pArrow.visible = eArrow.visible = false; chargeLabel.hidden = true; trailTube.count = 0; return; }
  const x = chargePos(), v = chargeVel();
  chargeKnob.children[0].material.color.setHex(C.q > 0 ? CHARGE_POS : CHARGE_NEG);
  trailTube.material.color.setHex(C.q > 0 ? 0xff9a8a : 0x9ac8ff);
  chargeKnob.position.set(x[0], x[1], x[2]);
  chargeKnob.scale.setScalar(lineScale());
  const sp = Math.hypot(...v);
  setArrow3(vArrow, x, v, sp);
  vTipKnob.position.set(x[0] + v[0], x[1] + v[1], x[2] + v[2]);
  vTipKnob.visible = !state.playing && sp > 1e-6;
  // F = q v × B (q = ±1). 길이 ∝ √|F| (0.35·√|F|, 최대 1.8)
  sceneB(mainScene, x[0], x[1], x[2], _cb);
  const fcur = state.current.f;
  _cb[0] *= fcur; _cb[1] *= fcur; _cb[2] *= fcur;
  // 전류를 끄거나 켜는 동안 유도 전기장 E = −ḟ A(쿨롱): 청록 화살표
  if (state.current.ramp) {
    sceneAB0(mainScene, x[0], x[1], x[2], _ca);
    const fd = rampF(state.current.ramp.t, state.current.ramp.tau, state.current.ramp.dir)[1];
    const E = [-fd * _ca[0], -fd * _ca[1], -fd * _ca[2]];
    setArrow3(eArrow, x, E.map((e) => C.q * e), Math.min(1.8, 0.35 * Math.sqrt(Math.hypot(...E))));
  } else eArrow.visible = false;
  const F = [C.q * (v[1] * _cb[2] - v[2] * _cb[1]), C.q * (v[2] * _cb[0] - v[0] * _cb[2]), C.q * (v[0] * _cb[1] - v[1] * _cb[0])];
  const Fm = Math.hypot(...F);
  const LF = Math.min(1.8, 0.35 * Math.sqrt(Fm));
  setArrow3(fArrow, x, F, LF);
  // 전류 끄기 충격량 Δp = q A(쿨롱) (3.9)
  if (C.impulse) {
    sceneAB0(mainScene, x[0], x[1], x[2], _ca);
    const P = [C.q * fcur * _ca[0], C.q * fcur * _ca[1], C.q * fcur * _ca[2]]; // 남은 전류만큼
    setArrow3(pArrow, x, P, Math.min(1.8, 0.35 * Math.sqrt(Math.hypot(...P))));
  } else pArrow.visible = false;
  // 힘 화살표 끝에 라벨
  if (fArrow.visible) {
    const tip = new THREE.Vector3(x[0] + F[0] / Fm * LF, x[1] + F[1] / Fm * LF, x[2] + F[2] / Fm * LF).project(camera);
    if (tip.z < 1) {
      chargeLabel.textContent = state.playing ? 'F = qv×B' : '재생 시 받을 힘 F = qv×B';
      chargeLabel.style.left = `${((tip.x + 1) / 2) * window.innerWidth + 8}px`;
      chargeLabel.style.top = `${((1 - tip.y) / 2) * window.innerHeight - 10}px`;
      chargeLabel.hidden = false;
    } else chargeLabel.hidden = true;
  } else chargeLabel.hidden = true;
  if (run && run.trailDirty) { setTube(trailTube, run.trail, false); run.trailDirty = false; }
  if (!run) trailTube.count = 0;
}
function chargeNumbers() {
  const C = state.charge, x = chargePos(), v = chargeVel();
  sceneB(mainScene, x[0], x[1], x[2], _cb);
  for (let k = 0; k < 3; k++) _cb[k] *= state.current.f;
  const B = Math.hypot(..._cb), sp = Math.hypot(...v);
  const F = Math.hypot(v[1] * _cb[2] - v[2] * _cb[1], v[2] * _cb[0] - v[0] * _cb[2], v[0] * _cb[1] - v[1] * _cb[0]);
  const rows = [`<div class="chg">시험 전하 q ${C.q > 0 ? '+' : '−'} · q/m = ${num(C.qm)} · <b>${state.playing ? '재생 중' : '정지'}</b> <span class="dim">(Enter)</span></div>`];
  rows.push(`<div class="chg">|v| = ${num(sp)} · |B| = ${num(B)} · ${state.playing ? '' : '재생 시 받을 힘 '}|F| = |qv×B| = <b>${num(F)}</b></div>`);
  if (B > 0 && sp > 0) rows.push(`<div class="chg dim">자이로 반지름 m v⊥/(|q|B) = ${num(Math.hypot(v[1] * _cb[2] - v[2] * _cb[1], v[2] * _cb[0] - v[0] * _cb[2], v[0] * _cb[1] - v[1] * _cb[0]) / B / (C.qm * B))} (이 자리의 B로)</div>`);
  if (run) rows.push(`<div class="chg dim">t = ${num(run.t)} · |v|/|v₀| − 1 = ${run.v0 > 0 ? (sp / run.v0 - 1).toExponential(1) : '0'} ${state.current.last || state.current.ramp ? '(전류를 끄고 켜는 동안은 E가 일을 해서 바뀜)' : '(보리스: 속력 보존)'}</div>`);
  if (run && run.stop) rows.push(`<div class="warn">⚠ ${run.stop}. "처음으로" 또는 재생.</div>`);
  if (C.impulse) {
    sceneAB0(mainScene, x[0], x[1], x[2], _ca);
    const fc = state.current.f;
    rows.push(`<div class="imp">전류를 끄면 받을 충격량 Δp = qA(쿨롱) = ${vecText(C.q * fc * _ca[0], C.q * fc * _ca[1], C.q * fc * _ca[2])} · |Δp| = <b>${num(fc * Math.hypot(_ca[0], _ca[1], _ca[2]))}</b></div>`);
    rows.push(`<div class="imp dim">게이지 붓과 무관 (∂λ/∂t = 0이라 A′가 아니라 A의 변화량)${hasLongWire() ? '. 긴 직선 도선은 먼 되돌이 도선 때문에 큰 값' : ''}</div>`);
  }
  return rows.join('');
}
function syncChargeUI() {
  const C = state.charge;
  const b = document.getElementById('ch-play');
  if (!b) return;
  b.textContent = state.playing ? '⏸ 정지' : '▶ 재생';
  b.classList.toggle('active', state.playing);
  document.querySelectorAll('[data-q]').forEach((e) => e.classList.toggle('active', +e.dataset.q === C.q));
  document.getElementById('s-chqm').value = Math.log10(C.qm); document.getElementById('v-chqm').textContent = num(C.qm);
  document.getElementById('s-chsp').value = C.speed; document.getElementById('v-chsp').textContent = `${C.speed.toFixed(1)}×`;
  document.getElementById('ch-impulse').checked = C.impulse;
}

// ---------------------------------------------------------------- 패널 UI
const $ = (id) => document.getElementById(id);
const presetBox = $('preset-buttons');
PRESETS.forEach((p, i) => {
  const b = document.createElement('button');
  b.textContent = `${i + 1} ${p.name}`;
  b.addEventListener('click', () => loadPreset(i));
  presetBox.appendChild(b);
});
$('opt-finite').addEventListener('change', (e) => {
  state.options.finite = e.target.checked;
  if (PRESETS[state.presetIndex].key === 'solenoid') reloadWiresOnly();
});
$('opt-opposite').addEventListener('change', (e) => {
  state.options.opposite = e.target.checked;
  if (PRESETS[state.presetIndex].key === 'parallel') reloadWiresOnly();
});
function reloadWiresOnly(interactive = false) {
  const p = PRESETS[state.presetIndex];
  const wires = p.build(state.options);
  const segs = wiresToSegments(wires);
  const sols = presetSolenoids(p, state.options);
  segCount = segs.length / 7; solCount = sols.length / 8;
  pool.setWires(segs, sols);
  setMainWires(segs, sols);
  buildWires(wires);
  setPlaying(false); resetRun();
  requestSection(interactive);
  requestPaths();
  if (state.view === 'space') requestSpace();
}

const PLANES = { xy: SECTION_XY, yz: SECTION_YZ, zx: SECTION_ZX };
function setPlane(key) {
  state.section = { ...PLANES[key], offset: state.section.offset };
  syncSectionUI();
  requestSection();
}
document.querySelectorAll('[data-plane]').forEach((b) => b.addEventListener('click', () => setPlane(b.dataset.plane)));

for (const key of ['offset', 'theta', 'phi']) {
  const s = $(`s-${key}`);
  s.addEventListener('input', () => {
    state.section[key] = parseFloat(s.value);
    syncSectionUI();
    previewSection();
    requestSection(true);
  });
  s.addEventListener('change', () => requestSection(false));
}
$('s-grid').addEventListener('input', (e) => { $('v-grid').textContent = e.target.value; });
$('s-grid').addEventListener('change', (e) => { state.grid = parseInt(e.target.value, 10); requestSection(); });

for (const key of ['aArrow', 'bArrow']) {
  $(`l-${key}`).addEventListener('change', (e) => { state.layers[key] = e.target.checked; renderField(); });
}
document.querySelectorAll('[data-pair]').forEach((b) => b.addEventListener('click', () => {
  const pair = b.dataset.pair;
  state.layers.aArrow = pair === 'curl';
  state.layers.bArrow = pair === 'contour';
  state.layers.color = pair === 'curl' ? 'Bn' : 'An';
  syncUI();
  renderField();
}));
$('l-plane').addEventListener('change', (e) => { state.layers.plane = e.target.checked; applyPlaneVisibility(); });
$('s-wire').addEventListener('input', (e) => {
  state.wireOpacity = parseFloat(e.target.value);
  $('v-wire').textContent = state.wireOpacity.toFixed(2);
  applyWireOpacity();
});
function setCurrentAnim(on) {
  state.currentAnim = on;
  $('l-current').checked = on;
  applyCurrentStyle();
}
$('l-current').addEventListener('change', (e) => setCurrentAnim(e.target.checked));
function setScaleLock(on) {
  scaleLock = on ? {} : null;
  $('l-lock').checked = on;
  renderField();
}
$('l-lock').addEventListener('change', (e) => setScaleLock(e.target.checked));
document.querySelectorAll('input[name=l-color]').forEach((r) =>
  r.addEventListener('change', () => {
    state.layers.color = r.value;
    if (needDeriv() && !(field && field.deriv)) requestSection(); else renderField();
  }));

// ---- 게이지·경로 패널 (M3, M4)
function setMode(mode) {
  state.mode = mode;
  controls.enableRotate = mode === 'view';
  document.body.classList.toggle('edit-mode', mode === 'edit');
  syncToolUI();
}
function setTool(tool) {
  state.tool = tool;
  // 도구는 단면 위에서 쓴다: 단면이 없는 공간 보기면 단면 겹쳐 보기를 켠다
  if (!sectionShown()) { setOverlay(true); toast('도구는 단면 위에서 씁니다: 단면 겹쳐 보기를 켰습니다 (O)'); }
  if (tool === 'loop' && !state.loop.show) { state.loop.show = true; buildLoop(); requestPaths(); }
  if (tool === 'path' && !state.path.show) { state.path.show = true; buildPath(); requestPaths(); }
  setMode('edit');
}
$('mode-view').addEventListener('click', () => setMode('view'));
$('mode-edit').addEventListener('click', () => setMode('edit'));
document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
const TOOL_HINT = {
  brush: '단면을 누르면 λ 언덕이 찍힙니다. 누른 채 끌거나 가만히 있으면 계속 찍힙니다.',
  loop: '단면을 누르면 고리 중심이 그리로 옵니다.',
  path: '단면 위를 누른 채 끌면 새 직선 경로.',
  contour: '단면을 누르면 그 점을 지나는 A_n 등고선 한 줄. 누른 채 끌면 따라 움직입니다.',
  charge: '단면을 누른 곳 = 전하 위치, 누른 채 끈 방향·길이 = 속도 v. 놓은 뒤 공(전하)이나 흰 공(v 끝)을 끌어 고칩니다.',
};
function syncToolUI() {
  $('mode-view').classList.toggle('active', state.mode === 'view');
  $('mode-edit').classList.toggle('active', state.mode === 'edit');
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === state.tool));
  document.querySelectorAll('.tool-opts').forEach((d) => { d.style.display = d.dataset.for === state.tool ? '' : 'none'; });
  const badge = $('mode-badge');
  badge.hidden = state.mode !== 'edit';
  badge.textContent = `편집: ${{ brush: '게이지 붓', loop: '고리', path: '열린 경로', contour: '등고선 한 줄', charge: '시험 전하' }[state.tool]} · Space = 보기로`;
  $('tool-hint').textContent = state.mode === 'edit'
    ? `편집 중 (카메라 회전 잠김, 휠 확대·오른쪽 드래그 이동은 됨): ${TOOL_HINT[state.tool]}`
    : '보기 상태: 드래그 = 카메라 회전. 도구를 고르면 편집 상태가 됩니다.';
  $('s-bk').value = state.brush.k; $('v-bk').textContent = (state.brush.k > 0 ? '+' : '') + state.brush.k.toFixed(1);
  $('s-bw').value = state.brush.w; $('v-bw').textContent = state.brush.w.toFixed(2);
  $('l-curlcheck').checked = state.curlCheck;
  syncLoopUI(); syncPathUI(); syncContourUI();
}
function syncContourUI() {
  const C = state.contour;
  $('l-contour').checked = C.all;
  $('s-cn').value = C.n; $('v-cn').textContent = `${C.n}칸`;
  $('s-cop').value = C.opacity; $('v-cop').textContent = C.opacity.toFixed(2);
  $('l-probe').checked = state.probe;
  $('contour-clear').disabled = !C.pick;
}
$('l-contour').addEventListener('change', (e) => setContourAll(e.target.checked));
$('s-cn').addEventListener('input', (e) => { state.contour.n = parseInt(e.target.value, 10); syncContourUI(); renderField(); });
$('s-cop').addEventListener('input', (e) => { state.contour.opacity = contourAll.material.opacity = parseFloat(e.target.value); syncContourUI(); });
$('contour-clear').addEventListener('click', () => { setContourPick(null); syncContourUI(); });
$('l-probe').addEventListener('change', (e) => setProbe(e.target.checked));
$('s-bk').addEventListener('input', (e) => { state.brush.k = parseFloat(e.target.value); syncToolUI(); });
$('s-bw').addEventListener('input', (e) => { state.brush.w = parseFloat(e.target.value); syncToolUI(); });
$('gauge-reset').addEventListener('click', resetGauge);
$('gauge-undo').addEventListener('click', undoStroke);
$('l-curlcheck').addEventListener('change', (e) => {
  state.curlCheck = e.target.checked;
  updateNumbers();
  if (state.curlCheck) requestSection();
});

const LOOP_SLIDERS = { la: 'a', lb: 'b', lth: 'theta', lph: 'phi' };
function syncLoopUI() {
  const L = state.loop;
  $('loop-show').checked = L.show;
  document.querySelectorAll('[data-shape]').forEach((b) => b.classList.toggle('active', b.dataset.shape === L.shape));
  $('t-la').textContent = L.shape === 'circle' ? '반지름' : L.shape === 'ellipse' ? '반지름 a (u 방향)' : '반가로 a (u 방향)';
  $('t-lb').textContent = L.shape === 'ellipse' ? '반지름 b (v 방향)' : '반세로 b (v 방향)';
  $('w-lb').style.display = L.shape === 'circle' ? 'none' : '';
  for (const [id, key] of Object.entries(LOOP_SLIDERS)) {
    $(`s-${id}`).value = L[key];
    $(`v-${id}`).textContent = key === 'theta' || key === 'phi' ? `${Math.round(L[key])}°` : L[key].toFixed(2);
  }
  ['x', 'y', 'z'].forEach((ax, i) => { $(`s-l${ax}`).value = L.c[i]; $(`v-l${ax}`).textContent = L.c[i].toFixed(2); });
}
for (const [id, key] of Object.entries(LOOP_SLIDERS)) {
  $(`s-${id}`).addEventListener('input', (e) => { state.loop[key] = parseFloat(e.target.value); loopChanged(); });
}
['x', 'y', 'z'].forEach((ax, i) => $(`s-l${ax}`).addEventListener('input', (e) => {
  state.loop.c = state.loop.c.map((v, j) => (j === i ? parseFloat(e.target.value) : v));
  loopChanged();
}));
document.querySelectorAll('[data-shape]').forEach((b) => b.addEventListener('click', () => { state.loop.shape = b.dataset.shape; loopChanged(); }));
$('loop-show').addEventListener('change', (e) => { state.loop.show = e.target.checked; loopChanged(); });
function loopChanged() { syncLoopUI(); buildLoop(); requestPaths(); updateNumbers(); }

function syncPathUI() { $('path-show').checked = state.path.show; }
function pathChanged() { syncPathUI(); buildPath(); requestPaths(); updateNumbers(); }
$('path-show').addEventListener('change', (e) => { state.path.show = e.target.checked; pathChanged(); });
$('path-straight').addEventListener('click', () => {
  const P = state.path;
  P.m = P.p0.map((x, i) => 0.5 * (x + P.p1[i]));
  pathChanged();
});
$('path-reset').addEventListener('click', () => { state.path = { ...JSON.parse(JSON.stringify(PATH_HOME)), show: true }; pathChanged(); });
function applyPlaneVisibility() {
  frame.visible = state.layers.plane;
  handle.visible = state.layers.plane;
}

document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => cameraPreset(b.dataset.view)));

function togglePanel(force) {
  const closed = force ?? !document.body.classList.contains('panel-closed');
  document.body.classList.toggle('panel-closed', closed);
  $('panel-toggle').textContent = isDrawer() ? (closed ? '☰ 조작' : '▼ 닫기') : (closed ? '☰' : '▶');
  onResize();
}
// 폰 세로 화면(폭 700px 이하): 조작 패널이 아래 서랍 (6.3)
function isDrawer() { return window.innerWidth <= 700; }
// 발표 보기 (P, 6.2): 패널을 숨기고 글자·선·화살표를 키운다
function setPresent(on) {
  document.body.classList.toggle('present', on);
  onResize();
  buildWires(lastWires);
  buildLoop(); buildPath();
  if (field) renderField();
  if (spaceRes) renderSpace();
  hideProbe();
  if (on) toast(isDrawer() ? '발표 보기: 오른쪽 위 ✕ 로 나갑니다' : '발표 보기: P 또는 오른쪽 위 ✕ 로 나갑니다');
}
$('present-on').addEventListener('click', () => setPresent(true));
$('present-off').addEventListener('click', () => setPresent(false));
$('qr-on').addEventListener('click', () => { $('qr-box').hidden = false; });
$('qr-box').addEventListener('click', () => { $('qr-box').hidden = true; });
$('panel-toggle').addEventListener('click', () => togglePanel());

function syncSectionUI() {
  const s = state.section;
  $('s-offset').value = s.offset; $('v-offset').textContent = s.offset.toFixed(2);
  $('s-theta').value = s.theta; $('v-theta').textContent = `${Math.round(s.theta)}°`;
  $('s-phi').value = s.phi; $('v-phi').textContent = `${Math.round(s.phi)}°`;
  for (const [k, p] of Object.entries(PLANES)) {
    const on = p.theta === s.theta && p.phi === s.phi;
    document.querySelector(`[data-plane="${k}"]`).classList.toggle('active', on);
  }
}
function syncUI() {
  [...presetBox.children].forEach((b, i) => b.classList.toggle('active', i === state.presetIndex));
  const isParallel = PRESETS[state.presetIndex].key === 'parallel';
  $('opt-opposite-wrap').style.display = isParallel ? '' : 'none';
  $('opt-opposite').checked = state.options.opposite;
  $('opt-finite-wrap').style.display = PRESETS[state.presetIndex].key === 'solenoid' ? '' : 'none';
  $('opt-finite').checked = state.options.finite;
  syncSandboxUI();
  $('l-aArrow').checked = state.layers.aArrow;
  $('l-bArrow').checked = state.layers.bArrow;
  $('l-plane').checked = state.layers.plane;
  $('l-current').checked = state.currentAnim;
  $('l-lock').checked = !!scaleLock; // 새로고침 때 브라우저가 체크 상태만 되살려 실제 상태와 어긋나지 않게
  $('s-wire').value = state.wireOpacity; $('v-wire').textContent = state.wireOpacity.toFixed(2);
  document.querySelectorAll('input[name=l-color]').forEach((r) => { r.checked = r.value === state.layers.color; });
  $('s-grid').value = state.grid; $('v-grid').textContent = state.grid;
  applyPlaneVisibility();
  syncSectionUI();
  syncToolUI();
}

// ---- 샌드박스 도형 도선 (4절, M6)
const SB_NAMES = { ellipse: '타원 고리', rect: '직사각형 고리', line: '긴 직선 도선' };
const SB_SLIDERS = { 'sb-I': 'I', 'sb-a': 'a', 'sb-b': 'b', 'sb-th': 'theta', 'sb-ph': 'phi' };
const sbMark = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10),
  new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0.85, depthTest: false }));
sbMark.renderOrder = 6;
scene.add(sbMark);
// 긴 직선 도선(평행 도선 프리셋, 샌드박스 직선 도선)이 있으면 A에 큰 상수가 얹힌다 (먼 되돌이 도선, 게이지)
function hasLongWire() {
  const key = PRESETS[state.presetIndex].key;
  return key === 'parallel' || (key === 'sandbox' && state.options.sandbox.some((w) => w.type === 'line'));
}
function isSandbox() { return PRESETS[state.presetIndex].key === 'sandbox'; }
function sbList() { return state.options.sandbox; }
function sbChanged(interactive = false) {
  syncSandboxUI();
  if (isSandbox()) reloadWiresOnly(interactive);
}
function syncSandboxUI() {
  const on = isSandbox();
  $('sandbox-panel').style.display = on ? '' : 'none';
  const L = sbList();
  state.sandboxSel = Math.min(state.sandboxSel, L.length - 1);
  const sh = L[state.sandboxSel];
  sbMark.visible = on && !!sh;
  if (sh) sbMark.position.fromArray(sh.c);
  if (!on) return;
  const box = $('sb-list');
  box.innerHTML = '';
  L.forEach((w, i) => {
    const b = document.createElement('button');
    b.textContent = `${i + 1} ${SB_NAMES[w.type]}${w.I < 0 ? ' (−)' : ''}`;
    b.classList.toggle('active', i === state.sandboxSel);
    b.addEventListener('click', () => { state.sandboxSel = i; syncSandboxUI(); });
    box.appendChild(b);
  });
  $('sb-edit').style.display = sh ? '' : 'none';
  if (!sh) return;
  const isLine = sh.type === 'line';
  $('t-sb-a').textContent = isLine ? '' : sh.type === 'rect' ? '반가로 a (u 방향)' : '반지름 a (u 방향)';
  $('t-sb-b').textContent = sh.type === 'rect' ? '반세로 b (v 방향)' : '반지름 b (v 방향)';
  $('w-sb-a').style.display = $('w-sb-b').style.display = isLine ? 'none' : '';
  $('t-sb-th').textContent = isLine ? '도선 방향 기울기 θ' : '법선 기울기 θ';
  $('t-sb-ph').textContent = isLine ? '도선 방향 방위 φ' : '법선 방위 φ';
  for (const [id, key] of Object.entries(SB_SLIDERS)) {
    $(`s-${id}`).value = sh[key];
    $(`v-${id}`).textContent = key === 'theta' || key === 'phi' ? `${Math.round(sh[key])}°` : (key === 'I' && sh[key] > 0 ? '+' : '') + sh[key].toFixed(2);
  }
  ['x', 'y', 'z'].forEach((ax, i) => { $(`s-sb${ax}`).value = sh.c[i]; $(`v-sb${ax}`).textContent = sh.c[i].toFixed(2); });
}
for (const [id, key] of Object.entries(SB_SLIDERS)) {
  const el = $(`s-${id}`);
  el.addEventListener('input', () => { const sh = sbList()[state.sandboxSel]; if (!sh) return; sh[key] = parseFloat(el.value); sbChanged(true); });
  el.addEventListener('change', () => sbChanged(false));
}
['x', 'y', 'z'].forEach((ax, i) => {
  const el = $(`s-sb${ax}`);
  el.addEventListener('input', () => { const sh = sbList()[state.sandboxSel]; if (!sh) return; sh.c[i] = parseFloat(el.value); sbChanged(true); });
  el.addEventListener('change', () => sbChanged(false));
});
document.querySelectorAll('[data-sbadd]').forEach((b) => b.addEventListener('click', () => {
  const type = b.dataset.sbadd, L = sbList();
  // 새 도선은 겹치지 않게 조금씩 옮겨 놓는다
  const k = L.length;
  const c = type === 'line' ? [-1.7 + 0.4 * (k % 3), 0.8 * ((k % 2) ? 1 : -1), 0] : [0, 0, ((k % 5) - 2) * 0.5];
  L.push({ type, c, a: type === 'rect' ? 0.7 : 0.8, b: type === 'rect' ? 0.5 : 0.8, theta: 0, phi: 0, I: 1 });
  state.sandboxSel = L.length - 1;
  if (!isSandbox()) loadPreset(PRESETS.findIndex((p) => p.key === 'sandbox')); else sbChanged();
}));
$('sb-del').addEventListener('click', () => {
  const L = sbList();
  if (!L.length) return;
  L.splice(state.sandboxSel, 1);
  state.sandboxSel = Math.max(0, state.sandboxSel - 1);
  sbChanged();
});
$('sb-flip').addEventListener('click', () => { const sh = sbList()[state.sandboxSel]; if (sh) { sh.I = -sh.I; sbChanged(); } });
$('sb-reset').addEventListener('click', () => {
  state.options.sandbox = JSON.parse(JSON.stringify(SANDBOX_DEFAULT));
  state.sandboxSel = 0;
  sbChanged();
});

// ---- 시험 전하 패널 (M8)
$('ch-play').addEventListener('click', togglePlay);
$('ch-reset').addEventListener('click', () => { setPlaying(false); resetRun(); });
$('ch-clear').addEventListener('click', () => { setPlaying(false); state.charge.placed = false; resetRun(); });
document.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => { state.charge.q = +b.dataset.q; syncChargeUI(); updateNumbers(); }));
$('s-chqm').addEventListener('input', (e) => { state.charge.qm = Math.round(10 ** parseFloat(e.target.value) * 1000) / 1000; syncChargeUI(); updateNumbers(); });
$('s-chsp').addEventListener('input', (e) => { state.charge.speed = parseFloat(e.target.value); syncChargeUI(); });
$('cur-off').addEventListener('click', () => startRamp(-1));
$('cur-on').addEventListener('click', () => startRamp(+1));
$('s-tau').addEventListener('input', (e) => { state.current.tau = parseFloat(e.target.value); syncCurrentUI(); });
$('ch-impulse').addEventListener('change', (e) => { state.charge.impulse = e.target.checked; updateNumbers(); });
syncChargeUI();
syncCurrentUI();

// ---- 보기 전환, 공간 보기 패널
document.querySelectorAll('[data-viewmode]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.viewmode)));
function setSpaceOpt(key, val) {
  state.space[key] = val;
  syncViewUI();
  const needCalc = (key === 'bLines' && val && !(spaceRes && spaceRes.B)) || (key === 'aArrows' && val && !(spaceRes && spaceRes.arrows))
    || (key === 'bArrows' && val && !(spaceRes && spaceRes.arrowsB)) || key === 'density' || key === 'layers' || key === 'layerSpan' || key === 'arrowMode';
  if (key === 'fog' || key === 'fogAmount') { fogU.value = state.space.fog ? state.space.fogAmount : 0; return; }
  if (needCalc) requestSpace(); else renderSpace();
}
for (const key of ['aLines', 'aFlow', 'aArrows', 'bLines', 'bArrows', 'fog']) {
  $(`sp-${key}`).addEventListener('change', (e) => setSpaceOpt(key, e.target.checked));
}
$('sp-fogamt').addEventListener('input', (e) => setSpaceOpt('fogAmount', parseFloat(e.target.value)));
$('sp-overlay').addEventListener('change', (e) => setOverlay(e.target.checked));
$('sp-density').addEventListener('input', (e) => setSpaceOpt('density', parseInt(e.target.value, 10)));
$('sp-lineop').addEventListener('input', (e) => { state.space.lineOpacity = lineOpacityU.value = parseFloat(e.target.value); syncViewUI(); });
$('sp-arrowop').addEventListener('input', (e) => { state.space.arrowOpacity = arrowOpacityU.value = parseFloat(e.target.value); syncViewUI(); });
document.querySelectorAll('[data-arrowmode]').forEach((b) => b.addEventListener('click', () => setSpaceOpt('arrowMode', b.dataset.arrowmode)));
$('sp-layers').addEventListener('input', (e) => setSpaceOpt('layers', parseInt(e.target.value, 10)));
$('sp-span').addEventListener('input', (e) => setSpaceOpt('layerSpan', parseFloat(e.target.value)));
function syncViewUI() {
  document.querySelectorAll('[data-viewmode]').forEach((b) => b.classList.toggle('active', b.dataset.viewmode === state.view));
  for (const key of ['aLines', 'aFlow', 'aArrows', 'bLines', 'bArrows', 'fog']) $(`sp-${key}`).checked = state.space[key];
  $('sp-overlay').checked = state.overlay;
  $('sp-fogamt').value = state.space.fogAmount; $('v-fogamt').textContent = state.space.fogAmount.toFixed(2);
  $('fog-opts').style.display = state.space.fog ? '' : 'none';
  $('sp-density').value = state.space.density;
  $('sp-lineop').value = state.space.lineOpacity; $('v-lineop').textContent = state.space.lineOpacity.toFixed(2);
  $('sp-arrowop').value = state.space.arrowOpacity; $('v-arrowop').textContent = state.space.arrowOpacity.toFixed(2);
  $('sp-layers').value = state.space.layers; $('v-layers').textContent = `${state.space.layers}장`;
  $('sp-span').value = state.space.layerSpan; $('v-span').textContent = `±${state.space.layerSpan.toFixed(1)}`;
  $('arrow-opts').style.display = state.space.aArrows || state.space.bArrows ? '' : 'none';
  $('layer-opts').style.display = state.space.arrowMode === 'layers' ? '' : 'none';
  document.querySelectorAll('[data-arrowmode]').forEach((b) => b.classList.toggle('active', b.dataset.arrowmode === state.space.arrowMode));
  $('v-density').textContent = ['', '성기게', '보통', '촘촘히'][state.space.density];
}

// ---------------------------------------------------------------- 아직 없는 기능 안내
// 설계서 6.2의 단축키 중 아직 만들지 않은 것은 눌렀을 때 어느 단계 예정인지 알려 준다 (STATUS.md와 맞춘다).
const PLANNED_KEYS = {};
let toastTimer = 0;
function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}

// ---------------------------------------------------------------- 단축키 (6.2)
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range' && e.target.type !== 'checkbox' && e.target.type !== 'radio') return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { undoStroke(); e.preventDefault(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= String(PRESETS.length)) { loadPreset(parseInt(k, 10) - 1); e.preventDefault(); }
  else if (k === 'r') cameraPreset('home');
  else if (k === 'p') setPresent(!document.body.classList.contains('present'));
  else if (k === 'q') togglePanel();
  else if (k === 'k') setScaleLock(!scaleLock);
  else if (k === 'i') setCurrentAnim(!state.currentAnim);
  else if (k === ' ') { setMode(state.mode === 'view' ? 'edit' : 'view'); e.preventDefault(); }
  else if (k === 'c') resetGauge();
  else if (k === 's') setView(state.view === 'space' ? 'section' : 'space');
  else if (k === 'b') setSpaceOpt('bLines', !state.space.bLines);
  else if (k === 'u') undoStroke();
  else if (k === 'enter') { togglePlay(); e.preventDefault(); }
  else if (k === 'l') { if (!sectionShown()) toast('등고선은 단면 위에 그립니다: 단면 보기(S) 또는 단면 겹쳐 보기(O)'); setContourAll(!state.contour.all); }
  else if (k === 'o') { if (state.view !== 'space') toast('단면 겹쳐 보기는 A 공간 보기에서 (S)'); else setOverlay(!state.overlay); }
  else if (k === 'h') { setProbe(!state.probe); toast(state.probe ? '값 읽기 켬 (마우스를 단면 위에)' : '값 읽기 끔'); }
  else if (PLANNED_KEYS[k]) { toast(PLANNED_KEYS[k]); if (k === ' ') e.preventDefault(); }
  else if (k === 'z') setPlane('xy');
  else if (k === 'x') setPlane('yz');
  else if (k === 'y') setPlane('zx');
});

// ---------------------------------------------------------------- 크기, 루프
// 오른쪽 패널이 열려 있으면 장면의 중심을 패널을 뺀 영역의 가운데로 옮긴다.
function onResize() {
  const W = window.innerWidth, H = window.innerHeight;
  camera.aspect = W / H;
  const panelOpen = !document.body.classList.contains('panel-closed') && !document.body.classList.contains('present');
  const P = panelOpen && !isDrawer() ? document.getElementById('panel').offsetWidth : 0;
  // 폰 서랍이 열려 있으면 장면 중심을 서랍 위쪽 영역 가운데로
  const Pv = panelOpen && isDrawer() ? document.getElementById('panel').offsetHeight : 0;
  camera.aspect = (W + P) / (H + Pv);
  // 세로 시야각은 전체 틀(H + Pv) 기준이라, 서랍 위 영역(H − Pv)에 원래 시야 45°가 들어오게 넓힌다
  camera.fov = Pv > 0 ? 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(22.5)) * (H + Pv) / Math.max(1, H - Pv))) : 45;
  if (P > 0) camera.setViewOffset(W + P, H, P, 0, W, H);
  else if (Pv > 0) camera.setViewOffset(W, H + Pv, 0, Pv, W, H);
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
let wasDrawer = isDrawer();
window.addEventListener('resize', () => {
  if (isDrawer() !== wasDrawer) { wasDrawer = isDrawer(); togglePanel(document.body.classList.contains('panel-closed')); return; }
  onResize();
});

let lastT = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  if (fly) {
    fly.t += dt / fly.dur;
    const t = Math.min(1, fly.t), e = t * t * (3 - 2 * t);
    camera.position.lerpVectors(fly.p0, fly.p1, e);
    controls.target.lerpVectors(fly.t0, fly.t1, e);
    if (t >= 1) fly = null;
  }
  controls.update();
  if (fogU.value > 0) { const D = camera.position.distanceTo(controls.target); fogRangeU.value.set(D - SPACE_HALF, D + SPACE_HALF); }
  updateDots(dt);
  if (state.view === 'space') updateFlow(dt);
  updateCharge(dt);
  renderer.render(scene, camera);
});

// ---------------------------------------------------------------- 시작
if (isSmall) togglePanel(true); else togglePanel(false);
setView(state.view);
loadPreset(0);

// 서비스 워커: 첫 접속 뒤로는 파일을 기기에 두고 쓴다 (서버 부하 최소화). https 또는 localhost에서만 동작.
if ('serviceWorker' in navigator && window.isSecureContext && !location.search.includes('nosw')) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('service worker 등록 실패', e));
  // 새 버전이 깔리면 알리기만 한다 (발표 중에 저절로 새로고침되지 않게)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    const el = document.getElementById('info-stats');
    const note = document.createElement('div');
    note.textContent = '새 버전을 받았습니다. 새로고침하면 적용됩니다.';
    note.style.color = '#ffd27a';
    el.after(note);
  });
}

// 디버그·테스트용
window.__vv = { setView, setOverlay, setPlaying, get run() { return run; }, resetRun, setSpaceOpt, get spaceRes() { return spaceRes; }, get dirMesh() { return dirMesh; }, get pathRes() { return pathRes; }, get fieldStats() { return fieldStats; }, setMode, setTool, stamp, gaugeChanged, requestPaths, loopChanged, pathChanged, state, pool, loadPreset, setPlane, cameraPreset, renderField, computeStats, camera, get field() { return field; }, renderer, scene };
