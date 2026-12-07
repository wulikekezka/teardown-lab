/* 基础三维几何图元与曲面构建工具 */
import * as THREE from '../vendor/three.module.js';
import { partState, CAP_DISH, CAP_GRID } from './state.js';

/* 保形三次 Hermite 样条（Fritsch-Carlson）：严格过控制点、C1 连续且无过冲振荡，适合工业设计轮廓曲线 */
export function evalSpline(pts, t) {
  const n = pts.length;
  if (n === 0) return 0;
  if (n === 1 || t <= pts[0][0]) return pts[0][1];
  if (t >= pts[n - 1][0]) return pts[n - 1][1];
  let i = 0;
  while (i < n - 2 && t > pts[i + 1][0]) i++;
  const x0 = pts[i][0], y0 = pts[i][1];
  const x1 = pts[i + 1][0], y1 = pts[i + 1][1];
  const h = x1 - x0 || 1e-6;
  const d = (y1 - y0) / h;
  const slopeAt = (idx) => {
    if (idx === 0) return (pts[1][1] - pts[0][1]) / (pts[1][0] - pts[0][0] || 1e-6);
    if (idx === n - 1) return (pts[n - 1][1] - pts[n - 2][1]) / (pts[n - 1][0] - pts[n - 2][0] || 1e-6);
    const dL = (pts[idx][1] - pts[idx - 1][1]) / (pts[idx][0] - pts[idx - 1][0] || 1e-6);
    const dR = (pts[idx + 1][1] - pts[idx][1]) / (pts[idx + 1][0] - pts[idx][0] || 1e-6);
    if (dL * dR <= 0) return 0;
    return (2 * dL * dR) / (dL + dR);
  };
  let m0 = slopeAt(i);
  let m1 = slopeAt(i + 1);
  if (Math.abs(d) < 1e-6) { m0 = 0; m1 = 0; }
  else {
    const a = m0 / d, b = m1 / d;
    const s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); m0 = k * a * d; m1 = k * b * d; }
  }
  const u = (t - x0) / h;
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * y0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * y1 + (u3 - u2) * h * m1;
}

/* ---------------- 1. 三角面工具 ---------------- */

export const tri = (T, a, b, c, col, mat, smooth = false, normals = null) => {
  const t = { a, b, c, col, mat, smooth, normals, part: partState.current ? partState.current.id : -1 };
  T.push(t);
  if (partState.current) partState.current.tris.push(t);
  if (partState.sub) partState.sub.tris.push(t);
};

