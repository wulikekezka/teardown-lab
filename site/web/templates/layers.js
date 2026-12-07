/* 键盘层定义与线稿绘制
 * 供 solid.js（点云版）使用
 * 单位：1u = 19.05mm，画布 62px/u
 */
export const U = 62;
export const PAD = 40;
export const MMU = 19.05;
export const MMPX = MMU / U;

/* ---------------- 1. 键位布局 ---------------- */

export function makeLayout(template) {
  const keys = [];
  const add = (x, y, w, h, label) => keys.push({ x, y, w, h, label });
  const tkl = template === 'tkl';
  const y0 = tkl ? 1 : 0;

  if (tkl) {
    add(0, 0, 1, 1, 'Esc');
    let fx = 2;
    for (let i = 1; i <= 12; i++) {
      add(fx, 0, 1, 1, 'F' + i);
      fx += 1;
      if (i % 4 === 0) fx += 0.5;
    }
  }

  let x = 0;
  ['`', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='].forEach((l) => {
    add(x, y0, 1, 1, l); x += 1;
  });
  add(x, y0, 2, 1, 'Backspace');

  x = 0; add(x, y0 + 1, 1.5, 1, 'Tab'); x = 1.5;
  'QWERTYUIOP'.split('').forEach((l) => { add(x, y0 + 1, 1, 1, l); x += 1; });
  add(x, y0 + 1, 1, 1, '['); x += 1;
  add(x, y0 + 1, 1, 1, ']'); x += 1;
  add(x, y0 + 1, 1.5, 1, '\\');

  x = 0; add(x, y0 + 2, 1.75, 1, 'Caps'); x = 1.75;
  'ASDFGHJKL'.split('').forEach((l) => { add(x, y0 + 2, 1, 1, l); x += 1; });
  add(x, y0 + 2, 1, 1, ';'); x += 1;
  add(x, y0 + 2, 1, 1, "'"); x += 1;
  add(x, y0 + 2, 2.25, 1, 'Enter');

  x = 0; add(x, y0 + 3, 2.25, 1, 'Shift'); x = 2.25;
  'ZXCVBNM'.split('').forEach((l) => { add(x, y0 + 3, 1, 1, l); x += 1; });
  add(x, y0 + 3, 1, 1, ','); x += 1;
  add(x, y0 + 3, 1, 1, '.'); x += 1;
  add(x, y0 + 3, 1, 1, '/'); x += 1;
  add(x, y0 + 3, 2.75, 1, 'Shift');

  x = 0;
  add(x, y0 + 4, 1.25, 1, 'Ctrl'); x += 1.25;
  add(x, y0 + 4, 1.25, 1, 'Win'); x += 1.25;
  add(x, y0 + 4, 1.25, 1, 'Alt'); x += 1.25;
  add(x, y0 + 4, 6.25, 1, 'Space'); x += 6.25;
  add(x, y0 + 4, 1.25, 1, 'Alt'); x += 1.25;
  add(x, y0 + 4, 1.25, 1, 'Fn'); x += 1.25;
  add(x, y0 + 4, 2.5, 1, 'Ctrl');

  let cols = 15, rows = 5;
  if (tkl) {
    const nx = 15.4;
    add(nx, 0, 1, 1, 'PrtSc'); add(nx + 1, 0, 1, 1, 'ScrLk'); add(nx + 2, 0, 1, 1, 'Pause');
    add(nx, 1, 1, 1, 'Ins'); add(nx + 1, 1, 1, 1, 'Home'); add(nx + 2, 1, 1, 1, 'PgUp');
    add(nx, 2, 1, 1, 'Del'); add(nx + 1, 2, 1, 1, 'End'); add(nx + 2, 2, 1, 1, 'PgDn');
    add(nx + 1, 4, 1, 1, 'Up');
    add(nx, 5, 1, 1, 'Left'); add(nx + 1, 5, 1, 1, 'Down'); add(nx + 2, 5, 1, 1, 'Right');
    cols = 18.4; rows = 6;
  }

  return { keys, cols, rows, y0, template };
}

/* ---------------- 2. 绘图工具 ---------------- */

let seed = 97;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

