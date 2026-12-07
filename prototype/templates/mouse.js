/* 鼠标实体建模（旗舰 GPW Superlight 极简流线风格，五层高精度 CAD 精修）
 * 上壳：修长流畅 G2 穹顶 + 圆角弧形微缝分体主键 + 紧凑跑道滚轮槽 + 纯白收口鼻尖 USB-C 槽 + 左侧圆润胶囊双侧键
 * 滚轮：48 齿精细黑胶刻度圈 + 6 辐条镂空亮银轮毂 + 贯穿钢轴
 * 主板：带前端 USB-C 承载桥与滚轮避让镂空的圆润异形绿 PCB + 精准对齐微动/编码器/侧键小板/主控
 * 电池：圆角鼓包铝塑软包电芯 + 琥珀金高温胶带 + 弯曲三色排线束与白色 JST 插头
 * 底壳：哑光炭黑浅托盘 + 光滑圆端 U 形纯白 PTFE 前后大脚贴 + 中心椭圆光学脚贴环 */
import * as THREE from '../vendor/three.module.js';
import { partState, beginPart, endPart, finalizeParts } from '../core/state.js';
import { tri, addBox, addCyl, addLathe, addSmoothTube, evalSpline } from '../core/geom.js';

/* ---------------- 2.5 旗舰鼠标修长流畅样条 ---------------- */

// 对称型脊线（更修长低趴的前倾姿态，告别钝头胖蛋感）
const SYM_SPINE = [
  [0.00, 3.2], [0.04, 14.5], [0.11, 24.4], [0.21, 32.4],
  [0.33, 37.4], [0.43, 38.6], [0.55, 36.6], [0.68, 30.8],
  [0.80, 22.8], [0.90, 14.6], [0.96, 9.6], [0.99, 6.4], [1.00, 3.6],
];
// 对称型半宽（自然收腰 + 前端优雅微收窄，线条利落）
const SYM_HALF_W = [
  [0.00, 0.0], [0.025, 14.2], [0.08, 24.2], [0.18, 29.8],
  [0.32, 31.4], [0.50, 28.6], [0.68, 28.6], [0.82, 26.8],
  [0.91, 22.0], [0.965, 14.8], [0.99, 7.6], [1.00, 0.0],
];

// 人体工学脊线与非对称轮廓
const ERGO_SPINE = [
  [0.00, 3.4], [0.04, 15.6], [0.11, 26.0], [0.21, 34.4],
  [0.33, 39.8], [0.43, 41.2], [0.55, 39.0], [0.68, 32.8],
  [0.80, 24.2], [0.90, 15.6], [0.96, 10.2], [0.99, 6.8], [1.00, 3.8],
];
const ERGO_THUMB_W = [
  [0.00, 0.0], [0.025, 14.6], [0.08, 24.8], [0.18, 30.8],
  [0.32, 32.6], [0.50, 27.8], [0.68, 28.2], [0.82, 27.4],
  [0.91, 22.2], [0.965, 15.0], [0.99, 7.6], [1.00, 0.0],
];
const ERGO_PINKY_W = [
  [0.00, 0.0], [0.025, 14.8], [0.08, 25.6], [0.18, 31.8],
  [0.34, 34.0], [0.52, 33.2], [0.68, 31.0], [0.82, 27.8],
  [0.91, 22.6], [0.965, 15.4], [0.99, 7.8], [1.00, 0.0],
];

function smooth01(x) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

function mouseParams(variant) {
  const ergo = variant === 'ergo';
  const L = ergo ? 127 : 124;
  const spinePts = ergo ? ERGO_SPINE : SYM_SPINE;
  const wheelZ = 33.0;
  const wheelR = 9.0;
  const wheelV = (wheelZ + L / 2) / L;
  const surfaceAtWheel = evalSpline(spinePts, wheelV);
  const wheelY = surfaceAtWheel - wheelR + 4.1;

  return {
    ergo,
    L,
    W: ergo ? 66.6 : 62.8,
    baseH: 3.2,
    tilt: ergo ? 0.14 : 0,
    wheelR,
    wheelZ,
    wheelY,
    slotZ0: 24.0,
    slotZ1: 42.2,
    slotRX: 4.15,
    spinePts,
    // 鼠标面向 +Z 向前：右手系下 +X 为鼠标真正左侧（大拇指侧），-X 为右侧（小指侧）
    negXPts: ergo ? ERGO_PINKY_W : SYM_HALF_W,
    posXPts: ergo ? ERGO_THUMB_W : SYM_HALF_W,
  };
}

function vToZ(P, v) { return -P.L / 2 + v * P.L; }
function zToV(P, z) { return Math.min(1, Math.max(0, (z + P.L / 2) / P.L)); }

function boundsAtV(P, v) {
  const vc = Math.min(1, Math.max(0, v));
  return {
    wNeg: Math.max(0.2, evalSpline(P.negXPts, vc)),
    wPos: Math.max(0.2, evalSpline(P.posXPts, vc)),
  };
}

function spineAtV(P, v) {
  return Math.max(P.baseH + 0.25, evalSpline(P.spinePts, Math.min(1, Math.max(0, v))));
}

/* 统一 CAD 极角超椭圆主曲面（G2 连续，自然腰线内收 + 轻微指槽微凹） */
function surfacePoint(P, v, th, yOffset = 0, inset = 0) {
  const vc = Math.min(0.9992, Math.max(0.0008, v));
  const { wNeg, wPos } = boundsAtV(P, vc);
  const c = Math.cos(th);
  const s = Math.sin(th);

  const frontMix = smooth01((vc - 0.44) / 0.46);
  const alpha = 0.84 - 0.18 * frontMix;
  const beta = 0.82 - 0.14 * smooth01((vc - 0.54) / 0.38);

  const undercut = 1 - 0.085 * Math.pow(1 - s, 2.3);
  const ux = -Math.sign(c) * Math.pow(Math.abs(c), alpha);
  const w = ux < 0 ? Math.max(0.15, wNeg - inset) : Math.max(0.15, wPos - inset);
  const x = ux * w * undercut;

  const spine = spineAtV(P, vc);
  const availH = Math.max(0.2, spine - P.baseH);
  let y = P.baseH + availH * Math.pow(Math.max(0, s), beta) + yOffset;

  if (vc > 0.62 && vc < 0.96 && s > 0.72) {
    const absUx = Math.abs(ux);
    const grooveX = Math.exp(-Math.pow((absUx - 0.46) / 0.22, 2));
    const grooveV = Math.sin(Math.PI * smooth01((vc - 0.62) / 0.34));
    y -= 0.42 * grooveX * grooveV;
  }

  if (P.tilt) {
    const env = Math.sin(Math.PI * vc);
    y += P.tilt * ux * availH * 0.42 * env * s;
  }

  return [x, Math.max(P.baseH, y), vToZ(P, vc)];
}