export function addBox(T, cx, cy, cz, w, h, d, col, mat) {
  const x0 = cx - w / 2, x1 = cx + w / 2;
  const y0 = cy - h / 2, y1 = cy + h / 2;
  const z0 = cz - d / 2, z1 = cz + d / 2;
  const p = [
    [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
    [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
  ];
  const f = [
    [0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6],
    [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2],
    [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0],
  ];
  for (const [i, j, k] of f) tri(T, p[i], p[j], p[k], col, mat);
}

/* 键帽：上小下大的四棱台 */
export function addFrustum(T, cx, y0, cz, w0, d0, w1, d1, h, col, mat) {
  const b = [
    [cx - w0 / 2, y0, cz - d0 / 2], [cx + w0 / 2, y0, cz - d0 / 2],
    [cx + w0 / 2, y0, cz + d0 / 2], [cx - w0 / 2, y0, cz + d0 / 2],
  ];
  const t = [
    [cx - w1 / 2, y0 + h, cz - d1 / 2], [cx + w1 / 2, y0 + h, cz - d1 / 2],
    [cx + w1 / 2, y0 + h, cz + d1 / 2], [cx - w1 / 2, y0 + h, cz + d1 / 2],
  ];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    tri(T, b[i], b[j], t[j], col, mat);
    tri(T, b[i], t[j], t[i], col, mat);
  }
  tri(T, t[0], t[1], t[2], col, mat);
  tri(T, t[0], t[2], t[3], col, mat);
}

/* 键帽：四棱台侧壁 + 中间微凹的顶面网格（真实键帽 dish） */
export function addCap(T, cx, y0, cz, w0, d0, w1, d1, h, col, mat) {
  const b = [
    [cx - w0 / 2, y0, cz - d0 / 2], [cx + w0 / 2, y0, cz - d0 / 2],
    [cx + w0 / 2, y0, cz + d0 / 2], [cx - w0 / 2, y0, cz + d0 / 2],
  ];
  const t = [
    [cx - w1 / 2, y0 + h, cz - d1 / 2], [cx + w1 / 2, y0 + h, cz - d1 / 2],
    [cx + w1 / 2, y0 + h, cz + d1 / 2], [cx - w1 / 2, y0 + h, cz + d1 / 2],
  ];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    tri(T, b[i], b[j], t[j], col, mat);
    tri(T, b[i], t[j], t[i], col, mat);
  }

  const N = CAP_GRID;
  const g = [];
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const fx = i / N, fz = j / N;
      const u = fx * 2 - 1, v = fz * 2 - 1;
      const dep = CAP_DISH * Math.max(0, 1 - (u * u + v * v));
      g.push([cx - w1 / 2 + fx * w1, y0 + h - dep, cz - d1 / 2 + fz * d1]);
    }
  }
  const idx = (i, j) => j * (N + 1) + i;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = g[idx(i, j)], b2 = g[idx(i + 1, j)];
      const c = g[idx(i + 1, j + 1)], d = g[idx(i, j + 1)];
      tri(T, a, c, b2, col, mat);
      tri(T, a, d, c, col, mat);
    }
  }
}

export function addCyl(T, cx, y0, cz, r, h, seg, col, mat) {
  const top = y0 + h;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const x0 = cx + Math.cos(a0) * r, z0 = cz + Math.sin(a0) * r;
    const x1 = cx + Math.cos(a1) * r, z1 = cz + Math.sin(a1) * r;
    tri(T, [x0, y0, z0], [x1, y0, z1], [x1, top, z1], col, mat);
    tri(T, [x0, y0, z0], [x1, top, z1], [x0, top, z0], col, mat);
    tri(T, [cx, top, cz], [x0, top, z0], [x1, top, z1], col, mat);
  }
}

/* 带矩形开孔的平板：用孔的边界把板面切成网格单元，
 * 实心单元出上下表面，孔边/外边界出侧壁 */
export function addPlate(T, x0, x1, y0, y1, z0, z1, holes, col, mat) {
  const xs = [x0, x1], zs = [z0, z1];
  for (const h of holes) { xs.push(h.x0, h.x1); zs.push(h.z0, h.z1); }
  const uniq = (a) => [...new Set(a.map((v) => Math.round(v * 1000) / 1000))].sort((p, q) => p - q);
  const UX = uniq(xs), UZ = uniq(zs);
  const nx = UX.length - 1, nz = UZ.length - 1;
  const solid = new Uint8Array(nx * nz);
  const insideHole = (cx, cz) => holes.some((h) => cx > h.x0 && cx < h.x1 && cz > h.z0 && cz < h.z1);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const cx = (UX[i] + UX[i + 1]) / 2;
      const cz = (UZ[j] + UZ[j + 1]) / 2;
      solid[i * nz + j] = insideHole(cx, cz) ? 0 : 1;
    }
  }
  const yb = Math.min(y0, y1), yt = Math.max(y0, y1);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      if (!solid[i * nz + j]) continue;
      const xa = UX[i], xb = UX[i + 1], za = UZ[j], zb = UZ[j + 1];
      tri(T, [xa, yt, za], [xb, yt, zb], [xb, yt, za], col, mat);
      tri(T, [xa, yt, za], [xa, yt, zb], [xb, yt, zb], col, mat);
      tri(T, [xa, yb, za], [xb, yb, za], [xb, yb, zb], col, mat);
      tri(T, [xa, yb, za], [xb, yb, zb], [xa, yb, zb], col, mat);
      if (i === 0 || !solid[(i - 1) * nz + j]) {
        tri(T, [xa, yb, za], [xa, yb, zb], [xa, yt, zb], col, mat);
        tri(T, [xa, yb, za], [xa, yt, zb], [xa, yt, za], col, mat);
      }
      if (i === nx - 1 || !solid[(i + 1) * nz + j]) {
        tri(T, [xb, yb, za], [xb, yt, za], [xb, yt, zb], col, mat);
        tri(T, [xb, yb, za], [xb, yt, zb], [xb, yb, zb], col, mat);
      }
      if (j === 0 || !solid[i * nz + j - 1]) {
        tri(T, [xa, yb, za], [xa, yt, za], [xb, yt, za], col, mat);
        tri(T, [xa, yb, za], [xb, yt, za], [xb, yb, za], col, mat);
      }
      if (j === nz - 1 || !solid[i * nz + j + 1]) {
        tri(T, [xa, yb, zb], [xb, yb, zb], [xb, yt, zb], col, mat);
        tri(T, [xa, yb, zb], [xb, yt, zb], [xa, yt, zb], col, mat);
      }
    }
  }
}

