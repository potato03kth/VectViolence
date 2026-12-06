// contour.js — 단면 격자 위 스칼라(A_n)의 등고선 (설계서 3.10, M4b). 마칭 스퀘어.
// 브라우저와 Node 양쪽에서 돈다 (테스트: test/contour.test.js).
//
// 격자: vals[j*N + i], i = 0..N−1 (u 방향), j = 0..N−1 (v 방향). 좌표는 격자 번호(실수) (i, j).
// 결과 선분: Float32Array [i0, j0, i1, j1, ...] (격자 번호 좌표). 화면 좌표로는 호출한 쪽에서 바꾼다.

// 격자 번호 좌표 (gi, gj)에서 쌍선형 보간 값
export function bilinear(vals, N, gi, gj) {
  const i = Math.max(0, Math.min(N - 2, Math.floor(gi))), j = Math.max(0, Math.min(N - 2, Math.floor(gj)));
  const fx = gi - i, fy = gj - j;
  const a = vals[j * N + i], b = vals[j * N + i + 1], c = vals[(j + 1) * N + i], d = vals[(j + 1) * N + i + 1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

// 한 값(level)의 등고선 선분. edges: 선분 양 끝이 놓인 격자 변의 번호 (연결 찾기용).
//   가로 변 (i,j)–(i+1,j) = 2·(j·N + i),  세로 변 (i,j)–(i,j+1) = 2·(j·N + i) + 1
// 칸 하나에 선분이 둘인 안장점 칸은 칸 가운데 값으로 나눈다.
export function isoSegments(vals, N, level, cellFilter = null) {
  const seg = [], edges = [], cells = [];
  const t = (a, b) => (level - a) / (b - a);
  for (let j = 0; j < N - 1; j++) {
    for (let i = 0; i < N - 1; i++) {
      if (cellFilter && !cellFilter(i, j)) continue;
      const v0 = vals[j * N + i], v1 = vals[j * N + i + 1], v2 = vals[(j + 1) * N + i + 1], v3 = vals[(j + 1) * N + i];
      if (!(Number.isFinite(v0) && Number.isFinite(v1) && Number.isFinite(v2) && Number.isFinite(v3))) continue;
      // 꼭짓점: 0 (i,j), 1 (i+1,j), 2 (i+1,j+1), 3 (i,j+1). 같은 값은 위쪽(≥)으로 친다.
      const c = (v0 >= level ? 1 : 0) | (v1 >= level ? 2 : 0) | (v2 >= level ? 4 : 0) | (v3 >= level ? 8 : 0);
      if (c === 0 || c === 15) continue;
      // 변 위 교점: 0 아래(0–1), 1 오른쪽(1–2), 2 위(3–2), 3 왼쪽(0–3)
      const P = (e) => {
        if (e === 0) return [i + t(v0, v1), j];
        if (e === 1) return [i + 1, j + t(v1, v2)];
        if (e === 2) return [i + t(v3, v2), j + 1];
        return [i, j + t(v0, v3)];
      };
      const E = (e) => (e === 0 ? 2 * (j * N + i) : e === 1 ? 2 * (j * N + i + 1) + 1 : e === 2 ? 2 * ((j + 1) * N + i) : 2 * (j * N + i) + 1);
      let pairs;
      switch (c) {
        case 1: case 14: pairs = [[3, 0]]; break;
        case 2: case 13: pairs = [[0, 1]]; break;
        case 3: case 12: pairs = [[3, 1]]; break;
        case 4: case 11: pairs = [[1, 2]]; break;
        case 6: case 9: pairs = [[0, 2]]; break;
        case 7: case 8: pairs = [[3, 2]]; break;
        case 5: case 10: {
          // 안장점: 가운데 값이 level보다 크면 위쪽 꼭짓점끼리 이어진다
          const mid = 0.25 * (v0 + v1 + v2 + v3);
          const highJoined = mid >= level;
          if (c === 5) pairs = highJoined ? [[3, 2], [0, 1]] : [[3, 0], [1, 2]];
          else pairs = highJoined ? [[3, 0], [1, 2]] : [[3, 2], [0, 1]];
          break;
        }
        default: pairs = [];
      }
      for (const [ea, eb] of pairs) {
        const a = P(ea), b = P(eb);
        seg.push(a[0], a[1], b[0], b[1]);
        edges.push(E(ea), E(eb));
        cells.push(j * (N - 1) + i);
      }
    }
  }
  return { seg: Float32Array.from(seg), edges, cells };
}

// 점 (gi, gj)를 지나는 등고선 한 줄. 같은 값의 곡선이 여러 조각이면 그 점을 지나는 조각만 (3.10).
// 반환: { level, seg } (seg가 비면 그 점에서 선이 생기지 않음: 격자 밖 등)
export function contourThrough(vals, N, gi, gj) {
  if (!(gi >= 0 && gj >= 0 && gi <= N - 1 && gj <= N - 1)) return { level: NaN, seg: new Float32Array(0) };
  const level = bilinear(vals, N, gi, gj);
  const { seg, edges, cells } = isoSegments(vals, N, level);
  const n = seg.length / 4;
  if (!n) return { level, seg };
  // 변 번호로 선분을 잇는다 (합집합 찾기)
  const parent = new Int32Array(n).map((_, k) => k);
  const find = (k) => { while (parent[k] !== k) { parent[k] = parent[parent[k]]; k = parent[k]; } return k; };
  const byEdge = new Map();
  for (let k = 0; k < n; k++) {
    for (const e of [edges[2 * k], edges[2 * k + 1]]) {
      const o = byEdge.get(e);
      if (o === undefined) byEdge.set(e, k);
      else parent[find(k)] = find(o);
    }
  }
  // 클릭한 점에 가장 가까운 선분이 속한 조각
  let best = -1, bd = Infinity;
  for (let k = 0; k < n; k++) {
    const d = distToSeg(gi, gj, seg[4 * k], seg[4 * k + 1], seg[4 * k + 2], seg[4 * k + 3]);
    if (d < bd) { bd = d; best = k; }
  }
  const root = find(best);
  const out = [];
  for (let k = 0; k < n; k++) if (find(k) === root) out.push(seg[4 * k], seg[4 * k + 1], seg[4 * k + 2], seg[4 * k + 3]);
  return { level, seg: Float32Array.from(out) };
}

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

// 같은 값 간격(step)의 등고선 전체. 값 = base + k·step (k 정수). maxLevels를 넘으면 가운데부터 잘라낸다.
// 반환: { seg, levels: 그은 값 개수 }
export function contourLevels(vals, N, step, base = 0, maxLevels = 400) {
  if (!(step > 0)) return { seg: new Float32Array(0), levels: 0 };
  let lo = Infinity, hi = -Infinity;
  for (const v of vals) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (!(hi > lo)) return { seg: new Float32Array(0), levels: 0 };
  let k0 = Math.ceil((lo - base) / step), k1 = Math.floor((hi - base) / step);
  if (k1 - k0 + 1 > maxLevels) {
    // 도선 바로 옆처럼 값이 아주 큰 곳은 선이 뭉칠 뿐이라 기준값 근처만 남긴다
    // 기준 base(k = 0) 둘레로 maxLevels개 (base가 범위 밖이면 base에 가까운 쪽 끝부터)
    const kc = Math.max(k0, Math.min(k1, 0));
    const a = Math.max(k0, Math.min(kc - (maxLevels >> 1), k1 - maxLevels + 1));
    k0 = a; k1 = a + maxLevels - 1;
  }
  const parts = [];
  let total = 0;
  for (let k = k0; k <= k1; k++) {
    const { seg } = isoSegments(vals, N, base + k * step);
    if (seg.length) { parts.push(seg); total += seg.length; }
  }
  const seg = new Float32Array(total);
  let o = 0;
  for (const p of parts) { seg.set(p, o); o += p.length; }
  return { seg, levels: Math.max(0, k1 - k0 + 1) };
}