function surfaceNormal(P, v, th, yOffset = 0, inset = 0) {
  const dv = 0.0014, dth = 0.004;
  const v0 = Math.max(0.0008, v - dv), v1 = Math.min(0.9992, v + dv);
  const t0 = Math.max(0.001, th - dth), t1 = Math.min(Math.PI - 0.001, th + dth);
  const pv0 = surfacePoint(P, v0, th, yOffset, inset);
  const pv1 = surfacePoint(P, v1, th, yOffset, inset);
  const pt0 = surfacePoint(P, v, t0, yOffset, inset);
  const pt1 = surfacePoint(P, v, t1, yOffset, inset);
  const tv = [pv1[0] - pv0[0], pv1[1] - pv0[1], pv1[2] - pv0[2]];
  const tt = [pt1[0] - pt0[0], pt1[1] - pt0[1], pt1[2] - pt0[2]];
  let nx = tt[1] * tv[2] - tt[2] * tv[1];
  let ny = tt[2] * tv[0] - tt[0] * tv[2];
  let nz = tt[0] * tv[1] - tt[1] * tv[0];
  const l = Math.hypot(nx, ny, nz) || 1;
  nx /= l; ny /= l; nz /= l;
  const p = surfacePoint(P, v, th, yOffset, inset);
  if (nx * p[0] + ny * (p[1] - 10) + nz * p[2] < 0) {
    nx = -nx; ny = -ny; nz = -nz;
  }
  return [nx, ny, nz];
}

function xToTheta(P, v, x) {
  const { wNeg, wPos } = boundsAtV(P, v);
  const w = x < 0 ? wNeg : wPos;
  const s = Math.max(-0.995, Math.min(0.995, x / Math.max(0.2, w)));
  const frontMix = smooth01((v - 0.44) / 0.46);
  const alpha = 0.84 - 0.18 * frontMix;
  const cosVal = -Math.sign(s) * Math.pow(Math.abs(s), 1 / alpha);
  return Math.acos(Math.max(-0.999, Math.min(0.999, cosVal)));
}

/* 圆角弧形分体按键分缝：
 * - 后缝在脊线居中 v=0.555，向两侧用高次圆角柔和前弯至 v=0.635（丝滑圆角，无生硬尖角）
 * - 侧缝保持在较高肩部（从 th=0.54 平缓降至前鼻 th=0.32），为下方双侧键留出充裕白壳余量 */
const TH_BTN_REAR = 0.54;
function btnSideTheta(v) {
  return TH_BTN_REAR - 0.22 * smooth01((v - 0.60) / 0.38);
}
function splitVAtTheta(th) {
  const u = Math.min(1, Math.abs(th - Math.PI / 2) / (Math.PI / 2 - TH_BTN_REAR));
  return 0.555 + 0.080 * Math.pow(u, 2.8);
}

/* 极细中心键缝（仅 0.24mm 半宽 = 0.48mm 精致微缝）+ 紧凑贴合滚轮跑道槽 */
function centerSlotHalfX(P, z) {
  const slit = 0.24;
  const rx = P.slotRX;
  const cz = (P.slotZ0 + P.slotZ1) / 2;
  const straight = Math.max(0, (P.slotZ1 - P.slotZ0) / 2 - rx);
  const dz = Math.abs(z - cz);
  if (dz <= straight) return rx;
  const rem = dz - straight;
  if (rem < rx) return Math.max(slit, Math.sqrt(Math.max(0, rx * rx - rem * rem)));
  return slit;
}

/* 参数化共形曲面放样 */
function addParamPatch(T, P, opts) {
  const {
    nv, nt, col, mat = 0, yOffset = 0, inset = 0,
    evalVTh, flip = false,
  } = opts;
  const pts = [], nrms = [];
  for (let j = 0; j <= nv; j++) {
    const jf = j / nv;
    const pr = [], nr = [];
    for (let i = 0; i <= nt; i++) {
      const [v, th] = evalVTh(jf, i / nt);
      pr.push(surfacePoint(P, v, th, yOffset, inset));
      nr.push(surfaceNormal(P, v, th, yOffset, inset));
    }
    pts.push(pr);
    nrms.push(nr);
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nt; i++) {
      const a = pts[j][i], b = pts[j][i + 1], c = pts[j + 1][i + 1], d = pts[j + 1][i];
      const na = nrms[j][i], nb = nrms[j][i + 1], nc = nrms[j + 1][i + 1], nd = nrms[j + 1][i];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      const forward = (fx * na[0] + fy * na[1] + fz * na[2] >= 0) !== flip;
      if (forward) {
        tri(T, a, b, c, col, mat, true, [na, nb, nc]);
        tri(T, a, c, d, col, mat, true, [na, nc, nd]);
      } else {
        tri(T, a, c, b, col, mat, true, [na, nc, nb]);
        tri(T, a, d, c, col, mat, true, [na, nd, nc]);
      }
    }
  }
  return pts;
}

/* 浅灰柔和按键边厚（拒绝死黑粗描边，呈现真实塑料倒角微暗影） */
function addEdgeLip(T, edgePts, depth, col, mat = 0) {
  for (let i = 0; i < edgePts.length - 1; i++) {
    const a = edgePts[i], b = edgePts[i + 1];
    const a2 = [a[0] * 0.99, Math.max(3.2, a[1] - depth), a[2]];
    const b2 = [b[0] * 0.99, Math.max(3.2, b[1] - depth), b[2]];
    tri(T, a, b, b2, col, mat);
    tri(T, a, b2, a2, col, mat);
  }
}