/* 圆角矩形轮廓：按顺时针取点，用于圆角倒角环 */
export function roundedRectPts(hx, hz, r, segs, arcs) {
  const pts = [];
  const cx = hx - r, cz = hz - r;
  for (let i = 0; i < segs; i++) pts.push([hx, cz - 2 * cz * (i / segs)]);
  for (let i = 0; i < arcs; i++) {
    const a = -Math.PI / 2 * (i / arcs);
    pts.push([cx + Math.cos(a) * r, -cz + Math.sin(a) * r]);
  }
  for (let i = 0; i < segs; i++) pts.push([cx - 2 * cx * (i / segs), -hz]);
  for (let i = 0; i < arcs; i++) {
    const a = -Math.PI / 2 - Math.PI / 2 * (i / arcs);
    pts.push([-cx + Math.cos(a) * r, -cz + Math.sin(a) * r]);
  }
  for (let i = 0; i < segs; i++) pts.push([-hx, -cz + 2 * cz * (i / segs)]);
  for (let i = 0; i < arcs; i++) {
    const a = Math.PI - Math.PI / 2 * (i / arcs);
    pts.push([-cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
  }
  for (let i = 0; i < segs; i++) pts.push([-cx + 2 * cx * (i / segs), hz]);
  for (let i = 0; i < arcs; i++) {
    const a = Math.PI / 2 - Math.PI / 2 * (i / arcs);
    pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
  }
  return pts;
}

/* 带圆角过渡的 45° 顶边倒角环 */
export function addRoundedBevel(T, hx, hz, y0, y1, inset, r, col, segs = 4, arcs = 6) {
  const outer = roundedRectPts(hx, hz, r, segs, arcs);
  const inner = roundedRectPts(hx - inset, hz - inset, Math.max(0.2, r - inset), segs, arcs);
  for (let i = 0; i < outer.length; i++) {
    const j = (i + 1) % outer.length;
    const a = outer[i], b = outer[j], c = inner[j], d = inner[i];
    tri(T, [a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y1, c[1]], col);
    tri(T, [a[0], y0, a[1]], [c[0], y1, c[1]], [d[0], y1, d[1]], col);
  }
}

/* ---------------- 2.6 旋转体/圆环/管线（耳机） ---------------- */

export function quadRef(T, a, b, c, d, col, mat, rx, ry, rz, smooth = false) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * rx + ny * ry + nz * rz >= 0) {
    tri(T, a, b, c, col, mat, smooth);
    tri(T, a, c, d, col, mat, smooth);
  } else {
    tri(T, a, c, b, col, mat, smooth);
    tri(T, a, d, c, col, mat, smooth);
  }
}

