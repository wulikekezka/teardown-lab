/* 通用 3D 硬件标准件库（16 类高频消费电子/机电组件 + 通用精装模块兜底） */
import { addBox, addLathe, addTube, addSphere } from '../core/geom.js';
import { addRoundedPrism, colHex, shadeColor } from './shells.js';

const C_PCB = colHex('#267352');
const C_PCB_DARK = colHex('#1d2b36');
const C_IC = colHex('#1f242c');
const C_METAL = colHex('#b6c0cc');
const C_METAL_BRIGHT = colHex('#d4dce6');
const C_GOLD = colHex('#d4a948');
const C_COPPER = colHex('#c8763e');
const C_SILVER = colHex('#adb7c2');
const C_KAPTON = colHex('#c98e2b');
const C_GLASS = colHex('#18202b');
const C_LENS = colHex('#1f3856');
const C_CMOS = colHex('#28749c');
const C_RED = colHex('#c64642');
const C_BLK = colHex('#22262e');

/* 1. 主板 / 电路板（PCB 基板 + 阻焊绿油/黑油 + 定位金孔 + 芯片贴片 + USB-C/A 端口） */
export function buildPCB(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const opts = part.opts || {};
  const axis = opts.axis || (d <= Math.min(w, h) * 0.4 ? 'z' : 'y');
  const col = part.color ? colHex(part.color) : (opts.dark ? C_PCB_DARK : C_PCB);
  const thick = axis === 'z' ? Math.max(1.2, Math.min(d, 3.2)) : Math.max(1.2, Math.min(h, 3.2));
  const bw = w, bh = axis === 'z' ? h : thick, bd = axis === 'z' ? thick : d;

  addRoundedPrism(T, cx, cy, cz, bw, bh, bd, col, 2, {
    axis, r: Math.min(w, axis === 'z' ? h : d) * 0.08, bevel: 0.25, arcs: 4,
  });

  // 4 角镀金安装孔与中心贴片芯片
  const planeA = w, planeB = axis === 'z' ? h : d;
  const dx = planeA * 0.38, db = planeB * 0.38;
  const off = thick / 2 + 0.35;
  for (const sx of [-1, 1]) {
    for (const sb of [-1, 1]) {
      const p0 = axis === 'z' ? [cx + sx * dx, cy + sb * db, cz - off] : [cx + sx * dx, cy - off, cz + sb * db];
      const p1 = axis === 'z' ? [cx + sx * dx, cy + sb * db, cz + off] : [cx + sx * dx, cy + off, cz + sb * db];
      addLathe(T, p0, p1, [{ t: 0, r: 1.5 }, { t: 1, r: 1.5 }], 10, C_GOLD, 6, { smooth: false });
    }
  }

  // 板载主控芯片、金属屏蔽罩与贴片电容排
  const icW = Math.min(18, planeA * 0.28), icB = Math.min(18, planeB * 0.28);
  if (axis === 'z') {
    addBox(T, cx - planeA * 0.12, cy + planeB * 0.08, cz + thick / 2 + 0.9, icW, icB, 1.6, C_IC, 3);
    addBox(T, cx + planeA * 0.16, cy - planeB * 0.10, cz + thick / 2 + 1.0, icW * 1.15, icB * 0.85, 1.8, C_METAL, 1);
    for (let i = -2; i <= 2; i++) {
      addBox(T, cx + i * (planeA * 0.12), cy + planeB * 0.30, cz + thick / 2 + 0.55, 2.2, 1.3, 0.9, C_GOLD, 6);
      addBox(T, cx + i * (planeA * 0.12), cy - planeB * 0.28, cz + thick / 2 + 0.55, 2.2, 1.3, 0.9, C_COPPER, 6);
    }
    if (opts.ports) {
      const pCount = Math.min(3, Math.max(1, Number(opts.ports) || 1));
      const py = opts.portEdge === 'top' ? cy + h / 2 - 2.5 : cy - h / 2 + 2.5;
      for (let i = 0; i < pCount; i++) {
        const px = cx + (i - (pCount - 1) / 2) * Math.min(18, w * 0.28);
        addRoundedPrism(T, px, py, cz + thick / 2 + 1.8, 9.2, 6.8, 3.4, C_METAL_BRIGHT, 1, { axis: 'y', r: 1.2, bevel: 0.2, arcs: 4 });
      }
    }
  } else {
    addBox(T, cx - planeA * 0.12, cy + thick / 2 + 0.9, cz + planeB * 0.08, icW, 1.6, icB, C_IC, 3);
    addBox(T, cx + planeA * 0.16, cy + thick / 2 + 1.0, cz - planeB * 0.10, icW * 1.15, 1.8, icB * 0.85, C_METAL, 1);
    for (let i = -2; i <= 2; i++) {
      addBox(T, cx + i * (planeA * 0.12), cy + thick / 2 + 0.55, cz + planeB * 0.28, 2.2, 0.9, 1.3, C_GOLD, 6);
    }
  }
}

