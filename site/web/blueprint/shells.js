/* 通用 3D 壳体原语库：6 类精致倒角/曲面外壳（平板、手表、手柄、T型风筒、相机机身、圆柱壳） */
import * as THREE from '../vendor/three.module.js';
import { tri, roundedRectPts, addLathe, addBox, quadRef, evalSpline } from '../core/geom.js';

export const colHex = (hex) => new THREE.Color(hex || '#dfe7f2');

export function shadeColor(hex, factor = 1) {
  const c = new THREE.Color(hex || '#dfe7f2');
  c.multiplyScalar(factor);
  return c;
}

/* 将局部 (lx, ly, lz) 映射到指定主轴（默认 Y 为厚度轴，支持 Z 为厚度轴或 X 为厚度轴） */
function mapAxis(cx, cy, cz, lx, ly, lz, axis) {
  if (axis === 'z') return [cx + lx, cy + lz, cz + ly];
  if (axis === 'x') return [cx + ly, cy + lx, cz + lz];
  return [cx + lx, cy + ly, cz + lz];
}

/* 通用圆角倒角棱柱（支持实心与中空框体，支持沿 Y / Z / X 轴挤出） */
export function addRoundedPrism(T, cx, cy, cz, w, h, d, col, mat, opts = {}) {
  const axis = opts.axis || 'y';
  // 在局部坐标系中，spanA/spanB 为平面宽高，thick 为挤出厚度
  let spanA = w, thick = h, spanB = d;
  if (axis === 'z') { spanA = w; thick = d; spanB = h; }
  else if (axis === 'x') { spanA = h; thick = w; spanB = d; }

  const hx = Math.max(0.5, spanA / 2);
  const hz = Math.max(0.5, spanB / 2);
  const r = Math.min(opts.r != null ? opts.r : Math.min(hx, hz) * 0.22, hx * 0.92, hz * 0.92);
  const defaultBevel = Math.min(opts.bevel != null ? opts.bevel : Math.min(thick * 0.22, r * 0.45, 2.2), thick * 0.42, hx * 0.4, hz * 0.4);
  const bevelBack = Math.min(opts.bevelBack != null ? opts.bevelBack : defaultBevel, thick * 0.45, hx * 0.4, hz * 0.4);
  const bevelFront = Math.min(opts.bevelFront != null ? opts.bevelFront : defaultBevel, thick * 0.45, hx * 0.4, hz * 0.4);
  const segs = opts.segs || 2;
  const arcs = opts.arcs || 6;
  const hollow = !!opts.hollow;
  const wall = Math.min(opts.wall || Math.max(1.8, Math.min(hx, hz) * 0.14), Math.min(hx, hz) * 0.45);
  const openFront = !!opts.openFront;
  const openBack = !!opts.openBack;

  const y0 = -thick / 2;
  const y1 = thick / 2;
  const ringsY = [];
  if (bevelBack > 0.08) {
    ringsY.push({ y: y0, dx: bevelBack, dz: bevelBack });
    ringsY.push({ y: y0 + bevelBack, dx: 0, dz: 0 });
  } else {
    ringsY.push({ y: y0, dx: 0, dz: 0 });
  }
  if (bevelFront > 0.08) {
    ringsY.push({ y: y1 - bevelFront, dx: 0, dz: 0 });
    ringsY.push({ y: y1, dx: bevelFront, dz: bevelFront });
  } else {
    ringsY.push({ y: y1, dx: 0, dz: 0 });
  }

  const outerRings = ringsY.map((rg) => {
    const pts = roundedRectPts(Math.max(0.2, hx - rg.dx), Math.max(0.2, hz - rg.dz), Math.max(0.15, r - rg.dx), segs, arcs);
    return pts.map(([px, pz]) => mapAxis(cx, cy, cz, px, rg.y, pz, axis));
  });

  const n = outerRings[0].length;
  // 外侧壁与上下倒角环
  for (let k = 0; k < outerRings.length - 1; k++) {
    const rA = outerRings[k], rB = outerRings[k + 1];
    const ym = (ringsY[k].y + ringsY[k + 1].y) / 2;
    const center = mapAxis(cx, cy, cz, 0, ym, 0, axis);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const p0 = rA[i], p1 = rA[j], p2 = rB[j], p3 = rB[i];
      const rx = (p0[0] + p2[0]) / 2 - center[0];
      const ry = (p0[1] + p2[1]) / 2 - center[1];
      const rz = (p0[2] + p2[2]) / 2 - center[2];
      quadRef(T, p0, p1, p2, p3, col, mat, rx, ry, rz, true);
    }
  }

  if (!hollow) {
    const capRing = (ring, yVal, sign) => {
      const C = mapAxis(cx, cy, cz, 0, yVal, 0, axis);
      const ref = mapAxis(0, 0, 0, 0, sign, 0, axis);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a = C, b = ring[i], c = ring[j];
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        if (nx * ref[0] + ny * ref[1] + nz * ref[2] >= 0) tri(T, a, b, c, col, mat, false);
        else tri(T, a, c, b, col, mat, false);
      }
    };
    if (!openBack) capRing(outerRings[0], y0, -1);
    if (!openFront) capRing(outerRings[outerRings.length - 1], y1, 1);
    return;
  }

  // 中空框体：内侧壁 + 上下端面环
  const ihx = Math.max(0.4, hx - wall);
  const ihz = Math.max(0.4, hz - wall);
  const ir = Math.max(0.15, Math.min(r - wall * 0.7, ihx * 0.9, ihz * 0.9));
  const innerBot = roundedRectPts(ihx, ihz, ir, segs, arcs).map(([px, pz]) => mapAxis(cx, cy, cz, px, y0, pz, axis));
  const innerTop = roundedRectPts(ihx, ihz, ir, segs, arcs).map(([px, pz]) => mapAxis(cx, cy, cz, px, y1, pz, axis));
  const cMid = mapAxis(cx, cy, cz, 0, 0, 0, axis);
  const refTop = mapAxis(0, 0, 0, 0, 1, 0, axis);
  const refBot = mapAxis(0, 0, 0, 0, -1, 0, axis);

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    // 内壁（法线朝内指向中心）
    const p0 = innerBot[i], p1 = innerBot[j], p2 = innerTop[j], p3 = innerTop[i];
    const rx = cMid[0] - (p0[0] + p2[0]) / 2;
    const ry = cMid[1] - (p0[1] + p2[1]) / 2;
    const rz = cMid[2] - (p0[2] + p2[2]) / 2;
    quadRef(T, p0, p1, p2, p3, col, mat, rx, ry, rz, true);
    // 顶环与底环
    const oTop = outerRings[outerRings.length - 1];
    const oBot = outerRings[0];
    quadRef(T, oTop[i], oTop[j], innerTop[j], innerTop[i], col, mat, refTop[0], refTop[1], refTop[2], false);
    quadRef(T, oBot[i], oBot[j], innerBot[j], innerBot[i], col, mat, refBot[0], refBot[1], refBot[2], false);
  }
}