export function rr(g, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export const u = (v) => PAD + v * U;

export function shade(hex, k) {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = Math.round(((n >> 16) & 255) * k);
  const g = Math.round(((n >> 8) & 255) * k);
  const b = Math.round((n & 255) * k);
  return `rgb(${r},${g},${b})`;
}

/* ---------------- 3. 五层线稿 ---------------- */

function paintCase(g, m, C) {
  const W = (m.cols + 0.9) * U, H = (m.rows + 0.9) * U;
  g.lineWidth = 2.4; g.strokeStyle = C.case; g.globalAlpha = 0.95;
  rr(g, u(-0.45), u(-0.45), W, H, 22); g.stroke();
  g.globalAlpha = 0.10; g.fillStyle = C.case; g.fill();

  g.globalAlpha = 0.7; g.lineWidth = 2;
  rr(g, u(-0.3), u(-0.3), (m.cols + 0.6) * U, (m.rows + 0.6) * U, 16); g.stroke();

  const bosses = [
    [0.35, 0.35], [m.cols - 0.35, 0.35], [0.35, m.rows - 0.35], [m.cols - 0.35, m.rows - 0.35],
    [m.cols / 2, 0.28], [m.cols / 2, m.rows - 0.28], [0.26, m.rows / 2], [m.cols - 0.26, m.rows / 2],
  ];
  bosses.forEach(([bx, by]) => {
    g.globalAlpha = 0.95; g.lineWidth = 2.4;
    g.beginPath(); g.arc(u(bx), u(by), 9, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 0.6;
    g.beginPath(); g.arc(u(bx), u(by), 4, 0, Math.PI * 2); g.stroke();
  });

  g.globalAlpha = 0.8; g.lineWidth = 2.2;
  [[0.5, m.rows - 0.08], [m.cols - 1.6, m.rows - 0.08]].forEach(([fx, fy]) => {
    rr(g, u(fx), u(fy), 1.1 * U, 0.16 * U, 4); g.stroke();
  });

  const cx = m.cols / 2;
  g.globalAlpha = 0.9;
  rr(g, u(cx - 0.55), u(-0.62), 1.1 * U, 0.22 * U, 3); g.stroke();
  g.globalAlpha = 0.45;
  rr(g, u(cx - 0.62), u(0.1), 0.7 * U, 0.5 * U, 3); g.stroke();
}

function paintPCB(g, m, C) {
  const bx = u(-0.15), by = u(-0.15);
  const bw = (m.cols + 0.3) * U, bh = (m.rows + 0.3) * U;

  g.globalAlpha = 0.95; g.lineWidth = 1.6; g.strokeStyle = C.pcb;
  rr(g, bx, by, bw, bh, 10); g.stroke();
  g.globalAlpha = 0.12; g.fillStyle = C.pcb; g.fill();

  g.globalAlpha = 0.62; g.lineWidth = 2.4;
  for (let i = 0; i < 46; i++) {
    let px = bx + rnd() * bw, py = by + rnd() * bh;
    g.beginPath(); g.moveTo(px, py);
    const seg = 2 + Math.floor(rnd() * 3);
    for (let s = 0; s < seg; s++) {
      if (rnd() > 0.5) px = Math.max(bx, Math.min(bx + bw, px + (rnd() - 0.5) * 140));
      else py = Math.max(by, Math.min(by + bh, py + (rnd() - 0.5) * 140));
      g.lineTo(px, py);
    }
    g.stroke();
  }

  g.globalAlpha = 0.75; g.fillStyle = C.pcb;
  m.keys.forEach((k) => {
    const cx = u(k.x + k.w / 2), cy = u(k.y + k.h / 2);
    g.beginPath(); g.arc(cx - 10, cy + 6, 4, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(cx + 10, cy + 6, 4, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 0.35;
    rr(g, cx - 4, cy + 14, 8, 5, 1); g.fill();
    g.globalAlpha = 0.75;
  });

  g.globalAlpha = 0.95; g.lineWidth = 1.5;
  const mx = u(m.cols - 1.15), my = u(0.2);
  rr(g, mx, my, 0.9 * U, 0.55 * U, 3); g.stroke();
  g.globalAlpha = 0.3; g.fillStyle = C.pcb; g.fill();
  g.globalAlpha = 0.8;
  for (let i = 0; i < 8; i++) {
    g.beginPath();
    g.moveTo(mx + 5, my + 6 + i * 4); g.lineTo(mx - 4, my + 6 + i * 4); g.stroke();
    g.beginPath();
    g.moveTo(mx + 0.9 * U - 5, my + 6 + i * 4); g.lineTo(mx + 0.9 * U + 4, my + 6 + i * 4); g.stroke();
  }

  const cx = m.cols / 2;
  g.globalAlpha = 0.9; g.lineWidth = 1.4;
  rr(g, u(cx - 0.42), u(0.14), 0.5 * U, 0.34 * U, 2); g.stroke();
  g.globalAlpha = 0.3; g.fill();
}

function paintPlate(g, m, C) {
  g.globalAlpha = 0.9; g.lineWidth = 1.6; g.strokeStyle = C.plate;
  rr(g, u(-0.12), u(-0.12), (m.cols + 0.24) * U, (m.rows + 0.24) * U, 12); g.stroke();
  g.globalAlpha = 0.10; g.fillStyle = C.plate; g.fill();

  g.globalAlpha = 0.8; g.lineWidth = 2.2;
  m.keys.forEach((k) => {
    const cx = u(k.x + k.w / 2), cy = u(k.y + k.h / 2), s = 0.36 * U;
    rr(g, cx - s, cy - s, s * 2, s * 2, 5); g.stroke();
  });

  g.globalAlpha = 0.35;
  for (let i = 0; i <= m.cols; i += 3) {
    g.beginPath(); g.moveTo(u(i), u(-0.05)); g.lineTo(u(i), u(0.02)); g.stroke();
  }
}

function paintSwitch(g, m, C) {
  m.keys.forEach((k) => {
    const cx = u(k.x + k.w / 2), cy = u(k.y + k.h / 2), s = 0.33 * U;
    g.globalAlpha = 0.9; g.strokeStyle = C.sw; g.lineWidth = 1.6;
    rr(g, cx - s, cy - s, s * 2, s * 2, 4); g.stroke();
    g.globalAlpha = 0.17; g.fillStyle = C.sw; g.fill();

    g.globalAlpha = 0.9; g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(cx - 9, cy); g.lineTo(cx + 9, cy);
    g.moveTo(cx, cy - 9); g.lineTo(cx, cy + 9);
    g.stroke();

    g.globalAlpha = 0.6; g.fillStyle = C.sw;
    g.beginPath(); g.arc(cx - 13, cy + 24, 2.4, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(cx + 13, cy + 28, 2.4, 0, Math.PI * 2); g.fill();
  });

  m.keys.forEach((k) => {
    if (k.w < 2) return;
    const y = u(k.y + k.h / 2);
    const x1 = u(k.x) + 0.3 * U, x2 = u(k.x + k.w) - 0.3 * U;
    g.globalAlpha = 0.55; g.strokeStyle = C.sw; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(x1, y); g.lineTo(x2, y); g.stroke();
    g.beginPath(); g.arc(x1, y, 7, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(x2, y, 7, 0, Math.PI * 2); g.stroke();
  });
}

function paintCap(g, m, C) {
  g.globalAlpha = 0.7; g.lineWidth = 2; g.strokeStyle = C.case;
  rr(g, u(-0.3), u(-0.3), (m.cols + 0.6) * U, (m.rows + 0.6) * U, 16); g.stroke();
  g.globalAlpha = 0.12; g.fillStyle = C.case; g.fill();

  m.keys.forEach((k) => {
    const x = u(k.x) + 2, y = u(k.y) + 2, w = k.w * U - 4, h = k.h * U - 4;
    g.globalAlpha = 0.9; g.strokeStyle = C.cap; g.lineWidth = 1.8;
    rr(g, x, y, w, h, 6); g.stroke();
    g.globalAlpha = 0.32; g.fillStyle = C.cap; g.fill();

    g.globalAlpha = 0.45; g.lineWidth = 1;
    rr(g, x + 4, y + 4, w - 8, h - 8, 4); g.stroke();
  });
}

/* ---------------- 4. 层定义 ---------------- */

export const LAYER_DEFS = [
  {
    id: 'case', name: '底壳', paint: paintCase, base: '#7f8b9c',
    parts: 'ABS 下壳 · 8 处螺柱 · 4 个硅胶脚垫 · Type-C 开孔',
  },
  {
    id: 'pcb', name: 'PCB 主板', paint: paintPCB, base: '#5fb98a',
    parts: '主控 MCU · Type-C 座 · 87 组轴座 · 87 颗二极管 · 走线',
  },
  {
    id: 'plate', name: '定位板', paint: paintPlate, base: '#9aa6b6',
    parts: '1.5mm 钢板 · 87 个轴孔 · 6 处定位卡扣',
  },
  {
    id: 'sw', name: '轴体', paint: paintSwitch, base: '#d8c49a',
    parts: '87 颗机械轴 · 4 组卫星轴 · 弹簧 · 金属触点',
  },
  {
    id: 'cap', name: '键帽', paint: paintCap, base: '#dfe7f2',
    parts: '87 颗 PBT 键帽 · 二色成型字符',
  },
];

export function reseed(v) { seed = v; }