/* 2. 核心芯片 / SoC / EMI 屏蔽罩 */
export function buildChip(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const opts = part.opts || {};
  const axis = opts.axis || (d < Math.min(w, h) * 0.5 ? 'z' : 'y');
  const col = part.color ? colHex(part.color) : C_IC;
  addRoundedPrism(T, cx, cy, cz, w, h, d, col, part.mat ?? 3, { axis, r: Math.min(w, h, d) * 0.12, bevel: 0.35, arcs: 4 });
  if (opts.shield !== false) {
    if (axis === 'z') {
      addRoundedPrism(T, cx, cy, cz + d * 0.35, w * 0.72, h * 0.72, Math.max(0.7, d * 0.4), C_METAL_BRIGHT, 1, { axis: 'z', r: 1.2, bevel: 0.2, arcs: 4 });
    } else {
      addRoundedPrism(T, cx, cy + h * 0.35, cz, w * 0.72, Math.max(0.7, h * 0.4), d * 0.72, C_METAL_BRIGHT, 1, { axis: 'y', r: 1.2, bevel: 0.2, arcs: 4 });
    }
  }
}

/* 3. 软包锂电池（银色铝塑膜主体 + 黄色高温胶带 + 保护板 + 红黑引线） */
export function buildBatteryPouch(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const opts = part.opts || {};
  const axis = opts.axis || (d <= Math.min(w, h) * 0.5 ? 'z' : 'y');
  const bodyCol = part.color ? colHex(part.color) : C_SILVER;

  addRoundedPrism(T, cx, cy, cz, w, h, d, bodyCol, 1, {
    axis, r: Math.min(w, h, d) * 0.14, bevel: Math.min(w, h, d) * 0.18, arcs: 5,
  });

  // 顶部高温绝缘胶带（Kapton）与保护板条
  if (axis === 'z') {
    const kh = Math.max(2.6, h * 0.08);
    addBox(T, cx, cy + h / 2 - kh * 0.6, cz, w * 0.94, kh, d * 1.03, C_KAPTON, 6);
    addBox(T, cx, cy + h / 2 + 1.0, cz, w * 0.78, 2.0, d * 0.75, C_PCB, 2);
    // 红黑引线
    addTube(T, [[cx - 2.5, cy + h / 2 + 1.5, cz], [cx - 4.5, cy + h / 2 + 7.5, cz + 0.6]], 0.75, 8, C_RED, 0);
    addTube(T, [[cx + 2.5, cy + h / 2 + 1.5, cz], [cx + 4.5, cy + h / 2 + 7.5, cz + 0.6]], 0.75, 8, C_BLK, 0);
  } else {
    const kd = Math.max(2.6, d * 0.08);
    addBox(T, cx, cy, cz - d / 2 + kd * 0.6, w * 0.94, h * 1.03, kd, C_KAPTON, 6);
    addBox(T, cx, cy, cz - d / 2 - 1.0, w * 0.78, h * 0.75, 2.0, C_PCB, 2);
    addTube(T, [[cx - 2.5, cy, cz - d / 2 - 1.5], [cx - 4.5, cy + 0.5, cz - d / 2 - 7.5]], 0.75, 8, C_RED, 0);
    addTube(T, [[cx + 2.5, cy, cz - d / 2 - 1.5], [cx + 4.5, cy + 0.5, cz - d / 2 - 7.5]], 0.75, 8, C_BLK, 0);
  }
}