/* 纯白光滑封闭鼻尖与尾端（严丝合缝，绝不留黑色大豁口） */
function addEndCap(T, P, vVal, col, mat = 0) {
  const N = 28;
  const ring = [];
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i <= N; i++) {
    const th = 0.005 + (Math.PI - 0.01) * (i / N);
    const p = surfacePoint(P, vVal, th);
    ring.push(p);
    cx += p[0]; cy += p[1]; cz += p[2];
  }
  cx /= ring.length;
  cy = Math.max(P.baseH + 0.4, cy / ring.length);
  cz = vVal > 0.5 ? vToZ(P, 0.999) : vToZ(P, 0.001);
  const center = [cx, cy, cz];
  const cn = [0, 0.15, vVal > 0.5 ? 0.988 : -0.988];
  for (let i = 0; i < N; i++) {
    const th0 = 0.005 + (Math.PI - 0.01) * (i / N);
    const th1 = 0.005 + (Math.PI - 0.01) * ((i + 1) / N);
    const n0 = surfaceNormal(P, vVal, th0);
    const n1 = surfaceNormal(P, vVal, th1);
    if (vVal < 0.5) tri(T, center, ring[i], ring[i + 1], col, mat, true, [cn, n0, n1]);
    else tri(T, center, ring[i + 1], ring[i], col, mat, true, [cn, n1, n0]);
  }
}

/* 滚轮槽深色内衬（紧凑包裹滚轮外缘） */
function addWheelWellWall(T, P, colDark) {
  const cz = (P.slotZ0 + P.slotZ1) / 2;
  const rx = P.slotRX;
  const halfSt = Math.max(0, (P.slotZ1 - P.slotZ0) / 2 - rx);
  const pts2d = [];
  for (let i = 0; i < 16; i++) {
    const a = Math.PI - (i / 16) * Math.PI;
    pts2d.push([Math.cos(a) * rx, cz + halfSt + Math.sin(a) * rx]);
  }
  for (let i = 0; i < 6; i++) pts2d.push([rx, cz + halfSt * (1 - 2 * i / 6)]);
  for (let i = 0; i < 16; i++) {
    const a = -(i / 16) * Math.PI;
    pts2d.push([Math.cos(a) * rx, cz - halfSt + Math.sin(a) * rx]);
  }
  for (let i = 0; i < 6; i++) pts2d.push([-rx, cz - halfSt * (1 - 2 * i / 6)]);
  const ring = pts2d.map(([x, z]) => {
    const v = zToV(P, z);
    return surfacePoint(P, v, xToTheta(P, v, x), -0.05, 0);
  });
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const a2 = [a[0] * 0.94, a[1] - 4.4, a[2]], b2 = [b[0] * 0.94, b[1] - 4.4, b[2]];
    tri(T, a, b, b2, colDark, 3);
    tri(T, a, b2, a2, colDark, 3);
  }
}

function skirtQuad(T, a, b, c, d, col, mat, cx, cz, smooth = false, inward = false) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, nz = ux * vy - uy * vx;
  const mx = (a[0] + b[0] + c[0]) / 3 - cx;
  const mz = (a[2] + b[2] + c[2]) / 3 - cz;
  const dot = nx * mx + nz * mz;
  const keep = inward ? dot < 0 : dot >= 0;
  if (keep) {
    tri(T, a, b, c, col, mat, smooth);
    tri(T, a, c, d, col, mat, smooth);
  } else {
    tri(T, a, c, b, col, mat, smooth);
    tri(T, a, d, c, col, mat, smooth);
  }
}

function addOvalRing(T, cx, y0, cz, rxOut, rzOut, rxIn, rzIn, h, seg, col, mat) {
  const top = y0 + h;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const ox0 = cx + Math.cos(a0) * rxOut, oz0 = cz + Math.sin(a0) * rzOut;
    const ox1 = cx + Math.cos(a1) * rxOut, oz1 = cz + Math.sin(a1) * rzOut;
    const ix0 = cx + Math.cos(a0) * rxIn, iz0 = cz + Math.sin(a0) * rzIn;
    const ix1 = cx + Math.cos(a1) * rxIn, iz1 = cz + Math.sin(a1) * rzIn;
    skirtQuad(T, [ox0, y0, oz0], [ox1, y0, oz1], [ox1, top, oz1], [ox0, top, oz0], col, mat, cx, cz, true, false);
    skirtQuad(T, [ix0, y0, iz0], [ix1, y0, iz1], [ix1, top, iz1], [ix0, top, iz0], col, mat, cx, cz, true, true);
    tri(T, [ox0, top, oz0], [ix0, top, iz0], [ix1, top, iz1], col, mat);
    tri(T, [ox0, top, oz0], [ix1, top, iz1], [ox1, top, oz1], col, mat);
    tri(T, [ox0, y0, oz0], [ox1, y0, oz1], [ix1, y0, iz1], col, mat);
    tri(T, [ox0, y0, oz0], [ix1, y0, iz1], [ix0, y0, iz0], col, mat);
  }
}

/* 哑光炭黑浅托盘底壳 */
function addMouseBase(T, P, col, mat) {
  const NU = 36, NV = 54;
  const v0 = 0.008, v1 = 0.992;

  const ringProfile = (insetX, scaleZ, yVal) => {
    const pts = [];
    for (let j = 0; j <= NV; j++) {
      const v = v0 + (v1 - v0) * (j / NV);
      const { wNeg } = boundsAtV(P, v);
      pts.push([-Math.max(0.3, wNeg * 0.915 - insetX), yVal, vToZ(P, v) * scaleZ]);
    }
    for (let j = NV; j >= 0; j--) {
      const v = v0 + (v1 - v0) * (j / NV);
      const { wPos } = boundsAtV(P, v);
      pts.push([Math.max(0.3, wPos * 0.915 - insetX), yVal, vToZ(P, v) * scaleZ]);
    }
    return pts;
  };

  const rings = [
    ringProfile(2.4, 0.962, 0.0),
    ringProfile(0.8, 0.986, 1.3),
    ringProfile(0.0, 1.000, P.baseH),
    ringProfile(2.4, 0.974, P.baseH),
    ringProfile(2.6, 0.968, 1.5),
  ];

  for (let r = 0; r < rings.length - 1; r++) {
    const A = rings[r], B = rings[r + 1];
    const m = A.length;
    const inward = r >= 3;
    for (let i = 0; i < m; i++) {
      const i2 = (i + 1) % m;
      skirtQuad(T, A[i], A[i2], B[i2], B[i], col, mat, 0, 0, true, inward);
    }
  }

  const grid = [];
  for (let j = 0; j <= NV; j++) {
    const v = v0 + (v1 - v0) * (j / NV);
    const { wNeg, wPos } = boundsAtV(P, v);
    const xL = -Math.max(0.3, wNeg * 0.915 - 2.6);
    const xR = Math.max(0.3, wPos * 0.915 - 2.6);
    const row = [];
    for (let i = 0; i <= NU; i++) row.push([xL + (xR - xL) * (i / NU), vToZ(P, v) * 0.968]);
    grid.push(row);
  }
  for (let j = 0; j < NV; j++) {
    for (let i = 0; i < NU; i++) {
      const a0 = [grid[j][i][0], 0, grid[j][i][1]];
      const b0 = [grid[j][i + 1][0], 0, grid[j][i + 1][1]];
      const c0 = [grid[j + 1][i + 1][0], 0, grid[j + 1][i + 1][1]];
      const d0 = [grid[j + 1][i][0], 0, grid[j + 1][i][1]];
      tri(T, a0, b0, c0, col, mat);
      tri(T, a0, c0, d0, col, mat);
      const a1 = [grid[j][i][0], 1.5, grid[j][i][1]];
      const b1 = [grid[j][i + 1][0], 1.5, grid[j][i + 1][1]];
      const c1 = [grid[j + 1][i + 1][0], 1.5, grid[j + 1][i + 1][1]];
      const d1 = [grid[j + 1][i][0], 1.5, grid[j + 1][i][1]];
      tri(T, a1, c1, b1, col, mat);
      tri(T, a1, d1, c1, col, mat);
    }
  }
}