/* 1. 平板/盒子壳体（手机背板、中框、充电宝一体壳/平口盖板等） */
export function buildShellSlab(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const col = colHex(part.color);
  const opts = part.opts || {};
  const axis = opts.axis || (d < Math.min(w, h) * 0.55 ? 'z' : 'y');
  addRoundedPrism(T, cx, cy, cz, w, h, d, col, part.mat, {
    axis,
    r: opts.r != null ? opts.r : Math.min(w, h) * 0.14,
    bevel: opts.bevel != null ? opts.bevel : Math.min(d, w, h) * 0.16,
    bevelBack: opts.bevelBack,
    bevelFront: opts.bevelFront,
    hollow: !!opts.hollow,
    wall: opts.wall,
    segs: 2,
    arcs: 7,
  });

  // 可选侧边按钮（如手机音量/电源键或充电宝电量键）
  if (opts.sideButtons) {
    const metal = shadeColor(part.color, 0.85);
    addBox(T, cx + w / 2 + 0.5, cy + h * 0.16, cz, 1.1, Math.min(14, h * 0.11), Math.min(2.6, d * 0.45), metal, 1);
    addBox(T, cx - w / 2 - 0.5, cy + h * 0.18, cz, 1.1, Math.min(18, h * 0.14), Math.min(2.6, d * 0.45), metal, 1);
  }
  if (opts.powerButton) {
    const metal = shadeColor(part.color, 0.82);
    addRoundedPrism(T, cx + w / 2 + 0.6, cy + h * 0.28, cz, 1.4, 11, Math.min(4.2, d * 0.28), metal, 1, { axis: 'z', r: 1.4, bevel: 0.3, arcs: 4 });
  }
  // 可选底部充电开槽装饰
  if (opts.portSlot) {
    const dark = colHex('#1e242c');
    addRoundedPrism(T, cx, cy - h / 2 + 0.6, cz, 9.5, 1.4, Math.min(3.4, d * 0.55), dark, 3, { axis: 'y', r: 1.2, bevel: 0.2, arcs: 4 });
  }
  // 可选顶部多口快充开槽（充电宝顶部 USB-C / USB-A 接口面板）
  if (opts.topPorts) {
    const dark = colHex('#1b2028');
    const rim = colHex('#9aa4b2');
    const py = cy + h / 2 + 0.1;
    // 中间 USB-A + 左右 USB-C
    addRoundedPrism(T, cx, py, cz, 13.5, 1.2, 5.6, dark, 3, { axis: 'y', r: 1.0, bevel: 0.15, arcs: 4 });
    addRoundedPrism(T, cx - 18, py, cz, 9.2, 1.2, 3.4, dark, 3, { axis: 'y', r: 1.4, bevel: 0.15, arcs: 4 });
    addRoundedPrism(T, cx + 18, py, cz, 9.2, 1.2, 3.4, dark, 3, { axis: 'y', r: 1.4, bevel: 0.15, arcs: 4 });
    addRoundedPrism(T, cx - 18, py - 0.2, cz, 10.6, 0.8, 4.4, rim, 1, { axis: 'y', r: 1.8, bevel: 0.1, arcs: 4 });
    addRoundedPrism(T, cx + 18, py - 0.2, cz, 10.6, 0.8, 4.4, rim, 1, { axis: 'y', r: 1.8, bevel: 0.1, arcs: 4 });
  }
}

