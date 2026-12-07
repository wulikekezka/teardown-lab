/* 表面积加权采样与特征棱边加密采样 */
import { PART_BY_ID } from '../core/state.js';

/* ---------------- 3. 表面积采样 ---------------- */

export const LX = 0.46, LY = 0.74, LZ = 0.49;   // 归一化的主光方向

export function sampleTris(T, count, edgeData = [], edgeCount = 0) {
  const cum = new Float64Array(T.length);
  const nrm = new Float32Array(T.length * 3);
  let total = 0;
  for (let i = 0; i < T.length; i++) {
    const t = T[i];
    const ux = t.b[0] - t.a[0], uy = t.b[1] - t.a[1], uz = t.b[2] - t.a[2];
    const vx = t.c[0] - t.a[0], vy = t.c[1] - t.a[1], vz = t.c[2] - t.a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nrm[i * 3] = nx / len; nrm[i * 3 + 1] = ny / len; nrm[i * 3 + 2] = nz / len;
    total += 0.5 * len;
    cum[i] = total;
  }

  const N = count + edgeCount;
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const pointPart = new Int32Array(N);

  const writeShaded = (i, x, y, z, nx, ny, nz, c) => {
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    const lam = Math.abs(nx * LX + ny * LY + nz * LZ);
    const shade = 0.30 + 0.82 * Math.pow(lam, 0.8);
    const b = (0.72 + Math.random() * 0.5) * shade;
    col[i * 3] = c.r * b;
    col[i * 3 + 1] = c.g * b;
    col[i * 3 + 2] = c.b * b;
  };

  for (let i = 0; i < count; i++) {
    const r = Math.random() * total;
    let lo = 0, hi = T.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < r) lo = mid + 1; else hi = mid;
    }
    const t = T[lo];
    let p1 = Math.random(), p2 = Math.random();
    if (p1 + p2 > 1) { p1 = 1 - p1; p2 = 1 - p2; }
    const w0 = 1 - p1 - p2;
    writeShaded(
      i,
      t.a[0] * w0 + t.b[0] * p1 + t.c[0] * p2,
      t.a[1] * w0 + t.b[1] * p1 + t.c[1] * p2,
      t.a[2] * w0 + t.b[2] * p1 + t.c[2] * p2,
      nrm[lo * 3], nrm[lo * 3 + 1], nrm[lo * 3 + 2],
      t.col
    );
    pointPart[i] = t.part ?? -1;
  }

  /* 棱边加密：沿特征棱边 1.6mm 带内撒点，轮廓由点本身勾出来 */
  if (edgeCount > 0 && edgeData.length) {
    const bands = [];
    let wSum = 0;
    for (const e of edgeData) {
      for (const f of e.faces) {
        wSum += e.len;
        bands.push({ e, f, w: wSum });
      }
    }
    for (let i = count; i < N; i++) {
      const r = Math.random() * wSum;
      let lo = 0, hi = bands.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (bands[mid].w < r) lo = mid + 1; else hi = mid;
      }
      const { e, f } = bands[lo];
      const t = Math.random();
      const px = e.a[0] + (e.b[0] - e.a[0]) * t;
      const py = e.a[1] + (e.b[1] - e.a[1]) * t;
      const pz = e.a[2] + (e.b[2] - e.a[2]) * t;
      let dx = f.c[0] - px, dy = f.c[1] - py, dz = f.c[2] - pz;
      const dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const d = Math.random() * Math.min(1.6, dl * 0.9);
      writeShaded(i, px + (dx / dl) * d, py + (dy / dl) * d, pz + (dz / dl) * d, f.n[0], f.n[1], f.n[2], f.col);
      pointPart[i] = f.part ?? -1;
    }
  }

  return { pos, col, count: N, pointPart };
}