/* 沿任意轴 a→b 的旋转体：sections = [{t, r}, ...] */
export function addLathe(T, a, b, sections, seg, col, mat, opts = {}) {
  const smooth = opts.smooth !== false;
  const su = opts.scaleUV ? opts.scaleUV[0] : 1;
  const sv = opts.scaleUV ? opts.scaleUV[1] : 1;
  const capStart = opts.capStart !== false;
  const capEnd = opts.capEnd !== false;
  const inward = !!opts.inward;
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const dir = [dx / len, dy / len, dz / len];
  const up = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
  let ux = dir[1] * up[2] - dir[2] * up[1];
  let uy = dir[2] * up[0] - dir[0] * up[2];
  let uz = dir[0] * up[1] - dir[1] * up[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul; uy /= ul; uz /= ul;
  const vx = dir[1] * uz - dir[2] * uy;
  const vy = dir[2] * ux - dir[0] * uz;
  const vz = dir[0] * uy - dir[1] * ux;
  const rings = sections.map((s) => {
    const cx = a[0] + dx * s.t, cy = a[1] + dy * s.t, cz = a[2] + dz * s.t;
    const ring = [];
    for (let i = 0; i < seg; i++) {
      const th = (i / seg) * Math.PI * 2;
      const ct = Math.cos(th), st = Math.sin(th);
      ring.push([
        cx + (ux * ct * su + vx * st * sv) * s.r,
        cy + (uy * ct * su + vy * st * sv) * s.r,
        cz + (uz * ct * su + vz * st * sv) * s.r,
      ]);
    }
    return { ring, c: [cx, cy, cz] };
  });
  for (let k = 0; k < rings.length - 1; k++) {
    const r0 = rings[k], r1 = rings[k + 1];
    const mx = (r0.c[0] + r1.c[0]) / 2, my = (r0.c[1] + r1.c[1]) / 2, mz = (r0.c[2] + r1.c[2]) / 2;
    for (let i = 0; i < seg; i++) {
      const i2 = (i + 1) % seg;
      const p0 = r0.ring[i], p1 = r0.ring[i2], p2 = r1.ring[i2], p3 = r1.ring[i];
      const ex = p1[0] - p0[0], ey = p1[1] - p0[1], ez = p1[2] - p0[2];
      const fx = p3[0] - p0[0], fy = p3[1] - p0[1], fz = p3[2] - p0[2];
      const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
      const qx = (p0[0] + p1[0] + p2[0]) / 3 - mx;
      const qy = (p0[1] + p1[1] + p2[1]) / 3 - my;
      const qz = (p0[2] + p1[2] + p2[2]) / 3 - mz;
      const out = nx * qx + ny * qy + nz * qz >= 0;
      const keep = inward ? !out : out;
      if (keep) {
        tri(T, p0, p1, p2, col, mat, smooth);
        tri(T, p0, p2, p3, col, mat, smooth);
      } else {
        tri(T, p0, p2, p1, col, mat, smooth);
        tri(T, p0, p3, p2, col, mat, smooth);
      }
    }
  }
  const cap = (ringObj, sign) => {
    const C = ringObj.c;
    for (let i = 0; i < seg; i++) {
      const i2 = (i + 1) % seg;
      const p0 = ringObj.ring[i], p1 = ringObj.ring[i2];
      const ex = p0[0] - C[0], ey = p0[1] - C[1], ez = p0[2] - C[2];
      const fx = p1[0] - C[0], fy = p1[1] - C[1], fz = p1[2] - C[2];
      const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
      const dot = nx * dir[0] * sign + ny * dir[1] * sign + nz * dir[2] * sign;
      if (dot >= 0) tri(T, C, p0, p1, col, mat);
      else tri(T, C, p1, p0, col, mat);
    }
  };
  if (capStart && (sections[0].r || 0) > 0.02) cap(rings[0], inward ? 1 : -1);
  const last = sections[sections.length - 1];
  if (capEnd && (last.r || 0) > 0.02) cap(rings[rings.length - 1], inward ? -1 : 1);
}

/* 绕 X 轴的圆环（耳罩垫） */
export function addTorusX(T, cx, cy, cz, majorR, tubeR, segMajor, segTube, col, mat, opts = {}) {
  const kY = opts.kY || 1, kZ = opts.kZ || 1;
  const rows = [];
  for (let j = 0; j <= segMajor; j++) {
    const phi = (j / segMajor) * Math.PI * 2;
    const cyr = cy + Math.cos(phi) * majorR * kY;
    const czr = cz + Math.sin(phi) * majorR * kZ;
    const row = [];
    for (let i = 0; i <= segTube; i++) {
      const th = (i / segTube) * Math.PI * 2;
      const ct = Math.cos(th), st = Math.sin(th);
      row.push([
        cx + st * tubeR,
        cy + Math.cos(phi) * (majorR + ct * tubeR) * kY,
        cz + Math.sin(phi) * (majorR + ct * tubeR) * kZ,
      ]);
    }
    rows.push({ row, cen: [cx, cyr, czr] });
  }
  for (let j = 0; j < segMajor; j++) {
    for (let i = 0; i < segTube; i++) {
      const p0 = rows[j].row[i], p1 = rows[j].row[i + 1];
      const p2 = rows[j + 1].row[i + 1], p3 = rows[j + 1].row[i];
      const mx = (p0[0] + p1[0] + p2[0]) / 3 - rows[j].cen[0];
      const my = (p0[1] + p1[1] + p2[1]) / 3 - (rows[j].cen[1] + rows[j + 1].cen[1]) / 2;
      const mz = (p0[2] + p1[2] + p2[2]) / 3 - (rows[j].cen[2] + rows[j + 1].cen[2]) / 2;
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
      const vx = p3[0] - p0[0], vy = p3[1] - p0[1], vz = p3[2] - p0[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * mx + ny * my + nz * mz >= 0) {
        tri(T, p0, p1, p2, col, mat, true);
        tri(T, p0, p2, p3, col, mat, true);
      } else {
        tri(T, p0, p2, p1, col, mat, true);
        tri(T, p0, p3, p2, col, mat, true);
      }
    }
  }
}

/* 折线圆管（线材）：分段圆柱 + 关节小球，避免折角露出平口 */
export function addSphere(T, cx, cy, cz, r, seg, col, mat) {
  const sections = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    sections.push({ t, r: Math.max(0.12, Math.sin(Math.PI * t) * r) });
  }
  addLathe(T, [cx, cy - r, cz], [cx, cy + r, cz], sections, seg, col, mat, { smooth: true });
}

