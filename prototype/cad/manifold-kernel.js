/* 方案 A 主内核：浏览器端 Manifold-3D WASM 实时布尔 CAD 引擎
 * - 零 CDN：加载本地 prototype/vendor/manifold/manifold.js + manifold.wasm（~624KB）
 * - 通过 fetch -> arrayBuffer -> wasmBinary 绕过静态托管 MIME 限制，兼容 Qoder Sites
 * - 统一 Y-up 原点居中坐标系，支持声明式 cadOps 布尔运算 + 全量 Blueprint v1 自动 CAD 实体编译
 * - 内置单步挖空回滚、面数预算硬钳位、折痕角平滑法线与严格 WASM 句柄回收
 */
import * as THREE from '../vendor/three.module.js';
import { tri } from '../core/geom.js';

const MAX_TRIS_PER_PART = 14000;
const CREASE_COS = Math.cos((34 * Math.PI) / 180);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const colHex = (hex) => new THREE.Color(hex || '#dfe7f2');
function shadeCol(hex, factor = 1) {
  const c = colHex(hex);
  c.multiplyScalar(factor);
  return c;
}

class HandlePool {
  constructor() { this.items = []; }
  track(obj) { if (obj && typeof obj.delete === 'function') this.items.push(obj); return obj; }
  disposeAll() {
    for (let i = this.items.length - 1; i >= 0; i--) {
      try { this.items[i].delete(); } catch {}
    }
    this.items.length = 0;
  }
}

/* 将单个 Manifold 实体提取为带折痕角平滑法线的 Three.js 三角面列表 */
function emitManifoldMesh(T, solid, color, mat, offset = [0, 0, 0]) {
  const mesh = solid.getMesh();
  const numVert = mesh.numVert;
  const numTri = mesh.numTri;
  if (!numVert || !numTri) return 0;

  const vp = mesh.vertProperties;
  const stride = mesh.numProp || 3;
  const tv = mesh.triVerts;
  const [ox, oy, oz] = offset;

  const verts = new Array(numVert);
  for (let i = 0; i < numVert; i++) {
    const k = i * stride;
    verts[i] = [vp[k] + ox, vp[k + 1] + oy, vp[k + 2] + oz];
  }

  // 1. 计算每个三角面的平面法线，并记录顶点邻接面列表
  const fNorm = new Float32Array(numTri * 3);
  const adj = Array.from({ length: numVert }, () => []);
  for (let ti = 0; ti < numTri; ti++) {
    const i0 = tv[ti * 3], i1 = tv[ti * 3 + 1], i2 = tv[ti * 3 + 2];
    const a = verts[i0], b = verts[i1], c = verts[i2];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    fNorm[ti * 3] = nx / len;
    fNorm[ti * 3 + 1] = ny / len;
    fNorm[ti * 3 + 2] = nz / len;
    adj[i0].push(ti);
    adj[i1].push(ti);
    adj[i2].push(ti);
  }

  // 2. 按 34° 折痕角分别平滑曲面与保留锐利 CAD 棱边
  for (let ti = 0; ti < numTri; ti++) {
    const i0 = tv[ti * 3], i1 = tv[ti * 3 + 1], i2 = tv[ti * 3 + 2];
    const fnx = fNorm[ti * 3], fny = fNorm[ti * 3 + 1], fnz = fNorm[ti * 3 + 2];
    const idxList = [i0, i1, i2];
    const vNorms = new Array(3);
    for (let j = 0; j < 3; j++) {
      let sx = 0, sy = 0, sz = 0;
      const list = adj[idxList[j]];
      for (let k = 0; k < list.length; k++) {
        const nt = list[k];
        const nx = fNorm[nt * 3], ny = fNorm[nt * 3 + 1], nz = fNorm[nt * 3 + 2];
        if (fnx * nx + fny * ny + fnz * nz >= CREASE_COS) {
          sx += nx; sy += ny; sz += nz;
        }
      }
      const l = Math.hypot(sx, sy, sz) || 1;
      vNorms[j] = [sx / l, sy / l, sz / l];
    }
    tri(T, verts[i0], verts[i1], verts[i2], color, mat, false, vNorms);
  }
  return numTri;
}

/* 将沿局部 Z 挤出的实体按 axis ('x'|'y'|'z') 旋转到 Three.js Y-up 空间 */
function orientFromZ(pool, solid, axis) {
  if (axis === 'y') return pool.track(solid.rotate([-90, 0, 0]));
  if (axis === 'x') return pool.track(solid.rotate([0, 90, 0]));
  return solid;
}