/* 4. 圆柱锂电芯组（18650 / 21700 并联电芯 + 金属极柱 + 镍带连接片） */
export function buildBatteryCyl(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const opts = part.opts || {};
  const count = Math.min(4, Math.max(1, Number(opts.count) || 3));
  const wrapCol = part.color ? colHex(part.color) : colHex('#3a88a8');
  const cellR = Math.min(d * 0.48, (w / count) * 0.46);
  const gap = count > 1 ? (w - cellR * 2) / (count - 1) : 0;

  for (let i = 0; i < count; i++) {
    const x = cx - (count - 1) * gap / 2 + i * gap;
    // 电芯套管
    addLathe(T, [x, cy - h / 2, cz], [x, cy + h / 2, cz], [
      { t: 0.00, r: cellR * 0.85 },
      { t: 0.04, r: cellR },
      { t: 0.94, r: cellR },
      { t: 0.97, r: cellR * 0.88 },
      { t: 1.00, r: cellR * 0.88 },
    ], 22, wrapCol, 0, { smooth: true });
    // 正极金属帽与负极底盖
    addLathe(T, [x, cy + h / 2 - 0.5, cz], [x, cy + h / 2 + 1.5, cz], [
      { t: 0, r: cellR * 0.52 }, { t: 1, r: cellR * 0.48 },
    ], 16, C_METAL_BRIGHT, 1, { smooth: true });
    addLathe(T, [x, cy - h / 2 - 0.6, cz], [x, cy - h / 2 + 0.4, cz], [
      { t: 0, r: cellR * 0.72 }, { t: 1, r: cellR * 0.72 },
    ], 16, C_METAL, 1, { smooth: true });
  }
  // 顶部与底部点焊镍片
  if (count > 1) {
    addBox(T, cx, cy + h / 2 + 1.7, cz, (count - 1) * gap + cellR * 0.9, 0.7, cellR * 0.55, C_METAL_BRIGHT, 1);
    addBox(T, cx, cy - h / 2 - 0.9, cz, (count - 1) * gap + cellR * 0.9, 0.7, cellR * 0.55, C_METAL, 1);
  }
}

/* 5. 屏幕与玻璃盖板总成（深色盖板玻璃 + 细金属中框 + 柔性排线 FPC） */
export function buildScreen(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const opts = part.opts || {};
  const glassCol = part.color ? colHex(part.color) : C_GLASS;
  const thick = Math.max(1.2, Math.min(d, 3.8));
  const r = opts.r != null ? opts.r : Math.min(w, h) * 0.14;

  // 外层亮黑玻璃面板
  addRoundedPrism(T, cx, cy, cz + thick * 0.18, w, h, thick * 0.68, glassCol, 3, { axis: 'z', r, bevel: 0.45, arcs: 7 });
  // 内侧微亮显示有效区（略微凸显屏幕层次）
  addRoundedPrism(T, cx, cy, cz + thick * 0.54, w * 0.90, h * 0.92, 0.35, colHex('#263242'), 1, { axis: 'z', r: Math.max(1.5, r * 0.78), bevel: 0.1, arcs: 6 });
  // 金属背光支架与金色柔性排线
  addRoundedPrism(T, cx, cy, cz - thick * 0.24, w * 0.95, h * 0.96, thick * 0.42, C_METAL, 1, { axis: 'z', r: Math.max(1.5, r * 0.85), bevel: 0.2, arcs: 5 });
  if (opts.fpc !== false) {
    addBox(T, cx + w * 0.12, cy - h * 0.34, cz - thick * 0.55, Math.min(12, w * 0.24), Math.min(16, h * 0.18), 0.5, C_KAPTON, 6);
  }
}