export function addTube(T, pts, r, seg, col, mat) {
  for (let i = 0; i < pts.length - 1; i++) {
    addLathe(T, pts[i], pts[i + 1], [{ t: 0, r }, { t: 1, r }], seg, col, mat, { smooth: true });
  }
  for (let i = 1; i < pts.length - 1; i++) {
    addSphere(T, pts[i][0], pts[i][1], pts[i][2], r * 1.05, seg, col, mat);
  }
}


/* 平滑管线：Catmull-Rom 采样 + 平行传输截面，用于线材/软管 */
export function addSmoothTube(T, pts, r, seg, col, mat, opts = {}) {
  if (pts.length < 2) return;
  const vs = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const curve = new THREE.CatmullRomCurve3(vs, false, 'catmullrom', 0.5);
  const N = opts.samples || 36;
  const P = curve.getSpacedPoints(N);
  const up = new THREE.Vector3(0, 1, 0);
  let normal = null;
  const rings = [];
  for (let i = 0; i <= N; i++) {
    const p = P[i];
    const t = curve.getTangent(i / N).normalize();
    if (!normal) {
      const ref = Math.abs(t.y) < 0.9 ? up : new THREE.Vector3(1, 0, 0);
      normal = new THREE.Vector3().crossVectors(t, ref).normalize();
    } else {
      normal.addScaledVector(t, -normal.dot(t)).normalize();
    }
    const binormal = new THREE.Vector3().crossVectors(t, normal).normalize();
    const ring = [];
    for (let k = 0; k < seg; k++) {
      const th = (k / seg) * Math.PI * 2;
      const c = Math.cos(th), sn = Math.sin(th);
      ring.push([
        p.x + (normal.x * c + binormal.x * sn) * r,
        p.y + (normal.y * c + binormal.y * sn) * r,
        p.z + (normal.z * c + binormal.z * sn) * r,
      ]);
    }
    rings.push({ ring, c: [p.x, p.y, p.z], t: [t.x, t.y, t.z] });
  }
  for (let i = 0; i < N; i++) {
    const cx = (rings[i].c[0] + rings[i + 1].c[0]) / 2;
    const cy = (rings[i].c[1] + rings[i + 1].c[1]) / 2;
    const cz = (rings[i].c[2] + rings[i + 1].c[2]) / 2;
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      const p0 = rings[i].ring[k], p1 = rings[i].ring[k2];
      const p2 = rings[i + 1].ring[k2], p3 = rings[i + 1].ring[k];
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
      const vx = p3[0] - p0[0], vy = p3[1] - p0[1], vz = p3[2] - p0[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const mx = (p0[0] + p1[0] + p2[0]) / 3 - cx;
      const my = (p0[1] + p1[1] + p2[1]) / 3 - cy;
      const mz = (p0[2] + p1[2] + p2[2]) / 3 - cz;
      if (nx * mx + ny * my + nz * mz >= 0) {
        tri(T, p0, p1, p2, col, mat, true);
        tri(T, p0, p2, p3, col, mat, true);
      } else {
        tri(T, p0, p2, p1, col, mat, true);
        tri(T, p0, p3, p2, col, mat, true);
      }
    }
  }
  const cap = (R, sign) => {
    const C = R.c;
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      const p0 = R.ring[k], p1 = R.ring[k2];
      const ex = p0[0] - C[0], ey = p0[1] - C[1], ez = p0[2] - C[2];
      const fx = p1[0] - C[0], fy = p1[1] - C[1], fz = p1[2] - C[2];
      const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
      const dot = nx * R.t[0] * sign + ny * R.t[1] * sign + nz * R.t[2] * sign;
      if (dot >= 0) tri(T, C, p0, p1, col, mat);
      else tri(T, C, p1, p0, col, mat);
    }
  };
  cap(rings[0], -1);
  cap(rings[N], 1);
}

