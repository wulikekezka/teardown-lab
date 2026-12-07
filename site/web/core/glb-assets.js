/* 通用 CAD GLB + Manifest 资产管线（支持鼠标 sym/ergo 与三款耳机 over/tws/in；键盘保持参数化不动） */
import * as THREE from '../vendor/three.module.js';
import { parseGLB } from './glb.js';
import { TEMPLATES } from '../templates/specs.js';
import { PARTS, partState, beginPart, endPart, finalizeParts } from './state.js';
import { tri } from './geom.js';

export const GLB_ASSETS = {
  sym:        { glb: './assets/mouse-sym.glb?v=2',  manifest: './assets/mouse-sym.manifest.json?v=2',  device: 'mouse' },
  ergo:       { glb: './assets/mouse-ergo.glb?v=2', manifest: './assets/mouse-ergo.manifest.json?v=2', device: 'mouse' },
  over:       { glb: './assets/over-hp.glb?v=7',    manifest: './assets/over-hp.manifest.json?v=5',    device: 'headphone' },
  tws:        { glb: './assets/tws-hp.glb?v=2',     manifest: './assets/tws-hp.manifest.json?v=2',     device: 'headphone' },
  in:         { glb: './assets/in-hp.glb?v=2',      manifest: './assets/in-hp.manifest.json?v=2',      device: 'headphone' },
  smartphone: { glb: './assets/smartphone.glb?v=1', manifest: './assets/smartphone.manifest.json?v=1', device: 'smartphone' },
  gamepad:    { glb: './assets/gamepad.glb?v=1',    manifest: './assets/gamepad.manifest.json?v=1',    device: 'gamepad' },
  powerbank:  { glb: './assets/powerbank.glb?v=1',  manifest: './assets/powerbank.manifest.json?v=1',  device: 'powerbank' },
  smartwatch: { glb: './assets/smartwatch.glb?v=1', manifest: './assets/smartwatch.manifest.json?v=1', device: 'smartwatch' },
  hairdryer:  { glb: './assets/hairdryer.glb?v=1',  manifest: './assets/hairdryer.manifest.json?v=1',  device: 'hairdryer' },
  camera:     { glb: './assets/camera.glb?v=1',     manifest: './assets/camera.manifest.json?v=1',     device: 'camera' },
};

const GLB_MAT_IDS = {
  plastic: 0,
  leather: 0,
  metal: 1,
  aluminum: 1,
  stainless: 1,
  pcb: 2,
  soldermask_green_matte: 2,
  black: 3,
  mold_compound_black: 3,
  ceramic: 4,
  silk: 5,
  copper: 6,
  gold: 6,
};

const cache = new Map();
const pending = new Map();

export const forceProcedural = () => (typeof location !== 'undefined') && new URLSearchParams(location.search).has('noglb');

export function hasGlbAsset(t) {
  return !!GLB_ASSETS[t] && !forceProcedural();
}

export function getGlbAsset(t) {
  return cache.get(t) || null;
}

export async function ensureTemplateReady(t, timeoutMs = 25000) {
  if (!hasGlbAsset(t) || cache.has(t)) return;
  if (!pending.has(t)) {
    const cfg = GLB_ASSETS[t];
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const prom = Promise.all([
      fetch(cfg.glb, { signal: ctrl.signal }).then((r) => { if (!r.ok) throw new Error('GLB ' + r.status); return r.arrayBuffer(); }),
      fetch(cfg.manifest, { signal: ctrl.signal }).then((r) => { if (!r.ok) throw new Error('manifest ' + r.status); return r.json(); }),
    ]).then(([buf, man]) => {
      clearTimeout(timer);
      const parsed = parseGLB(buf);
      const spec = TEMPLATES[t];
      if (spec) {
        if (man.groups && man.groups.length) spec.groups = man.groups;
        const ms = man.meta && man.meta.spec;
        if (ms) {
          if (ms.gap != null) spec.gap = ms.gap;
          if (ms.viewDist != null) spec.viewDist = ms.viewDist;
          if (ms.viewMin != null) spec.viewMin = ms.viewMin;
          if (ms.focusMin != null) spec.focusMin = ms.focusMin;
          if (ms.totalPoints != null) spec.totalPoints = ms.totalPoints;
          if (ms.defaultGroup) spec.defaultGroup = ms.defaultGroup;
          if (ms.targetZ != null) spec.targetZ = ms.targetZ;
        }
      }
      const asset = { parsed, manifest: man, device: cfg.device };
      cache.set(t, asset);
      return asset;
    }).catch((err) => {
      clearTimeout(timer);
      console.warn(`[glb] ${t} asset unavailable, fallback to procedural:`, err);
      pending.delete(t);
    });
    pending.set(t, prom);
  }
  await pending.get(t);
}

