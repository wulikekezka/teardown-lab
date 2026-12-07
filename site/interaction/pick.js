/* 画布指针轨道控制、射线拾取与点击分发 */
import * as THREE from '../vendor/three.module.js';
import { S, view, canvas, stage, camera, PART_BY_ID, DEG, LIM, clamp } from '../core/state.js';
import { templateSpec } from '../templates/specs.js';
import { clearHover, updateHover, enterFocus, exitFocus, enterPartFocus, exitPartFocusToLayer, exitSubFocusToPart } from './focus.js';

/* ---------------- 8. 交互 ---------------- */

let mode = null, drag = null;
const rectOf = () => canvas.getBoundingClientRect();

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (ev) => {
  try { canvas.setPointerCapture(ev.pointerId); } catch {}
  S.camTween = null;
  clearHover();
  const r = rectOf();
  const x = ev.clientX - r.left, y = ev.clientY - r.top;
  drag = { x, y, startX: x, startY: y, moved: false };
  mode = ev.button === 2 || ev.button === 1 ? 'pan' : 'orbit';
  canvas.classList.add('grabbing');
});

let hoverRaf = 0, hoverXY = null;
canvas.addEventListener('pointermove', (ev) => {
  if (!mode) {
    hoverXY = [ev.clientX, ev.clientY];
    if (!hoverRaf) {
      hoverRaf = requestAnimationFrame(() => {
        hoverRaf = 0;
        if (!mode && hoverXY) updateHover(hoverXY[0], hoverXY[1]);
      });
    }
    return;
  }
  const r = rectOf();
  const x = ev.clientX - r.left, y = ev.clientY - r.top;
  const dx = x - drag.x, dy = y - drag.y;
  if (Math.abs(x - drag.startX) > 4 || Math.abs(y - drag.startY) > 4) drag.moved = true;
  if (mode === 'orbit') {
    view.az -= dx * 0.005;
    // 归一到 -π..π，避免长按旋转后数值过大
    view.az = Math.atan2(Math.sin(view.az), Math.cos(view.az));
    view.el = clamp(view.el + dy * 0.004, LIM.elMin, LIM.elMax);
  } else {
    const wpp = (2 * view.dist * Math.tan((camera.fov * DEG) / 2)) / stage.clientHeight;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    view.target.addScaledVector(right, -dx * wpp).addScaledVector(up, dy * wpp);
  }
  drag.x = x; drag.y = y;
});

export function endDrag() {
  mode = null;
  drag = null;
  canvas.classList.remove('grabbing');
}
canvas.addEventListener('pointerup', (ev) => {
  const wasClick = !!drag && !drag.moved && ev.button === 0;
  const cx = ev.clientX, cy = ev.clientY;
  endDrag();
  if (wasClick) handleClick(cx, cy);
});
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('pointerleave', clearHover);

canvas.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  S.camTween = null;
  clearHover();
  const spec = S.spec || templateSpec(S.template);
  const minD = S.subFocus ? 4 : ((S.partFocus || (S.focusExitFade && S.focusExitFade.part)) ? 8 : (S.focus ? (spec.focusMin || 380) : (spec.viewMin || 380)));
  view.dist = clamp(view.dist * Math.exp(ev.deltaY * 0.0011), minD, 2200);
}, { passive: false });

/* 3D 点选：先用层包围盒快速剔除，再直接对低面数实体网格 G.solid 做射线拾取
 * 严禁对数十万/百万级点云 G.core 做 CPU 暴力遍历，否则点击与悬停会瞬间卡死主线程 */
const pickRay = new THREE.Raycaster();
const pickNdc = new THREE.Vector2();
const pickBox = new THREE.Box3();
const pickMin = new THREE.Vector3();
const pickMax = new THREE.Vector3();

