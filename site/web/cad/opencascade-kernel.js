/* 方案 B 主内核：浏览器端 OpenCASCADE.js WASM（原生 OCCT B-Rep 实体建模内核）
 * - 零 CDN：加载本地 prototype/vendor/opencascade/replicad_single.js + replicad_single.wasm
 * - 真正运行 BRepPrimAPI / BRepFilletAPI_MakeFillet / BRepAlgoAPI_Cut / BRepAlgoAPI_Fuse / BRepPrimAPI_MakeRevol
 * - 使用 BRepMesh_IncrementalMesh + BRepGProp_Face.Normal 输出精确解析 NURBS 曲面法线
 * - 阵列挖孔通过 TopoDS_Compound 单次批量布尔求差提速；内置圆角/挖空容错回滚与严格 WASM 内存回收
 */
import * as THREE from '../vendor/three.module.js';
import { tri } from '../core/geom.js';

const DEG2RAD = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const colHex = (hex) => new THREE.Color(hex || '#dfe7f2');
function shadeCol(hex, factor = 1) {
  const c = colHex(hex);
  c.multiplyScalar(factor);
  return c;
}

class OcPool {
  constructor() { this.list = []; }
  t(obj) {
    if (obj && typeof obj.delete === 'function') this.list.push(obj);
    return obj;
  }
  disposeAll() {
    for (let i = this.list.length - 1; i >= 0; i--) {
      try { this.list[i].delete(); } catch {}
    }
    this.list.length = 0;
  }
}

