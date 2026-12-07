/* 层/零件/子零件三级聚焦、子件标注与悬停斥力 */
import * as THREE from '../vendor/three.module.js';
import { S, view, stage, root, camera, legendState, PARTS, CAP_DISH, CAP_GRID, DEG, LIM, clamp, smooth } from '../core/state.js';
import { buildSolidGeometry, buildFeatureEdgeData, buildWirePositions, makeWireMat, solidMat } from '../render/solid-mat.js';
import { templateSpec } from '../templates/specs.js';
import { LEGEND_Y } from '../templates/keyboard.js';
import { tweenCamera } from './camera.js';
import { applyExplode } from './explode.js';
import { select, renderList, renderParts } from '../ui/panels.js';
import { pickAt } from './pick.js';

function escHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
}

export function setFocusUI(on, G, label) {
  const bar = document.getElementById('focusbar');
  if (bar) {
    bar.hidden = !on;
    if (on && G) {
      const nm = document.getElementById('focusname');
      if (nm) nm.innerHTML = `聚焦 · <b>${escHtml(label || G.name)}</b>`;
    }
  }
  const back = document.getElementById('focusback');
  if (back) back.textContent = S.subFocus ? '返回零件' : (S.partFocus ? '返回整层' : '返回总览');
  stage.classList.toggle('focused', on);
  document.body.classList.toggle('focused', on);
  const exp = document.getElementById('exp');
  if (exp) exp.disabled = !!on;
  const playBtn = document.getElementById('expPlay');
  if (playBtn) playBtn.disabled = !!on;
}

export function disposePart(F) {
  if (!F) return;
  root.remove(F.wrap);
  F.mesh.geometry.dispose();
  F.mat.dispose();
  F.wire.geometry.dispose();
  F.wMat.dispose();
  if (F.leg) {
    F.leg.geometry.dispose();
    F.legMat.dispose();
  }
}

export function clearPartFocus() {
  disposeSubFocus();
  if (S.partFocus) {
    disposePart(S.partFocus);
    S.partFocus = null;
  }
  disposeSubMarks();
}

function clearFocusExitFade() {
  if (S.focusExitFade && S.focusExitFade.part) {
    disposePart(S.focusExitFade.part);
  }
  S.focusExitFade = null;
}

export function resetFocusState() {
  clearHover();
  clearPartFocus();
  clearFocusExitFade();
  S.focus = null;
  S.baseView = null;
  hoverGroup = null;
  hoverT = 0;
  setFocusUI(false);
}

/* 单件聚焦时标注可以继续拆分的子零件 */
const submarksEl = document.getElementById('submarks');
let subMarks = null;

export function disposeSubMarks() {
  subMarks = null;
  if (!submarksEl) return;
  submarksEl.innerHTML = '';
  submarksEl.hidden = true;
}

export function buildSubMarks(P, G) {
  disposeSubMarks();
  if (!submarksEl || !P.subs || !P.subs.length || !G) return;
  subMarks = P.subs.map((s) => {
    const dot = document.createElement('div');
    dot.className = 'subdot';
    const lab = document.createElement('div');
    lab.className = 'sublabel';
    lab.textContent = s.name;
    lab.title = '点击聚焦该子件';
    lab.onclick = (ev) => {
      ev.stopPropagation();
      enterSubFocus(s);
    };
    submarksEl.appendChild(dot);
    submarksEl.appendChild(lab);
    return { s, dot, lab, side: 1, w: 0 };
  });
  submarksEl.hidden = false;
}

const pv = new THREE.Vector3();