/* 光滑圆端 U 形大月牙 PTFE 脚贴 */
function addSmoothUSkate(T, P, isFront, bandHalfW, yTop, thick, col) {
  const N = 36;
  const centerPts = [];
  const margin = 5.6;
  const vTip = isFront ? 0.950 : 0.050;
  const vSide = isFront ? 0.77 : 0.23;

  for (let i = 0; i <= N; i++) {
    const s = (i / N) * 2 - 1;
    const ang = s * Math.PI * 0.5;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const v = vSide + (vTip - vSide) * Math.pow(Math.max(0, ca), 0.85);
    const { wNeg, wPos } = boundsAtV(P, v);
    const w = sa < 0 ? Math.max(4, wNeg * 0.915 - margin) : Math.max(4, wPos * 0.915 - margin);
    const x = Math.sign(sa) * Math.pow(Math.abs(sa), 0.78) * w;
    const z = vToZ(P, v) * 0.955;
    centerPts.push([x, z]);
  }

  const leftPts = [], rightPts = [];
  for (let i = 0; i <= N; i++) {
    const prev = centerPts[Math.max(0, i - 1)];
    const next = centerPts[Math.min(N, i + 1)];
    let tx = next[0] - prev[0], tz = next[1] - prev[1];
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
    const nx = -tz, nz = tx;
    const endDist = Math.min(i, N - i);
    const capScale = endDist < 3 ? Math.sqrt(Math.max(0.15, 1 - Math.pow((3 - endDist) / 3.1, 2))) : 1;
    const hw = bandHalfW * capScale;
    leftPts.push([centerPts[i][0] + nx * hw, centerPts[i][1] + nz * hw]);
    rightPts.push([centerPts[i][0] - nx * hw, centerPts[i][1] - nz * hw]);
  }

  const yb = yTop - thick;
  for (let i = 0; i < N; i++) {
    const l0 = leftPts[i], l1 = leftPts[i + 1];
    const r0 = rightPts[i], r1 = rightPts[i + 1];
    tri(T, [l0[0], yTop, l0[1]], [r0[0], yTop, r0[1]], [r1[0], yTop, r1[1]], col, 0);
    tri(T, [l0[0], yTop, l0[1]], [r1[0], yTop, r1[1]], [l1[0], yTop, l1[1]], col, 0);
    tri(T, [l0[0], yb, l0[1]], [r1[0], yb, r1[1]], [r0[0], yb, r0[1]], col, 0);
    tri(T, [l0[0], yb, l0[1]], [l1[0], yb, l1[1]], [r1[0], yb, r1[1]], col, 0);
    tri(T, [l0[0], yb, l0[1]], [l0[0], yTop, l0[1]], [l1[0], yTop, l1[1]], col, 0);
    tri(T, [l0[0], yb, l0[1]], [l1[0], yTop, l1[1]], [l1[0], yb, l1[1]], col, 0);
    tri(T, [r0[0], yb, r0[1]], [r1[0], yTop, r1[1]], [r0[0], yTop, r0[1]], col, 0);
    tri(T, [r0[0], yb, r0[1]], [r1[0], yb, r1[1]], [r1[0], yTop, r1[1]], col, 0);
  }
}

/* 滚轮：48 齿精细刻度胶圈 + 6 辐条镂空亮银轮毂 + 钢轴 */
function wheelQuad(T, a, b, c, d, col, mat, cy, cz, smooth = false) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const my = (a[1] + b[1] + c[1]) / 3 - cy;
  const mz = (a[2] + b[2] + c[2]) / 3 - cz;
  if (ny * my + nz * mz >= 0) {
    tri(T, a, b, c, col, mat, smooth);
    tri(T, a, c, d, col, mat, smooth);
  } else {
    tri(T, a, c, b, col, mat, smooth);
    tri(T, a, d, c, col, mat, smooth);
  }
}

function addWheelCyl(T, cx, cy, cz, r, halfW, seg, col, mat, opts = {}) {
  const { smooth = false, ripple = 0 } = opts;
  const x0 = cx - halfW, x1 = cx + halfW;
  const c0 = [x0, cy, cz], c1 = [x1, cy, cz];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const r0 = r + (ripple ? ((i & 1) ? ripple : -ripple) : 0);
    const r1 = r + (ripple ? (((i + 1) & 1) ? ripple : -ripple) : 0);
    const y0 = cy + Math.cos(a0) * r0, z0 = cz + Math.sin(a0) * r0;
    const y1 = cy + Math.cos(a1) * r1, z1 = cz + Math.sin(a1) * r1;
    wheelQuad(T, [x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1], col, mat, cy, cz, smooth && !ripple);
    tri(T, c0, [x0, y1, z1], [x0, y0, z0], col, mat);
    tri(T, c1, [x1, y0, z0], [x1, y1, z1], col, mat);
  }
}

