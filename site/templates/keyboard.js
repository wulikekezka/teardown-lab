/* 键盘实体建模与键帽字符图集 */
import * as THREE from '../vendor/three.module.js';
import { makeLayout } from './layers.js';
import { U, CAP_DISH, CAP_GRID, renderer, partState, beginPart, endPart, finalizeParts, legendState } from '../core/state.js';
import { tri, addBox, addFrustum, addCap, addCyl, addPlate, addRoundedBevel } from '../core/geom.js';

export function buildKeyboardParts(template, accent) {
  const m = makeLayout(template);
  const W = m.cols * U, D = m.rows * U;
  const T = { case: [], pcb: [], plate: [], sw: [], cap: [] };

  const cCase = new THREE.Color('#6d7f96');
  const cPcb = new THREE.Color('#3f9c72');
  const cPlate = new THREE.Color('#9aa6b6');
  const cSw = new THREE.Color('#d8c49a');
  const cSwLow = new THREE.Color('#b09a78');
  const cStem = new THREE.Color('#b08a5e');
  const cStab = new THREE.Color('#c0ac86');
  const cMetal = new THREE.Color('#b9c3cc');
  const cCap = new THREE.Color(accent);
  const cChip = new THREE.Color('#202429');
  const cSocket = new THREE.Color('#262b31');
  const cDiode = new THREE.Color('#2f343b');
  const cMetalPcb = new THREE.Color('#b7c1cb');
  const cCera = new THREE.Color('#8a6f52');
  const cSilk = new THREE.Color('#e7ebdf');
  const cCopper = new THREE.Color('#c08a4e');
  const cFeet = new THREE.Color('#15181c');

  const X = (k) => (k.x + k.w / 2) * U - W / 2;
  const Z = (k) => (k.y + k.h / 2) * U - D / 2;

  /* 底壳：一块底板 + 四壁，形成腔体；后壁留 USB-C 开孔 */
  beginPart('case', '铝合金外壳');
  const OT = 8, WH = 28, WALL = 6;
  const OW = W + 10, OD = D + 10;
  addBox(T.case, 0, OT / 2, 0, OW, OT, OD, cCase);
  addBox(T.case, 0, (OT + WH) / 2, OD / 2 - WALL / 2, OW, WH - OT, WALL, cCase);
  addBox(T.case, -OW / 2 + WALL / 2, (OT + WH) / 2, 0, WALL, WH - OT, OD, cCase);
  addBox(T.case, OW / 2 - WALL / 2, (OT + WH) / 2, 0, WALL, WH - OT, OD, cCase);

  const PORT_W = 10.4, PORT_Y0 = 9.6, PORT_Y1 = 13.6;
  const backZ = -OD / 2 + WALL / 2;
  const sideW = OW / 2 - PORT_W / 2;
  addBox(T.case, -OW / 2 + sideW / 2, (OT + WH) / 2, backZ, sideW, WH - OT, WALL, cCase);
  addBox(T.case, OW / 2 - sideW / 2, (OT + WH) / 2, backZ, sideW, WH - OT, WALL, cCase);
  addBox(T.case, 0, (PORT_Y1 + WH) / 2, backZ, PORT_W, WH - PORT_Y1, WALL, cCase);
  addBox(T.case, 0, (OT + PORT_Y0) / 2, backZ, PORT_W, PORT_Y0 - OT, WALL, cCase);

  /* 顶边倒角：带圆角过渡的 1.4mm 45° 斜面 */
  addRoundedBevel(T.case, OW / 2, OD / 2, WH - 0.9, WH, 1.4, 10, cCase, 4, 6);
  endPart();

  /* USB-C 接口：金属壳 + 内部深色插槽 */
  beginPart('case', 'USB-C 接口');
  addBox(T.case, 0, (PORT_Y0 + PORT_Y1) / 2, backZ, 9.0, 3.2, 5.0, cMetalPcb, 1);
  addBox(T.case, 0, (PORT_Y0 + PORT_Y1) / 2, -OD / 2 + 0.9, 5.6, 1.2, 1.0, cSocket, 3);
  endPart();

  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
    const corner = `${sx < 0 ? '左' : '右'}${sz < 0 ? '后' : '前'}`;
    beginPart('case', `支撑柱 · ${corner}`);
    addCyl(T.case, sx * (OW / 2 - 9), OT, sz * (OD / 2 - 9), 3.2, 12, 8, cCase);
    endPart();
    beginPart('case', `螺丝 · ${corner}`);
    addCyl(T.case, sx * (OW / 2 - 9), 0, sz * (OD / 2 - 9), 1.6, OT, 8, cCase);
    endPart();
    beginPart('case', `脚垫 · ${corner}`);
    addBox(T.case, sx * (OW / 2 - 20), -1.0, sz * (OD / 2 - 20), 9, 2, 7, cFeet, 3);
    endPart();
  });

  /* PCB 底板 */
  beginPart('pcb', 'PCB 板');
  addBox(T.pcb, 0, 11, 0, W - 6, 3, D - 6, cPcb);
  addBox(T.pcb, 0, 11, -D / 2 + 4, 26, 3, 8, cPcb);
  addBox(T.pcb, -W / 2 + 24, 11, D / 2 - 16, 12, 3, 8, cPcb);
  endPart();

  /* 轴座 + 二极管封装 */
  m.keys.forEach((k) => {
    const cx = X(k), cz = Z(k);
    beginPart('pcb', `轴座 · ${k.label}`, { key: k });
    addBox(T.pcb, cx, 13.55, cz, 8.0, 2.1, 8.0, cSocket, 3);
    addBox(T.pcb, cx, 14.35, cz, 4.6, 0.5, 4.6, cChip, 3);
    addBox(T.pcb, cx - 3.1, 14.62, cz, 1.2, 0.35, 1.8, cCopper, 6);
    addBox(T.pcb, cx + 3.1, 14.62, cz, 1.2, 0.35, 1.8, cCopper, 6);
    endPart();

    beginPart('pcb', `二极管 · ${k.label}`, { key: k });
    addBox(T.pcb, cx + 6.4, 13.1, cz, 3.2, 1.2, 2.0, cDiode, 3);
    addBox(T.pcb, cx + 5.2, 13.68, cz, 0.6, 0.16, 2.06, cSilk, 5);
    addBox(T.pcb, cx + 5.0, 12.62, cz, 0.8, 0.24, 0.8, cCopper, 6);
    addBox(T.pcb, cx + 7.8, 12.62, cz, 0.8, 0.24, 0.8, cCopper, 6);
    endPart();
  });

  /* 主控 QFP：本体 + 四边引脚 + 1 脚标记 */
  beginPart('pcb', '主控 MCU');
  addBox(T.pcb, 0, 14.0, -D / 2 + 17, 14, 3.0, 13, cChip, 3);
  for (let i = 0; i < 7; i++) {
    const px = -5.4 + i * 1.8;
    addBox(T.pcb, px, 12.78, -D / 2 + 9.9, 1.0, 0.45, 1.8, cCopper, 6);
    addBox(T.pcb, px, 12.78, -D / 2 + 24.1, 1.0, 0.45, 1.8, cCopper, 6);
  }
  for (let i = 0; i < 7; i++) {
    const pz = -D / 2 + 11.6 + i * 1.8;
    addBox(T.pcb, -7.6, 12.78, pz, 1.8, 0.45, 1.0, cCopper, 6);
    addBox(T.pcb, 7.6, 12.78, pz, 1.8, 0.45, 1.0, cCopper, 6);
  }
  addCyl(T.pcb, -5.6, 15.5, -D / 2 + 11.2, 0.6, 0.16, 8, cSilk, 5);
  endPart();

  /* Type-C：外壳 + 内槽 + 固定脚 */
  beginPart('pcb', 'Type-C 座');
  addBox(T.pcb, 0, 14.1, -D / 2 + 4, 9, 3.2, 6, cMetalPcb, 1);
  addBox(T.pcb, 0, 14.0, -D / 2 + 1.2, 5.6, 1.2, 1.2, cSocket, 3);
  [[-4.6, -1.6], [4.6, -1.6], [-4.6, 1.6], [4.6, 1.6]].forEach(([px, pz]) => {
    addBox(T.pcb, px, 12.75, -D / 2 + 4 + pz, 1.0, 0.5, 1.2, cCopper, 6);
  });
  endPart();

  /* 副控 + 陶瓷电容（带金属端头） */
  beginPart('pcb', '副控芯片');
  addBox(T.pcb, -W / 2 + 24, 14.0, D / 2 - 16, 9, 3.0, 6, cChip, 3);
  endPart();
  [[W / 2 - 24, -D / 2 + 18], [W / 2 - 34, -D / 2 + 18]].forEach(([px, pz], i) => {
    beginPart('pcb', `陶瓷电容 · ${i + 1}`);
    addBox(T.pcb, px, 13.4, pz, 2.4, 1.8, 2.4, cCera, 4);
    addBox(T.pcb, px - 1.0, 13.4, pz, 0.45, 1.86, 2.46, cMetalPcb, 1);
    addBox(T.pcb, px + 1.0, 13.4, pz, 0.45, 1.86, 2.46, cMetalPcb, 1);
    endPart();
  });

  /* 丝印：主控/Type-C 外框 + 板框 */
  beginPart('pcb', 'PCB 丝印与走线');
  addBox(T.pcb, 0, 12.54, -D / 2 + 9.1, 16.5, 0.06, 0.28, cSilk, 5);
  addBox(T.pcb, 0, 12.54, -D / 2 + 24.9, 16.5, 0.06, 0.28, cSilk, 5);
  addBox(T.pcb, -8.2, 12.54, -D / 2 + 17, 0.28, 0.06, 15.8, cSilk, 5);
  addBox(T.pcb, 8.2, 12.54, -D / 2 + 17, 0.28, 0.06, 15.8, cSilk, 5);
  addBox(T.pcb, 0, 12.54, -D / 2 + 0.6, 11.0, 0.06, 0.26, cSilk, 5);
  addBox(T.pcb, 0, 12.54, -D / 2 + 7.4, 11.0, 0.06, 0.26, cSilk, 5);
  addBox(T.pcb, 0, 12.54, -D / 2 + 3.5, W - 8, 0.06, 0.22, cSilk, 5);
  addBox(T.pcb, 0, 12.54, D / 2 - 3.5, W - 8, 0.06, 0.22, cSilk, 5);

  /* 铜走线：按实际排数生成横向矩阵总线 + 纵向短线（严格收敛在 PCB 板框内） */
  const rows = Math.round(D / U);
  for (let r = 0; r < rows; r++) {
    const z = (r + 0.5) * U - D / 2;
    addBox(T.pcb, -W / 2 + 13, 12.52, Math.min(D / 2 - 5, z + 6.5), 14, 0.04, 0.24, cCopper, 6);
    addBox(T.pcb, W / 2 - 13, 12.52, Math.max(-D / 2 + 5, z - 6.5), 14, 0.04, 0.24, cCopper, 6);
  }
  for (let c = 0; c < 4; c++) {
    const x = (-W / 2 + 40) + c * 24;
    addBox(T.pcb, x, 12.52, 0, 0.24, 0.04, D - 18, cCopper, 6);
  }
  endPart();

  /* 定位板：87 个轴孔 + 宽键卫星轴开孔 */
  beginPart('plate', '定位板');
  const plateHoles = [];
  m.keys.forEach((k) => {
    const cx = X(k), cz = Z(k);
    plateHoles.push({ x0: cx - 7.7, x1: cx + 7.7, z0: cz - 7.7, z1: cz + 7.7 });
    if (k.w >= 2) {
      const off = Math.max(13, (k.w * U) / 2 - 8);
      plateHoles.push({ x0: cx - off - 4, x1: cx - off + 4, z0: cz - 7, z1: cz + 7 });
      plateHoles.push({ x0: cx + off - 4, x1: cx + off + 4, z0: cz - 7, z1: cz + 7 });
    }
  });
  addPlate(T.plate, -W / 2 - 1, W / 2 + 1, 19.25, 20.75, -D / 2 - 1, D / 2 + 1, plateHoles, cPlate);
  endPart();

  /* 轴体：MX 类结构 —— 底壳、上盖、十字轴心、金属针脚；宽键加卫星轴 */
  m.keys.forEach((k) => {
    const cx = X(k), cz = Z(k);

    const subs = [
      { name: '十字轴心', x: cx, y: 28.6, z: cz, tris: [] },
      { name: '上盖', x: cx - 4.0, y: 21.6, z: cz + 7.3, tris: [] },
      { name: '底壳', x: cx - 5.0, y: 15.0, z: cz + 7.8, tris: [] },
      { name: '针脚 ×2', x: cx - 3.8, y: 10.6, z: cz + 0.9, tris: [] },
    ];
    beginPart('sw', `轴体 · ${k.label}`, { key: k, subs });

    partState.sub = subs[2];
    addBox(T.sw, cx, 15.0, cz, 15.6, 5.0, 15.6, cSwLow);

    partState.sub = subs[1];
    addFrustum(T.sw, cx, 17.5, cz, 15.6, 15.6, 13.8, 13.8, 7.3, cSw);

    partState.sub = subs[0];
    addBox(T.sw, cx, 26.6, cz, 4.2, 3.6, 1.3, cStem);
    addBox(T.sw, cx, 26.6, cz, 1.3, 3.6, 4.2, cStem);

    partState.sub = subs[3];
    addCyl(T.sw, cx - 3.8, 10.3, cz, 0.8, 2.2, 6, cMetal, 1);
    addCyl(T.sw, cx + 3.8, 10.3, cz, 0.8, 2.2, 6, cMetal, 1);
    partState.sub = null;
    endPart();

    if (k.w >= 2) {
      const off = Math.max(13, (k.w * U) / 2 - 8);
      beginPart('sw', `卫星轴 · ${k.label}`, { key: k });
      addBox(T.sw, cx - off, 16.25, cz, 6.0, 7.5, 6.0, cStab);
      addBox(T.sw, cx + off, 16.25, cz, 6.0, 7.5, 6.0, cStab);
      addBox(T.sw, cx - off, 21.75, cz, 3.0, 3.5, 3.0, cStem);
      addBox(T.sw, cx + off, 21.75, cz, 3.0, 3.5, 3.0, cStem);
      const inner = 8.5;
      if (off > inner) {
        const seg = off - inner;
        addBox(T.sw, cx - inner - seg / 2, 19.3, cz, seg, 1.2, 1.2, cMetal, 1);
        addBox(T.sw, cx + inner + seg / 2, 19.3, cz, seg, 1.2, 1.2, cMetal, 1);
      }
      endPart();
    }
  });

  /* 键帽（顶面微凹） */
  m.keys.forEach((k) => {
    const bw = k.w * U - 1.0, bd = U - 1.0;
    beginPart('cap', `键帽 · ${k.label}`, { key: k });
    addCap(T.cap, X(k), 25.6, Z(k), bw, bd, bw - 7.2, bd - 7.2, 11, cCap);
    endPart();
  });

  /* 零件/子件包围盒（用于聚焦取景与取景回退） */
  finalizeParts();

  return { T, m, W, D };
}