export function updateSubMarks() {
  if (!subMarks || !S.partFocus) return;
  const w = stage.clientWidth, h = stage.clientHeight;
  const wrap = S.partFocus.wrap.position;
  const items = [];
  for (const M of subMarks) {
    pv.set(M.s.x + wrap.x, M.s.y + wrap.y, M.s.z + wrap.z);
    pv.project(camera);
    if (pv.z > 1) { M.dot.hidden = true; M.lab.hidden = true; continue; }
    const x = (pv.x * 0.5 + 0.5) * w;
    const y = (-pv.y * 0.5 + 0.5) * h;
    M.dot.hidden = false;
    M.lab.hidden = false;
    if (!M.w) M.w = M.lab.offsetWidth || 78;
    M.side = x > w * 0.62 ? -1 : 1;
    M.dot.style.left = x.toFixed(1) + 'px';
    M.dot.style.top = y.toFixed(1) + 'px';
    items.push({ M, x, y });
  }
  for (const side of [1, -1]) {
    const list = items.filter((it) => it.M.side === side).sort((a, b) => a.y - b.y);
    let last = -1e9;
    for (const it of list) {
      let ly = it.y;
      if (ly < last + 24) ly = last + 24;
      last = ly;
      const M = it.M;
      const lx = side === 1 ? it.x + 16 : it.x - 16 - M.w;
      M.lab.classList.toggle('left', side === -1);
      M.lab.style.left = Math.round(clamp(lx, 6, w - M.w - 6)) + 'px';
      M.lab.style.top = Math.round(clamp(ly, 18, h - 18)) + 'px';
    }
  }
}