/* 6. 多摄相机模组岛（手机后置双摄/三摄镜头模组 + 闪光灯 + 传感器基座） */
export function buildCameraIsland(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const opts = part.opts || {};
  const lenses = Math.min(3, Math.max(1, Number(opts.lenses) || 3));
  const baseCol = part.color ? colHex(part.color) : colHex('#28303b');
  const dirZ = opts.faceBack ? -1 : 1;

  // 相机基座岛
  addRoundedPrism(T, cx, cy, cz, w, h, d * 0.55, baseCol, 1, { axis: 'z', r: Math.min(w, h) * 0.24, bevel: 0.6, arcs: 6 });

  // 镜头布局
  const lensR = Math.min(w, h) * (lenses === 1 ? 0.32 : 0.20);
  const offsets = lenses === 1
    ? [[0, 0]]
    : lenses === 2
      ? [[0, h * 0.22], [0, -h * 0.22]]
      : [[-w * 0.21, h * 0.21], [-w * 0.21, -h * 0.21], [w * 0.21, 0]];

  for (const [ox, oy] of offsets) {
    const z0 = cz;
    const z1 = cz + dirZ * (d * 0.72);
    // 金属镜头装饰环
    addLathe(T, [cx + ox, cy + oy, z0], [cx + ox, cy + oy, z1], [
      { t: 0, r: lensR * 1.08 }, { t: 0.8, r: lensR * 1.05 }, { t: 1, r: lensR * 0.94 },
    ], 22, C_METAL_BRIGHT, 1, { smooth: true });
    // 深蓝镀膜光学镜片
    addLathe(T, [cx + ox, cy + oy, z1 - dirZ * 0.6], [cx + ox, cy + oy, z1 + dirZ * 0.3], [
      { t: 0, r: lensR * 0.76 }, { t: 0.6, r: lensR * 0.68 }, { t: 1, r: lensR * 0.42 },
    ], 18, C_LENS, 3, { smooth: true });
  }
  // 闪光灯圆点
  if (lenses >= 2) {
    addLathe(T, [cx + w * 0.22, cy + h * 0.26, cz], [cx + w * 0.22, cy + h * 0.26, cz + dirZ * (d * 0.45)], [
      { t: 0, r: lensR * 0.36 }, { t: 1, r: lensR * 0.34 },
    ], 14, colHex('#f5e6ba'), 5, { smooth: true });
  }
}

/* 7. 相机多级光学镜头组（变焦环 + 金属装饰环 + 多组内部玻璃镜片） */
export function buildOpticalLens(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const r = Math.min(w, h) / 2;
  const col = part.color ? colHex(part.color) : colHex('#262b33');
  const z0 = cz - d / 2, z1 = cz + d / 2;

  // 多阶梯镜头筒外轮廓
  addLathe(T, [cx, cy, z0], [cx, cy, z1], [
    { t: 0.00, r: r * 0.84 },
    { t: 0.12, r: r * 0.88 },
    { t: 0.16, r: r * 0.96 },
    { t: 0.46, r: r * 0.98 },
    { t: 0.50, r: r * 1.02 },
    { t: 0.84, r: r * 1.02 },
    { t: 0.88, r: r * 0.96 },
    { t: 0.96, r: r * 0.92 },
    { t: 1.00, r: r * 0.82 },
  ], 36, col, 0, { smooth: true });

  // 标志性金属/红铜装饰环
  addLathe(T, [cx, cy, z0 + d * 0.82], [cx, cy, z0 + d * 0.87], [
    { t: 0, r: r * 1.035 }, { t: 1, r: r * 1.035 },
  ], 32, C_RED, 1, { smooth: true });
  // 后端卡口金属环
  addLathe(T, [cx, cy, z0 - 2.0], [cx, cy, z0 + d * 0.08], [
    { t: 0, r: r * 0.82 }, { t: 1, r: r * 0.86 },
  ], 30, C_METAL_BRIGHT, 1, { smooth: true });
  // 前置大口径弧面镀膜玻璃镜片
  addLathe(T, [cx, cy, z1 - 3.5], [cx, cy, z1 + 1.2], [
    { t: 0, r: r * 0.78 }, { t: 0.5, r: r * 0.68 }, { t: 0.85, r: r * 0.42 }, { t: 1, r: r * 0.12 },
  ], 28, C_LENS, 3, { smooth: true });
}