/* 基础居中 Y-up 图元库 */
function makePrimitives(wasm, pool) {
  const { Manifold, CrossSection } = wasm;

  const box = (w, h, d) => pool.track(Manifold.cube([Math.max(0.4, w), Math.max(0.4, h), Math.max(0.4, d)], true));

  const roundedRect2D = (w, h, r, segs = 14) => {
    const sw = Math.max(0.6, w), sh = Math.max(0.6, h);
    const rr = clamp(r, 0, Math.min(sw, sh) * 0.48);
    if (rr < 0.15) return pool.track(CrossSection.square([sw, sh], true));
    const core = pool.track(CrossSection.square([Math.max(0.2, sw - 2 * rr), Math.max(0.2, sh - 2 * rr)], true));
    return pool.track(core.offset(rr, 'Round', 2, segs));
  };

  /* 带圆角与边缘倒角的棱柱（原点居中，沿 axis 方向为厚度） */
  const roundedBox = (w, h, d, r = null, axis = 'z', bevel = 0, segs = 12) => {
    let spanA = w, spanB = h, thick = d;
    if (axis === 'y') { spanA = w; spanB = d; thick = h; }
    else if (axis === 'x') { spanA = d; spanB = h; thick = w; }
    spanA = Math.max(0.8, spanA);
    spanB = Math.max(0.8, spanB);
    thick = Math.max(0.5, thick);
    const rr = r != null ? clamp(r, 0, Math.min(spanA, spanB) * 0.46) : Math.min(spanA, spanB) * 0.16;
    const bv = clamp(bevel || 0, 0, Math.min(thick * 0.34, spanA * 0.22, spanB * 0.22));

    let zSolid;
    if (bv > 0.18 && thick > bv * 2.2) {
      const midSec = roundedRect2D(spanA, spanB, rr, segs);
      const midH = Math.max(0.2, thick - bv * 2);
      const mid = pool.track(pool.track(midSec.extrude(midH)).translate([0, 0, -midH / 2]));
      const capSec = roundedRect2D(Math.max(0.4, spanA - bv * 2), Math.max(0.4, spanB - bv * 2), Math.max(0.1, rr - bv), segs);
      const capH = 0.12;
      const capTop = pool.track(pool.track(capSec.extrude(capH)).translate([0, 0, thick / 2 - capH]));
      const capBot = pool.track(pool.track(capSec.extrude(capH)).translate([0, 0, -thick / 2]));
      zSolid = pool.track(Manifold.hull([mid, capTop, capBot]));
    } else {
      const sec = roundedRect2D(spanA, spanB, rr, segs);
      zSolid = pool.track(pool.track(sec.extrude(thick)).translate([0, 0, -thick / 2]));
    }
    return orientFromZ(pool, zSolid, axis);
  };

  /* 真中空抽壳盒（支持开口方向：front/+Z, back/-Z, top/+Y, bottom/-Y, both, none） */
  const hollowBox = (w, h, d, wall = 2.2, r = null, axis = 'z', openSide = 'front', bevel = 0.8) => {
    const outer = roundedBox(w, h, d, r, axis, bevel, 12);
    const t = clamp(wall || 2.2, 0.8, Math.min(w, h, d) * 0.36);
    const iw = Math.max(0.8, w - t * 2);
    const ih = Math.max(0.8, h - t * 2);
    const id = Math.max(0.8, d - t * 2);
    const ir = r != null ? Math.max(0.2, r - t * 0.85) : Math.min(iw, ih) * 0.12;

    let cw = iw, ch = ih, cd = id;
    let dx = 0, dy = 0, dz = 0;
    if (openSide === 'front') { cd = d - t + 1.2; dz = t * 0.5 + 0.6; }
    else if (openSide === 'back') { cd = d - t + 1.2; dz = -(t * 0.5 + 0.6); }
    else if (openSide === 'top') { ch = h - t + 1.2; dy = t * 0.5 + 0.6; }
    else if (openSide === 'bottom') { ch = h - t + 1.2; dy = -(t * 0.5 + 0.6); }
    else if (openSide === 'right') { cw = w - t + 1.2; dx = t * 0.5 + 0.6; }
    else if (openSide === 'left') { cw = w - t + 1.2; dx = -(t * 0.5 + 0.6); }
    else if (openSide === 'both') {
      if (axis === 'z') cd = d + 2;
      else if (axis === 'y') ch = h + 2;
      else cw = w + 2;
    }

    let inner = roundedBox(cw, ch, cd, ir, axis, 0, 10);
    if (dx || dy || dz) inner = pool.track(inner.translate([dx, dy, dz]));
    return safeSubtract(outer, inner);
  };

  const cylinder = (rBot, h, axis = 'y', segs = 34, rTop = null) => {
    const rb = Math.max(0.3, rBot);
    const rt = rTop != null ? Math.max(0.15, rTop) : rb;
    const zc = pool.track(Manifold.cylinder(Math.max(0.3, h), rb, rt, clamp(segs, 10, 40), true));
    return orientFromZ(pool, zc, axis);
  };

  const tube = (rOut, rIn, h, axis = 'y', segs = 34, openEnd = 'both', wall = null) => {
    const ro = Math.max(0.8, rOut);
    const ri = clamp(rIn != null ? rIn : ro - (wall || ro * 0.16), 0.3, ro - 0.4);
    const outer = cylinder(ro, h, axis, segs);
    const w = Math.max(0.8, ro - ri);
    let innerH = h + 2;
    let shift = 0;
    if (openEnd === 'top') { innerH = h - w + 1.2; shift = w * 0.5 + 0.6; }
    else if (openEnd === 'bottom') { innerH = h - w + 1.2; shift = -(w * 0.5 + 0.6); }
    let inner = cylinder(ri, Math.max(0.5, innerH), axis, segs);
    if (shift) {
      const tr = axis === 'y' ? [0, shift, 0] : (axis === 'x' ? [shift, 0, 0] : [0, 0, shift]);
      inner = pool.track(inner.translate(tr));
    }
    return safeSubtract(outer, inner);
  };

  const sphere = (rx, ry, rz, segs = 20) => {
    const s = pool.track(Manifold.sphere(1, clamp(segs, 10, 28)));
    return pool.track(s.scale([Math.max(0.3, rx), Math.max(0.3, ry), Math.max(0.3, rz)]));
  };

  /* 旋转体（profile 为 [[r, y], ...] 轮廓点，原点居中，支持沿 y/x/z 旋转） */
  const revolve = (profile, axis = 'y', segs = 28) => {
    if (!Array.isArray(profile) || profile.length < 3) return cylinder(10, 20, axis, segs);
    let minY = Infinity, maxY = -Infinity;
    const pts = [];
    for (const p of profile) {
      const r = clamp(Number(p[0]) || 0.2, 0.05, 220);
      const y = clamp(Number(p[1]) || 0, -220, 220);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      pts.push([r, y]);
    }
    const midY = (minY + maxY) * 0.5;
    // Manifold revolve 绕 CrossSection 的 Y 轴旋转后输出到 Z 轴，需居中并旋回目标轴
    const poly = pts.map(([r, y]) => [r, y - midY]);
    const sec = pool.track(CrossSection.ofPolygons([poly]));
    const rev = pool.track(sec.revolve(clamp(segs, 12, 36)));
    return orientFromZ(pool, rev, axis);
  };

  /* 散热格栅 / 音箱网孔阵列刀具（用于布尔挖槽） */
  const gridCut = (w, h, d, cols = 4, rows = 3, holeR = null, axis = 'z') => {
    const c = clamp(Math.round(cols || 4), 1, 6);
    const r = clamp(Math.round(rows || 3), 1, 4);
    const total = c * r;
    const realR = total > 24 ? Math.max(1, Math.floor(24 / c)) : r;
    const spanA = axis === 'x' ? d : w;
    const spanB = axis === 'y' ? d : h;
    const thick = axis === 'z' ? d : (axis === 'y' ? h : w);
    const stepA = spanA / Math.max(1, c);
    const stepB = spanB / Math.max(1, realR);
    const rad = clamp(holeR || Math.min(stepA, stepB) * 0.32, 0.45, Math.min(stepA, stepB) * 0.44);
    const cutters = [];
    for (let ix = 0; ix < c; ix++) {
      for (let iy = 0; iy < realR; iy++) {
        const a = (ix - (c - 1) / 2) * stepA;
        const b = (iy - (realR - 1) / 2) * stepB;
        const cy = cylinder(rad, thick + 2, axis, 12);
        const tr = axis === 'z' ? [a, b, 0] : (axis === 'y' ? [a, 0, b] : [0, b, a]);
        cutters.push(pool.track(cy.translate(tr)));
      }
    }
    return cutters.length === 1 ? cutters[0] : pool.track(Manifold.union(cutters));
  };

  /* 安全布尔减法：若挖穿导致空体或剩余体积 <5%，自动回滚保留原主体 */
  const safeSubtract = (base, tool) => {
    if (!base || !tool) return base;
    const prevVol = base.volume();
    const res = pool.track(base.subtract(tool));
    if (res.numTri() === 0 || (prevVol > 1 && res.volume() < prevVol * 0.05) || res.numTri() > MAX_TRIS_PER_PART) {
      return base;
    }
    return res;
  };

  const safeUnion = (base, add) => {
    if (!base) return add;
    if (!add) return base;
    const res = pool.track(base.add(add));
    if (res.numTri() === 0 || res.numTri() > MAX_TRIS_PER_PART) return base;
    return res;
  };

  const safeIntersect = (base, clip) => {
    if (!base || !clip) return base;
    const prevVol = base.volume();
    const res = pool.track(base.intersect(clip));
    if (res.numTri() === 0 || (prevVol > 1 && res.volume() < prevVol * 0.03) || res.numTri() > MAX_TRIS_PER_PART) {
      return base;
    }
    return res;
  };

  return {
    box, roundedBox, hollowBox, cylinder, tube, sphere, revolve, gridCut,
    safeSubtract, safeUnion, safeIntersect,
  };
}

