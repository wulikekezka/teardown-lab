/* 共享运行时状态、常量、零件索引与 Three.js 场景对象 */
import * as THREE from '../vendor/three.module.js';

export const DEG = Math.PI / 180;
export const U = 19.05;            // 1u 键距
export const CAP_DISH = 0.55;      // 键帽顶面中心凹陷深度
export const CAP_GRID = 4;         // 顶面凹面网格
export const GLOW_BOOST = 1.5;     // 光晕总亮度归一化系数
export const WIRE_COLOR = 0x334155;
export const WIRE_OPACITY = 0.14;

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/* 零件级数据：每个三角面记录所属零件，供拾取与零件聚焦使用 */
export const partState = { current: null, sub: null, seq: 0 };
export const PARTS = [];
export const PART_BY_ID = new Map();

export function beginPart(groupId, name, extra = {}) {
  const p = { id: ++partState.seq, groupId, name, ...extra, tris: [] };
  PARTS.push(p);
  PART_BY_ID.set(p.id, p);
  partState.current = p;
  return p;
}

export function endPart() {
  partState.current = null;
  partState.sub = null;
}

export function trisBox(tris) {
  let xmin = Infinity, xmax = -Infinity;
  let ymin = Infinity, ymax = -Infinity;
  let zmin = Infinity, zmax = -Infinity;
  for (const t of tris) {
    for (const p of [t.a, t.b, t.c]) {
      if (p[0] < xmin) xmin = p[0];
      if (p[0] > xmax) xmax = p[0];
      if (p[1] < ymin) ymin = p[1];
      if (p[1] > ymax) ymax = p[1];
      if (p[2] < zmin) zmin = p[2];
      if (p[2] > zmax) zmax = p[2];
    }
  }
  if (!isFinite(xmin)) return null;
  return {
    cx: (xmin + xmax) / 2, cy: (ymin + ymax) / 2, cz: (zmin + zmax) / 2,
    sx: xmax - xmin, sy: ymax - ymin, sz: zmax - zmin,
  };
}

export function finalizeParts() {
  for (const P of PARTS) {
    P.bbox = trisBox(P.tris);
    if (P.subs) {
      for (const s of P.subs) s.bbox = trisBox(s.tris);
    }
  }
}

/* 键帽字符图集引用（跨构建/爆炸/聚焦模块共享） */
export const legendState = { mesh: null, mat: null, shader: null };

/* 场景与渲染器（Node 离线导出资产时跳过 DOM / WebGL 初始化） */
const hasDOM = typeof document !== 'undefined';
export const canvas = hasDOM ? document.getElementById('solid') : null;
export const stage = hasDOM ? document.getElementById('stage') : null;
export const svg = hasDOM ? document.getElementById('leaders') : null;

export const renderer = hasDOM ? new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }) : null;
if (renderer) {
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
}

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(24, 1.6, 1, 6000);
export const root = new THREE.Group();
scene.add(root);

export const view = { az: -20 * DEG, el: 34 * DEG, dist: 1000, target: new THREE.Vector3(0, 20, 0) };
export const LIM = { elMin: -85 * DEG, elMax: 85 * DEG };

/* 应用状态 */
export const S = {
  template: 'tkl', accent: '#dfe7f2', blueprint: null, groups: [], e: 0, eCur: 0,
  layerE: [0, 0, 0, 0, 0], layerV: [0, 0, 0, 0, 0],
  selected: null,
  focus: null, focusT0: 0, focusAnim: 0, baseView: null, camTween: null,
  focusExitFade: null, partFocus: null, hover: null, subFocus: null,
  partQuery: '', openGroups: new Set(), closedGroups: new Set(),
  confirmed: new Set(),
  provenance: { source: 'default', input: '', model: '', colorObserved: false },
};