/* 8. CMOS 感光元件模组（陶瓷基座 + 镀膜蓝绿硅片 + 金属防抖框） */
export function buildCMOSSensor(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  addRoundedPrism(T, cx, cy, cz - d * 0.2, w, h, d * 0.55, C_METAL, 1, { axis: 'z', r: 2.5, bevel: 0.4, arcs: 4 });
  addRoundedPrism(T, cx, cy, cz + d * 0.12, w * 0.78, h * 0.74, d * 0.35, colHex('#2a2626'), 4, { axis: 'z', r: 1.4, bevel: 0.25, arcs: 4 });
  // 镀膜 CMOS 硅片与金色键合框
  addBox(T, cx, cy, cz + d * 0.34, w * 0.64, h * 0.56, 0.9, C_GOLD, 6);
  addBox(T, cx, cy, cz + d * 0.42, w * 0.56, h * 0.48, 0.8, C_CMOS, 1);
}

/* 9. 扬声器 / 动圈发声单元 */
export function buildSpeaker(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const opts = part.opts || {};
  if (opts.round) {
    const r = Math.min(w, h) / 2;
    addLathe(T, [cx, cy, cz - d / 2], [cx, cy, cz + d / 2], [
      { t: 0.0, r: r * 0.55 },
      { t: 0.4, r: r * 0.62 },
      { t: 0.65, r: r },
      { t: 0.95, r: r },
      { t: 1.0, r: r * 0.84 },
    ], 26, C_METAL, 1, { smooth: true });
    addLathe(T, [cx, cy, cz + d * 0.18], [cx, cy, cz + d * 0.54], [
      { t: 0, r: r * 0.75 }, { t: 0.6, r: r * 0.46 }, { t: 1, r: r * 0.18 },
    ], 20, C_IC, 3, { smooth: true });
  } else {
    addRoundedPrism(T, cx, cy, cz, w, h, d, colHex('#262c35'), 3, { axis: 'z', r: Math.min(w, h) * 0.18, bevel: 0.5, arcs: 4 });
    const dr = Math.min(w, h) * 0.34;
    addLathe(T, [cx, cy, cz + d * 0.3], [cx, cy, cz + d * 0.58], [
      { t: 0, r: dr }, { t: 0.6, r: dr * 0.78 }, { t: 1, r: dr * 0.42 },
    ], 18, C_COPPER, 6, { smooth: true });
  }
}

/* 10. 高速无刷电机 + 多叶涡轮风扇（电吹风 / 散热核心） */
export function buildMotorFan(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const opts = part.opts || {};
  const axis = opts.axis || 'x';
  const r = axis === 'x' ? Math.min(h, d) / 2 : (axis === 'y' ? Math.min(w, d) / 2 : Math.min(w, h) / 2);
  const len = axis === 'x' ? w : (axis === 'y' ? h : d);

  const pt = (offset) => {
    if (axis === 'x') return [cx + offset, cy, cz];
    if (axis === 'y') return [cx, cy + offset, cz];
    return [cx, cy, cz + offset];
  };

  // 无刷电机铝合金定子壳体
  addLathe(T, pt(-len * 0.48), pt(len * 0.16), [
    { t: 0.0, r: r * 0.58 },
    { t: 0.12, r: r * 0.66 },
    { t: 0.88, r: r * 0.66 },
    { t: 1.0, r: r * 0.56 },
  ], 26, C_METAL_BRIGHT, 1, { smooth: true });

  // 可见铜漆包线定子绕组圈
  addLathe(T, pt(-len * 0.32), pt(len * 0.04), [
    { t: 0, r: r * 0.69 }, { t: 1, r: r * 0.69 },
  ], 22, C_COPPER, 6, { smooth: true });

  // 中央转轴与叶轮整流罩
  addLathe(T, pt(len * 0.14), pt(len * 0.48), [
    { t: 0.0, r: r * 0.42 },
    { t: 0.5, r: r * 0.36 },
    { t: 0.9, r: r * 0.18 },
    { t: 1.0, r: r * 0.06 },
  ], 20, C_METAL, 1, { smooth: true });

  // 9 片径向高速叶轮扇叶
  const blades = 9;
  const bladeOffset = len * 0.28;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const rr = r * 0.68;
    const bw = r * 0.56;
    const bt = Math.max(1.2, r * 0.10);
    if (axis === 'x') {
      addBox(T, cx + bladeOffset, cy + ca * rr, cz + sa * rr, len * 0.24, Math.abs(ca) * bw + bt, Math.abs(sa) * bw + bt, C_METAL_BRIGHT, 1);
    } else if (axis === 'y') {
      addBox(T, cx + ca * rr, cy + bladeOffset, cz + sa * rr, Math.abs(ca) * bw + bt, len * 0.24, Math.abs(sa) * bw + bt, C_METAL_BRIGHT, 1);
    } else {
      addBox(T, cx + ca * rr, cy + sa * rr, cz + bladeOffset, Math.abs(ca) * bw + bt, Math.abs(sa) * bw + bt, len * 0.24, C_METAL_BRIGHT, 1);
    }
  }
}