/* 执行 AI 或预设输出的声明式 cadOps 指令数组 */
function compileCadOps(wasm, pool, ops, part, dims) {
  const P = makePrimitives(wasm, pool);
  const [sw, sh, sd] = part.size;
  const maxW = Math.max(sw * 1.4, (dims?.w || sw) * 1.15);
  const maxH = Math.max(sh * 1.4, (dims?.h || sh) * 1.15);
  const maxD = Math.max(sd * 1.4, (dims?.d || sd) * 1.15);
  let current = null;
  let opCount = 0;

  for (const op of ops.slice(0, 12)) {
    const mode = op.op || 'add';
    const shape = op.shape || 'rounded_box';
    const sz = Array.isArray(op.size) ? op.size : [sw, sh, sd];
    const [ow, oh, od] = [
      clamp(Number(sz[0]) || sw, 0.5, maxW),
      clamp(Number(sz[1]) || sh, 0.5, maxH),
      clamp(Number(sz[2]) || sd, 0.5, maxD),
    ];
    const axis = ['x', 'y', 'z'].includes(op.axis) ? op.axis : (shape === 'cylinder' || shape === 'tube' || shape === 'revolve' ? 'y' : 'z');

    let solid = null;
    if (shape === 'box') {
      solid = P.box(ow, oh, od);
    } else if (shape === 'rounded_box') {
      solid = P.roundedBox(ow, oh, od, op.r, axis, op.bevel ?? Math.min(ow, oh, od) * 0.08, 14);
    } else if (shape === 'hollow_box') {
      solid = P.hollowBox(ow, oh, od, op.wall ?? Math.max(1.6, Math.min(ow, oh, od) * 0.1), op.r, axis, op.openSide || 'front', op.bevel ?? 0.8);
    } else if (shape === 'cylinder') {
      const rad = axis === 'x' ? Math.min(oh, od) * 0.5 : (axis === 'z' ? Math.min(ow, oh) * 0.5 : Math.min(ow, od) * 0.5);
      const len = axis === 'x' ? ow : (axis === 'z' ? od : oh);
      solid = P.cylinder(rad, len, axis, 34, op.rTop != null ? clamp(Number(op.rTop), 0.2, rad * 1.4) : rad);
    } else if (shape === 'tube') {
      const rOut = axis === 'x' ? Math.min(oh, od) * 0.5 : (axis === 'z' ? Math.min(ow, oh) * 0.5 : Math.min(ow, od) * 0.5);
      const len = axis === 'x' ? ow : (axis === 'z' ? od : oh);
      const wall = clamp(Number(op.wall) || rOut * 0.14, 0.8, rOut * 0.65);
      solid = P.tube(rOut, Math.max(0.4, rOut - wall), len, axis, 34, op.openSide || 'both');
    } else if (shape === 'cone') {
      const rad = Math.min(ow, od) * 0.5;
      solid = P.cylinder(rad, oh, axis, 24, clamp(Number(op.rTop) ?? rad * 0.35, 0.15, rad));
    } else if (shape === 'sphere') {
      solid = P.sphere(ow * 0.5, oh * 0.5, od * 0.5, 20);
    } else if (shape === 'revolve' && Array.isArray(op.profile) && op.profile.length >= 3) {
      solid = P.revolve(op.profile, axis, 26);
    } else if (shape === 'cut_grid') {
      solid = P.gridCut(ow, oh, od, op.cols || 4, op.rows || 3, op.holeR, axis);
    } else {
      solid = P.roundedBox(ow, oh, od, op.r, axis, 0.6, 10);
    }

    if (Array.isArray(op.rot) && (op.rot[0] || op.rot[1] || op.rot[2])) {
      solid = pool.track(solid.rotate([Number(op.rot[0]) || 0, Number(op.rot[1]) || 0, Number(op.rot[2]) || 0]));
    }
    if (Array.isArray(op.pos) && (op.pos[0] || op.pos[1] || op.pos[2])) {
      solid = pool.track(solid.translate([
        clamp(Number(op.pos[0]) || 0, -maxW, maxW),
        clamp(Number(op.pos[1]) || 0, -maxH, maxH),
        clamp(Number(op.pos[2]) || 0, -maxD, maxD),
      ]));
    }

    if (!current) {
      if (mode === 'cut') continue; // 忽略首条非法挖空
      current = solid;
      opCount++;
    } else if (mode === 'cut') {
      current = P.safeSubtract(current, solid);
      opCount++;
    } else if (mode === 'intersect') {
      current = P.safeIntersect(current, solid);
      opCount++;
    } else {
      current = P.safeUnion(current, solid);
      opCount++;
    }
  }
  return { solid: current, opCount };
}