/* ---------------- 4.5 键帽字符图集（只属于实体装配态） ---------------- */

export const LEGEND_TEX_W = 4096;
export const LEGEND_TEX_H = 1344;
export const LEGEND_Y = 25.6 + 11 + 0.06;   // 凹面顶缘上方 0.06mm


export const SHIFT_CHARS = {
  '`': '~', '1': '!', '2': '@', '3': '#', '4': '$', '5': '%', '6': '^',
  '7': '&', '8': '*', '9': '(', '0': ')', '-': '_', '=': '+', '[': '{',
  ']': '}', '\\': '|', ';': ':', "'": '"', ',': '<', '.': '>', '/': '?',
};
export const ARROW_GLYPHS = { Up: '↑', Down: '↓', Left: '←', Right: '→' };

export function drawLegend(g, label, x0, y0, x1, y1) {
  const w = x1 - x0, h = y1 - y0;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const glyph = ARROW_GLYPHS[label] || label;
  const shift = SHIFT_CHARS[label];
  const isWord = glyph.length > 1;

  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(38,43,50,0.92)';
  g.shadowColor = 'rgba(255,255,255,0.30)';
  g.shadowBlur = 0;
  g.shadowOffsetY = Math.max(1.5, h * 0.018);

  if (shift && glyph.length === 1) {
    const sfs = Math.min(h * 0.26, w * 0.34);
    g.font = `600 ${sfs}px "Segoe UI", Arial, sans-serif`;
    g.fillText(shift, cx, cy - h * 0.16);
    const mfs = Math.min(h * 0.40, w * 0.50);
    g.font = `600 ${mfs}px "Segoe UI", Arial, sans-serif`;
    g.fillText(glyph, cx, cy + h * 0.14);
  } else {
    const fs = Math.min(h * (isWord ? 0.31 : 0.44), w / (Math.max(1, glyph.length) * 0.64));
    g.font = `600 ${fs}px "Segoe UI", Arial, sans-serif`;
    g.fillText(glyph, cx, cy + (isWord ? 0 : h * 0.02));
  }
  g.restore();
}