export function pickAt(clientX, clientY) {
  const r = canvas.getBoundingClientRect();
  pickNdc.set(
    ((clientX - r.left) / r.width) * 2 - 1,
    -((clientY - r.top) / r.height) * 2 + 1
  );
  pickRay.setFromCamera(pickNdc, camera);
  let best = null, bestD = Infinity;
  const list = S.focus ? [S.focus] : S.groups;
  for (const G of list) {
    if (!G.wrap.visible || !G.solid) continue;
    if (!S.focus && !G.visibleAtRest && S.eCur <= 0.004) continue;
    // 包围盒粗检（微秒级），未命中直接跳过整个层
    const b = G.bbox;
    if (b) {
      const p = G.wrap.position;
      pickMin.set(b.cx - b.sx * 0.5 + p.x - 4, b.cy - b.sy * 0.5 + p.y - 4, b.cz - b.sz * 0.5 + p.z - 4);
      pickMax.set(b.cx + b.sx * 0.5 + p.x + 4, b.cy + b.sy * 0.5 + p.y + 4, b.cz + b.sz * 0.5 + p.z + 4);
      pickBox.set(pickMin, pickMax);
      if (!pickRay.ray.intersectsBox(pickBox)) continue;
    }
    // 即使爆炸态 G.solid.visible=false，其几何位置与点云完全重合，可直接精确拾取
    const hits = pickRay.intersectObject(G.solid, false);
    if (hits.length && hits[0].distance < bestD) {
      const pid = G.triPart ? G.triPart[hits[0].faceIndex] : -1;
      bestD = hits[0].distance;
      best = { G, part: PART_BY_ID.get(pid) || null };
    }
  }
  return best;
}

export function hitFocusMesh(clientX, clientY) {
  if (!S.partFocus) return false;
  const r = canvas.getBoundingClientRect();
  pickNdc.set(
    ((clientX - r.left) / r.width) * 2 - 1,
    -((clientY - r.top) / r.height) * 2 + 1
  );
  pickRay.setFromCamera(pickNdc, camera);
  const obj = S.subFocus ? S.subFocus.mesh : S.partFocus.wrap;
  return pickRay.intersectObject(obj, true).length > 0;
}

export function handleClick(clientX, clientY) {
  if (S.partFocus) {
    // 子件/单件聚焦：点空白逐级返回，点本体不动作
    if (S.subFocus) {
      if (!hitFocusMesh(clientX, clientY)) exitSubFocusToPart();
      return;
    }
    if (!hitFocusMesh(clientX, clientY)) exitPartFocusToLayer();
    return;
  }
  const hit = pickAt(clientX, clientY);
  if (hit) {
    if (!S.focus) {
      // 总览：先进入命中零件所在的整层
      enterFocus(hit.G);
      return;
    }
    if (hit.part && hit.G === S.focus) {
      // 整层内：点击进入单件
      enterPartFocus(hit.part, hit.G);
      return;
    }
    if (hit.G === S.focus) {
      exitFocus();
      return;
    }
  } else if (S.focus) {
    exitFocus();
  }
}

const PLAY_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M7 5v14l12-7L7 5Z"/></svg>';
const COLLAPSE_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.7"/><path d="M4 4v4.7h4.7"/></svg>';

export function syncExplodeUI(val) {
  const v = clamp(Number.isFinite(val) ? val : 0, 0, 1);
  const pct = Math.round(v * 100);
  const exp = document.getElementById('exp');
  const expv = document.getElementById('expv');
  const playBtn = document.getElementById('expPlay');
  if (exp) {
    exp.value = String(pct);
    exp.style.setProperty('--p', pct + '%');
  }
  if (expv) expv.textContent = pct + '%';
  if (playBtn) {
    const expanded = v >= 0.45;
    playBtn.innerHTML = expanded ? COLLAPSE_ICON : PLAY_ICON;
    playBtn.title = expanded ? '一键合拢为整机' : '一键展开拆解';
    playBtn.setAttribute('aria-label', playBtn.title);
  }
}

export function initExplodeSlider() {
  const exp = document.getElementById('exp');
  const playBtn = document.getElementById('expPlay');
  if (!exp) return;

  const setExplodeTarget = (val) => {
    if (S.focus) return;
    S.e = clamp(val, 0, 1);
    syncExplodeUI(S.e);
  };

  exp.addEventListener('input', (ev) => {
    setExplodeTarget(Number(ev.target.value) / 100);
  });

  if (playBtn) {
    playBtn.onclick = () => {
      if (S.focus) return;
      setExplodeTarget(S.e < 0.45 ? 0.78 : 0);
    };
  }
  syncExplodeUI(S.e);
}