/* 提取 OpenCASCADE TopoDS_Shape 的网格与解析 NURBS 曲面法线，写入场景三角面数组 */
function emitOcctShape(oc, T, shape, color, mat, offset = [0, 0, 0], linearDefl = 0.42, angularDefl = 0.38) {
  if (!shape) return 0;
  const localPool = new OcPool();
  const [ox, oy, oz] = offset;
  let totalTris = 0;

  try {
    localPool.t(new oc.BRepMesh_IncrementalMesh(shape, linearDefl, false, angularDefl, false));
    const fExp = localPool.t(new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum.TopAbs_FACE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
    const revEnum = oc.TopAbs_Orientation.TopAbs_REVERSED;
    const pTmp = localPool.t(new oc.gp_Pnt());
    const vTmp = localPool.t(new oc.gp_Vec());

    while (fExp.More()) {
      const face = localPool.t(oc.TopoDS.Face(fExp.Current()));
      const loc = localPool.t(new oc.TopLoc_Location());
      const poly = oc.BRep_Tool.Triangulation(face, loc, 0);
      if (poly) {
        const nbNodes = poly.NbNodes();
        const nbTris = poly.NbTriangles();
        if (nbNodes > 0 && nbTris > 0) {
          const isRev = face.Orientation() === revEnum;
          const hasTrsf = !loc.IsIdentity();
          const trsf = hasTrsf ? loc.Transformation() : null;
          const hasUV = typeof poly.HasUVNodes === 'function' && poly.HasUVNodes();
          const gFace = hasUV ? localPool.t(new oc.BRepGProp_Face(face)) : null;

          const nodes = new Array(nbNodes + 1);
          const norms = hasUV ? new Array(nbNodes + 1) : null;
          for (let i = 1; i <= nbNodes; i++) {
            const p = poly.Node(i);
            const pt = hasTrsf ? localPool.t(p.Transformed(trsf)) : p;
            nodes[i] = [pt.X() + ox, pt.Y() + oy, pt.Z() + oz];
            if (gFace) {
              const uv = poly.UVNode(i);
              gFace.Normal(uv.X(), uv.Y(), pTmp, vTmp);
              let nx = vTmp.X(), ny = vTmp.Y(), nz = vTmp.Z();
              if (hasTrsf) {
                const nv = localPool.t(vTmp.Transformed(trsf));
                nx = nv.X(); ny = nv.Y(); nz = nv.Z();
              }
              const l = Math.hypot(nx, ny, nz);
              if (l > 1e-6) norms[i] = [nx / l, ny / l, nz / l];
              else norms[i] = null;
            }
          }

          for (let ti = 1; ti <= nbTris; ti++) {
            const tObj = poly.Triangle(ti);
            let i1 = tObj.Value(1), i2 = tObj.Value(2), i3 = tObj.Value(3);
            if (isRev) { const tmp = i2; i2 = i3; i3 = tmp; }
            const a = nodes[i1], b = nodes[i2], c = nodes[i3];
            if (!a || !b || !c) continue;
            const vn = (norms && norms[i1] && norms[i2] && norms[i3])
              ? [norms[i1], norms[i2], norms[i3]]
              : null;
            tri(T, a, b, c, color, mat, false, vn);
            totalTris++;
          }
        }
      }
      fExp.Next();
    }
  } finally {
    localPool.disposeAll();
  }
  return totalTris;
}

/* OpenCASCADE 原生 B-Rep 图元与布尔封装（统一 Y-up 原点居中坐标系） */
function makeOcctPrimitives(oc, pool) {
  const volumeOf = (shape) => {
    if (!shape) return 0;
    try {
      const props = pool.t(new oc.GProp_GProps());
      oc.BRepGProp.VolumeProperties(shape, props);
      return Math.abs(props.Mass());
    } catch {
      return 0;
    }
  };

  const translate = (shape, dx, dy, dz) => {
    if (!shape || (!dx && !dy && !dz)) return shape;
    const tr = pool.t(new oc.gp_Trsf());
    tr.SetTranslation(pool.t(new oc.gp_Vec(dx, dy, dz)));
    const op = pool.t(new oc.BRepBuilderAPI_Transform(shape, tr, true));
    return pool.t(op.Shape());
  };

  const rotateAxis = (shape, axVec, deg) => {
    if (!shape || Math.abs(deg) < 1e-4) return shape;
    const tr = pool.t(new oc.gp_Trsf());
    const ax = pool.t(new oc.gp_Ax1(pool.t(new oc.gp_Pnt(0, 0, 0)), pool.t(new oc.gp_Dir(axVec[0], axVec[1], axVec[2]))));
    tr.SetRotation(ax, deg * DEG2RAD);
    const op = pool.t(new oc.BRepBuilderAPI_Transform(shape, tr, true));
    return pool.t(op.Shape());
  };

  const rotateXYZ = (shape, rx, ry, rz) => {
    let s = shape;
    if (rx) s = rotateAxis(s, [1, 0, 0], rx);
    if (ry) s = rotateAxis(s, [0, 1, 0], ry);
    if (rz) s = rotateAxis(s, [0, 0, 1], rz);
    return s;
  };

  const box = (w, h, d) => {
    const sw = Math.max(0.5, w), sh = Math.max(0.5, h), sd = Math.max(0.5, d);
    const mk = pool.t(new oc.BRepPrimAPI_MakeBox(
      pool.t(new oc.gp_Pnt(-sw / 2, -sh / 2, -sd / 2)),
      pool.t(new oc.gp_Pnt(sw / 2, sh / 2, sd / 2))
    ));
    return pool.t(mk.Shape());
  };

  /* 筛选沿指定主轴方向的直边，并用原生 BRepFilletAPI_MakeFillet 做真 NURBS 圆角 */
  const filletEdgesAlongAxis = (shape, radius, axis) => {
    if (!shape || radius < 0.25) return shape;
    try {
      const mk = pool.t(new oc.BRepFilletAPI_MakeFillet(shape, oc.ChFi3d_FilletShape.ChFi3d_Rational));
      const exp = pool.t(new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum.TopAbs_EDGE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
      let added = 0;
      while (exp.More()) {
        const edge = pool.t(oc.TopoDS.Edge(exp.Current()));
        const vExp = pool.t(new oc.TopExp_Explorer(edge, oc.TopAbs_ShapeEnum.TopAbs_VERTEX, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
        const pts = [];
        while (vExp.More()) {
          const p = pool.t(oc.BRep_Tool.Pnt(pool.t(oc.TopoDS.Vertex(vExp.Current()))));
          pts.push([p.X(), p.Y(), p.Z()]);
          vExp.Next();
        }
        if (pts.length >= 2) {
          const dx = Math.abs(pts[1][0] - pts[0][0]);
          const dy = Math.abs(pts[1][1] - pts[0][1]);
          const dz = Math.abs(pts[1][2] - pts[0][2]);
          const matches = (axis === 'z' && dz > dx * 2 && dz > dy * 2)
            || (axis === 'y' && dy > dx * 2 && dy > dz * 2)
            || (axis === 'x' && dx > dy * 2 && dx > dz * 2);
          if (matches) {
            mk.Add(radius, edge);
            added++;
          }
        }
        exp.Next();
      }
      if (!added) return shape;
      mk.Build();
      if (!mk.IsDone()) return shape;
      const out = pool.t(mk.Shape());
      return volumeOf(out) > 0.1 ? out : shape;
    } catch {
      return shape;
    }
  };

  /* 对实体所有未圆角尖边尝试小半径 NURBS 倒圆（失败静默回退原实体，绝不崩模） */
  const filletAllSafe = (shape, radius) => {
    if (!shape || radius < 0.2) return shape;
    try {
      const mk = pool.t(new oc.BRepFilletAPI_MakeFillet(shape, oc.ChFi3d_FilletShape.ChFi3d_Rational));
      const exp = pool.t(new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum.TopAbs_EDGE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
      let added = 0;
      while (exp.More()) {
        mk.Add(radius, pool.t(oc.TopoDS.Edge(exp.Current())));
        added++;
        exp.Next();
      }
      if (!added) return shape;
      mk.Build();
      if (!mk.IsDone()) return shape;
      const out = pool.t(mk.Shape());
      return volumeOf(out) > 0.1 ? out : shape;
    } catch {
      return shape;
    }
  };

  /* 真 NURBS 圆角 + 边缘倒圆棱柱 */
  const roundedBox = (w, h, d, r = null, axis = 'z', bevel = 0) => {
    let spanA = w, spanB = h, thick = d;
    if (axis === 'y') { spanA = w; spanB = d; thick = h; }
    else if (axis === 'x') { spanA = d; spanB = h; thick = w; }
    const b = box(w, h, d);
    const rr = r != null
      ? clamp(r, 0, Math.min(spanA, spanB) * 0.44)
      : Math.min(spanA, spanB) * 0.14;
    let s = rr >= 0.35 ? filletEdgesAlongAxis(b, rr, axis) : b;
    const bv = clamp(bevel || 0, 0, Math.min(thick * 0.3, Math.max(0.5, rr * 0.6), spanA * 0.14, spanB * 0.14));
    if (bv >= 0.3) s = filletAllSafe(s, bv);
    return s;
  };

  const cylinder = (rBot, h, axis = 'y', rTop = null) => {
    const rb = Math.max(0.35, rBot);
    const hh = Math.max(0.4, h);
    if (rTop != null && Math.abs(rTop - rb) > 0.08) {
      const rt = Math.max(0.15, rTop);
      return revolve([[0.05, -hh / 2], [rb, -hh / 2], [rt, hh / 2], [0.05, hh / 2]], axis);
    }
    const origin = axis === 'y'
      ? pool.t(new oc.gp_Pnt(0, -hh / 2, 0))
      : (axis === 'x' ? pool.t(new oc.gp_Pnt(-hh / 2, 0, 0)) : pool.t(new oc.gp_Pnt(0, 0, -hh / 2)));
    const dir = axis === 'y'
      ? pool.t(new oc.gp_Dir(0, 1, 0))
      : (axis === 'x' ? pool.t(new oc.gp_Dir(1, 0, 0)) : pool.t(new oc.gp_Dir(0, 0, 1)));
    const ax = pool.t(new oc.gp_Ax2(origin, dir));
    return pool.t(pool.t(new oc.BRepPrimAPI_MakeCylinder(ax, rb, hh)).Shape());
  };

  const revolve = (profile, axis = 'y') => {
    if (!Array.isArray(profile) || profile.length < 3) return cylinder(10, 20, axis);
    let minY = Infinity, maxY = -Infinity;
    const raw = [];
    for (const p of profile) {
      const r = clamp(Number(p[0]) || 0.2, 0.08, 220);
      const y = clamp(Number(p[1]) || 0, -220, 220);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      raw.push([r, y]);
    }
    const midY = (minY + maxY) * 0.5;
    const pts = raw.map(([r, y]) => [r, y - midY]);
    try {
      const wireB = pool.t(new oc.BRepBuilderAPI_MakeWire());
      let added = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3) continue;
        const e = pool.t(new oc.BRepBuilderAPI_MakeEdge(
          pool.t(new oc.gp_Pnt(a[0], a[1], 0)),
          pool.t(new oc.gp_Pnt(b[0], b[1], 0))
        ));
        if (e.IsDone()) {
          wireB.Add(pool.t(e.Edge()));
          added++;
        }
      }
      if (added < 3 || !wireB.IsDone()) return cylinder(10, Math.max(4, maxY - minY), axis);
      const faceMk = pool.t(new oc.BRepBuilderAPI_MakeFace(pool.t(wireB.Wire()), true));
      if (!faceMk.IsDone()) return cylinder(10, Math.max(4, maxY - minY), axis);
      const axY = pool.t(new oc.gp_Ax1(pool.t(new oc.gp_Pnt(0, 0, 0)), pool.t(new oc.gp_Dir(0, 1, 0))));
      const revMk = pool.t(new oc.BRepPrimAPI_MakeRevol(pool.t(faceMk.Face()), axY, Math.PI * 2, false));
      if (!revMk.IsDone()) return cylinder(10, Math.max(4, maxY - minY), axis);
      let s = pool.t(revMk.Shape());
      if (volumeOf(s) < 0.5) return cylinder(10, Math.max(4, maxY - minY), axis);
      if (axis === 'z') s = rotateAxis(s, [1, 0, 0], 90);
      else if (axis === 'x') s = rotateAxis(s, [0, 0, 1], -90);
      return s;
    } catch {
      return cylinder(10, Math.max(4, maxY - minY), axis);
    }
  };

  const sphere = (rx, ry, rz) => {
    const a = Math.max(0.4, rx), b = Math.max(0.4, ry), c = Math.max(0.4, rz);
    if (Math.abs(a - b) < 0.15 && Math.abs(b - c) < 0.15) {
      return pool.t(pool.t(new oc.BRepPrimAPI_MakeSphere(a)).Shape());
    }
    // 旋转椭圆轮廓生成平滑旋转椭球（OCCT B-Rep 原生旋转体）
    const rMean = (a + c) * 0.5;
    const prof = [];
    const segs = 12;
    for (let i = 0; i <= segs; i++) {
      const ang = -Math.PI / 2 + (Math.PI * i) / segs;
      prof.push([Math.max(0.08, Math.cos(ang) * rMean), Math.sin(ang) * b]);
    }
    return revolve(prof, 'y');
  };

  /* 安全布尔运算：校验 IsDone 且防止挖空（剩余体积 <5% 自动回滚） */
  const safeCut = (base, tool) => {
    if (!base || !tool) return base;
    const prevVol = volumeOf(base);
    try {
      const op = pool.t(new oc.BRepAlgoAPI_Cut(base, tool));
      op.Build();
      if (!op.IsDone()) return base;
      const out = pool.t(op.Shape());
      const v = volumeOf(out);
      if (v <= 0.1 || (prevVol > 1 && v < prevVol * 0.05)) return base;
      return out;
    } catch {
      return base;
    }
  };

  const safeFuse = (base, add) => {
    if (!base) return add;
    if (!add) return base;
    try {
      const op = pool.t(new oc.BRepAlgoAPI_Fuse(base, add));
      op.Build();
      if (!op.IsDone()) return base;
      const out = pool.t(op.Shape());
      return volumeOf(out) > 0.1 ? out : base;
    } catch {
      return base;
    }
  };

  const safeCommon = (base, clip) => {
    if (!base || !clip) return base;
    const prevVol = volumeOf(base);
    try {
      const op = pool.t(new oc.BRepAlgoAPI_Common(base, clip));
      op.Build();
      if (!op.IsDone()) return base;
      const out = pool.t(op.Shape());
      const v = volumeOf(out);
      if (v <= 0.1 || (prevVol > 1 && v < prevVol * 0.03)) return base;
      return out;
    } catch {
      return base;
    }
  };

  /* 真中空抽壳盒（NURBS 圆角外盒减去内腔） */
  const hollowBox = (w, h, d, wall = 2.2, r = null, axis = 'z', openSide = 'front', bevel = 0.8) => {
    const outer = roundedBox(w, h, d, r, axis, bevel);
    const t = clamp(wall || 2.2, 0.8, Math.min(w, h, d) * 0.36);
    const iw = Math.max(0.8, w - t * 2);
    const ih = Math.max(0.8, h - t * 2);
    const id = Math.max(0.8, d - t * 2);
    const ir = r != null ? Math.max(0.3, r - t * 0.85) : Math.min(iw, ih) * 0.1;

    let cw = iw, ch = ih, cd = id;
    let dx = 0, dy = 0, dz = 0;
    if (openSide === 'front') { cd = d - t + 1.5; dz = t * 0.5 + 0.75; }
    else if (openSide === 'back') { cd = d - t + 1.5; dz = -(t * 0.5 + 0.75); }
    else if (openSide === 'top') { ch = h - t + 1.5; dy = t * 0.5 + 0.75; }
    else if (openSide === 'bottom') { ch = h - t + 1.5; dy = -(t * 0.5 + 0.75); }
    else if (openSide === 'right') { cw = w - t + 1.5; dx = t * 0.5 + 0.75; }
    else if (openSide === 'left') { cw = w - t + 1.5; dx = -(t * 0.5 + 0.75); }
    else if (openSide === 'both') {
      if (axis === 'z') cd = d + 2;
      else if (axis === 'y') ch = h + 2;
      else cw = w + 2;
    }

    let inner = roundedBox(cw, ch, cd, ir, axis, 0);
    if (dx || dy || dz) inner = translate(inner, dx, dy, dz);
    return safeCut(outer, inner);
  };

  const tube = (rOut, rIn, h, axis = 'y', openEnd = 'both', bevel = 0.8) => {
    const ro = Math.max(0.8, rOut);
    const ri = clamp(rIn != null ? rIn : ro * 0.84, 0.3, ro - 0.45);
    const w = Math.max(0.8, ro - ri);
    let outer = cylinder(ro, h, axis);
    if (bevel > 0.25 && h > bevel * 3) outer = filletAllSafe(outer, Math.min(bevel, w * 0.45, h * 0.15));
    let innerH = h + 2;
    let shift = 0;
    if (openEnd === 'top') { innerH = h - w + 1.5; shift = w * 0.5 + 0.75; }
    else if (openEnd === 'bottom') { innerH = h - w + 1.5; shift = -(w * 0.5 + 0.75); }
    let inner = cylinder(ri, Math.max(0.5, innerH), axis);
    if (shift) {
      inner = axis === 'y' ? translate(inner, 0, shift, 0) : (axis === 'x' ? translate(inner, shift, 0, 0) : translate(inner, 0, 0, shift));
    }
    return safeCut(outer, inner);
  };

  /* 单次 TopoDS_Compound 批量打孔刀具（高速一次布尔求差） */
  const gridCutCompound = (w, h, d, cols = 4, rows = 3, holeR = null, axis = 'z') => {
    const c = clamp(Math.round(cols || 4), 1, 6);
    const r = clamp(Math.round(rows || 3), 1, 4);
    const realR = c * r > 24 ? Math.max(1, Math.floor(24 / c)) : r;
    const spanA = axis === 'x' ? d : w;
    const spanB = axis === 'y' ? d : h;
    const thick = axis === 'z' ? d : (axis === 'y' ? h : w);
    const stepA = spanA / Math.max(1, c);
    const stepB = spanB / Math.max(1, realR);
    const rad = clamp(holeR || Math.min(stepA, stepB) * 0.32, 0.45, Math.min(stepA, stepB) * 0.44);

    const builder = pool.t(new oc.TopoDS_Builder());
    const comp = pool.t(new oc.TopoDS_Compound());
    builder.MakeCompound(comp);
    for (let ix = 0; ix < c; ix++) {
      for (let iy = 0; iy < realR; iy++) {
        const a = (ix - (c - 1) / 2) * stepA;
        const b = (iy - (realR - 1) / 2) * stepB;
        let cy = cylinder(rad, thick + 2, axis);
        cy = axis === 'z' ? translate(cy, a, b, 0) : (axis === 'y' ? translate(cy, a, 0, b) : translate(cy, 0, b, a));
        builder.Add(comp, cy);
      }
    }
    return comp;
  };

  return {
    box, roundedBox, hollowBox, cylinder, tube, sphere, revolve, gridCutCompound,
    translate, rotateXYZ, safeCut, safeFuse, safeCommon, volumeOf,
  };
}

/* 执行声明式 cadOps -> OpenCASCADE 原生 B-Rep */
function compileOcctCadOps(oc, pool, ops, part, dims) {
  const P = makeOcctPrimitives(oc, pool);
  const [sw, sh, sd] = part.size;
  const maxW = Math.max(sw * 1.4, (dims?.w || sw) * 1.15);
  const maxH = Math.max(sh * 1.4, (dims?.h || sh) * 1.15);
  const maxD = Math.max(sd * 1.4, (dims?.d || sd) * 1.15);
  let current = null;
  let opCount = 0;
  let cutCount = 0;
  const heavyBudget = ops.length >= 6 || ops.filter((o) => o && o.op === 'cut').length >= 2;

  for (const op of ops.slice(0, 12)) {
    const mode = op.op || 'add';
    if (mode === 'cut' && cutCount >= 4) continue;
    const shape = op.shape || 'rounded_box';
    const sz = Array.isArray(op.size) ? op.size : [sw, sh, sd];
    const [ow, oh, od] = [
      clamp(Number(sz[0]) || sw, 0.5, maxW),
      clamp(Number(sz[1]) || sh, 0.5, maxH),
      clamp(Number(sz[2]) || sd, 0.5, maxD),
    ];
    const axis = ['x', 'y', 'z'].includes(op.axis) ? op.axis : (shape === 'cylinder' || shape === 'tube' || shape === 'revolve' ? 'y' : 'z');
    const safeBevel = (heavyBudget && opCount >= 2) ? 0 : (op.bevel ?? Math.min(ow, oh, od) * 0.08);

    let solid = null;
    if (shape === 'box') {
      solid = P.box(ow, oh, od);
    } else if (shape === 'rounded_box') {
      solid = P.roundedBox(ow, oh, od, op.r, axis, safeBevel);
    } else if (shape === 'hollow_box') {
      solid = P.hollowBox(ow, oh, od, op.wall ?? Math.max(1.6, Math.min(ow, oh, od) * 0.1), op.r, axis, op.openSide || 'front', (heavyBudget && opCount >= 2) ? 0 : (op.bevel ?? 0.9));
    } else if (shape === 'cylinder') {
      const rad = axis === 'x' ? Math.min(oh, od) * 0.5 : (axis === 'z' ? Math.min(ow, oh) * 0.5 : Math.min(ow, od) * 0.5);
      const len = axis === 'x' ? ow : (axis === 'z' ? od : oh);
      solid = P.cylinder(rad, len, axis, op.rTop != null ? clamp(Number(op.rTop), 0.2, rad * 1.4) : null);
    } else if (shape === 'tube') {
      const rOut = axis === 'x' ? Math.min(oh, od) * 0.5 : (axis === 'z' ? Math.min(ow, oh) * 0.5 : Math.min(ow, od) * 0.5);
      const len = axis === 'x' ? ow : (axis === 'z' ? od : oh);
      const wall = clamp(Number(op.wall) || rOut * 0.14, 0.8, rOut * 0.65);
      solid = P.tube(rOut, Math.max(0.4, rOut - wall), len, axis, op.openSide || 'both', (heavyBudget && opCount >= 2) ? 0 : (op.bevel ?? 1.0));
    } else if (shape === 'cone') {
      const rad = Math.min(ow, od) * 0.5;
      solid = P.cylinder(rad, oh, axis, clamp(Number(op.rTop) ?? rad * 0.35, 0.15, rad));
    } else if (shape === 'sphere') {
      solid = P.sphere(ow * 0.5, oh * 0.5, od * 0.5);
    } else if (shape === 'revolve' && Array.isArray(op.profile) && op.profile.length >= 3) {
      solid = P.revolve(op.profile, axis);
    } else if (shape === 'cut_grid') {
      const cols = Math.min(4, Math.max(1, Math.round(Number(op.cols) || 4)));
      const rows = Math.min(3, Math.max(1, Math.round(Number(op.rows) || 3)));
      solid = P.gridCutCompound(ow, oh, od, cols, rows, op.holeR, axis);
    } else {
      solid = P.roundedBox(ow, oh, od, op.r, axis, heavyBudget ? 0 : 0.6);
    }

    if (Array.isArray(op.rot) && (op.rot[0] || op.rot[1] || op.rot[2])) {
      solid = P.rotateXYZ(solid, Number(op.rot[0]) || 0, Number(op.rot[1]) || 0, Number(op.rot[2]) || 0);
    }
    if (Array.isArray(op.pos) && (op.pos[0] || op.pos[1] || op.pos[2])) {
      solid = P.translate(
        solid,
        clamp(Number(op.pos[0]) || 0, -maxW, maxW),
        clamp(Number(op.pos[1]) || 0, -maxH, maxH),
        clamp(Number(op.pos[2]) || 0, -maxD, maxD)
      );
    }

    if (!current) {
      if (mode === 'cut') continue;
      current = solid;
      opCount++;
    } else if (mode === 'cut') {
      current = P.safeCut(current, solid);
      opCount++;
      cutCount++;
    } else if (mode === 'intersect') {
      current = P.safeCommon(current, solid);
      opCount++;
      cutCount++;
    } else {
      current = P.safeFuse(current, solid);
      opCount++;
    }
  }
  return { solid: current, opCount };
}

/* 全量 Blueprint v1 零件的 OpenCASCADE B-Rep 自动建模器 */
function compileOcctAutoKind(oc, pool, part) {
  const P = makeOcctPrimitives(oc, pool);
  const [w, h, d] = part.size;
  const o = part.opts || {};
  const primaryCol = colHex(part.color);
  const darkCol = shadeCol(part.color, 0.34);
  const accentMetal = colHex('#aeb8c6');
  const copperCol = colHex('#c97a42');
  const meshes = [];
  const add = (solid, col = primaryCol, mat = part.mat) => {
    if (solid && P.volumeOf(solid) > 0.05) meshes.push({ solid, col, mat });
  };

  switch (part.kind) {
    case 'shell_slab':
    case 'shell_box': {
      const axis = o.axis || (d <= Math.min(w, h) * 0.65 ? 'z' : 'y');
      const r = o.r ?? Math.min(w, h) * 0.14;
      const bevel = o.bevel ?? clamp(Math.min(w, h, d) * 0.15, 0.4, 2.0);
      const wall = clamp(o.wall ?? Math.min(w, h, d) * 0.14, 1.2, 4.5);
      let body = (o.hollow)
        ? P.hollowBox(w, h, d, wall, r, axis, 'both', bevel)
        : ((d > 4.5 || o.openSide)
          ? P.hollowBox(w, h, d, wall, r, axis, o.openSide || (part.pos[2] < 0 ? 'front' : 'back'), bevel)
          : P.roundedBox(w, h, d, r, axis, bevel));
      if (Math.min(w, h) >= 28 && d >= 3.2) {
        const portW = clamp(w * 0.16, 6, 12);
        const portD = clamp(d * 0.42, 2.2, 4.5);
        const port = P.translate(P.roundedBox(portW, 8, portD, portD * 0.38, 'y', 0), 0, -h * 0.5 + 1.2, 0);
        body = P.safeCut(body, port);
      }
      add(body);
      break;
    }

    case 'shell_cylinder': {
      const axis = o.axis || 'y';
      const rOut = (axis === 'y' ? Math.min(w, d) : Math.min(w, h)) * 0.5;
      const len = axis === 'y' ? h : (axis === 'x' ? w : d);
      const wall = clamp(o.wall ?? rOut * 0.12, 1.4, 5.5);
      const openEnd = o.openSide || (o.hollow ? 'both' : 'top');
      let body = P.tube(rOut, Math.max(1, rOut - wall), len, axis, openEnd, clamp(rOut * 0.08, 0.6, 2.4));
      if (rOut >= 16 && len >= 24 && openEnd !== 'both') {
        const vents = P.translate(P.gridCutCompound(rOut * 1.1, len * 0.32, rOut * 1.2, 4, 2, rOut * 0.08, 'z'), 0, len * 0.12, rOut * 0.55);
        body = P.safeCut(body, vents);
      }
      add(body);
      break;
    }

    case 'shell_watch': {
      const r = Math.min(w, h) * 0.24;
      let body = P.hollowBox(w, h, d, clamp(Math.min(w, h) * 0.11, 2.0, 4.2), r, 'z', 'both', clamp(d * 0.2, 0.8, 2.0));
      const crown = P.translate(P.cylinder(d * 0.34, 4.2, 'x'), w * 0.5 + 1.6, h * 0.16, 0);
      const sideBtn = P.translate(P.roundedBox(2.4, h * 0.22, d * 0.38, 0.8, 'x', 0.2), w * 0.5 + 0.6, -h * 0.14, 0);
      body = P.safeFuse(body, crown);
      body = P.safeFuse(body, sideBtn);
      add(body);
      break;
    }

    case 'shell_t_barrel': {
      const rHead = Math.min(h, d) * 0.38;
      const headLen = w * 0.86;
      const barrel = P.cylinder(rHead, headLen, 'x');
      const grip = P.translate(P.rotateXYZ(P.cylinder(rHead * 0.44, h * 0.64, 'y'), 0, 0, -7), -w * 0.04, -h * 0.31, 0);
      let body = P.safeFuse(barrel, grip);
      body = P.safeCut(body, P.cylinder(rHead * 0.78, headLen + 3, 'x'));
      add(body);
      break;
    }

    case 'shell_camera': {
      let body = P.hollowBox(w, h * 0.78, d, clamp(d * 0.12, 2.2, 4.0), Math.min(w, h) * 0.1, 'z', 'back', 1.2);
      const grip = P.translate(P.cylinder(d * 0.48, h * 0.76, 'y'), -w * 0.36, -h * 0.02, d * 0.26);
      const evf = P.translate(P.roundedBox(w * 0.34, h * 0.24, d * 0.84, 3.0, 'z', 0.8), 0, h * 0.44, -d * 0.04);
      body = P.safeFuse(P.safeFuse(body, grip), evf);
      const mountCut = P.translate(P.cylinder(Math.min(w, h) * 0.26, d * 0.9, 'z'), w * 0.04, -h * 0.04, d * 0.35);
      body = P.safeCut(body, mountCut);
      add(body);
      break;
    }

    case 'shell_gamepad': {
      let body = P.roundedBox(w * 0.62, h * 0.48, d * 0.76, h * 0.18, 'z', 2.2);
      for (const sx of [-1, 1]) {
        const grip = P.translate(P.rotateXYZ(P.cylinder(w * 0.13, h * 0.64, 'y', w * 0.17), 0, 0, sx * 18), sx * w * 0.34, -h * 0.14, -d * 0.04);
        body = P.safeFuse(body, grip);
      }
      const wellL = P.translate(P.cylinder(w * 0.065, d * 0.5, 'z'), -w * 0.14, -h * 0.04, d * 0.28);
      const wellR = P.translate(P.cylinder(w * 0.065, d * 0.5, 'z'), w * 0.14, -h * 0.04, d * 0.28);
      body = P.safeCut(P.safeCut(body, wellL), wellR);
      add(body);
      break;
    }

    case 'pcb': {
      const axis = d <= Math.min(w, h) * 0.45 ? 'z' : 'y';
      let board = P.roundedBox(w, h, d, Math.min(w, h) * 0.06, axis, 0);
      const holeR = clamp(Math.min(w, h) * 0.032, 0.7, 2.0);
      const ins = holeR * 2.4;
      const bld = pool.t(new oc.TopoDS_Builder());
      const holes = pool.t(new oc.TopoDS_Compound());
      bld.MakeCompound(holes);
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const hole = axis === 'z'
            ? P.translate(P.cylinder(holeR, d + 2, 'z'), sx * (w * 0.5 - ins), sy * (h * 0.5 - ins), 0)
            : P.translate(P.cylinder(holeR, h + 2, 'y'), sx * (w * 0.5 - ins), 0, sy * (d * 0.5 - ins));
          bld.Add(holes, hole);
        }
      }
      board = P.safeCut(board, holes);
      add(board, colHex(part.color || '#1f6c4c'), 2);
      const shW = w * 0.36, shH = h * 0.32, shD = Math.max(1.2, (axis === 'z' ? d : h) * 0.9);
      const shield = axis === 'z'
        ? P.translate(P.roundedBox(shW, shH, shD, 1.0, 'z', 0.2), 0, h * 0.08, d * 0.5 + shD * 0.45)
        : P.translate(P.roundedBox(shW, shD, d * 0.34, 1.0, 'y', 0.2), 0, h * 0.5 + shD * 0.45, 0);
      add(shield, accentMetal, 1);
      break;
    }

    case 'camera_island': {
      const lenses = clamp(Number(o.lenses) || 3, 1, 4);
      let island = P.roundedBox(w, h, d, Math.min(w, h) * 0.22, 'z', 0.5);
      const sign = o.faceBack ? -1 : 1;
      const lr = Math.min(w, h) * (lenses === 1 ? 0.32 : 0.2);
      const posList = lenses === 1 ? [[0, 0]]
        : lenses === 2 ? [[0, h * 0.2], [0, -h * 0.2]]
        : lenses === 3 ? [[-w * 0.2, h * 0.2], [-w * 0.2, -h * 0.2], [w * 0.2, 0]]
        : [[-w * 0.2, h * 0.2], [w * 0.2, h * 0.2], [-w * 0.2, -h * 0.2], [w * 0.2, -h * 0.2]];
      for (const [lx, ly] of posList) {
        island = P.safeCut(island, P.translate(P.cylinder(lr * 0.68, d * 0.6, 'z'), lx, ly, sign * d * 0.32));
        add(P.translate(P.tube(lr, lr * 0.7, d * 0.72, 'z', 'both', 0.2), lx, ly, sign * d * 0.36), accentMetal, 1);
        add(P.translate(P.cylinder(lr * 0.64, 0.8, 'z'), lx, ly, sign * d * 0.52), colHex('#162030'), 3);
      }
      add(island);
      break;
    }

    case 'optical_lens': {
      const axis = o.axis || (h < Math.min(w, d) * 0.72 ? 'y' : (w < Math.min(h, d) * 0.72 ? 'x' : 'z'));
      const r = (axis === 'y' ? Math.min(w, d) : (axis === 'x' ? Math.min(h, d) : Math.min(w, h))) * 0.48;
      const len = axis === 'y' ? h : (axis === 'x' ? w : d);
      const isSensor = o.style === 'sensor' || axis === 'y';
      if (isSensor) {
        // 激光雷达/光学传感器塔（竖直圆柱塔身 + 360° 深色红外透光环 + 顶部倒角盖板）
        add(P.cylinder(r, len * 0.36, axis), shadeCol(part.color || '#334155', 0.92), 1);
        const midBand = P.cylinder(r * 0.94, len * 0.36, axis);
        add(midBand, colHex('#162030'), 3);
        const cap = P.translate(
          P.cylinder(r * 1.02, len * 0.34, axis),
          axis === 'x' ? len * 0.33 : 0,
          axis === 'y' ? len * 0.33 : 0,
          axis === 'z' ? len * 0.33 : 0
        );
        add(cap, colHex(part.color || '#475569'), 1);
        const base = P.translate(
          P.cylinder(r * 1.02, len * 0.32, axis),
          axis === 'x' ? -len * 0.34 : 0,
          axis === 'y' ? -len * 0.34 : 0,
          axis === 'z' ? -len * 0.34 : 0
        );
        add(base, colHex(part.color || '#334155'), 1);
      } else {
        add(P.tube(r, r * 0.76, len, axis, 'front', 0.8));
        add(P.translate(
          P.tube(r * 1.02, r * 0.9, Math.max(1.8, len * 0.08), axis, 'both', 0.2),
          axis === 'x' ? len * 0.26 : 0,
          axis === 'y' ? len * 0.26 : 0,
          axis === 'z' ? len * 0.26 : 0
        ), colHex('#c63f3c'), 5);
        add(P.translate(
          P.cylinder(r * 0.74, Math.max(1.4, len * 0.1), axis),
          axis === 'x' ? len * 0.34 : 0,
          axis === 'y' ? len * 0.34 : 0,
          axis === 'z' ? len * 0.34 : 0
        ), colHex('#20334d'), 3);
      }
      break;
    }

    case 'speaker': {
      const axis = o.axis || (h <= Math.min(w, d) * 0.65 ? 'y' : 'z');
      const r = (axis === 'y' ? Math.min(w, d) : Math.min(w, h)) * 0.48;
      const thick = axis === 'y' ? h : d;
      add(P.tube(r, r * 0.78, thick * 0.55, axis, 'top', 0.5), darkCol, 0);
      add(P.translate(P.cylinder(r * 0.48, thick * 0.42, axis), 0, axis === 'y' ? -thick * 0.28 : 0, axis === 'z' ? -thick * 0.28 : 0), accentMetal, 1);
      add(P.translate(P.sphere(r * 0.34, axis === 'y' ? thick * 0.24 : r * 0.34, axis === 'z' ? thick * 0.24 : r * 0.34), 0, axis === 'y' ? thick * 0.14 : 0, axis === 'z' ? thick * 0.14 : 0), copperCol, 6);
      break;
    }

    case 'motor_fan': {
      const axis = o.axis || (h <= Math.min(w, d) * 0.65 ? 'y' : (w <= Math.min(h, d) * 0.65 ? 'x' : 'z'));
      const r = (axis === 'y' ? Math.min(w, d) : (axis === 'x' ? Math.min(h, d) : Math.min(w, h))) * 0.48;
      const thick = axis === 'y' ? h : (axis === 'x' ? w : d);
      add(P.tube(r, r * 0.86, thick * 0.9, axis, 'both', 0.5), darkCol, 0);
      add(P.cylinder(r * 0.32, thick * 0.78, axis), accentMetal, 1);
      const blades = 7;
      for (let i = 0; i < blades; i++) {
        const ang = (i * 360) / blades;
        let blade = P.box(r * 0.6, thick * 0.52, Math.max(1.2, r * 0.08));
        blade = P.rotateXYZ(blade, 24, 0, 0);
        blade = P.translate(blade, r * 0.48, 0, 0);
        blade = axis === 'y' ? P.rotateXYZ(blade, 0, ang, 0) : (axis === 'x' ? P.rotateXYZ(blade, ang, 0, 0) : P.rotateXYZ(blade, 0, 0, ang));
        add(blade, accentMetal, 1);
      }
      break;
    }

    case 'cooling_frame': {
      const axis = d <= Math.min(w, h) * 0.45 ? 'z' : 'y';
      add(P.hollowBox(w, h, d, clamp(Math.min(w, h) * 0.12, 2.2, 6.0), Math.min(w, h) * 0.1, axis, 'both', 0.3), accentMetal, 1);
      if (o.style === 'heatpipe' || Math.max(w, h) >= 35) {
        add(P.cylinder(Math.max(1.4, Math.min(w, h, d) * 0.25), Math.max(w, h) * 0.66, w >= h ? 'x' : 'y'), copperCol, 6);
      }
      break;
    }

    case 'coil_wireless': {
      const axis = d <= Math.min(w, h) * 0.45 ? 'z' : 'y';
      const r = (axis === 'z' ? Math.min(w, h) : Math.min(w, d)) * 0.48;
      const thick = axis === 'z' ? d : h;
      add(P.tube(r, r * 0.56, thick, axis, 'both', 0.2), copperCol, 6);
      break;
    }

    case 'battery_cyl': {
      const count = clamp(Number(o.count) || Math.max(1, Math.round(w / Math.max(10, d * 1.05))), 1, 5);
      const axis = h >= w ? 'y' : 'x';
      const len = axis === 'y' ? h : w;
      const cellR = clamp((axis === 'y' ? Math.min(w / count, d) : Math.min(h / count, d)) * 0.46, 3, 18);
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * (cellR * 2.08);
        add(P.translate(P.cylinder(cellR, len * 0.94, axis), axis === 'y' ? off : 0, axis === 'y' ? 0 : off, 0), colHex(part.color || '#3375a6'), 0);
        add(P.translate(P.cylinder(cellR * 0.45, len * 0.06, axis), axis === 'y' ? off : len * 0.48, axis === 'y' ? len * 0.48 : off, 0), accentMetal, 1);
      }
      break;
    }

    case 'battery_pouch': {
      const axis = d <= Math.min(w, h) * 0.45 ? 'z' : 'y';
      add(P.roundedBox(w, h, d, Math.min(w, h) * 0.08, axis, clamp(Math.min(w, h, d) * 0.14, 0.3, 1.2)), colHex(part.color || '#aeb8c4'), 1);
      add(P.translate(P.box(w * 0.72, Math.max(2.2, h * 0.06), Math.max(1.2, d * 0.65)), 0, h * 0.5 + 1.0, 0), colHex('#d09b2c'), 6);
      break;
    }

    case 'screen': {
      const axis = d <= Math.min(w, h) * 0.45 ? 'z' : 'y';
      add(P.roundedBox(w, h, d, Math.min(w, h) * 0.12, axis, clamp(d * 0.22, 0.2, 0.9)), colHex(part.color || '#181e28'), 3);
      break;
    }

    case 'heater_coil': {
      const axis = w >= h ? 'x' : 'y';
      const len = axis === 'x' ? w : h;
      const r = (axis === 'x' ? Math.min(h, d) : Math.min(w, d)) * 0.44;
      for (let i = 0; i < 5; i++) {
        const off = (i - 2) * (len / 5);
        add(P.translate(P.tube(r, r * 0.78, Math.max(1.2, len * 0.08), axis, 'both', 0), axis === 'x' ? off : 0, axis === 'x' ? 0 : off, 0), copperCol, 6);
      }
      break;
    }

    default: {
      const axis = d <= Math.min(w, h) * 0.5 ? 'z' : 'y';
      add(P.roundedBox(w, h, d, Math.min(w, h) * 0.12, axis, clamp(Math.min(w, h, d) * 0.1, 0.2, 1.2)));
      break;
    }
  }
  return meshes;
}