/* 全量 Blueprint v1 零件的自动 Manifold 真布尔 CAD 编译器（双层保障：无需 AI 手写复杂 cadOps 也是真 CAD） */
function compileAutoKind(wasm, pool, part) {
  const P = makePrimitives(wasm, pool);
  const [w, h, d] = part.size;
  const o = part.opts || {};
  const primaryCol = colHex(part.color);
  const darkCol = shadeCol(part.color, 0.34);
  const accentMetal = colHex('#aeb8c6');
  const copperCol = colHex('#c97a42');
  const meshes = []; // [{ solid, col, mat }]
  const add = (solid, col = primaryCol, mat = part.mat) => {
    if (solid && solid.numTri() > 0) meshes.push({ solid, col, mat });
  };

  switch (part.kind) {
    case 'shell_slab':
    case 'shell_box': {
      const axis = o.axis || (d <= Math.min(w, h) * 0.65 ? 'z' : 'y');
      const r = o.r ?? Math.min(w, h) * 0.14;
      const bevel = o.bevel ?? clamp(Math.min(w, h, d) * 0.16, 0.4, 2.2);
      const wall = clamp(o.wall ?? Math.min(w, h, d) * 0.14, 1.2, 4.5);
      let body;
      if (o.hollow) {
        body = P.hollowBox(w, h, d, wall, r, axis, 'both', bevel);
      } else if (d > 4.5 || o.openSide) {
        const openSide = o.openSide || (part.pos[2] < 0 ? 'front' : 'back');
        body = P.hollowBox(w, h, d, wall, r, axis, openSide, bevel);
      } else {
        body = P.roundedBox(w, h, d, r, axis, bevel, 14);
      }
      // 底部 USB-C / 接口真实挖槽
      if (Math.min(w, h) >= 28 && d >= 3.2) {
        const portW = clamp(w * 0.16, 6, 12);
        const portD = clamp(d * 0.42, 2.2, 4.5);
        const port = pool.track(P.roundedBox(portW, 8, portD, portD * 0.4, 'y', 0, 8).translate([0, -h * 0.5 + 1.2, 0]));
        body = P.safeSubtract(body, port);
      }
      add(body);
      break;
    }

    case 'shell_cylinder': {
      const axis = o.axis || 'y';
      const rOut = (axis === 'y' ? Math.min(w, d) : Math.min(w, h)) * 0.5;
      const len = axis === 'y' ? h : (axis === 'x' ? w : d);
      const wall = clamp(o.wall ?? rOut * 0.12, 1.4, 5.5);
      const bev = clamp(rOut * 0.1, 0.6, 3.0);
      // 倒角圆柱外壳 + 真实内腔抽壳
      const profile = [
        [0.05, -len / 2],
        [Math.max(1, rOut - bev), -len / 2],
        [rOut, -len / 2 + bev],
        [rOut, len / 2 - bev],
        [Math.max(1, rOut - bev), len / 2],
        [0.05, len / 2],
      ];
      let body = P.revolve(profile, axis, 28);
      const innerR = Math.max(1, rOut - wall);
      const openEnd = o.openSide || (o.hollow ? 'both' : 'top');
      let cavityH = openEnd === 'both' ? len + 2 : len - wall + 1.2;
      let shift = openEnd === 'top' ? wall * 0.5 + 0.6 : (openEnd === 'bottom' ? -(wall * 0.5 + 0.6) : 0);
      let cav = P.cylinder(innerR, Math.max(1, cavityH), axis, 24);
      if (shift) {
        cav = pool.track(cav.translate(axis === 'y' ? [0, shift, 0] : (axis === 'x' ? [shift, 0, 0] : [0, 0, shift])));
      }
      body = P.safeSubtract(body, cav);
      // 若足够大，顶部或侧面开真实网孔阵列
      if (rOut >= 16 && len >= 24 && openEnd !== 'both') {
        const vents = pool.track(P.gridCut(rOut * 1.1, len * 0.32, rOut * 1.2, 4, 2, rOut * 0.08, 'z').translate([0, len * 0.12, rOut * 0.55]));
        body = P.safeSubtract(body, vents);
      }
      add(body);
      break;
    }

    case 'shell_watch': {
      const r = Math.min(w, h) * 0.24;
      let body = P.hollowBox(w, h, d, clamp(Math.min(w, h) * 0.11, 2.0, 4.2), r, 'z', 'both', clamp(d * 0.22, 0.8, 2.2));
      // 融合右侧表冠与侧键
      const crown = pool.track(P.cylinder(d * 0.34, 4.2, 'x', 20).translate([w * 0.5 + 1.6, h * 0.16, 0]));
      const sideBtn = pool.track(P.roundedBox(2.4, h * 0.22, d * 0.38, 0.9, 'x', 0.3, 8).translate([w * 0.5 + 0.6, -h * 0.14, 0]));
      body = P.safeUnion(body, crown);
      body = P.safeUnion(body, sideBtn);
      add(body);
      break;
    }

    case 'shell_t_barrel': {
      const rHead = Math.min(h, d) * 0.38;
      const headLen = w * 0.86;
      const barrel = P.cylinder(rHead, headLen, 'x', 26);
      const gripR = rHead * 0.44;
      const gripH = h * 0.64;
      const grip = pool.track(pool.track(P.cylinder(gripR, gripH, 'y', 22).rotate([0, 0, -7])).translate([-w * 0.04, -gripH * 0.48, 0]));
      let body = P.safeUnion(barrel, grip);
      const bore = P.cylinder(rHead * 0.78, headLen + 3, 'x', 22);
      body = P.safeSubtract(body, bore);
      add(body);
      break;
    }

    case 'shell_camera': {
      let body = P.hollowBox(w, h * 0.78, d, clamp(d * 0.12, 2.2, 4.0), Math.min(w, h) * 0.1, 'z', 'back', 1.4);
      const grip = pool.track(P.cylinder(d * 0.48, h * 0.76, 'y', 20).translate([-w * 0.36, -h * 0.02, d * 0.26]));
      const evf = pool.track(P.roundedBox(w * 0.34, h * 0.24, d * 0.84, 3.0, 'z', 1.0, 10).translate([0, h * 0.44, -d * 0.04]));
      body = P.safeUnion(body, grip);
      body = P.safeUnion(body, evf);
      // 前方真实镜头卡口圆孔
      const mountCut = pool.track(P.cylinder(Math.min(w, h) * 0.26, d * 0.9, 'z', 24).translate([w * 0.04, -h * 0.04, d * 0.35]));
      body = P.safeSubtract(body, mountCut);
      add(body);
      break;
    }

    case 'shell_gamepad': {
      const bridge = P.roundedBox(w * 0.58, h * 0.46, d * 0.72, h * 0.16, 'z', 2.4, 12);
      const makeGrip = (sx) => {
        const topBall = pool.track(P.sphere(w * 0.17, h * 0.21, d * 0.42, 16).translate([sx * w * 0.28, h * 0.1, 0]));
        const botBall = pool.track(P.sphere(w * 0.11, h * 0.13, d * 0.3, 16).translate([sx * w * 0.39, -h * 0.34, -d * 0.08]));
        return pool.track(wasm.Manifold.hull([topBall, botBall]));
      };
      let body = P.safeUnion(bridge, makeGrip(-1));
      body = P.safeUnion(body, makeGrip(1));
      const wellL = pool.track(P.cylinder(w * 0.065, d * 0.5, 'z', 16).translate([-w * 0.14, -h * 0.04, d * 0.28]));
      const wellR = pool.track(P.cylinder(w * 0.065, d * 0.5, 'z', 16).translate([w * 0.14, -h * 0.04, d * 0.28]));
      body = P.safeSubtract(body, wellL);
      body = P.safeSubtract(body, wellR);
      add(body);
      break;
    }

    case 'pcb': {
      const axis = d <= Math.min(w, h) * 0.45 ? 'z' : 'y';
      let board = P.roundedBox(w, h, d, Math.min(w, h) * 0.06, axis, 0, 8);
      // 真实四角安装螺丝孔
      const holeR = clamp(Math.min(w, h) * 0.032, 0.7, 2.0);
      const ins = holeR * 2.4;
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const hole = axis === 'z'
            ? pool.track(P.cylinder(holeR, d + 2, 'z', 10).translate([sx * (w * 0.5 - ins), sy * (h * 0.5 - ins), 0]))
            : pool.track(P.cylinder(holeR, h + 2, 'y', 10).translate([sx * (w * 0.5 - ins), 0, sy * (d * 0.5 - ins)]));
          board = P.safeSubtract(board, hole);
        }
      }
      add(board, colHex(part.color || '#1f6c4c'), 2);
      // 屏蔽罩与主控芯片
      const shW = w * 0.36, shH = h * 0.32, shD = Math.max(1.2, (axis === 'z' ? d : h) * 0.9);
      const shield = axis === 'z'
        ? pool.track(P.roundedBox(shW, shH, shD, 1.0, 'z', 0.2, 8).translate([0, h * 0.08, d * 0.5 + shD * 0.45]))
        : pool.track(P.roundedBox(shW, shD, d * 0.34, 1.0, 'y', 0.2, 8).translate([0, h * 0.5 + shD * 0.45, 0]));
      add(shield, accentMetal, 1);
      break;
    }

    case 'camera_island': {
      const lenses = clamp(Number(o.lenses) || 3, 1, 4);
      let island = P.roundedBox(w, h, d, Math.min(w, h) * 0.22, 'z', 0.5, 12);
      const sign = o.faceBack ? -1 : 1;
      const lr = Math.min(w, h) * (lenses === 1 ? 0.32 : 0.2);
      const posList = lenses === 1 ? [[0, 0]]
        : lenses === 2 ? [[0, h * 0.2], [0, -h * 0.2]]
        : lenses === 3 ? [[-w * 0.2, h * 0.2], [-w * 0.2, -h * 0.2], [w * 0.2, 0]]
        : [[-w * 0.2, h * 0.2], [w * 0.2, h * 0.2], [-w * 0.2, -h * 0.2], [w * 0.2, -h * 0.2]];
      for (const [lx, ly] of posList) {
        const ring = pool.track(P.tube(lr, lr * 0.7, d * 0.72, 'z', 20).translate([lx, ly, sign * d * 0.36]));
        const well = pool.track(P.cylinder(lr * 0.68, d * 0.6, 'z', 18).translate([lx, ly, sign * d * 0.32]));
        island = P.safeSubtract(island, well);
        add(ring, accentMetal, 1);
        const glass = pool.track(P.cylinder(lr * 0.64, 0.8, 'z', 18).translate([lx, ly, sign * d * 0.52]));
        add(glass, colHex('#162030'), 3);
      }
      add(island);
      break;
    }

    case 'optical_lens': {
      const axis = o.axis || (h < Math.min(w, d) * 0.72 ? 'y' : (w < Math.min(h, d) * 0.72 ? 'x' : 'z'));
      const r = (axis === 'y' ? Math.min(w, d) : (axis === 'x' ? Math.min(h, d) : Math.min(w, h))) * 0.48;
      const len = axis === 'y' ? h : (axis === 'x' ? w : d);
      const isSensor = o.style === 'sensor' || axis === 'y';
      const off = (v) => (axis === 'x' ? [v, 0, 0] : (axis === 'y' ? [0, v, 0] : [0, 0, v]));
      if (isSensor) {
        add(P.cylinder(r * 0.94, len * 0.36, axis, 28), colHex('#162030'), 3);
        add(pool.track(P.cylinder(r * 1.02, len * 0.34, axis, 28).translate(off(len * 0.33))), colHex(part.color || '#475569'), 1);
        add(pool.track(P.cylinder(r * 1.02, len * 0.32, axis, 28).translate(off(-len * 0.34))), colHex(part.color || '#334155'), 1);
      } else {
        const barrel = P.tube(r, r * 0.76, len, axis, 28, 'front');
        const accentRing = pool.track(P.tube(r * 1.02, r * 0.9, Math.max(1.8, len * 0.08), axis, 28).translate(off(len * 0.26)));
        const frontGlass = pool.track(P.cylinder(r * 0.74, Math.max(1.4, len * 0.1), axis, 24).translate(off(len * 0.34)));
        add(barrel);
        add(accentRing, colHex('#c63f3c'), 5);
        add(frontGlass, colHex('#20334d'), 3);
      }
      break;
    }

    case 'speaker': {
      const axis = o.axis || (h <= Math.min(w, d) * 0.65 ? 'y' : 'z');
      const r = (axis === 'y' ? Math.min(w, d) : Math.min(w, h)) * 0.48;
      const thick = axis === 'y' ? h : d;
      const basket = P.tube(r, r * 0.78, thick * 0.55, axis, 26, 'top');
      const magnet = pool.track(P.cylinder(r * 0.48, thick * 0.42, axis, 22).translate(
        axis === 'y' ? [0, -thick * 0.28, 0] : [0, 0, -thick * 0.28]
      ));
      const dome = pool.track(P.sphere(r * 0.34, axis === 'y' ? thick * 0.24 : r * 0.34, axis === 'z' ? thick * 0.24 : r * 0.34, 16).translate(
        axis === 'y' ? [0, thick * 0.14, 0] : [0, 0, thick * 0.14]
      ));
      add(basket, darkCol, 0);
      add(magnet, accentMetal, 1);
      add(dome, copperCol, 6);
      break;
    }

    case 'motor_fan': {
      const axis = o.axis || (h <= Math.min(w, d) * 0.65 ? 'y' : (w <= Math.min(h, d) * 0.65 ? 'x' : 'z'));
      const r = (axis === 'y' ? Math.min(w, d) : (axis === 'x' ? Math.min(h, d) : Math.min(w, h))) * 0.48;
      const thick = axis === 'y' ? h : (axis === 'x' ? w : d);
      const shroud = P.tube(r, r * 0.86, thick * 0.9, axis, 26, 'both');
      let rotor = P.cylinder(r * 0.32, thick * 0.78, axis, 20);
      const blades = 7;
      for (let i = 0; i < blades; i++) {
        const ang = (i * 360) / blades;
        let blade = P.box(r * 0.62, thick * 0.54, Math.max(1.0, r * 0.08));
        blade = pool.track(blade.rotate([24, 0, 0]));
        blade = pool.track(blade.translate([r * 0.48, 0, 0]));
        blade = pool.track(blade.rotate(axis === 'y' ? [0, ang, 0] : (axis === 'x' ? [ang, 0, 0] : [0, 0, ang])));
        rotor = P.safeUnion(rotor, blade);
      }
      add(shroud, darkCol, 0);
      add(rotor, accentMetal, 1);
      break;
    }

    case 'cooling_frame': {
      const axis = d <= Math.min(w, h) * 0.45 ? 'z' : 'y';
      const frame = P.hollowBox(w, h, d, clamp(Math.min(w, h) * 0.12, 2.2, 6.0), Math.min(w, h) * 0.1, axis, 'both', 0.4);
      add(frame, accentMetal, 1);
      if (o.style === 'heatpipe' || Math.max(w, h) >= 35) {
        const pipe = P.cylinder(Math.max(1.4, Math.min(w, h, d) * 0.25), Math.max(w, h) * 0.66, w >= h ? 'x' : 'y', 16);
        add(pipe, copperCol, 6);
      }
      break;
    }

    case 'coil_wireless': {
      const axis = d <= Math.min(w, h) * 0.45 ? 'z' : 'y';
      const r = (axis === 'z' ? Math.min(w, h) : Math.min(w, d)) * 0.48;
      const thick = axis === 'z' ? d : h;
      const coil = P.tube(r, r * 0.56, thick, axis, 28, 'both');
      add(coil, copperCol, 6);
      break;
    }

    case 'battery_cyl': {
      const count = clamp(Number(o.count) || Math.max(1, Math.round(w / Math.max(10, d * 1.05))), 1, 5);
      const axis = h >= w ? 'y' : 'x';
      const len = axis === 'y' ? h : w;
      const cellR = clamp((axis === 'y' ? Math.min(w / count, d) : Math.min(h / count, d)) * 0.46, 3, 18);
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * (cellR * 2.08);
        const body = pool.track(P.cylinder(cellR, len * 0.94, axis, 22).translate(axis === 'y' ? [off, 0, 0] : [0, off, 0]));
        const cap = pool.track(P.cylinder(cellR * 0.45, len * 0.06, axis, 16).translate(axis === 'y' ? [off, len * 0.48, 0] : [len * 0.48, off, 0]));
        add(body, colHex(part.color || '#3375a6'), 0);
        add(cap, accentMetal, 1);
      }
      break;
    }

    case 'battery_pouch': {
      const axis = d <= Math.min(w, h) * 0.45 ? 'z' : 'y';
      const cell = P.roundedBox(w, h, d, Math.min(w, h) * 0.08, axis, clamp(Math.min(w, h, d) * 0.16, 0.3, 1.4), 10);
      add(cell, colHex(part.color || '#aeb8c4'), 1);
      const bms = pool.track(P.box(w * 0.72, Math.max(2.2, h * 0.06), Math.max(1.2, d * 0.65)).translate([0, h * 0.5 + 1.0, 0]));
      add(bms, colHex('#d09b2c'), 6);
      break;
    }

    case 'screen': {
      const axis = d <= Math.min(w, h) * 0.45 ? 'z' : 'y';
      const glass = P.roundedBox(w, h, d, Math.min(w, h) * 0.12, axis, clamp(d * 0.25, 0.2, 1.0), 14);
      add(glass, colHex(part.color || '#181e28'), 3);
      break;
    }

    case 'heater_coil': {
      const axis = w >= h ? 'x' : 'y';
      const len = axis === 'x' ? w : h;
      const r = (axis === 'x' ? Math.min(h, d) : Math.min(w, d)) * 0.44;
      let rings = null;
      const n = 5;
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * (len / n);
        const ring = pool.track(P.tube(r, r * 0.78, Math.max(1.2, len * 0.08), axis, 20, 'both').translate(
          axis === 'x' ? [off, 0, 0] : [0, off, 0]
        ));
        rings = P.safeUnion(rings, ring);
      }
      add(rings, copperCol, 6);
      break;
    }

    default: {
      // chip / cmos_sensor / motor_rumble / controls / sensor_ppg / module_box
      const axis = d <= Math.min(w, h) * 0.5 ? 'z' : 'y';
      const bevel = clamp(Math.min(w, h, d) * 0.12, 0.2, 1.4);
      const body = P.roundedBox(w, h, d, Math.min(w, h) * 0.12, axis, bevel, 10);
      add(body);
      break;
    }
  }

  return meshes;
}