function addSpokedWheelHub(T, cx, cy, cz, rOut, rIn, halfW, colMetal, colDark) {
  const seg = 36;
  const x0 = cx - halfW, x1 = cx + halfW;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const oy0 = cy + Math.cos(a0) * rOut, oz0 = cz + Math.sin(a0) * rOut;
    const oy1 = cy + Math.cos(a1) * rOut, oz1 = cz + Math.sin(a1) * rOut;
    const iy0 = cy + Math.cos(a0) * rIn, iz0 = cz + Math.sin(a0) * rIn;
    const iy1 = cy + Math.cos(a1) * rIn, iz1 = cz + Math.sin(a1) * rIn;
    wheelQuad(T, [x0, oy0, oz0], [x1, oy0, oz0], [x1, oy1, oz1], [x0, oy1, oz1], colMetal, 1, cy, cz, true);
    wheelQuad(T, [x0, iy0, iz0], [x0, iy1, iz1], [x1, iy1, iz1], [x1, iy0, iz0], colDark, 1, cy, cz, true);
    tri(T, [x0, oy0, oz0], [x0, iy1, iz1], [x0, iy0, iz0], colMetal, 1);
    tri(T, [x0, oy0, oz0], [x0, oy1, oz1], [x0, iy1, iz1], colMetal, 1);
    tri(T, [x1, oy0, oz0], [x1, iy0, iz0], [x1, iy1, iz1], colMetal, 1);
    tri(T, [x1, oy0, oz0], [x1, iy1, iz1], [x1, oy1, oz1], colMetal, 1);
  }
  addWheelCyl(T, cx, cy, cz, 2.9, halfW * 0.92, 22, colMetal, 1, { smooth: true });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const pA = [cx, cy + Math.cos(a) * 2.5, cz + Math.sin(a) * 2.5];
    const pB = [cx, cy + Math.cos(a) * (rIn + 0.35), cz + Math.sin(a) * (rIn + 0.35)];
    addLathe(T, pA, pB, [{ t: 0, r: 0.78 }, { t: 1, r: 0.65 }], 8, colMetal, 1, { smooth: true });
  }
  addWheelCyl(T, cx, cy, cz, 1.3, 7.2, 16, colMetal, 1, { smooth: true });
}

/* 真正圆润胶囊形双侧键（两端半圆收拢 + 柔和浅灰微倒角，彻底告别黑边方砖） */
function addPillSideButton(T, P, v0, v1, thCenter, thHalf, col, colShadow) {
  const nv = 22, nt = 10, maxOut = 1.45;
  const gridOut = [], gridIn = [];
  for (let j = 0; j <= nv; j++) {
    const u = j / nv; // 0..1
    const v = v0 + (v1 - v0) * u;
    // 真实胶囊两端半圆轮廓（u=0 和 u=1 处高度平滑收圆）
    const sU = Math.abs(u * 2 - 1);
    const pillSpan = Math.sqrt(Math.max(0.08, 1 - Math.pow(sU, 3.2)));
    const halfSpan = thHalf * pillSpan;
    const rOut = [], rIn = [];
    for (let i = 0; i <= nt; i++) {
      const w = i / nt; // 0..1
      const th = (thCenter - halfSpan) + (2 * halfSpan) * w;
      const dome = Math.pow(Math.sin(Math.PI * w), 0.45) * Math.pow(Math.sin(Math.PI * u), 0.40);
      const out = maxOut * (0.18 + 0.82 * dome);
      const p = surfacePoint(P, v, th);
      const n = surfaceNormal(P, v, th);
      rIn.push(p);
      rOut.push([p[0] + n[0] * out, p[1] + n[1] * out, p[2] + n[2] * out]);
    }
    gridIn.push(rIn);
    gridOut.push(rOut);
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nt; i++) {
      tri(T, gridOut[j][i], gridOut[j + 1][i], gridOut[j + 1][i + 1], col, 0, true);
      tri(T, gridOut[j][i], gridOut[j + 1][i + 1], gridOut[j][i + 1], col, 0, true);
    }
    // 柔和浅灰倒角裙边（平滑过渡到白色侧壁）
    tri(T, gridIn[j][0], gridOut[j][0], gridOut[j + 1][0], colShadow, 0, true);
    tri(T, gridIn[j][0], gridOut[j + 1][0], gridIn[j + 1][0], colShadow, 0, true);
    tri(T, gridIn[j][nt], gridIn[j + 1][nt], gridOut[j + 1][nt], colShadow, 0, true);
    tri(T, gridIn[j][nt], gridOut[j + 1][nt], gridOut[j][nt], colShadow, 0, true);
  }
  for (let i = 0; i < nt; i++) {
    tri(T, gridIn[0][i], gridIn[0][i + 1], gridOut[0][i + 1], colShadow, 0, true);
    tri(T, gridIn[0][i], gridOut[0][i + 1], gridOut[0][i], colShadow, 0, true);
    tri(T, gridIn[nv][i], gridOut[nv][i + 1], gridIn[nv][i + 1], colShadow, 0, true);
    tri(T, gridIn[nv][i], gridOut[nv][i], gridOut[nv][i + 1], colShadow, 0, true);
  }
}