/* 头梁：沿抛物线扫掠圆角矩形截面 */
export function addArcBand(T, x0, x1, yBase, h, thick, width, seg, col, mat, opts = {}) {
  const t0 = opts.tStart ?? 0, t1 = opts.tEnd ?? 1;
  const taper = opts.taper || 0;
  const corner = opts.corner || 0;
  const smooth = opts.smooth !== false;
  const cSeg = opts.cornerSeg || 6;
  const stations = [];
  for (let i = 0; i <= seg; i++) {
    const t = t0 + (t1 - t0) * (i / seg);
    const x = x0 + (x1 - x0) * t;
    const y = yBase + h * Math.sin(Math.PI * t);
    const dx = x1 - x0;
    const dy = h * Math.PI * Math.cos(Math.PI * t);
    const dl = Math.hypot(dx, dy) || 1;
    const tx = dx / dl, ty = dy / dl;
    const nx = -ty, ny = tx;
    const k = 1 - taper * Math.abs(2 * t - 1);
    const th = thick * k, wd = width * k;
    const r = Math.min(corner, th * 0.45, wd * 0.45);
    let cs;
    if (r > 0.05) {
      const hw = wd / 2, ht = th / 2;
      const raw = [];
      const arc = (cz, cn, a0, a1) => {
        for (let q = 0; q <= cSeg; q++) {
          const a = a0 + (a1 - a0) * (q / cSeg);
          raw.push([cz + Math.cos(a) * r, cn + Math.sin(a) * r]);
        }
      };
      raw.push([-hw + r, ht], [hw - r, ht]);
      arc(hw - r, ht - r, Math.PI / 2, 0);
      raw.push([hw, -ht + r]);
      arc(hw - r, -ht + r, 0, -Math.PI / 2);
      raw.push([-hw + r, -ht]);
      arc(-hw + r, -ht + r, -Math.PI / 2, -Math.PI);
      raw.push([-hw, ht - r]);
      arc(-hw + r, ht - r, Math.PI, Math.PI / 2);
      cs = [];
      for (const pt of raw) {
        const q = cs[cs.length - 1];
        if (!q || Math.hypot(pt[0] - q[0], pt[1] - q[1]) > 1e-4) cs.push(pt);
      }
      if (cs.length > 2 && Math.hypot(cs[0][0] - cs[cs.length - 1][0], cs[0][1] - cs[cs.length - 1][1]) < 1e-4) cs.pop();
    } else {
      const hw = wd / 2, ht = th / 2;
      cs = [[-hw, ht], [hw, ht], [hw, -ht], [-hw, -ht]];
    }
    stations.push({
      pts: cs.map(([z, n]) => [x + nx * n, y + ny * n, z]),
      refs: cs.map(([z, n]) => [nx * n, ny * n, z]),
      tdir: [tx, ty, 0],
    });
  }
  for (let i = 0; i < seg; i++) {
    const A = stations[i], B = stations[i + 1];
    const m = A.pts.length;
    for (let j = 0; j < m; j++) {
      const j2 = (j + 1) % m;
      const rx = (A.refs[j][0] + A.refs[j2][0]) / 2;
      const ry = (A.refs[j][1] + A.refs[j2][1]) / 2;
      const rz = (A.refs[j][2] + A.refs[j2][2]) / 2;
      quadRef(T, A.pts[j], A.pts[j2], B.pts[j2], B.pts[j], col, mat, rx, ry, rz, smooth);
    }
  }
  const cap = (S, sign) => {
    const m = S.pts.length;
    let cx = 0, cy = 0, cz = 0;
    for (const pt of S.pts) { cx += pt[0]; cy += pt[1]; cz += pt[2]; }
    cx /= m; cy /= m; cz /= m;
    for (let j = 0; j < m; j++) {
      const p0 = S.pts[j], p1 = S.pts[(j + 1) % m];
      const ex = p0[0] - cx, ey = p0[1] - cy, ez = p0[2] - cz;
      const fx = p1[0] - cx, fy = p1[1] - cy, fz = p1[2] - cz;
      const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
      const dot = nx * S.tdir[0] * sign + ny * S.tdir[1] * sign + nz * S.tdir[2] * sign;
      if (dot >= 0) tri(T, [cx, cy, cz], p0, p1, col, mat);
      else tri(T, [cx, cy, cz], p1, p0, col, mat);
    }
  };
  cap(stations[0], -1);
  cap(stations[seg], 1);
}

/* 头垫缝线：沿弧面侧边/底面生成虚线针脚 */
export function addStitchLine(T, x0, x1, yBase, h, thick, width, taper, t0, t1, side, col) {
  const stepT = 0.014, dashT = 0.005;
  for (let u = t0; u < t1 - dashT; u += stepT) {
    const pt = (t) => {
      const x = x0 + (x1 - x0) * t;
      const y = yBase + h * Math.sin(Math.PI * t);
      const dx = x1 - x0;
      const dy = h * Math.PI * Math.cos(Math.PI * t);
      const dl = Math.hypot(dx, dy) || 1;
      const nx = -dy / dl, ny = dx / dl;
      const k = 1 - taper * Math.abs(2 * t - 1);
      const th = thick * k, wd = width * k;
      const zOff = side === 0 ? 0 : side * (wd / 2 - 0.35);
      const nOff = side === 0 ? -(th / 2 + 0.15) : 0;
      return [x + nx * nOff, y + ny * nOff, zOff];
    };
    addSmoothTube(T, [pt(u), pt(u + dashT)], 0.3, 5, col, 0, { samples: 3 });
  }
}