export function createManifoldKernel() {
  let wasm = null;
  let ready = false;

  return {
    id: 'manifold',
    name: 'Manifold-3D WASM 实时布尔 CAD',
    get ready() { return ready; },
    capabilities: {
      booleans: true,
      revolve: true,
      hull: true,
      watertight: true,
      stepExport: false,
      offline: true,
    },

    async init() {
      if (ready && wasm) return true;
      const jsUrl = new URL('../vendor/manifold/manifold.js', import.meta.url);
      const wasmUrl = new URL('../vendor/manifold/manifold.wasm', import.meta.url);
      const mod = await import(jsUrl.href);
      const factory = mod.default || mod;

      // 通过 arrayBuffer 传入 wasmBinary，彻底绕开静态托管 .wasm MIME 类型限制
      let wasmBinary = null;
      if (typeof fetch === 'function' && !wasmUrl.href.startsWith('file:')) {
        const resp = await fetch(wasmUrl.href);
        if (!resp.ok) throw new Error(`加载 manifold.wasm 失败 (HTTP ${resp.status})`);
        wasmBinary = new Uint8Array(await resp.arrayBuffer());
      }
      wasm = wasmBinary
        ? await factory({ wasmBinary })
        : await factory();
      if (typeof wasm.setup === 'function') wasm.setup();
      ready = true;
      return true;
    },

    compilePart(T, part, dims) {
      if (!ready || !wasm) return { ok: false, kernel: 'manifold', triCount: 0, opCount: 0, ms: 0, fallback: true };
      const t0 = performance.now();
      const pool = new HandlePool();
      let triCount = 0;
      let opCount = 0;
      try {
        if (Array.isArray(part.cadOps) && part.cadOps.length > 0) {
          const { solid, opCount: used } = compileCadOps(wasm, pool, part.cadOps, part, dims);
          opCount = used;
          if (solid && solid.numTri() > 0) {
            triCount = emitManifoldMesh(T, solid, colHex(part.color), part.mat, part.pos);
          }
        }
        // 若未提供 cadOps 或声明式操作返回空体，自动走内置 Manifold 真布尔编译
        if (triCount === 0) {
          const list = compileAutoKind(wasm, pool, part, dims);
          opCount = Math.max(opCount, list.length);
          for (const item of list) {
            triCount += emitManifoldMesh(T, item.solid, item.col, item.mat, part.pos);
          }
        }
        return {
          ok: triCount > 0,
          kernel: 'manifold',
          triCount,
          opCount,
          ms: +(performance.now() - t0).toFixed(2),
          fallback: triCount === 0,
        };
      } finally {
        pool.disposeAll();
      }
    },
  };
}