/* 2. 智能手表壳体（方圆/圆形表壳 + 表耳 + 可选表冠） */
export function buildShellWatch(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const col = colHex(part.color);
  const opts = part.opts || {};
  const isCircle = opts.shape === 'circle';

  if (isCircle) {
    const r = Math.min(w, h) / 2;
    addLathe(T, [cx, cy, cz - d / 2], [cx, cy, cz + d / 2], [
      { t: 0.0, r: r * 0.88 },
      { t: 0.14, r: r * 0.98 },
      { t: 0.5, r },
      { t: 0.86, r: r * 0.98 },
      { t: 1.0, r: r * 0.88 },
    ], 36, col, part.mat, { smooth: true });
  } else {
    addRoundedPrism(T, cx, cy, cz, w, h, d, col, part.mat, {
      axis: 'z',
      r: Math.min(w, h) * 0.30,
      bevel: Math.min(d * 0.26, 2.2),
      hollow: !!opts.hollow,
      wall: opts.wall || 3.2,
      segs: 2,
      arcs: 8,
    });
  }

  // 上下表耳（用于连接表带）
  if (opts.lugs !== false) {
    const lugW = w * 0.54;
    const lugH = Math.max(4.5, h * 0.12);
    const lugD = Math.max(3.2, d * 0.52);
    const lugCol = shadeColor(part.color, 0.92);
    addRoundedPrism(T, cx, cy + h / 2 + lugH * 0.32, cz - d * 0.06, lugW, lugH, lugD, lugCol, part.mat, { axis: 'z', r: 2.0, bevel: 0.6, arcs: 4 });
    addRoundedPrism(T, cx, cy - h / 2 - lugH * 0.32, cz - d * 0.06, lugW, lugH, lugD, lugCol, part.mat, { axis: 'z', r: 2.0, bevel: 0.6, arcs: 4 });
  }

  // 右侧旋钮表冠与侧键
  if (opts.crown) {
    const cr = Math.max(2.6, Math.min(4.2, d * 0.38));
    const metal = shadeColor(part.color, 0.88);
    addLathe(T, [cx + w / 2 - 0.5, cy + h * 0.16, cz], [cx + w / 2 + 3.4, cy + h * 0.16, cz], [
      { t: 0, r: cr * 0.65 },
      { t: 0.25, r: cr },
      { t: 0.85, r: cr },
      { t: 1, r: cr * 0.82 },
    ], 20, metal, 1, { smooth: true });
    addRoundedPrism(T, cx + w / 2 + 0.9, cy - h * 0.14, cz, 2.2, h * 0.22, Math.min(3.2, d * 0.42), metal, 1, { axis: 'z', r: 1.0, bevel: 0.3, arcs: 4 });
  }
}