/* 11. 震动马达（偏心转子震动马达 / 矩形线性马达 LRA） */
export function buildMotorRumble(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const opts = part.opts || {};
  if (opts.style === 'linear') {
    addRoundedPrism(T, cx, cy, cz, w, h, d, C_METAL, 1, { axis: 'z', r: Math.min(w, h) * 0.2, bevel: 0.4, arcs: 4 });
    addBox(T, cx, cy, cz + d * 0.28, w * 0.55, h * 0.55, d * 0.55, C_COPPER, 6);
    return;
  }
  // 偏心转子震动马达（手柄握把常见：圆柱直流马达 + 偏心黄铜配重块）
  const r = Math.min(w, d) * 0.44;
  addLathe(T, [cx, cy - h * 0.45, cz], [cx, cy + h * 0.12, cz], [
    { t: 0, r: r * 0.82 }, { t: 0.12, r }, { t: 0.9, r }, { t: 1, r: r * 0.85 },
  ], 20, C_METAL, 1, { smooth: true });
  // 转轴
  addLathe(T, [cx, cy + h * 0.10, cz], [cx, cy + h * 0.42, cz], [
    { t: 0, r: r * 0.22 }, { t: 1, r: r * 0.22 },
  ], 12, C_METAL_BRIGHT, 1, { smooth: true });
  // 偏心黄铜配重扇形块
  addRoundedPrism(T, cx + r * 0.38, cy + h * 0.30, cz, r * 1.15, h * 0.28, r * 1.45, C_GOLD, 6, { axis: 'y', r: r * 0.35, bevel: 0.4, arcs: 4 });
}

/* 12. 电热丝与云母支架（吹风机核心加热组件） */
export function buildHeaterCoil(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const r = Math.min(h, d) * 0.46;
  const micaCol = colHex('#d8cdb8');
  // 十字耐高温云母绝缘支架
  addBox(T, cx, cy, cz, w * 0.92, r * 1.85, 1.8, micaCol, 4);
  addBox(T, cx, cy, cz, w * 0.92, 1.8, r * 1.85, micaCol, 4);
  // 螺旋镍铬电热丝环（沿 X 轴多圈排布）
  const turns = 7;
  for (let i = 0; i < turns; i++) {
    const x = cx - w * 0.40 + (i / (turns - 1)) * w * 0.80;
    const pts = [];
    const seg = 18;
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      pts.push([x + (k / seg) * (w * 0.08), cy + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
    addTube(T, pts, Math.max(0.85, r * 0.065), 7, C_COPPER, 6);
  }
  // NTC 恒温传感器珠
  addSphere(T, cx + w * 0.44, cy + r * 0.45, cz, 2.2, 12, C_RED, 4);
}

/* 13. 无线充电 / NFC 平面螺旋铜线圈 */
export function buildCoilWireless(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const rMax = Math.min(w, h) * 0.48;
  // 黑色铁氧体隔磁片背衬
  addLathe(T, [cx, cy, cz - d * 0.4], [cx, cy, cz - d * 0.05], [
    { t: 0, r: rMax * 1.04 }, { t: 1, r: rMax * 1.04 },
  ], 28, C_IC, 3, { smooth: true });
  // 同心多层铜绕线环
  const rings = 5;
  for (let i = 0; i < rings; i++) {
    const rr = rMax * (0.42 + (i / (rings - 1)) * 0.52);
    const pts = [];
    const seg = 24;
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, cz + d * 0.25]);
    }
    addTube(T, pts, Math.max(0.7, rMax * 0.048), 7, C_COPPER, 6);
  }
}

