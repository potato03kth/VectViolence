// worker.js — 단면 격자 위 A, B 계산 (설계서 7절: 계산은 웹 워커에서).
// 여러 워커가 격자의 행을 나눠 맡는다. 카메라 회전은 이 계산을 다시 부르지 않는다.
import { fieldAB, addSolenoidAB } from './physics.js';

let segs = null;
let sols = new Float64Array(0); // 무한장 솔레노이드 (해석해)
const out = new Float64Array(6);

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'wires') {
    segs = m.segs;
    sols = m.sols || new Float64Array(0);
    return;
  }
  if (m.type === 'section') {
    const { id, origin, u, v, half, N, row0, row1, eps } = m;
    const buf = new Float32Array((row1 - row0) * N * 6);
    const step = N > 1 ? (2 * half) / (N - 1) : 0;
    let k = 0;
    for (let j = row0; j < row1; j++) {
      const t = -half + j * step;
      for (let i = 0; i < N; i++) {
        const s = -half + i * step;
        const x = origin[0] + s * u[0] + t * v[0];
        const y = origin[1] + s * u[1] + t * v[1];
        const z = origin[2] + s * u[2] + t * v[2];
        if (segs) fieldAB(segs, x, y, z, out, eps);
        else out.fill(0);
        if (sols.length) addSolenoidAB(sols, x, y, z, out);
        buf[k++] = out[0]; buf[k++] = out[1]; buf[k++] = out[2];
        buf[k++] = out[3]; buf[k++] = out[4]; buf[k++] = out[5];
      }
    }
    self.postMessage({ type: 'section', id, row0, row1, buf }, [buf.buffer]);
  }
};