/* 3. 游戏手柄一体化人体工学曲面合模外壳（C2 光滑 SDF 曲面：正面盖板 z≥0 与握把底壳 z≤0 在 z=0 严密闭合，零中缝、零折痕） */
function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function sdCapsule2D(px, py, ax, ay, bx, by, r) {
  const pax = px - ax, pay = py - ay;
  const bax = bx - ax, bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay || 1)));
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
}

function sdRoundBox2D(px, py, cx, cy, bx, by, r) {
  const qx = Math.abs(px - cx) - bx + r;
  const qy = Math.abs(py - cy) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function gamepadSDF(u, v) {
  // u ∈ [-1, 1], v ∈ [-1, 1]：中央控制桥 + 左右倾角握把，经 smooth-min 丝滑融合成一体
  const deck = sdRoundBox2D(u, v, 0, 0.28, 0.56, 0.36, 0.22);
  const gripL = sdCapsule2D(u, v, -0.52, 0.34, -0.74, -0.62, 0.25);
  const gripR = sdCapsule2D(u, v, 0.52, 0.34, 0.74, -0.62, 0.25);
  return smin(deck, Math.min(gripL, gripR), 0.16);
}

function snapToZero(u, v) {
  let x = u, y = v;
  const eps = 0.004;
  for (let it = 0; it < 4; it++) {
    const f = gamepadSDF(x, y);
    if (Math.abs(f) < 1e-4) break;
    const gx = (gamepadSDF(x + eps, y) - gamepadSDF(x - eps, y)) / (2 * eps);
    const gy = (gamepadSDF(x, y + eps) - gamepadSDF(x, y - eps)) / (2 * eps);
    const g2 = gx * gx + gy * gy || 1;
    x -= (f * gx) / g2;
    y -= (f * gy) / g2;
  }
  return [x, y];
}

function buildGamepadHalf(T, cx, cy, cz, w, h, d, sign, col, mat) {
  const hw = w / 2;
  const hh = h / 2;
  const maxZ = sign > 0 ? d * 0.42 : d * 0.58;
  const NX = 56;
  const NY = 44;

  // 预计算网格顶点（外圈贴近边界的点吸附到 sd=0，确保轮廓平滑无缝）
  const sdGrid = new Float32Array((NX + 1) * (NY + 1));
  const ptGrid = new Array((NX + 1) * (NY + 1));
  const idx = (ix, iy) => iy * (NX + 1) + ix;

  for (let iy = 0; iy <= NY; iy++) {
    const v = -1.04 + (iy / NY) * 2.08;
    for (let ix = 0; ix <= NX; ix++) {
      const u = -1.06 + (ix / NX) * 2.12;
      const sd = gamepadSDF(u, v);
      sdGrid[idx(ix, iy)] = sd;
      let su = u, sv = v, z = 0;
      if (sd <= 0) {
        // 平滑椭圆隆起：边缘垂直切线自然圆角过渡，顶部略微平坦便于放置摇杆与按键
        const edge = Math.min(1, -sd / 0.24);
        const dome = Math.sqrt(Math.max(0, 1 - (1 - edge) * (1 - edge)));
        // 握把背部平滑渐变饱满贴合掌心（无阶梯跳变）
        const gv = Math.max(0, Math.min(1, (0.30 - v) / 0.45));
        const gu = Math.max(0, Math.min(1, (Math.abs(u) - 0.25) / 0.35));
        const gripBoost = sign < 0 ? (1.0 + 0.14 * gv * gv * (3 - 2 * gv) * gu * gu * (3 - 2 * gu)) : 1.0;
        z = sign * maxZ * dome * gripBoost;
      } else {
        const snapped = snapToZero(u, v);
        su = snapped[0];
        sv = snapped[1];
        z = 0;
      }
      ptGrid[idx(ix, iy)] = [cx + su * hw, cy + sv * hh, cz + z];
    }
  }

  for (let iy = 0; iy < NY; iy++) {
    for (let ix = 0; ix < NX; ix++) {
      const i00 = idx(ix, iy);
      const i10 = idx(ix + 1, iy);
      const i11 = idx(ix + 1, iy + 1);
      const i01 = idx(ix, iy + 1);
      const s00 = sdGrid[i00] <= 0;
      const s10 = sdGrid[i10] <= 0;
      const s11 = sdGrid[i11] <= 0;
      const s01 = sdGrid[i01] <= 0;
      const insideCount = (s00 ? 1 : 0) + (s10 ? 1 : 0) + (s11 ? 1 : 0) + (s01 ? 1 : 0);
      if (insideCount === 0) continue;

      const p00 = ptGrid[i00], p10 = ptGrid[i10], p11 = ptGrid[i11], p01 = ptGrid[i01];
      // 只要单元内有至少 2 个点在轮廓内，外侧点已吸附到 sd=0，输出无缝平滑曲面单元
      if (insideCount >= 2) {
        quadRef(T, p00, p10, p11, p01, col, mat, 0, 0, sign, true);
      } else {
        // 仅 1 个角点在内部时，只输出该角点与两个相邻边点组成的三角面
        const emitTri = (a, b, c) => {
          const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
          const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
          const nz = ux * vy - uy * vx;
          if (nz * sign >= 0) tri(T, a, b, c, col, mat, true);
          else tri(T, a, c, b, col, mat, true);
        };
        if (s00) emitTri(p00, p10, p01);
        else if (s10) emitTri(p10, p11, p00);
        else if (s11) emitTri(p11, p01, p10);
        else if (s01) emitTri(p01, p00, p11);
      }
    }
  }
}

export function buildShellGamepad(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const col = colHex(part.color);
  const opts = part.opts || {};
  const side = opts.side || 'full';

  if (side === 'top' || side === 'full') {
    buildGamepadHalf(T, cx, cy, cz, w, h, d, 1, col, part.mat);
  }
  if (side === 'bottom' || side === 'full') {
    buildGamepadHalf(T, cx, cy, cz, w, h, d, -1, col, part.mat);
  }
}

/* 4. T 型高速电吹风外壳（水平流线风筒 + 倾角圆柱握把 + 前后镶环） */
export function buildShellTBarrel(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const col = colHex(part.color);
  const opts = part.opts || {};

  const barrelY = cy + h * 0.26;
  const barrelR = Math.min(d * 0.48, h * 0.17, 36);
  const barrelLen = w * 0.92;
  const xL = cx - barrelLen * 0.48;
  const xR = cx + barrelLen * 0.52;

  // 主水平风筒（微微前收，高端吹风机比例）
  addLathe(T, [xL, barrelY, cz], [xR, barrelY, cz], [
    { t: 0.00, r: barrelR * 0.82 },
    { t: 0.05, r: barrelR * 0.97 },
    { t: 0.18, r: barrelR },
    { t: 0.84, r: barrelR * 0.94 },
    { t: 0.96, r: barrelR * 0.88 },
    { t: 1.00, r: barrelR * 0.76 },
  ], 34, col, part.mat, { smooth: true });

  // 前出风口金属装饰内圈
  const accentRing = colHex(opts.ringColor || '#3a424d');
  addLathe(T, [xR - 2, barrelY, cz], [xR + 2.5, barrelY, cz], [
    { t: 0, r: barrelR * 0.76 },
    { t: 0.5, r: barrelR * 0.74 },
    { t: 1, r: barrelR * 0.64 },
  ], 28, accentRing, 1, { smooth: true });

  // 后进风口端盖环
  addLathe(T, [xL - 1.5, barrelY, cz], [xL + 2.0, barrelY, cz], [
    { t: 0, r: barrelR * 0.72 },
    { t: 0.5, r: barrelR * 0.82 },
    { t: 1, r: barrelR * 0.82 },
  ], 28, accentRing, 1, { smooth: true });

  // 垂直略带倾角的圆柱握把（符合人体工学 8° 握角）
  if (opts.handle !== false) {
    const handleTop = [cx - barrelLen * 0.04, barrelY - barrelR * 0.45, cz];
    const handleBot = [cx - barrelLen * 0.12, cy - h * 0.48, cz];
    const hr = Math.min(barrelR * 0.54, 19);
    addLathe(T, handleTop, handleBot, [
      { t: 0.00, r: hr * 1.12 },
      { t: 0.12, r: hr * 0.98 },
      { t: 0.88, r: hr * 0.94 },
      { t: 0.96, r: hr * 0.88 },
      { t: 1.00, r: hr * 0.72 },
    ], 28, col, part.mat, { smooth: true });

    // 握把底部电源护线尾套
    addLathe(T, [handleBot[0], handleBot[1], cz], [handleBot[0] - 2.5, handleBot[1] - 18, cz], [
      { t: 0, r: hr * 0.42 },
      { t: 0.35, r: hr * 0.28 },
      { t: 1, r: hr * 0.22 },
    ], 16, colHex('#2a2f38'), 0, { smooth: true });
  }
}

/* 5. 微单/单反相机机身壳（机身主体 + 右手凸起握柄 + 顶部军舰取景器 + 镜头卡口） */
export function buildShellCamera(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const col = colHex(part.color);
  const opts = part.opts || {};
  const side = opts.side || 'full'; // 'front' | 'back' | 'full'

  const bodyH = h * 0.76;
  const bodyY = cy - h * 0.08;
  // 主机身方盒
  addRoundedPrism(T, cx, bodyY, cz, w, bodyH, d, col, part.mat, {
    axis: 'z',
    r: Math.min(w, bodyH) * 0.10,
    bevel: Math.min(d * 0.14, 2.4),
    segs: 2,
    arcs: 6,
  });

  // 顶部军舰部（电子取景器 EVF 凸台 + 金属热靴）
  if (side !== 'back' || opts.evf) {
    const evfW = w * 0.34;
    const evfH = h * 0.22;
    addRoundedPrism(T, cx - w * 0.04, bodyY + bodyH / 2 + evfH * 0.36, cz, evfW, evfH, d * 0.86, col, part.mat, {
      axis: 'z', r: 3.5, bevel: 1.4, arcs: 5,
    });
    // 热靴座
    addBox(T, cx - w * 0.04, bodyY + bodyH / 2 + evfH * 0.86, cz, evfW * 0.48, 2.0, d * 0.46, colHex('#b8c1cc'), 1);
  }

  // 右手人体工学前凸握把（面向机身正面为 +Z，因此摄影师右手在屏幕左侧 -X）
  if (side !== 'back') {
    const gripX = cx - w * 0.38;
    const gripR = Math.min(w * 0.14, d * 0.62);
    addLathe(T, [gripX, bodyY - bodyH * 0.44, cz + d * 0.36], [gripX, bodyY + bodyH * 0.40, cz + d * 0.32], [
      { t: 0.00, r: gripR * 0.72 },
      { t: 0.12, r: gripR * 0.96 },
      { t: 0.85, r: gripR * 1.00 },
      { t: 0.96, r: gripR * 0.86 },
      { t: 1.00, r: gripR * 0.45 },
    ], 22, shadeColor(part.color, 0.82), 3, { smooth: true, scaleUV: [0.95, 0.75] });

    // 顶部快门按键 + 拨盘
    const metal = colHex('#c2cad4');
    addLathe(T, [gripX, bodyY + bodyH * 0.46, cz + d * 0.24], [gripX, bodyY + bodyH * 0.56, cz + d * 0.24], [
      { t: 0, r: 5.5 }, { t: 0.6, r: 5.2 }, { t: 1, r: 4.5 },
    ], 18, metal, 1, { smooth: true });
    addLathe(T, [cx + w * 0.28, bodyY + bodyH * 0.48, cz], [cx + w * 0.28, bodyY + bodyH * 0.60, cz], [
      { t: 0, r: 8.5 }, { t: 0.85, r: 8.5 }, { t: 1, r: 7.5 },
    ], 22, metal, 1, { smooth: true });

    // 正面金属镜头卡口法兰环
    if (opts.mount !== false) {
      const mountR = Math.min(bodyH * 0.36, w * 0.24);
      addLathe(T, [cx + w * 0.04, bodyY - 1, cz + d / 2 - 1], [cx + w * 0.04, bodyY - 1, cz + d / 2 + 4.5], [
        { t: 0, r: mountR * 1.06 },
        { t: 0.35, r: mountR * 1.02 },
        { t: 0.85, r: mountR * 0.98 },
        { t: 1, r: mountR * 0.88 },
      ], 32, colHex('#cfd7e2'), 1, { smooth: true });
      // 卡口暗腔
      addLathe(T, [cx + w * 0.04, bodyY - 1, cz + d / 2 + 1], [cx + w * 0.04, bodyY - 1, cz + d / 2 + 4.7], [
        { t: 0, r: mountR * 0.78 }, { t: 1, r: mountR * 0.78 },
      ], 28, colHex('#161a20'), 3, { smooth: true });
    }
  }
}

/* 6. 倒角圆柱壳（蓝牙音箱、电动牙刷、水杯、滤芯筒等通用圆柱设备） */
export function buildShellCylinder(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const col = colHex(part.color);
  const opts = part.opts || {};
  const axis = opts.axis || 'y';
  let a, b, r;
  if (axis === 'x') {
    a = [cx - w / 2, cy, cz]; b = [cx + w / 2, cy, cz]; r = Math.min(h, d) / 2;
  } else if (axis === 'z') {
    a = [cx, cy, cz - d / 2]; b = [cx, cy, cz + d / 2]; r = Math.min(w, h) / 2;
  } else {
    a = [cx, cy - h / 2, cz]; b = [cx, cy + h / 2, cz]; r = Math.min(w, d) / 2;
  }
  const taper = opts.taper != null ? opts.taper : 1;
  addLathe(T, a, b, [
    { t: 0.00, r: r * 0.84 },
    { t: 0.06, r: r * 0.98 },
    { t: 0.16, r },
    { t: 0.84, r: r * taper },
    { t: 0.94, r: r * taper * 0.98 },
    { t: 1.00, r: r * taper * 0.84 },
  ], 34, col, part.mat, { smooth: true });
}

export const SHELL_BUILDERS = {
  shell_slab: buildShellSlab,
  shell_box: buildShellSlab,
  shell_watch: buildShellWatch,
  shell_gamepad: buildShellGamepad,
  shell_t_barrel: buildShellTBarrel,
  shell_camera: buildShellCamera,
  shell_cylinder: buildShellCylinder,
};

/* 保形样条辅助导出（供后续扩展曲面使用） */
export { evalSpline };