/* 圆润异形绿色 PCB：带滚轮避让镂空 + 前端实心 USB-C 承载桥（零悬空） */
function addSuperlightPCB(T, P, cy, h, col, mat) {
  const z0 = -39, z1 = 48.0;
  const NV = 34;
  const y0 = cy - h / 2, y1 = cy + h / 2;
  const slotX = 7.0, slotZ0 = 21.0, slotZ1 = 41.5;

  const emitBand = (xL0, xR0, zA, xL1, xR1, zB) => {
    tri(T, [xL0, y1, zA], [xR0, y1, zA], [xR1, y1, zB], col, mat);
    tri(T, [xL0, y1, zA], [xR1, y1, zB], [xL1, y1, zB], col, mat);
    tri(T, [xL0, y0, zA], [xR1, y0, zB], [xR0, y0, zA], col, mat);
    tri(T, [xL0, y0, zA], [xL1, y0, zB], [xR1, y0, zB], col, mat);
    skirtQuad(T, [xL0, y0, zA], [xL1, y0, zB], [xL1, y1, zB], [xL0, y1, zA], col, mat, (xL0 + xR0) / 2, (zA + zB) / 2);
    skirtQuad(T, [xR0, y0, zA], [xR1, y0, zB], [xR1, y1, zB], [xR0, y1, zA], col, mat, (xL0 + xR0) / 2, (zA + zB) / 2);
  };

  for (let j = 0; j < NV; j++) {
    const za = z0 + (z1 - z0) * (j / NV);
    const zb = z0 + (z1 - z0) * ((j + 1) / NV);
    const zm = (za + zb) * 0.5;
    const bA = boundsAtV(P, zToV(P, za));
    const bB = boundsAtV(P, zToV(P, zb));
    const endA = Math.sin(Math.PI * smooth01((za - z0 + 14) / (z1 - z0 + 28)));
    const endB = Math.sin(Math.PI * smooth01((zb - z0 + 14) / (z1 - z0 + 28)));
    const sA = 0.77 * (0.74 + 0.26 * endA);
    const sB = 0.77 * (0.74 + 0.26 * endB);
    const lA = -bA.wNeg * sA, rA = bA.wPos * sA;
    const lB = -bB.wNeg * sB, rB = bB.wPos * sB;
    if (zm > slotZ0 && zm < slotZ1) {
      emitBand(lA, -slotX, za, lB, -slotX, zb);
      emitBand(slotX, rA, za, slotX, rB, zb);
    } else {
      emitBand(lA, rA, za, lB, rB, zb);
    }
  }
}

/* 圆角鼓包铝塑软包锂电池 */
function addPillowBattery(T, cx, cy, cz, sx, sy, sz, col) {
  const NU = 16, NV = 18;
  const hw = sx / 2, hh = sy / 2, hl = sz / 2;
  const topG = [], botG = [];
  for (let j = 0; j <= NV; j++) {
    const vz = (j / NV) * 2 - 1;
    const z = cz + vz * hl;
    const envZ = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(vz), 4.5)), 0.42);
    const tRow = [], bRow = [];
    for (let i = 0; i <= NU; i++) {
      const ux = (i / NU) * 2 - 1;
      const x = cx + ux * hw;
      const envX = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(ux), 4.5)), 0.42);
      const dy = hh * (0.14 + 0.86 * envX * envZ);
      tRow.push([x, cy + dy, z]);
      bRow.push([x, cy - dy, z]);
    }
    topG.push(tRow);
    botG.push(bRow);
  }
  for (let j = 0; j < NV; j++) {
    for (let i = 0; i < NU; i++) {
      tri(T, topG[j][i], topG[j + 1][i + 1], topG[j][i + 1], col, 1, true);
      tri(T, topG[j][i], topG[j + 1][i], topG[j + 1][i + 1], col, 1, true);
      tri(T, botG[j][i], botG[j][i + 1], botG[j + 1][i + 1], col, 1, true);
      tri(T, botG[j][i], botG[j + 1][i + 1], botG[j + 1][i], col, 1, true);
    }
  }
  for (let i = 0; i < NU; i++) {
    tri(T, botG[0][i], topG[0][i], topG[0][i + 1], col, 1);
    tri(T, botG[0][i], topG[0][i + 1], botG[0][i + 1], col, 1);
    tri(T, botG[NV][i], topG[NV][i + 1], topG[NV][i], col, 1);
    tri(T, botG[NV][i], botG[NV][i + 1], topG[NV][i + 1], col, 1);
  }
  for (let j = 0; j < NV; j++) {
    tri(T, botG[j][0], topG[j + 1][0], topG[j][0], col, 1);
    tri(T, botG[j][0], botG[j + 1][0], topG[j + 1][0], col, 1);
    tri(T, botG[j][NU], topG[j][NU], topG[j + 1][NU], col, 1);
    tri(T, botG[j][NU], topG[j + 1][NU], botG[j + 1][NU], col, 1);
  }
}

