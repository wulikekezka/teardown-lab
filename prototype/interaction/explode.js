/* 爆炸排布规划、材质混合与弹簧过渡动画 */
import { S, view, legendState, clamp, smooth } from '../core/state.js';

let lastAutoY = null;

/* 自动拆解方向：成对镜像的侧向层沿 ±X/±Z 分离，中轴层沿叠层轴竖直 */
export function planExplode() {
  lastAutoY = null;
  const gs = S.groups;
  if (!gs.length) return;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const G of gs) {
    const b = G.bbox;
    x0 = Math.min(x0, b.cx - b.sx / 2); x1 = Math.max(x1, b.cx + b.sx / 2);
    z0 = Math.min(z0, b.cz - b.sz / 2); z1 = Math.max(z1, b.cz + b.sz / 2);
  }
  const Cx = (x0 + x1) / 2, Cz = (z0 + z1) / 2;
  const halfX = Math.max(1e-3, (x1 - x0) / 2);
  const halfZ = Math.max(1e-3, (z1 - z0) / 2);
  const lateral = [];
  for (const G of gs) {
    if (Array.isArray(G.explodeDir) && G.explodeTravel != null) continue;
    const dx = G.bbox.cx - Cx, dz = G.bbox.cz - Cz;
    const nx = Math.abs(dx) / halfX, nz = Math.abs(dz) / halfZ;
    const useX = nx >= nz;
    const score = useX ? nx : nz;
    if (score < 0.22) continue;
    const off = useX ? dx : dz;
    const partner = gs.find((H) => {
      if (H === G || (Array.isArray(H.explodeDir) && H.explodeTravel != null)) return false;
      const o = useX ? H.bbox.cx - Cx : H.bbox.cz - Cz;
      if (Math.sign(o) !== -Math.sign(off)) return false;
      if (Math.abs(Math.abs(o) - Math.abs(off)) > Math.abs(off) * 0.35) return false;
      const sizeOk = (a, b) => Math.abs(a - b) <= Math.max(a, b, 1) * 0.35;
      return sizeOk(G.bbox.sx, H.bbox.sx) && sizeOk(G.bbox.sy, H.bbox.sy) && sizeOk(G.bbox.sz, H.bbox.sz);
    });
    if (partner) lateral.push({ G, partner, useX, sign: Math.sign(off), off: Math.abs(off) });
  }
  // 镜像对共享同一行程，避免单侧附件改变包围盒后两侧距离不一致
  const byG = new Map(lateral.map((L) => [L.G, L]));
  const used = new Set();
  const pairs = [];
  for (const L of lateral) {
    if (used.has(L.G)) continue;
    const P = byG.get(L.partner);
    if (P && !used.has(P.G)) {
      used.add(L.G); used.add(P.G);
      pairs.push({ members: [L, P], off: (L.off + P.off) / 2, useX: L.useX });
    } else {
      used.add(L.G);
      pairs.push({ members: [L], off: L.off, useX: L.useX });
    }
  }
  pairs.sort((a, b) => a.off - b.off);
  let rank = -1, prev = -Infinity;
  for (const P of pairs) {
    if (P.off - prev > 2) { rank++; prev = P.off; }
    const extent = P.useX ? halfX * 2 : halfZ * 2;
    const step = Math.min(36, Math.max(14, extent * 0.12));
    for (const L of P.members) {
      L.G.explodeDir = L.useX ? [L.sign, 0, 0] : [0, 0, L.sign];
      L.G.explodeTravel = 12 + rank * step;
    }
  }
  let cRank = 0;
  for (const G of gs) {
    if (G.explodeDir) continue;
    G.explodeDir = [0, 1, 0];
    G.explodeTravel = cRank * (S.gap || 115);
    cRank++;
  }
}

export function applyExplode() {
  const e = S.eCur;
  const p = smooth(0, 0.1, e);   // 0 = 实体装配态，1 = 完全粒子化
  const solidMix = 1 - p;
  const glow = S.glow || { halo: 0, core: 0 };
  if (legendState.mat) {
    legendState.mat.opacity = solidMix;
    legendState.mesh.visible = solidMix > 0.002;
  }
  let bottom = Infinity;
  let top = -Infinity;
  S.groups.forEach((G, i) => {
    const ei = S.layerE[i] ?? e;
    const dist = G.explodeTravel != null ? G.explodeTravel : i * (S.gap || 115);
    const dir = G.explodeDir || [0, 1, 0];
    G.wrap.position.set(dir[0] * dist * ei, dir[1] * dist * ei, dir[2] * dist * ei);
    const a = 1;
    G.alpha = a;
    G.core.material.uniforms.uOpacity.value = a * glow.core * p;
    G.halo.material.uniforms.uOpacity.value = a * glow.halo * p;
    G.core.material.uniforms.uDrift.value = 0.5 * p;
    G.halo.material.uniforms.uDrift.value = 0.5 * p;
    G.core.visible = p > 0.002;
    G.halo.visible = glow.halo > 0.001 && p > 0.004;
    // 装配态保留外壳类层；内部层隐藏，避免穿模
    const stays = !!G.visibleAtRest;
    G.solid.visible = solidMix > 0.002 && (stays || e > 0.004);
    G.solid.material.uniforms.uOpacity.value = solidMix;
    G.solid.material.depthWrite = solidMix > 0.98;
    G.wire.material.opacity = G.wireBase * (G.outer ? 1 : smooth(0, 0.08, e));
    G.wrap.visible = a > 0.02;
    bottom = Math.min(bottom, G.ymin + G.wrap.position.y);
    top = Math.max(top, G.ymax + G.wrap.position.y);
  });
  const autoY = (Number.isFinite(bottom) && Number.isFinite(top)) ? (bottom + top) * 0.5 : 0;
  if (lastAutoY === null) {
    if (!S.camTween) view.target.y = autoY;
    lastAutoY = autoY;
  } else if (Math.abs(autoY - lastAutoY) > 1e-4) {
    if (!S.camTween) view.target.y += autoY - lastAutoY;
    lastAutoY = autoY;
  }
}

/* 临界阻尼追随滑块目标值；每层刚度略不同，形成过渡错峰 */
let lastExplodeT = performance.now();
export function stepExplode(now) {
  const dt = clamp((now - lastExplodeT) / 1000, 0.001, 0.033);
  lastExplodeT = now;
  if (S.focus) return;
  const target = S.e;
  const n = S.groups.length;
  if (!n) return;
  for (let i = 0; i < n; i++) {
    const k = 130 + (i - (n - 1) / 2) * 20;
    const c = 2 * Math.sqrt(k);
    const acc = k * (target - S.layerE[i]) - c * S.layerV[i];
    S.layerV[i] += acc * dt;
    S.layerE[i] += S.layerV[i] * dt;
    if (Math.abs(target - S.layerE[i]) < 0.0006 && Math.abs(S.layerV[i]) < 0.0015) {
      S.layerE[i] = target;
      S.layerV[i] = 0;
    }
  }
  S.eCur = S.layerE[n - 1];
  applyExplode();
  window.__motion = {
    target: +S.e.toFixed(4),
    cur: +S.eCur.toFixed(4),
    layers: S.layerE.map((v) => +v.toFixed(4)),
    y: S.groups.map((G) => +G.wrap.position.y.toFixed(2)),
  };
}