export function buildLegends(m, W, D) {
  legendState.shader = null;
  const cv = document.createElement('canvas');
  cv.width = LEGEND_TEX_W;
  cv.height = LEGEND_TEX_H;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);

  const items = [];
  for (const k of m.keys) {
    const cx = (k.x + k.w / 2) * U - W / 2;
    const cz = (k.y + k.h / 2) * U - D / 2;
    const tw = k.w * U - 1.0 - 7.2;
    const td = U - 1.0 - 7.2;
    const x0 = cx - tw / 2, x1 = cx + tw / 2;
    const z0 = cz - td / 2, z1 = cz + td / 2;
    const px0 = ((x0 + W / 2) / W) * LEGEND_TEX_W;
    const px1 = ((x1 + W / 2) / W) * LEGEND_TEX_W;
    const py0 = ((z0 + D / 2) / D) * LEGEND_TEX_H;
    const py1 = ((z1 + D / 2) / D) * LEGEND_TEX_H;
    drawLegend(g, k.label, px0, py0, px1, py1);
    items.push({
      key: k, label: k.label,
      x0, x1, z0, z1,
      u0: px0 / LEGEND_TEX_W, u1: px1 / LEGEND_TEX_W,
      v0: py0 / LEGEND_TEX_H, v1: py1 / LEGEND_TEX_H,
    });
  }

  const N = CAP_GRID;
  const trisPerKey = N * N * 2;
  const pos = new Float32Array(items.length * trisPerKey * 9);
  const uv = new Float32Array(items.length * trisPerKey * 6);
  const pc = new Float32Array(items.length * trisPerKey * 9);
  let p = 0, q = 0, r = 0;
  for (const it of items) {
    const { x0, x1, z0, z1, u0, u1, v0, v1 } = it;
    const kcx = (x0 + x1) / 2, kcz = (z0 + z1) / 2;
    const gx = [], gy = [], gz = [], gu = [], gv = [];
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const fx = i / N, fz = j / N;
        const uu = fx * 2 - 1, vv = fz * 2 - 1;
        const dep = CAP_DISH * Math.max(0, 1 - (uu * uu + vv * vv));
        gx.push(x0 + fx * (x1 - x0));
        gy.push(LEGEND_Y - dep);
        gz.push(z0 + fz * (z1 - z0));
        gu.push(u0 + fx * (u1 - u0));
        gv.push(v0 + fz * (v1 - v0));
      }
    }
    const idx = (i, j) => j * (N + 1) + i;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const a = idx(i, j), b = idx(i + 1, j), c = idx(i + 1, j + 1), d = idx(i, j + 1);
        for (const vi of [a, c, b, a, d, c]) {
          pos[p++] = gx[vi]; pos[p++] = gy[vi]; pos[p++] = gz[vi];
          uv[q++] = gu[vi]; uv[q++] = gv[vi];
          pc[r++] = kcx; pc[r++] = 0; pc[r++] = kcz;
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('aPartC', new THREE.BufferAttribute(pc, 3));

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 1,
    depthTest: true,
    depthWrite: false,
    alphaTest: 0.01,
    side: THREE.DoubleSide,
  });
  // 悬停键帽外推时，字符跟随所属键帽移动
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHoverC = { value: new THREE.Vector3() };
    shader.uniforms.uHoverPush = { value: 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aPartC;\nuniform vec3 uHoverC;\nuniform float uHoverPush;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 hv = aPartC.xz - uHoverC.xz;
        float hd = length(hv);
        transformed.xz += (hv / max(hd, 0.001)) * (uHoverPush * (1.0 - smoothstep(12.0, 64.0, hd)));`);
    legendState.shader = shader;
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return { mesh, mat, tex, items };
}
