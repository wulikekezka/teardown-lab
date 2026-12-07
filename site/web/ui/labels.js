/* 3D 投影标注与引线避让 */
import * as THREE from '../vendor/three.module.js';
import { S, PARTS, camera, root, stage, svg, clamp } from '../core/state.js';

/* ---------------- 6. 标注 ---------------- */

const overlay = document.getElementById('overlay');
const NS = 'http://www.w3.org/2000/svg';
const pv = new THREE.Vector3();

export function buildLabels() {
  overlay.querySelectorAll('.callout').forEach((n) => n.remove());
  svg.innerHTML = '';
  S.groups.forEach((G) => {
    const partCount = PARTS.filter((P) => P.groupId === G.id).length;
    const el = document.createElement('div');
    el.className = 'callout';
    const kEl = document.createElement('span');
    kEl.className = 'k';
    kEl.textContent = G.name;
    const vEl = document.createElement('span');
    vEl.className = 'v';
    vEl.textContent = `共 ${partCount} 个零件`;
    el.append(kEl, vEl);
    overlay.appendChild(el);
    G.label = el;
    const ln = document.createElementNS(NS, 'polyline');
    ln.setAttribute('fill', 'none');
    ln.setAttribute('stroke', 'rgba(30,41,59,.35)');
    ln.setAttribute('stroke-width', '1');
    ln.setAttribute('stroke-dasharray', '2 3');
    svg.appendChild(ln);
    G.leader = ln;
  });
}

export function updateLabels() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (S.focus || S.focusExitFade) {
    S.groups.forEach((G) => {
      if (G.label) G.label.style.display = 'none';
      if (G.leader) G.leader.style.display = 'none';
    });
    return;
  }
  // 装配态各层重合，标注没有意义，直接隐藏
  if (S.eCur < 0.12) {
    S.groups.forEach((G) => {
      if (G.label) G.label.style.display = 'none';
      if (G.leader) G.leader.style.display = 'none';
    });
    return;
  }
  const items = [];
  S.groups.forEach((G) => {
    if (!G.label) return;
    if (!G.wrap.visible || G.alpha < 0.05) {
      G.label.style.display = 'none';
      G.leader.style.display = 'none';
      return;
    }
    const gx = G.bbox.cx + G.wrap.position.x + G.bbox.sx / 2;
    pv.set(gx + 5, (G.ymin + G.ymax) / 2 + G.wrap.position.y, G.bbox.cz + G.wrap.position.z);
    root.localToWorld(pv);
    pv.project(camera);
    if (pv.z > 1) {
      G.label.style.display = 'none';
      G.leader.style.display = 'none';
      return;
    }
    const sx = (pv.x * 0.5 + 0.5) * w;
    items.push({ G, x: sx, y: (-pv.y * 0.5 + 0.5) * h, side: sx > w * 0.5 ? 1 : -1 });
  });

  items.sort((a, b) => a.y - b.y);
  const last = { 1: -999, '-1': -999 };
  items.forEach((it) => {
    let ly = it.y - 6;
    if (ly < last[it.side] + 42) ly = last[it.side] + 42;
    it.ly = ly;
    last[it.side] = ly;
  });

  const colR = Math.max(260, w - 452);
  const colL = 248;
  items.forEach((it) => {
    const ly = clamp(it.ly, 92, h - 98);
    const right = it.side === 1;
    const colX = right ? colR : colL;
    it.G.label.style.display = 'block';
    it.G.label.style.transform = `translate(${colX}px, ${ly}px)`;
    it.G.leader.style.display = 'block';
    const endX = right ? colX - 8 : colX + 148;
    it.G.leader.setAttribute('points', `${it.x},${it.y} ${endX},${ly + 9}`);
  });
}