/* 14. 操控输入组件（摇杆 / 十字键 / ABXY / 扳机 / 表冠 / 按键排） */
export function buildControls(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const opts = part.opts || {};
  const style = opts.style || 'buttons';
  const col = part.color ? colHex(part.color) : colHex('#2a3038');

  if (style === 'stick') {
    const r = Math.min(w, h) * 0.46;
    // 下方电位器/霍尔摇杆云台底座
    addBox(T, cx, cy, cz - d * 0.24, r * 1.65, r * 1.65, d * 0.48, C_METAL, 1);
    // 摇杆柱与凹面蘑菇帽
    addLathe(T, [cx, cy, cz - d * 0.02], [cx, cy, cz + d * 0.50], [
      { t: 0.0, r: r * 0.45 },
      { t: 0.45, r: r * 0.28 },
      { t: 0.68, r: r * 0.96 },
      { t: 0.90, r: r },
      { t: 1.0, r: r * 0.86 },
    ], 22, col, 3, { smooth: true });
    return;
  }
  if (style === 'dpad') {
    const arm = Math.min(w, h) * 0.34;
    addRoundedPrism(T, cx, cy, cz, w * 0.95, arm, d, col, 0, { axis: 'z', r: 1.4, bevel: 0.4, arcs: 4 });
    addRoundedPrism(T, cx, cy, cz, arm, h * 0.95, d, col, 0, { axis: 'z', r: 1.4, bevel: 0.4, arcs: 4 });
    return;
  }
  if (style === 'abxy') {
    const r = Math.min(w, h) * 0.19;
    const off = Math.min(w, h) * 0.30;
    const items = [
      [0, off, colHex('#e2a83b')],
      [off, 0, colHex('#d45753')],
      [0, -off, colHex('#4fa36b')],
      [-off, 0, colHex('#4c85d6')],
    ];
    for (const [ox, oy, bCol] of items) {
      addLathe(T, [cx + ox, cy + oy, cz - d * 0.4], [cx + ox, cy + oy, cz + d * 0.5], [
        { t: 0, r }, { t: 0.82, r }, { t: 1, r: r * 0.82 },
      ], 16, bCol, 0, { smooth: true });
    }
    return;
  }
  if (style === 'trigger') {
    addRoundedPrism(T, cx, cy, cz, w, h, d, col, 0, { axis: 'z', r: Math.min(w, h) * 0.28, bevel: 1.0, arcs: 5 });
    return;
  }
  if (style === 'crown') {
    const r = Math.min(h, d) * 0.48;
    addLathe(T, [cx - w / 2, cy, cz], [cx + w / 2, cy, cz], [
      { t: 0, r: r * 0.42 }, { t: 0.45, r: r * 0.42 }, { t: 0.55, r }, { t: 0.92, r }, { t: 1, r: r * 0.86 },
    ], 22, C_METAL_BRIGHT, 1, { smooth: true });
    return;
  }
  // 默认：一排轻触按键/开关
  const count = Math.min(4, Math.max(1, Number(opts.count) || 3));
  const bw = (w / count) * 0.72;
  const step = count > 1 ? (w - bw) / (count - 1) : 0;
  for (let i = 0; i < count; i++) {
    const bx = cx - (count - 1) * step / 2 + i * step;
    addRoundedPrism(T, bx, cy, cz, bw, h, d, col, 0, { axis: 'z', r: Math.min(bw, h) * 0.25, bevel: 0.35, arcs: 4 });
  }
}

/* 15. 光学心率 / 生物传感器阵列（PPG 绿光 LED + 光电二极管 + 蓝宝石视窗） */
export function buildSensorPPG(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const r = Math.min(w, h) * 0.48;
  // 圆形光学窗口座
  addLathe(T, [cx, cy, cz - d / 2], [cx, cy, cz + d / 2], [
    { t: 0, r: r * 0.96 }, { t: 0.75, r }, { t: 1, r: r * 0.86 },
  ], 24, C_GLASS, 3, { smooth: true });
  // 中心与环形光电感应点（绿光发射 + 红外接收）
  const ledCol = colHex('#29c47f');
  addBox(T, cx, cy, cz - d * 0.45, r * 0.42, r * 0.42, 0.8, ledCol, 5);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    addBox(T, cx + Math.cos(a) * r * 0.52, cy + Math.sin(a) * r * 0.52, cz - d * 0.45, r * 0.22, r * 0.22, 0.8, C_GOLD, 6);
  }
}