export function buildFromGLB(asset, variant, accent) {
  const { parsed, manifest, device } = asset;
  const T = {};
  for (const g of manifest.groups) T[g.id] = [];
  const byName = new Map(parsed.nodes.map((n) => [n.name, n]));
  const matMap = { ...GLB_MAT_IDS, ...(manifest.materials || {}) };

  // 仅当用户指定了非默认主题色时对壳体节点染色；默认 #dfe7f2 保留 CAD 原生工业材质配色
  const isCustomAccent = !!(accent && accent.toLowerCase() !== '#dfe7f2');
  const cAccent = isCustomAccent ? new THREE.Color(accent) : null;

  const fit = (manifest.meta && manifest.meta.fit) || { scale: 1, offset: [0, 0, 0], rotYDeg: 0 };
  const sc = fit.scale || 1;
  const ox = fit.offset ? fit.offset[0] : 0;
  const oy = fit.offset ? fit.offset[1] : 0;
  const oz = fit.offset ? fit.offset[2] : 0;
  const rad = ((fit.rotYDeg || 0) * Math.PI) / 180;
  const cy = Math.cos(rad), sy = Math.sin(rad);

  const xfPt = (p) => {
    const x = p[0] * sc, y = p[1] * sc, z = p[2] * sc;
    return [x * cy + z * sy + ox, y + oy, -x * sy + z * cy + oz];
  };
  const xfNrm = (n) => [n[0] * cy + n[2] * sy, n[1], -n[0] * sy + n[2] * cy];

  const addNodeTris = (list, nodeName, accentMul) => {
    const nd = byName.get(nodeName);
    if (!nd) return;
    const accentCol = (cAccent && accentMul)
      ? (accentMul === 1 ? cAccent.clone() : cAccent.clone().multiplyScalar(accentMul))
      : null;
    for (const tr of nd.tris) {
      const col = accentCol || new THREE.Color(tr.col[0], tr.col[1], tr.col[2]);
      const mat = matMap[tr.mat] ?? 0;
      const normals = tr.n ? [xfNrm(tr.n[0]), xfNrm(tr.n[1]), xfNrm(tr.n[2])] : null;
      tri(list, xfPt(tr.a), xfPt(tr.b), xfPt(tr.c), col, mat, false, normals);
    }
  };

  for (const part of manifest.parts) {
    const subNodeSet = new Set();
    const subs = (part.subs || []).map((sb) => {
      const sNodes = sb.nodes ? sb.nodes.slice() : (sb.node ? [sb.node] : []);
      sNodes.forEach((sn) => subNodeSet.add(sn));
      return {
        name: sb.name,
        nodes: sNodes,
        x: sb.x == null ? undefined : sb.x * sc + ox,
        y: sb.y == null ? undefined : sb.y * sc + oy,
        z: sb.z == null ? undefined : sb.z * sc + oz,
        tris: [],
      };
    });
    const accentNodeSet = part.accentNodes ? new Set(part.accentNodes) : null;
    const mulFor = (nodeName) => {
      if (!part.accent) return 0;
      if (accentNodeSet) return accentNodeSet.has(nodeName) ? part.accent : 0;
      return part.accent;
    };

    const mainNodes = (part.nodes ? part.nodes : (part.node ? [part.node] : []))
      .filter((nn) => !subNodeSet.has(nn));

    const extra = {};
    if (subs.length) extra.subs = subs;
    if (part.edu) extra.edu = part.edu;
    beginPart(part.group, part.name, extra);
    partState.sub = null;
    for (const nn of mainNodes) addNodeTris(T[part.group], nn, mulFor(nn));
    for (const sb of subs) {
      partState.sub = sb;
      for (const sn of sb.nodes) addNodeTris(T[part.group], sn, mulFor(sn));
    }
    partState.sub = null;
    endPart();
  }

  finalizeParts();
  for (const P of PARTS) {
    if (!P.subs) continue;
    for (const sb of P.subs) {
      if (!sb.bbox) continue;
      if (sb.x === undefined) { sb.x = sb.bbox.cx; sb.y = sb.bbox.cy; sb.z = sb.bbox.cz; }
    }
  }
  return {
    T,
    m: { device: device || 'headphone', variant },
    W: (manifest.meta && manifest.meta.W) || 120,
    D: (manifest.meta && manifest.meta.D) || 100,
  };
}