export function buildMouseParts(variant, accent) {
  const P = mouseParams(variant);
  const T = { base: [], battery: [], board: [], controls: [], shell: [] };

  const cShell = new THREE.Color(accent || '#eef2f6').lerp(new THREE.Color('#e6ebf2'), 0.12);
  const cBtn = cShell.clone().multiplyScalar(0.995);
  const cSeam = cShell.clone().multiplyScalar(0.64);   // 柔和细腻的分缝浅灰阴影（不再刺眼死黑）
  const cLip = cShell.clone().multiplyScalar(0.80);    // 精致浅灰内折边
  const cBase = new THREE.Color('#242830');
  const cRubber = new THREE.Color('#1c2026');
  const cMetal = new THREE.Color('#c6d0da');
  const cDark = new THREE.Color('#181c22');
  const cRed = new THREE.Color('#c43b31');
  const cBlue = new THREE.Color('#2f7be0');
  const cSwitch = new THREE.Color('#cfd6de');
  const cPCB = new THREE.Color('#2f7d57');
  const cCopper = new THREE.Color('#c79b52');
  const cSilk = new THREE.Color('#e2e8f0');
  const cBatt = new THREE.Color('#b4bdc9');
  const cSkate = new THREE.Color('#f5f7fa');
  const cKapton = new THREE.Color('#d89e24');

  /* ---------------- 1. 上壳：圆润饱满掌托 + 丝滑圆角微缝主键 + 纯白鼻尖 USB-C 槽 + 左侧胶囊双侧键 ---------------- */
  beginPart('shell', '掌托壳');
  addParamPatch(T.shell, P, {
    nv: 42, nt: 64, col: cShell, mat: 0,
    evalVTh: (jf, ifrac) => {
      const th = 0.005 + (Math.PI - 0.01) * ifrac;
      const vEnd = splitVAtTheta(th) - 0.0022;
      return [0.003 + (vEnd - 0.003) * jf, th];
    },
  });
  addEndCap(T.shell, P, 0.003, cShell, 0);

  // 左右侧裙：从后缝顺滑延伸并完整闭合至纯白鼻尖
  addParamPatch(T.shell, P, {
    nv: 36, nt: 20, col: cShell, mat: 0,
    evalVTh: (jf, ifrac) => {
      const v = 0.632 + (0.996 - 0.632) * jf;
      const thMax = btnSideTheta(v) - 0.004;
      return [v, 0.005 + (thMax - 0.005) * ifrac];
    },
  });
  addParamPatch(T.shell, P, {
    nv: 36, nt: 20, col: cShell, mat: 0,
    evalVTh: (jf, ifrac) => {
      const v = 0.632 + (0.996 - 0.632) * jf;
      const thMin = Math.PI - (btnSideTheta(v) - 0.004);
      return [v, thMin + (Math.PI - 0.005 - thMin) * ifrac];
    },
  });

  // 纯白光滑鼻尖收口 + 小巧精致的居中 USB-C 充电槽（告别 21mm 黑色大洞）
  addEndCap(T.shell, P, 0.996, cShell, 0);
  addBox(T.shell, 0, 5.2, P.L / 2 - 0.7, 7.6, 2.5, 1.0, cMetal, 1);
  addBox(T.shell, 0, 5.2, P.L / 2 - 0.35, 6.0, 1.5, 0.8, cDark, 3);
  endPart();

  /* 左键（+X 侧，th > π/2，极致细腻微缝 + 浅灰内折边） */
  beginPart('shell', '左键');
  const leftBtnPts = addParamPatch(T.shell, P, {
    nv: 46, nt: 32, col: cBtn, mat: 0, yOffset: 0.06,
    evalVTh: (jf, ifrac) => {
      const thApprox = Math.PI / 2 + (Math.PI - TH_BTN_REAR - Math.PI / 2) * ifrac;
      const vStart = splitVAtTheta(thApprox) + 0.0022;
      const v = vStart + (0.995 - vStart) * jf;
      const th0 = xToTheta(P, v, centerSlotHalfX(P, vToZ(P, v)));
      const th1 = Math.PI - btnSideTheta(v) - 0.004;
      return [v, th0 + (th1 - th0) * ifrac];
    },
  });
  addEdgeLip(T.shell, leftBtnPts[0], 0.9, cLip, 0);
  addEdgeLip(T.shell, leftBtnPts.map((r) => r[r.length - 1]), 0.85, cLip, 0);
  endPart();

  /* 右键（-X 侧，th < π/2） */
  beginPart('shell', '右键');
  const rightBtnPts = addParamPatch(T.shell, P, {
    nv: 46, nt: 32, col: cBtn, mat: 0, yOffset: 0.06,
    evalVTh: (jf, ifrac) => {
      const thApprox = TH_BTN_REAR + (Math.PI / 2 - TH_BTN_REAR) * ifrac;
      const vStart = splitVAtTheta(thApprox) + 0.0022;
      const v = vStart + (0.995 - vStart) * jf;
      const th0 = btnSideTheta(v) + 0.004;
      const th1 = xToTheta(P, v, -centerSlotHalfX(P, vToZ(P, v)));
      return [v, th0 + (th1 - th0) * ifrac];
    },
  });
  addEdgeLip(T.shell, rightBtnPts[0], 0.9, cLip, 0);
  addEdgeLip(T.shell, rightBtnPts.map((r) => r[0]), 0.85, cLip, 0);
  endPart();

  /* 滚轮槽内衬 + 细腻浅灰分缝暗底 */
  beginPart('shell', '滚轮槽与缝隙内衬');
  addWheelWellWall(T.shell, P, cDark);
  addParamPatch(T.shell, P, {
    nv: 4, nt: 42, col: cSeam, mat: 0, yOffset: -0.65, inset: 0.65,
    evalVTh: (jf, ifrac) => {
      const th = TH_BTN_REAR + (Math.PI - TH_BTN_REAR * 2) * ifrac;
      const vm = splitVAtTheta(th);
      return [vm - 0.007 + 0.014 * jf, th];
    },
  });
  endPart();

  /* 左侧（+X）拇指双侧键：位于主键分缝下方约 5.5mm 处，圆润胶囊轮廓 + 浅灰倒角 */
  beginPart('shell', '侧键 · 前进');
  addPillSideButton(T.shell, P, 0.495, 0.620, Math.PI - 0.275, 0.068, cBtn, cLip);
  endPart();

  beginPart('shell', '侧键 · 后退');
  addPillSideButton(T.shell, P, 0.350, 0.475, Math.PI - 0.275, 0.068, cBtn, cLip);
  endPart();

  /* ---------------- 2. 滚轮：48 齿精细黑胶圈 + 6 辐条亮银轮毂 + 贯穿钢轴 ---------------- */
  const wheelSubs = [
    { name: '刻度胶圈', x: 0, y: P.wheelY + P.wheelR, z: P.wheelZ, tris: [] },
    { name: '辐条轮毂与钢轴', x: 3.4, y: P.wheelY, z: P.wheelZ, tris: [] },
  ];
  beginPart('controls', '滚轮', { subs: wheelSubs });
  partState.sub = wheelSubs[0];
  addWheelCyl(T.controls, 0, P.wheelY, P.wheelZ, P.wheelR, 2.75, 48, cRubber, 0, { smooth: true, ripple: 0.28 });
  partState.sub = wheelSubs[1];
  addSpokedWheelHub(T.controls, 0, P.wheelY, P.wheelZ, P.wheelR - 0.75, 5.6, 3.1, cMetal, cDark);
  partState.sub = null;
  endPart();

  /* ---------------- 3. 主板：带前端承载桥的圆润异形绿 PCB + 精准对齐器件（零悬空） ---------------- */
  beginPart('board', '异形 PCB 板');
  addSuperlightPCB(T.board, P, 7.2, 1.6, cPCB, 2);
  addBox(T.board, 0, 8.05, 6, 32, 0.06, 0.28, cCopper, 6);
  addBox(T.board, 0, 8.05, -14, 36, 0.06, 0.28, cCopper, 6);
  addBox(T.board, -13.5, 8.05, 6, 0.28, 0.06, 52, cCopper, 6);
  addBox(T.board, 13.5, 8.05, 6, 0.28, 0.06, 52, cCopper, 6);
  addBox(T.board, 0, 8.05, 16, 16, 0.06, 0.24, cSilk, 5);
  endPart();

  beginPart('board', '光学传感器与透镜');
  addBox(T.board, 0, 5.2, 0, 11.2, 4.4, 12.2, cDark, 3);
  addBox(T.board, 0, 9.2, 0, 10.6, 1.8, 10.6, cMetal, 1);
  addCyl(T.board, 0, 2.2, 0, 3.4, 1.2, 18, cMetal, 1);
  addBox(T.board, 0, 3.2, 0, 14.0, 1.4, 16.0, cSwitch, 4);
  endPart();

  beginPart('board', '左键微动');
  addBox(T.board, 14.0, 11.2, 33.0, 6.2, 6.4, 13.0, cDark, 3);
  addBox(T.board, 14.0, 14.9, 35.0, 2.2, 1.8, 2.8, cBlue, 0);
  for (const pz of [29, 33, 37]) addBox(T.board, 14.0, 6.8, pz, 0.6, 2.2, 0.9, cMetal, 1);
  endPart();

  beginPart('board', '右键微动');
  addBox(T.board, -14.0, 11.2, 33.0, 6.2, 6.4, 13.0, cDark, 3);
  addBox(T.board, -14.0, 14.9, 35.0, 2.2, 1.8, 2.8, cBlue, 0);
  for (const pz of [29, 33, 37]) addBox(T.board, -14.0, 6.8, pz, 0.6, 2.2, 0.9, cMetal, 1);
  endPart();

  beginPart('board', '滚轮编码器');
  addBox(T.board, -7.6, P.wheelY - 3.8, P.wheelZ, 3.6, 11.2, 10.6, cMetal, 1);
  addCyl(T.board, -7.6, P.wheelY - 3.8, P.wheelZ, 2.2, 0.8, 14, cDark, 3);
  endPart();

  beginPart('board', '中键微动');
  addBox(T.board, 7.6, 10.4, P.wheelZ, 5.2, 4.8, 5.2, cDark, 3);
  addBox(T.board, 7.6, 13.2, P.wheelZ, 2.0, 1.2, 2.0, cRed, 0);
  endPart();

  beginPart('board', 'USB-C 接口');
  addBox(T.board, 0, 9.6, 45.0, 9.0, 3.4, 7.2, cMetal, 1);
  addBox(T.board, 0, 9.6, 48.4, 6.6, 1.8, 0.8, cDark, 3);
  endPart();

  beginPart('board', '主控 MCU 与晶振');
  addBox(T.board, 0, 9.0, -16, 9.4, 1.6, 9.4, cDark, 3);
  addBox(T.board, 0, 9.85, -16, 5.6, 0.08, 0.6, cSilk, 5);
  addBox(T.board, 11.5, 8.8, -18, 5.2, 1.4, 2.6, cMetal, 1);
  addBox(T.board, -11.0, 8.8, -18, 3.2, 1.2, 2.4, cCopper, 6);
  addBox(T.board, -2.0, 9.4, -27.5, 6.8, 3.2, 4.2, cSkate, 0);
  endPart();

  beginPart('board', '侧键微动小板');
  addBox(T.board, 19.4, 14.4, 0.0, 1.6, 8.2, 27.0, cPCB, 2);
  addBox(T.board, 20.6, 14.8, 7.5, 2.2, 3.6, 5.8, cDark, 3);
  addBox(T.board, 20.6, 14.8, -8.5, 2.2, 3.6, 5.8, cDark, 3);
  addBox(T.board, 21.8, 14.8, 7.5, 0.8, 1.6, 1.8, cRed, 0);
  addBox(T.board, 21.8, 14.8, -8.5, 0.8, 1.6, 1.8, cRed, 0);
  addBox(T.board, 18.6, 9.4, 7.5, 2.4, 4.2, 3.2, cDark, 3);
  addBox(T.board, 18.6, 9.4, -8.5, 2.4, 4.2, 3.2, cDark, 3);
  for (let k = -2; k <= 2; k++) {
    addBox(T.board, 18.8, 9.6, k * 2.2, 0.7, 3.8, 0.7, cMetal, 1);
  }
  endPart();

  /* ---------------- 4. 电池：圆角鼓包铝塑软包电芯 + 琥珀金高温胶带 + 弯曲三色排线束 ---------------- */
  beginPart('battery', '软包锂电池');
  addPillowBattery(T.battery, 0, 14.0, -13, 24.0, 5.6, 35.0, cBatt);
  addBox(T.battery, 0, 14.0, 5.2, 23.2, 4.8, 4.2, cKapton, 6);
  addSmoothTube(T.battery, [[-2.4, 13.8, 7.2], [-6.5, 13.6, 13.5], [-4.0, 12.2, 19.5], [1.2, 11.4, 21.5]], 0.55, 8, cRed, 0, { samples: 16 });
  addSmoothTube(T.battery, [[0.0, 13.8, 7.2], [-4.2, 13.9, 13.8], [-1.8, 12.4, 19.8], [2.4, 11.4, 21.5]], 0.55, 8, cDark, 3, { samples: 16 });
  addSmoothTube(T.battery, [[2.4, 13.8, 7.2], [-1.8, 13.6, 14.0], [0.4, 12.1, 20.0], [3.6, 11.4, 21.5]], 0.55, 8, cKapton, 0, { samples: 16 });
  addBox(T.battery, 2.4, 11.4, 22.6, 5.6, 2.4, 3.4, cSkate, 0);
  endPart();

  /* ---------------- 5. 底壳：哑光炭黑浅托盘 + 光滑圆端 U 形 PTFE 脚贴 + 椭圆光学环 ---------------- */
  beginPart('base', '底壳');
  addMouseBase(T.base, P, cBase, 0);
  addBox(T.base, 0, 0.6, 0, 10.5, 1.0, 13.0, cDark, 3);
  addBox(T.base, -10.5, 0.5, -16, 3.6, 0.8, 8.4, cDark, 3);
  addBox(T.base, -10.5, 0.2, -14.4, 2.6, 0.8, 3.2, cRed, 0);
  endPart();

  beginPart('base', 'PTFE 特氟龙脚贴');
  addSmoothUSkate(T.base, P, true, 3.6, 1.65, 0.72, cSkate);
  addSmoothUSkate(T.base, P, false, 3.6, 1.65, 0.72, cSkate);
  addOvalRing(T.base, 0, 1.55, 0, 9.0, 11.2, 6.2, 8.2, 0.65, 36, cSkate, 0);
  endPart();

  beginPart('base', '底壳螺丝');
  for (const [x, z] of [[-13, -36], [13, -36], [-15, 34], [15, 34]]) {
    addCyl(T.base, x, 0.1, z, 1.5, 2.6, 12, cMetal, 1);
  }
  endPart();

  finalizeParts();
  return { T, m: { device: 'mouse', variant }, W: P.W, D: P.L };
}