export function createOpenCascadeKernel() {
  let oc = null;
  let ready = false;

  return {
    id: 'opencascade',
    name: 'OpenCASCADE.js WASM 实时 B-Rep CAD',
    get ready() { return ready; },
    capabilities: {
      booleans: true,
      revolve: true,
      filletBrep: true,
      analyticNormals: true,
      watertight: true,
      stepExport: true,
      offline: true,
    },

    async init(opts = {}) {
      if (ready && oc) return true;
      const { signal, onProgress } = opts || {};
      let modUrl = '';
      try {
        modUrl = (globalThis.localStorage?.getItem('teardown.occtModuleUrl') || '').trim();
      } catch {}
      const jsUrl = modUrl || new URL('../vendor/opencascade/replicad_single.js', import.meta.url).href;
      const wasmUrl = jsUrl.replace(/\.js(?:\?.*)?$/, '.wasm');
      try {
        const mod = await import(jsUrl);
        if (signal?.aborted) return false;
        const initOc = mod.default || mod.initOpenCascade;
        if (typeof initOc !== 'function') return false;

        let wasmBinary = null;
        if (typeof fetch === 'function' && !wasmUrl.startsWith('file:')) {
          const innerCtrl = new AbortController();
          const onExtAbort = () => innerCtrl.abort();
          if (signal) {
            if (signal.aborted) return false;
            signal.addEventListener('abort', onExtAbort, { once: true });
          }
          let stallTimer = setTimeout(() => innerCtrl.abort(), 18000);
          const bumpStall = () => {
            clearTimeout(stallTimer);
            stallTimer = setTimeout(() => innerCtrl.abort(), 15000);
          };
          try {
            const resp = await fetch(wasmUrl, { signal: innerCtrl.signal });
            if (!resp.ok) throw new Error(`加载 OpenCASCADE WASM 失败 (HTTP ${resp.status})`);
            const total = Number(resp.headers.get('content-length')) || 22942327;
            if (resp.body && typeof resp.body.getReader === 'function' && typeof onProgress === 'function') {
              const reader = resp.body.getReader();
              const chunks = [];
              let loaded = 0;
              while (true) {
                if (signal?.aborted || innerCtrl.signal.aborted) {
                  try { await reader.cancel(); } catch {}
                  return false;
                }
                bumpStall();
                const { done, value } = await reader.read();
                if (done) break;
                if (value) {
                  chunks.push(value);
                  loaded += value.byteLength;
                  onProgress({ loaded, total, pct: Math.min(99, Math.round((loaded / total) * 100)), phase: 'download' });
                }
              }
              const merged = new Uint8Array(loaded);
              let off = 0;
              for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
              wasmBinary = merged;
            } else {
              wasmBinary = new Uint8Array(await resp.arrayBuffer());
            }
          } finally {
            clearTimeout(stallTimer);
            if (signal) signal.removeEventListener('abort', onExtAbort);
          }
          if (typeof onProgress === 'function') {
            onProgress({ loaded: wasmBinary.byteLength, total: wasmBinary.byteLength, pct: 100, phase: 'init' });
          }
        } else if (wasmUrl.startsWith('file:')) {
          const { readFileSync } = await import('node:fs');
          const { fileURLToPath } = await import('node:url');
          wasmBinary = readFileSync(fileURLToPath(wasmUrl));
        }

        if (signal?.aborted) return false;
        oc = await initOc({
          ...(wasmBinary ? {
            wasmBinary,
            instantiateWasm(imports, receiveInstance) {
              WebAssembly.instantiate(wasmBinary, imports).then((res) => receiveInstance(res.instance, res.module));
              return {};
            },
          } : {}),
          locateFile: () => wasmUrl,
        });
        ready = !!oc;
        return ready;
      } catch (err) {
        if (signal?.aborted || err?.name === 'AbortError') return false;
        console.warn('[OpenCASCADE.js] 初始化失败，将自动回退 Manifold:', err?.message || err);
        ready = false;
        return false;
      }
    },

    compilePart(T, part, dims) {
      if (!ready || !oc) return { ok: false, kernel: 'opencascade', triCount: 0, opCount: 0, ms: 0, fallback: true };
      const t0 = performance.now();
      const pool = new OcPool();
      let triCount = 0;
      let opCount = 0;
      try {
        if (Array.isArray(part.cadOps) && part.cadOps.length > 0) {
          const { solid, opCount: used } = compileOcctCadOps(oc, pool, part.cadOps, part, dims);
          opCount = used;
          if (solid) {
            triCount = emitOcctShape(oc, T, solid, colHex(part.color), part.mat, part.pos);
          }
        }
        if (triCount === 0) {
          const list = compileOcctAutoKind(oc, pool, part, dims);
          opCount = Math.max(opCount, list.length);
          for (const item of list) {
            triCount += emitOcctShape(oc, T, item.solid, item.col, item.mat, part.pos);
          }
        }
        return {
          ok: triCount > 0,
          kernel: 'opencascade',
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