/* 16. 散热结构 / 金属中框 / 进风防尘滤网 */
export function buildCoolingFrame(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const opts = part.opts || {};
  const style = opts.style || 'frame';
  const col = part.color ? colHex(part.color) : C_METAL;

  if (style === 'mesh') {
    const axis = opts.axis || 'x';
    const r = axis === 'x' ? Math.min(h, d) * 0.48 : Math.min(w, h) * 0.48;
    const p0 = axis === 'x' ? [cx - w / 2, cy, cz] : [cx, cy, cz - d / 2];
    const p1 = axis === 'x' ? [cx + w / 2, cy, cz] : [cx, cy, cz + d / 2];
    addLathe(T, p0, p1, [{ t: 0, r }, { t: 0.85, r }, { t: 1, r: r * 0.92 }], 26, col, 1, { smooth: true });
    // 同心滤网环纹
    for (const frac of [0.35, 0.62, 0.84]) {
      const m0 = axis === 'x' ? [cx + w * 0.4, cy, cz] : [cx, cy, cz + d * 0.4];
      const m1 = axis === 'x' ? [cx + w * 0.55, cy, cz] : [cx, cy, cz + d * 0.55];
      addLathe(T, m0, m1, [{ t: 0, r: r * frac }, { t: 1, r: r * frac }], 20, shadeColor('#363d48', 1), 3, { smooth: true });
    }
    return;
  }
  if (style === 'heatpipe') {
    addRoundedPrism(T, cx, cy, cz, w, h, Math.max(1.2, d * 0.45), col, 1, { axis: 'z', r: 3.0, bevel: 0.25, arcs: 4 });
    addTube(T, [
      [cx - w * 0.34, cy + h * 0.30, cz + d * 0.3],
      [cx, cy + h * 0.12, cz + d * 0.3],
      [cx + w * 0.26, cy - h * 0.28, cz + d * 0.3],
    ], Math.max(1.4, Math.min(w, h) * 0.055), 10, C_COPPER, 6);
    return;
  }
  // 默认：中空 CNC 铝合金中框骨架
  addRoundedPrism(T, cx, cy, cz, w, h, d, col, 1, {
    axis: opts.axis || 'z',
    r: opts.r != null ? opts.r : Math.min(w, h) * 0.14,
    bevel: Math.min(d * 0.2, 1.4),
    hollow: opts.hollow !== false,
    wall: opts.wall || Math.max(3.2, Math.min(w, h) * 0.09),
    arcs: 6,
  });
}

/* 17. 通用精装电子模块（未知组件名安全兜底） */
export function buildModuleBox(T, part) {
  const [cx, cy, cz] = part.pos;
  const [w, h, d] = part.size;
  const col = part.color ? colHex(part.color) : C_METAL;
  addRoundedPrism(T, cx, cy, cz, w, h, d, col, part.mat ?? 1, {
    axis: d < Math.min(w, h) * 0.5 ? 'z' : 'y',
    r: Math.min(w, h, d) * 0.16,
    bevel: Math.min(w, h, d) * 0.14,
    arcs: 4,
  });
}

export const COMPONENT_BUILDERS = {
  pcb: buildPCB,
  chip: buildChip,
  battery_pouch: buildBatteryPouch,
  battery_cyl: buildBatteryCyl,
  screen: buildScreen,
  camera_island: buildCameraIsland,
  optical_lens: buildOpticalLens,
  cmos_sensor: buildCMOSSensor,
  speaker: buildSpeaker,
  motor_fan: buildMotorFan,
  motor_rumble: buildMotorRumble,
  heater_coil: buildHeaterCoil,
  coil_wireless: buildCoilWireless,
  controls: buildControls,
  sensor_ppg: buildSensorPPG,
  cooling_frame: buildCoolingFrame,
  module_box: buildModuleBox,
};