export function buildPartLegend(item) {
  const N = CAP_GRID;
  const pos = new Float32Array(N * N * 6 * 3);
  const uv = new Float32Array(N * N * 6 * 2);
  let p = 0, q = 0;
  const gx = [], gy = [], gz = [], gu = [], gv = [];
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const fx = i / N, fz = j / N;
      const uu = fx * 2 - 1, vv = fz * 2 - 1;
      const dep = CAP_DISH * Math.max(0, 1 - (uu * uu + vv * vv));
      gx.push(item.x0 + fx * (item.x1 - item.x0));
      gy.push(LEGEND_Y - dep);
      gz.push(item.z0 + fz * (item.z1 - item.z0));
      gu.push(item.u0 + fx * (item.u1 - item.u0));
      gv.push(item.v0 + fz * (item.v1 - item.v0));
    }
  }
  const idx = (i, j) => j * (N + 1) + i;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = idx(i, j), b = idx(i + 1, j), c = idx(i + 1, j + 1), d = idx(i, j + 1);
      for (const vi of [a, c, b, a, d, c]) {
        pos[p++] = gx[vi]; pos[p++] = gy[vi]; pos[p++] = gz[vi];
        uv[q++] = gu[vi]; uv[q++] = gv[vi];
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

export function clearHover() {
  if (S.hover) {
    root.remove(S.hover.mesh);
    root.remove(S.hover.wire);
    S.hover.mesh.geometry.dispose();
    S.hover.mat.dispose();
    S.hover.wire.geometry.dispose();
    S.hover.wMat.dispose();
    if (S.hover.leg) {
      root.remove(S.hover.leg);
      S.hover.leg.geometry.dispose();
      S.hover.legMat.dispose();
    }
    S.hover = null;
  }
  const tip = document.getElementById('hovertip');
  if (tip) tip.hidden = true;
}

const hoverC = new THREE.Vector3();
const HOVER_PUSH = 7;   // 兄弟零件外推距离 mm
let hoverT = 0;         // 0..1 推散强度，平滑过渡
let hoverGroup = null;

export function buildHover(P, G) {
  clearHover();
  hoverC.set(P.bbox.cx, P.bbox.cy, P.bbox.cz);
  const baseMat = G.baseMat ?? 0;
  const geo = buildSolidGeometry(P.tris, baseMat);
  geo.translate(-P.bbox.cx, -P.bbox.cy, -P.bbox.cz);
  const mat = solidMat.clone();
  mat.uniforms.uOpacity.value = 0;
  mat.depthWrite = false;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(
    P.bbox.cx + G.wrap.position.x,
    P.bbox.cy + G.wrap.position.y,
    P.bbox.cz + G.wrap.position.z
  );
  const maxDim = Math.max(P.bbox.sx, P.bbox.sy, P.bbox.sz);
  const smax = maxDim > 60 ? 1.2 : 1.6;
  mesh.scale.setScalar(1);
  mesh.renderOrder = 30;

  const wGeo = new THREE.BufferGeometry();
  wGeo.setAttribute('position', new THREE.Float32BufferAttribute(buildWirePositions(buildFeatureEdgeData(P.tris)), 3));
  wGeo.translate(-P.bbox.cx, -P.bbox.cy, -P.bbox.cz);
  const wMat = new THREE.LineBasicMaterial({
    color: 0x8ec9ff, transparent: true, opacity: 0,
    depthTest: false, depthWrite: false,
  });
  const wire = new THREE.LineSegments(wGeo, wMat);
  wire.position.copy(mesh.position);
  wire.scale.copy(mesh.scale);
  wire.renderOrder = 31;

  // 键帽悬停预览带上自己的字符
  let leg = null, legMat = null;
  if (P.key && G.id === 'cap' && S.legendItems) {
    const item = S.legendItems.find((it) => it.key === P.key);
    if (item) {
      const lg = buildPartLegend(item);
      lg.translate(-P.bbox.cx, -P.bbox.cy, -P.bbox.cz);
      legMat = new THREE.MeshBasicMaterial({
        map: legendState.mat.map, transparent: true, opacity: 0,
        depthTest: true, depthWrite: false, alphaTest: 0.01, side: THREE.DoubleSide,
      });
      leg = new THREE.Mesh(lg, legMat);
      leg.position.copy(mesh.position);
      leg.renderOrder = 32;
      root.add(leg);
    }
  }

  root.add(mesh);
  root.add(wire);
  S.hover = { P, G, mesh, mat, wire, wMat, leg, legMat, smax, t0: performance.now() };
  const tip = document.getElementById('hovertip');
  if (tip) {
    tip.innerHTML = `<b>${escHtml(P.name)}</b><em>点击聚焦</em>`;
    tip.hidden = false;
  }
}

/* 悬停预览：平滑放大 + 兄弟零件外推，鼠标移开后一起回位 */
let lastHoverClock = performance.now();
export function stepHover(now) {
  const dt = clamp((now - lastHoverClock) / 1000, 0.001, 0.05);
  lastHoverClock = now;
  const target = (S.hover && S.focus && !S.partFocus && !S.focusExitFade) ? 1 : 0;
  const k = 1 - Math.exp(-16 * dt);
  hoverT += (target - hoverT) * k;
  if (Math.abs(target - hoverT) < 0.002) hoverT = target;

  if (S.hover) {
    const t = clamp((now - S.hover.t0) / 200, 0, 1);
    const e = t * t * (3 - 2 * t);
    const sc = 1 + (S.hover.smax - 1) * e;
    S.hover.mesh.scale.setScalar(sc);
    S.hover.wire.scale.setScalar(sc);
    S.hover.mat.uniforms.uOpacity.value = 0.9 * e;
    S.hover.wMat.opacity = 0.9 * e;
    if (S.hover.leg) {
      S.hover.leg.scale.setScalar(sc);
      S.hover.legMat.opacity = 0.9 * e;
    }
    hoverGroup = S.focus;
  }
  if (hoverGroup) {
    const push = HOVER_PUSH * hoverT;
    for (const m of [hoverGroup.core.material, hoverGroup.halo.material, hoverGroup.solid.material]) {
      // 旧缓存模块可能没有悬停外推 uniform，缺了就跳过，绝不能中断渲染循环
      if (!m.uniforms || !m.uniforms.uHoverPush || !m.uniforms.uHoverC) continue;
      m.uniforms.uHoverPush.value = push;
      m.uniforms.uHoverC.value.copy(hoverC);
    }
    if (legendState.shader && legendState.shader.uniforms.uHoverPush) {
      const isCap = hoverGroup.id === 'cap';
      legendState.shader.uniforms.uHoverPush.value = isCap ? push : 0;
      if (isCap) legendState.shader.uniforms.uHoverC.value.copy(hoverC);
    }
    if (push < 0.01 && !S.hover) hoverGroup = null;
  }
}

export function updateHover(clientX, clientY) {
  if (!S.focus || S.partFocus || S.focusExitFade) {
    clearHover();
    return;
  }
  const hit = pickAt(clientX, clientY);
  if (!hit || !hit.part || hit.G !== S.focus) {
    clearHover();
    return;
  }
  if (!S.hover || S.hover.P !== hit.part) buildHover(hit.part, hit.G);
  const tip = document.getElementById('hovertip');
  if (tip) {
    tip.style.left = `${clientX + 14}px`;
    tip.style.top = `${clientY + 14}px`;
  }
}

export function enterPartFocus(P, G) {
  if (!P || !G || !P.bbox) return;
  clearHover();
  if (!S.focus) {
    S.baseView = {
      target: view.target.clone(),
      dist: view.dist,
      az: view.az,
      el: view.el,
    };
  }
  clearPartFocus();
  const baseMat = G.baseMat ?? 0;
  const geo = buildSolidGeometry(P.tris, baseMat);
  const mat = solidMat.clone();
  mat.uniforms.uOpacity.value = 0;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 0;
  const wGeo = new THREE.BufferGeometry();
  wGeo.setAttribute('position', new THREE.Float32BufferAttribute(buildWirePositions(buildFeatureEdgeData(P.tris)), 3));
  const wMat = makeWireMat();
  wMat.opacity = 0;
  const wire = new THREE.LineSegments(wGeo, wMat);
  wire.renderOrder = 1;
  const wrap = new THREE.Group();
  wrap.position.copy(G.wrap.position);
  wrap.add(mesh);
  wrap.add(wire);
  let leg = null, legMat = null;
  if (P.key && G.id === 'cap' && S.legendItems) {
    const item = S.legendItems.find((it) => it.key === P.key);
    if (item) {
      legMat = new THREE.MeshBasicMaterial({
        map: legendState.mat.map, transparent: true, opacity: 0,
        depthTest: true, depthWrite: false, alphaTest: 0.01, side: THREE.DoubleSide,
      });
      leg = new THREE.Mesh(buildPartLegend(item), legMat);
      leg.renderOrder = 2;
      wrap.add(leg);
    }
  }
  root.add(wrap);
  S.partFocus = { P, G, wrap, mesh, mat, wire, wMat, leg, legMat };
  S.focus = G;
  S.focusT0 = performance.now();
  S.focusAnim = 0;
  clearFocusExitFade();
  if (S.selected !== G) select(G);
  else renderList();
  renderParts(G);
  setPartFocusUI(P, G);
  buildSubMarks(P, G);

  const c = new THREE.Vector3(
    P.bbox.cx + G.wrap.position.x,
    P.bbox.cy + G.wrap.position.y,
    P.bbox.cz + G.wrap.position.z
  );
  const aspect = camera.aspect || 1;
  const tanV = Math.tan((camera.fov * DEG) / 2);
  const halfMin = Math.min(
    Math.atan(tanV),
    Math.atan(tanV * aspect)
  );
  const rad = 0.5 * Math.hypot(P.bbox.sx, P.bbox.sy, P.bbox.sz);
  const fit = (rad / Math.sin(halfMin)) * 1.02;
  tweenCamera(c, clamp(fit, 8, 2200), view.az, view.el, 700);
}

/* 单件聚焦 → 回到所在整层（逐级返回） */
export function exitPartFocusToLayer() {
  if (!S.partFocus) return;
  clearHover();
  const G = S.focus;
  clearPartFocus();
  if (!G) { exitFocus(); return; }
  S.focusT0 = performance.now();
  S.focusAnim = 0;
  clearFocusExitFade();
  if (S.selected !== G) select(G); else renderParts(G);
  setFocusUI(true, G);
  const c = new THREE.Vector3(
    G.bbox.cx + G.wrap.position.x,
    G.bbox.cy + G.wrap.position.y,
    G.bbox.cz + G.wrap.position.z
  );
  const aspect = camera.aspect || 1;
  const tanV = Math.tan((camera.fov * DEG) / 2);
  const fit = Math.max(
    G.bbox.sy / (2 * tanV),
    G.bbox.sx / (2 * tanV * aspect),
    G.bbox.sz / (2 * tanV)
  ) * 1.18;
  const spec = S.spec || templateSpec(S.template);
  tweenCamera(c, clamp(fit, spec.focusMin || 380, 2200), view.az, view.el, 650);
}

export function setPartFocusUI(P, G) {
  setFocusUI(true, G, P.name);
  if (P.subs && P.subs.length) {
    const nm = document.getElementById('focusname');
    if (nm) nm.insertAdjacentHTML('beforeend', ` <em class="fsub">可继续拆分 ${P.subs.length} 项</em>`);
  }
}

export function disposeSubFocus() {
  if (!S.subFocus) return;
  const F = S.subFocus;
  if (F.mesh.parent) F.mesh.parent.remove(F.mesh);
  if (F.wire.parent) F.wire.parent.remove(F.wire);
  F.mesh.geometry.dispose();
  F.mat.dispose();
  F.wire.geometry.dispose();
  F.wMat.dispose();
  S.subFocus = null;
}

/* 子件聚焦：只显示该子件实体并推近；返回时回到整个零件 */
export function enterSubFocus(sub) {
  if (!S.partFocus || !sub || !sub.bbox || !sub.tris || !sub.tris.length) return;
  const F = S.partFocus;
  disposeSubFocus();
  const baseMat = F.G.baseMat ?? 0;
  const geo = buildSolidGeometry(sub.tris, baseMat);
  const mat = solidMat.clone();
  mat.uniforms.uOpacity.value = 0;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  const wGeo = new THREE.BufferGeometry();
  wGeo.setAttribute('position', new THREE.Float32BufferAttribute(buildWirePositions(buildFeatureEdgeData(sub.tris)), 3));
  const wMat = makeWireMat();
  wMat.opacity = 0;
  const wire = new THREE.LineSegments(wGeo, wMat);
  wire.renderOrder = 3;
  F.wrap.add(mesh);
  F.wrap.add(wire);
  F.mesh.visible = false;
  F.wire.visible = false;
  if (F.leg) F.leg.visible = false;
  disposeSubMarks();
  S.subFocus = { sub, mesh, mat, wire, wMat, t0: performance.now() };
  setFocusUI(true, F.G, `${F.P.name} · ${sub.name}`);

  const c = new THREE.Vector3(
    sub.bbox.cx + F.G.wrap.position.x,
    sub.bbox.cy + F.G.wrap.position.y,
    sub.bbox.cz + F.G.wrap.position.z
  );
  const aspect = camera.aspect || 1;
  const tanV = Math.tan((camera.fov * DEG) / 2);
  const halfMin = Math.min(Math.atan(tanV), Math.atan(tanV * aspect));
  const rad = 0.5 * Math.hypot(sub.bbox.sx, sub.bbox.sy, sub.bbox.sz);
  const fit = clamp((rad / Math.sin(halfMin)) * 1.02, 6, 2200);
  tweenCamera(c, fit, view.az, view.el, 650);
}

export function exitSubFocusToPart() {
  if (!S.subFocus) return;
  disposeSubFocus();
  const F = S.partFocus;
  if (!F) { exitFocus(); return; }
  F.mesh.visible = true;
  F.wire.visible = true;
  if (F.leg) F.leg.visible = true;
  setPartFocusUI(F.P, F.G);
  buildSubMarks(F.P, F.G);

  const c = new THREE.Vector3(
    F.P.bbox.cx + F.G.wrap.position.x,
    F.P.bbox.cy + F.G.wrap.position.y,
    F.P.bbox.cz + F.G.wrap.position.z
  );
  const aspect = camera.aspect || 1;
  const tanV = Math.tan((camera.fov * DEG) / 2);
  const halfMin = Math.min(Math.atan(tanV), Math.atan(tanV * aspect));
  const rad = 0.5 * Math.hypot(F.P.bbox.sx, F.P.bbox.sy, F.P.bbox.sz);
  const fit = clamp((rad / Math.sin(halfMin)) * 1.02, 8, 2200);
  tweenCamera(c, fit, view.az, view.el, 650);
}

export function enterFocus(G) {
  if (!G) return;
  clearHover();
  clearPartFocus();
  if (!S.focus) {
    S.baseView = {
      target: view.target.clone(),
      dist: view.dist,
      az: view.az,
      el: view.el,
    };
  }
  S.focus = G;
  S.focusT0 = performance.now();
  S.focusAnim = 0;
  clearFocusExitFade();
  if (S.selected !== G) select(G);
  else {
    renderList();
    renderParts(G);
  }
  setFocusUI(true, G);

  const c = new THREE.Vector3(
    G.bbox.cx + G.wrap.position.x,
    G.bbox.cy + G.wrap.position.y,
    G.bbox.cz + G.wrap.position.z
  );
  const aspect = camera.aspect || 1;
  const tanV = Math.tan((camera.fov * DEG) / 2);
  const fit = Math.max(
    G.bbox.sy / (2 * tanV),
    G.bbox.sx / (2 * tanV * aspect),
    G.bbox.sz / (2 * tanV)
  ) * 1.18;
  const spec = S.spec || templateSpec(S.template);
  const dist = clamp(fit, spec.focusMin || 380, 2200);
  tweenCamera(c, dist, view.az, view.el, 700);
}

export function exitFocus() {
  if (!S.focus) return;
  clearHover();
  disposeSubFocus();
  disposeSubMarks();
  const G = S.focus;
  const part = S.partFocus;
  const from = {
    target: view.target.clone(), dist: view.dist, az: view.az, el: view.el,
  };
  S.focus = null;
  S.partFocus = null;
  S.focusAnim = 0;
  S.focusExitFade = { group: G, part, t0: performance.now() };
  applyExplode();
  const base = S.baseView;
  S.baseView = null;
  if (base) tweenCamera(base.target, base.dist, base.az, base.el, 650, from);
  setFocusUI(false);
  if (S.selected) select(S.selected);
  else renderList();
}

export function toggleFocus(G) {
  if (S.focus === G) {
    if (S.subFocus) exitSubFocusToPart();
    else if (S.partFocus) exitPartFocusToLayer();
    else exitFocus();
  } else {
    enterFocus(G);
  }
}

export function stepFocus(now) {
  if (!S.focus) return;
  const G = S.focus;
  const part = S.partFocus;
  let t = clamp((now - S.focusT0) / 320, 0, 1);
  t = t * t * (3 - 2 * t);
  S.focusAnim = t;

  const p = smooth(0, 0.1, S.eCur);
  const otherA = 1 - t;
  const glow = S.glow || { halo: 0, core: 0 };

  if (part) {
    part.mat.uniforms.uOpacity.value = t;
    part.mat.depthWrite = true;
    part.wMat.opacity = 0.10 * t;
    part.wire.visible = !S.subFocus;
    if (part.legMat) part.legMat.opacity = t;
    part.wrap.visible = true;
    G.core.visible = false;
    G.halo.visible = false;
    G.solid.visible = false;
    G.wire.visible = false;
    G.wrap.visible = false;
  } else {
    const baseSolid = (G.visibleAtRest || S.eCur > 0.004) ? (1 - p) : 0;
    const solidNow = baseSolid + (1 - baseSolid) * t;
    G.core.material.uniforms.uOpacity.value = glow.core * p * (1 - t);
    G.halo.material.uniforms.uOpacity.value = glow.halo * p * (1 - t);
    G.core.visible = p > 0.002 && (1 - t) > 0.002;
    G.halo.visible = glow.halo > 0.001 && p > 0.004 && (1 - t) > 0.004;
    G.solid.visible = true;
    G.solid.material.uniforms.uOpacity.value = solidNow;
    G.solid.material.depthWrite = true;
    G.wire.visible = true;
    G.wire.material.opacity = 0.10 * t * (1 - 0.9 * hoverT);
    G.wrap.visible = true;
  }

  if (legendState.mat) {
    if (part) {
      legendState.mat.opacity = 0;
      legendState.mesh.visible = false;
    } else if (G.id === 'cap') {
      legendState.mat.opacity = Math.max(1 - p, t);
      legendState.mesh.visible = legendState.mat.opacity > 0.002;
    } else {
      legendState.mat.opacity = (1 - p) * otherA;
      legendState.mesh.visible = legendState.mat.opacity > 0.002;
    }
  }
  S.groups.forEach((H) => {
    if (H === G) return;
    const hBaseSolid = (H.visibleAtRest || S.eCur > 0.004) ? (1 - p) : 0;
    H.core.material.uniforms.uOpacity.value = glow.core * p * otherA;
    H.halo.material.uniforms.uOpacity.value = glow.halo * p * otherA;
    H.core.material.uniforms.uDrift.value = 0.5 * p;
    H.halo.material.uniforms.uDrift.value = 0.5 * p;
    H.core.visible = p > 0.002 && otherA > 0.002;
    H.halo.visible = glow.halo > 0.001 && p > 0.004 && otherA > 0.004;
    H.solid.material.uniforms.uOpacity.value = hBaseSolid * otherA;
    H.solid.material.depthWrite = false;
    H.solid.visible = (hBaseSolid * otherA) > 0.002;
    H.wire.material.opacity = H.wireBase * (H.outer ? 1 : smooth(0, 0.08, S.eCur)) * otherA;
    H.wire.visible = otherA > 0.002;
    H.wrap.visible = otherA > 0.002;
  });
}

/* 退出聚焦：其余层 320ms 淡入，被聚焦层从实体淡回原表示 */
export function stepFocusExit(now) {
  const F = S.focusExitFade;
  if (!F) return;
  let t = clamp((now - F.t0) / 320, 0, 1);
  t = t * t * (3 - 2 * t);
  const p = smooth(0, 0.1, S.eCur);
  const G = F.group;
  const part = F.part;
  const glow = S.glow || { halo: 0, core: 0 };
  S.groups.forEach((H) => {
    const hBaseSolid = (H.visibleAtRest || S.eCur > 0.004) ? (1 - p) : 0;
    const baseCore = glow.core * p;
    const baseHalo = glow.halo * p;
    const baseWire = H.wireBase * (H.outer ? 1 : smooth(0, 0.08, S.eCur));
    H.core.material.uniforms.uOpacity.value = baseCore * t;
    H.halo.material.uniforms.uOpacity.value = baseHalo * t;
    H.core.visible = p > 0.002 && t > 0.002;
    H.halo.visible = glow.halo > 0.001 && p > 0.004 && t > 0.004;
    if (H === G) {
      H.solid.material.uniforms.uOpacity.value = 1 + (hBaseSolid - 1) * t;
      H.solid.visible = true;
      H.wire.material.opacity = 0.10 + (baseWire - 0.10) * t;
      H.wire.visible = true;
      H.wrap.visible = true;
    } else {
      H.solid.material.uniforms.uOpacity.value = hBaseSolid * t;
      H.solid.visible = (hBaseSolid * t) > 0.002;
      H.wire.material.opacity = baseWire * t;
      H.wire.visible = t > 0.002;
      H.wrap.visible = t > 0.002;
    }
    H.solid.material.depthWrite = false;
  });
  if (part) {
    part.mat.uniforms.uOpacity.value = 1 - t;
    part.wMat.opacity = 0.10 * (1 - t);
    if (part.legMat) part.legMat.opacity = 1 - t;
    part.wrap.visible = t < 0.999;
  }
  if (legendState.mat) {
    if (part) {
      legendState.mat.opacity = 0;
      legendState.mesh.visible = false;
    } else {
      const baseLegend = 1 - p;
      legendState.mat.opacity = G.id === 'cap' ? 1 + (baseLegend - 1) * t : baseLegend * t;
      legendState.mesh.visible = legendState.mat.opacity > 0.002;
    }
  }
  if (t >= 1) {
    clearFocusExitFade();
    applyExplode();
  }
}

window.__focusState = () => ({
  focus: S.focus ? S.focus.id : null,
  exiting: !!S.focusExitFade,
  part: S.partFocus ? S.partFocus.P.name : null,
  sub: S.subFocus ? S.subFocus.sub.name : null,
  groups: S.groups.map((H) => ({
    id: H.id,
    vis: H.wrap.visible,
    core: +H.core.material.uniforms.uOpacity.value.toFixed(3),
    solid: +H.solid.material.uniforms.uOpacity.value.toFixed(3),
    wire: +H.wire.material.opacity.toFixed(3),
  })),
});

window.__hoverState = () => ({
  hover: !!S.hover,
  t: +hoverT.toFixed(3),
  push: S.focus ? +S.focus.solid.material.uniforms.uHoverPush.value.toFixed(2) : 0,
  c: S.focus ? S.focus.solid.material.uniforms.uHoverC.value.toArray().map((v) => +v.toFixed(1)) : null,
});

/* 开发工具：导出当前头戴式模板的结构与三角面，供生成占位 GLB/manifest */
window.__exportOver = (groupId) => {
  if (S.template !== 'over') return null;
  if (!groupId) {
    return {
      W: S.size.w, D: S.size.d,
      spec: {
        gap: S.spec.gap, viewDist: S.spec.viewDist, viewMin: S.spec.viewMin,
        focusMin: S.spec.focusMin, totalPoints: S.spec.totalPoints, defaultGroup: S.spec.defaultGroup,
      },
      groups: S.spec.groups.map((g) => ({ ...g })),
      groupIds: S.spec.groups.map((g) => g.id),
    };
  }
  const r4 = (v) => +v.toFixed(3);
  const G = S.groups.find((q) => q.id === groupId);
  const nArr = G && G.solid.geometry.attributes.aNormal ? G.solid.geometry.attributes.aNormal.array : null;
  let gi = 0;
  return PARTS.filter((p) => p.groupId === groupId).map((p) => ({
    name: p.name, group: p.groupId,
    subs: (p.subs || []).map((s) => ({ name: s.name, x: s.x, y: s.y, z: s.z })),
    tris: p.tris.map((t) => {
      let n;
      if (nArr) {
        n = [];
        for (let k = 0; k < 3; k++) {
          n.push([
            +nArr[gi * 9 + k * 3].toFixed(4),
            +nArr[gi * 9 + k * 3 + 1].toFixed(4),
            +nArr[gi * 9 + k * 3 + 2].toFixed(4),
          ]);
        }
      }
      gi++;
      return {
        a: t.a.map(r4), b: t.b.map(r4), c: t.c.map(r4),
        m: t.mat ?? 0,
        col: [+t.col.r.toFixed(4), +t.col.g.toFixed(4), +t.col.b.toFixed(4)],
        n,
        sub: (p.subs || []).find((s) => s.tris.includes(t))?.name || null,
      };
    }),
  }));
};

export function initFocusControls() {
  const focusBackBtn = document.getElementById('focusback');
  if (focusBackBtn) {
    focusBackBtn.onclick = () => {
      if (S.subFocus) exitSubFocusToPart();
      else if (S.partFocus) exitPartFocusToLayer();
      else exitFocus();
    };
  }
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    const cadModal = document.getElementById('cadModal');
    if (cadModal && !cadModal.hidden) return;
    const tplField = document.getElementById('templateField');
    if (tplField && !tplField.hidden) {
      document.getElementById('tplClose')?.click();
      return;
    }
    const wizField = document.getElementById('wizardField');
    if (wizField && !wizField.hidden) {
      document.getElementById('wizClose')?.click();
      return;
    }
    if (S.focus) {
      if (S.subFocus) exitSubFocusToPart();
      else if (S.partFocus) exitPartFocusToLayer();
      else exitFocus();
    }
  });
}
