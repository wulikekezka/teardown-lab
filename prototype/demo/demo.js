/* Blender 接入方式示例：同一资产，两种装载路径，统一的点云渲染 */
import * as THREE from '../vendor/three.module.js';
import { makeGlow } from '../render/glow.js';

const canvas = document.getElementById('c');
const stage = document.getElementById('stage');
const statsEl = document.getElementById('stats');
const statline = document.getElementById('statline');
const partsEl = document.getElementById('parts');
const explodeEl = document.getElementById('explode');
const fileEl = document.getElementById('file');
const dropEl = document.getElementById('drop');
const szA = document.getElementById('szA');
const szB = document.getElementById('szB');

const MATERIALS = {
  plastic: '#c9ced6',
  leather: '#2b2d31',
  driver: '#5a616b',
  mesh: '#8a929b',
  metal: '#aeb8c4',
};
const PTS = 120000;
const HALO_SIZE = 5.6;
const HALO_OPACITY = 0.016;
const CORE_SIZE = 1.55;
const CORE_OPACITY = 0.1;

const haloMat = makeGlow({ size: HALO_SIZE, soft: 0.02, hot: 0, opacity: HALO_OPACITY, depthWrite: false, theme: 'dark' });
haloMat.uniforms.uDrift.value = 0.16;
haloMat.uniforms.uTintMix.value = 0.1;
const coreMat = makeGlow({ size: CORE_SIZE, soft: 0.95, hot: 0.06, opacity: CORE_OPACITY, depthWrite: true, theme: 'dark' });
coreMat.uniforms.uDrift.value = 0.16;
coreMat.uniforms.uTintMix.value = 0.06;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setClearColor(0x05070a, 1);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(24, 1.6, 1, 8000);
const root = new THREE.Group();
scene.add(root);

const view = { target: new THREE.Vector3(0, 10, 0), dist: 600, az: -62 * Math.PI / 180, el: 22 * Math.PI / 180 };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

let loaded = null;   // { mode, parts, size, ms }
let selected = -1;

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
window.addEventListener('resize', resize);
resize();

function updateCamera() {
  const d = view.dist;
  camera.position.set(
    view.target.x + d * Math.cos(view.el) * Math.sin(view.az),
    view.target.y + d * Math.sin(view.el),
    view.target.z + d * Math.cos(view.el) * Math.cos(view.az)
  );
  camera.lookAt(view.target);
}

/* ---------------- 解析 ---------------- */

function readAccessor(json, bin, index) {
  const a = json.accessors[index];
  const bv = json.bufferViews[a.bufferView];
  const comps = a.type === 'VEC3' ? 3 : a.type === 'VEC2' ? 2 : a.type === 'VEC4' ? 4 : 1;
  const compSize = a.componentType === 5126 ? 4 : a.componentType === 5125 ? 4 : a.componentType === 5123 ? 2 : 1;
  const stride = bv.byteStride || comps * compSize;
  const base = bin.byteOffset + (bv.byteOffset || 0) + (a.byteOffset || 0);
  const dv = new DataView(bin.buffer, base, a.count * stride);
  if (a.componentType === 5126) {
    const out = new Float32Array(a.count * comps);
    for (let i = 0; i < a.count; i++) {
      for (let c = 0; c < comps; c++) out[i * comps + c] = dv.getFloat32(i * stride + c * 4, true);
    }
    return { arr: out, comps, count: a.count };
  }
  if (a.componentType === 5125) {
    const out = new Uint32Array(a.count);
    for (let i = 0; i < a.count; i++) out[i] = dv.getUint32(i * stride, true);
    return { arr: out, comps: 1, count: a.count };
  }
  if (a.componentType === 5123) {
    const out = new Uint16Array(a.count);
    for (let i = 0; i < a.count; i++) out[i] = dv.getUint16(i * stride, true);
    return { arr: out, comps: 1, count: a.count };
  }
  const out = new Uint8Array(a.count);
  for (let i = 0; i < a.count; i++) out[i] = dv.getUint8(i * stride);
  return { arr: out, comps: 1, count: a.count };
}

function hexOfBase(base, materialName) {
  if (MATERIALS[materialName]) return MATERIALS[materialName];
  if (!base) return '#c9ced6';
  const h = base.slice(0, 3).map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
  return '#' + h;
}

function parseGLB(buffer) {
  const dv = new DataView(buffer);
  if (buffer.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('不是有效的 GLB 文件');
  const total = dv.getUint32(8, true);
  let off = 12, json = null, bin = null;
  while (off < total) {
    const len = dv.getUint32(off, true);
    const type = dv.getUint32(off + 4, true);
    const start = off + 8;
    const chunk = new Uint8Array(buffer, start, len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
    else if (type === 0x004e4942) bin = chunk;
    off = start + len;
  }
  if (!json) throw new Error('GLB 缺少 JSON 块');
  if (json.extensionsRequired && (json.extensionsRequired.includes('KHR_draco_mesh_compression') || json.extensionsRequired.includes('EXT_meshopt_compression'))) {
    throw new Error('示例解析器不支持 Draco / Meshopt，请在 Blender 导出未压缩 GLB');
  }
  const parts = [];
  const sceneDef = json.scenes && json.scenes[json.scene || 0];
  const roots = sceneDef && sceneDef.nodes ? sceneDef.nodes : (json.nodes || []).map((_, i) => i);
  const visit = (idx, parent) => {
    const n = json.nodes[idx];
    if (!n) return;
    const local = new THREE.Matrix4();
    if (n.matrix) local.fromArray(n.matrix);
    else {
      local.compose(
        new THREE.Vector3().fromArray(n.translation || [0, 0, 0]),
        new THREE.Quaternion().fromArray(n.quaternion || [0, 0, 0, 1]),
        new THREE.Vector3().fromArray(n.scale || [1, 1, 1])
      );
    }
    const world = parent.clone().multiply(local);
    if (n.mesh !== undefined) {
      const mesh = json.meshes[n.mesh];
      for (let pi = 0; pi < mesh.primitives.length; pi++) {
        const prim = mesh.primitives[pi];
        if (!prim.attributes || prim.attributes.POSITION === undefined) continue;
        const posA = readAccessor(json, bin, prim.attributes.POSITION);
        const idxA = prim.indices !== undefined ? readAccessor(json, bin, prim.indices) : null;
        const mat = prim.material !== undefined ? json.materials[prim.material] : null;
        const matName = (mat && mat.name) || 'plastic';
        const base = mat && mat.pbrMetallicRoughness && mat.pbrMetallicRoughness.baseColorFactor;
        const count = idxA ? idxA.count : posA.count;
        const tris = new Float32Array(Math.floor(count / 3) * 9);
        const v = new THREE.Vector3();
        let o = 0;
        for (let t = 0; t < count; t++) {
      const vi = idxA ? idxA.arr[t] : t;
          v.set(posA.arr[vi * 3], posA.arr[vi * 3 + 1], posA.arr[vi * 3 + 2]).applyMatrix4(world);
          tris[o++] = v.x; tris[o++] = v.y; tris[o++] = v.z;
        }
        parts.push({
          name: (n.name || mesh.name || 'part') + (mesh.primitives.length > 1 ? ' · ' + pi : ''),
          material: matName,
          color: hexOfBase(base, matName),
          positions: tris,
        });
      }
    }
    for (const ch of n.children || []) visit(ch, world);
  };
  for (const r of roots) visit(r, new THREE.Matrix4());
  if (!parts.length) throw new Error('GLB 中没有可用的网格');
  return parts;
}

async function loadGLB(url, label) {
  const t0 = performance.now();
  const res = await fetch(url);
  const buffer = await res.arrayBuffer();
  const parts = parseGLB(buffer);
  mount(parts, label, buffer.byteLength, performance.now() - t0);
  return buffer.byteLength;
}

async function loadJSON(url, label) {
  const t0 = performance.now();
  const text = await (await fetch(url)).text();
  const data = JSON.parse(text);
  const parts = data.parts.map((p) => ({
    name: p.name,
    material: p.material,
    color: MATERIALS[p.material] || p.color || '#c9ced6',
    positions: new Float32Array(p.positions),
  }));
  mount(parts, label, new Blob([text]).size, performance.now() - t0);
  return new Blob([text]).size;
}

/* ---------------- 采样与挂载 ---------------- */

const L = new THREE.Vector3(0.46, 0.74, 0.49);
const EXPLODE_PLAN = {
  '罩壳': { dir: [0, 0, 0], dist: 0 },
  '耳垫': { dir: [-1, 0.22, 0.15], dist: 42 },
  '单元': { dir: [0.15, 0.35, 1], dist: 30 },
  '喇叭网': { dir: [0, 0.95, 0.45], dist: 26 },
  '支架': { dir: [0, 1, 0], dist: 34 },
};

function clearScene() {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
  });
  while (root.children.length) root.remove(root.children[0]);
  selected = -1;
  partsEl.innerHTML = '';
}

function mount(parts, label, size, ms) {
  clearScene();
  explodeEl.value = '0';
  let totalArea = 0;
  const items = [];
  for (const p of parts) {
    const pos = p.positions;
    const nt = Math.floor(pos.length / 9);
    const areas = new Float32Array(nt);
    let area = 0;
    for (let t = 0; t < nt; t++) {
      const i = t * 9;
      const ax = pos[i], ay = pos[i + 1], az = pos[i + 2];
      const ux = pos[i + 3] - ax, uy = pos[i + 4] - ay, uz = pos[i + 5] - az;
      const vx = pos[i + 6] - ax, vy = pos[i + 7] - ay, vz = pos[i + 8] - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const a = 0.5 * Math.hypot(nx, ny, nz);
      areas[t] = a;
      area += a;
    }
    totalArea += area;
    items.push({ p, pos, nt, areas, area });
  }
  const list = [];
  let assigned = 0;
  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    let count = Math.max(2500, Math.round((it.area / (totalArea || 1)) * PTS));
    if (k === items.length - 1) count = Math.max(500, PTS - assigned);
    assigned += count;
    list.push({ ...it, count });
  }
  const sum = assigned;

  const groups = [];
  for (const it of list) {
    const { p, pos, nt, areas, count } = it;
    const cum = new Float32Array(nt);
    let acc = 0;
    for (let t = 0; t < nt; t++) { acc += areas[t]; cum[t] = acc; }
    const base = new THREE.Color(p.color);
    const geo = new THREE.BufferGeometry();
    const pp = new Float32Array(count * 3);
    const cc = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = Math.random() * acc;
      let lo = 0, hi = nt - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; }
      const t = Math.min(lo, nt - 1);
      const o = t * 9;
      const ax = pos[o], ay = pos[o + 1], az = pos[o + 2];
      const ux = pos[o + 3] - ax, uy = pos[o + 4] - ay, uz = pos[o + 5] - az;
      const vx = pos[o + 6] - ax, vy = pos[o + 7] - ay, vz = pos[o + 8] - az;
      let p1 = Math.random(), p2 = Math.random();
      if (p1 + p2 > 1) { p1 = 1 - p1; p2 = 1 - p2; }
      const w0 = 1 - p1 - p2;
      const x = ax * w0 + pos[o + 3] * p1 + pos[o + 6] * p2;
      const y = ay * w0 + pos[o + 4] * p1 + pos[o + 7] * p2;
      const z = az * w0 + pos[o + 5] * p1 + pos[o + 8] * p2;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      const lam = Math.abs((nx * L.x + ny * L.y + nz * L.z) / nl);
      const shade = (0.30 + 0.82 * Math.pow(lam, 0.8)) * (0.80 + Math.random() * 0.4);
      pp[i * 3] = x; pp[i * 3 + 1] = y; pp[i * 3 + 2] = z;
      cc[i * 3] = base.r * shade; cc[i * 3 + 1] = base.g * shade; cc[i * 3 + 2] = base.b * shade;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pp, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(cc, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(count).map(() => Math.random()), 1));
    const halo = new THREE.Points(geo, haloMat);
    const core = new THREE.Points(geo, coreMat);
    halo.frustumCulled = false;
    core.frustumCulled = false;
    const g = new THREE.Group();
    g.add(halo);
    g.add(core);
    root.add(g);
    groups.push({ g, name: p.name, count, material: p.material });
  }

  // 相机取景
  const box = new THREE.Box3();
  for (const it of items) {
    const pos = it.pos;
    for (let i = 0; i < pos.length; i += 3) box.expandByPoint(new THREE.Vector3(pos[i], pos[i + 1], pos[i + 2]));
  }
  const c = box.getCenter(new THREE.Vector3());
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  view.target.copy(c);
  view.dist = (sphere.radius / Math.sin((camera.fov * Math.PI / 180) / 2)) * 1.55;
  view.az = -62 * Math.PI / 180;
  view.el = 22 * Math.PI / 180;

  const tris = items.reduce((a, b) => a + b.nt, 0);
  loaded = { mode: label, parts: groups, size, ms, tris, points: sum };
  statsEl.innerHTML = `<b>${label}</b> · ${(size / 1024).toFixed(1)} KB<br/>加载 ${ms.toFixed(0)} ms · ${tris.toLocaleString()} 三角面<br/>${groups.length} 个零件 · ${(sum / 1000).toFixed(0)}k 点`;
  statline.textContent = `${label} · ${(size / 1024).toFixed(1)} KB · ${ms.toFixed(0)} ms · ${groups.length} 零件`;

  partsEl.innerHTML = '';
  groups.forEach((gr, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pitem';
    b.innerHTML = `<span>${gr.name}<small style="color:var(--dim2)"> · ${gr.material}</small></span><span>${(gr.count / 1000).toFixed(1)}k</span>`;
    b.onclick = () => {
      if (selected === i) selected = -1;
      else selected = i;
      groups.forEach((q, j) => { q.g.visible = selected < 0 || j === selected; });
      [...partsEl.children].forEach((q, j) => q.classList.toggle('on', j === selected));
    };
    partsEl.appendChild(b);
  });
}

/* ---------------- 爆炸 ---------------- */

function applyExplode() {
  if (!loaded) return;
  const e = Number(explodeEl.value) / 100;
  loaded.parts.forEach((gr, i) => {
    let plan = EXPLODE_PLAN[gr.name];
    if (!plan) {
      const ang = i * 2.399;
      plan = { dir: [Math.cos(ang) * 0.55, 1, Math.sin(ang) * 0.55], dist: 20 + i * 14 };
    }
    gr.g.position.set(plan.dir[0] * plan.dist * e, plan.dir[1] * plan.dist * e, plan.dir[2] * plan.dist * e);
  });
}
explodeEl.addEventListener('input', applyExplode);

/* ---------------- 交互 ---------------- */

let drag = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (ev) => {
  canvas.setPointerCapture(ev.pointerId);
  drag = { x: ev.clientX, y: ev.clientY, pan: ev.button === 2 || ev.button === 1 };
  canvas.classList.add('grabbing');
});
canvas.addEventListener('pointermove', (ev) => {
  if (!drag) return;
  const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
  drag.x = ev.clientX; drag.y = ev.clientY;
  if (drag.pan) {
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1);
    const k = view.dist * 0.0016;
    view.target.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
  } else {
    view.az -= dx * 0.006;
    view.el = clamp(view.el + dy * 0.006, -1.3, 1.3);
  }
});
const endDrag = () => { drag = null; canvas.classList.remove('grabbing'); };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  view.dist = clamp(view.dist * Math.exp(ev.deltaY * 0.0011), 30, 6000);
}, { passive: false });

/* ---------------- 装载入口 ---------------- */

document.getElementById('loadA').onclick = async () => {
  try { const size = await loadGLB('./asset.glb', '方案 A · GLB'); szA.textContent = (size / 1024).toFixed(1) + ' KB'; }
  catch (e) { statsEl.innerHTML = `<span class="warn">GLB 加载失败：${e.message}</span>`; }
};
document.getElementById('loadB').onclick = async () => {
  try { const size = await loadJSON('./asset.json', '方案 B · JSON'); szB.textContent = (size / 1024).toFixed(1) + ' KB'; }
  catch (e) { statsEl.innerHTML = `<span class="warn">JSON 加载失败：${e.message}</span>`; }
};
const openFile = () => fileEl.click();
dropEl.onclick = openFile;
fileEl.onchange = async () => {
  const f = fileEl.files && fileEl.files[0];
  if (!f) return;
  await loadUserFile(f);
  fileEl.value = '';
};
async function loadUserFile(f) {
  try {
    const t0 = performance.now();
    const buf = await f.arrayBuffer();
    const parts = parseGLB(buf);
    mount(parts, '用户 GLB · ' + f.name, buf.byteLength, performance.now() - t0);
  } catch (e) {
    statsEl.innerHTML = `<span class="warn">${e.message}</span>`;
  }
}
stage.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('drag'); });
stage.addEventListener('dragleave', () => dropEl.classList.remove('drag'));
stage.addEventListener('drop', async (e) => {
  e.preventDefault();
  dropEl.classList.remove('drag');
  const f = e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) await loadUserFile(f);
});

/* ---------------- 循环 ---------------- */

let t0 = performance.now();
const perf = { frames: 0, last: performance.now(), t0: performance.now() };
function tick() {
  requestAnimationFrame(tick);
  const now = performance.now();
  const t = (now - t0) / 1000;
  haloMat.uniforms.uTime.value = t;
  coreMat.uniforms.uTime.value = t;
  updateCamera();
  renderer.render(scene, camera);
  perf.frames++;
  if (now - perf.t0 >= 500) {
    const fps = perf.frames * 1000 / (now - perf.t0);
    perf.frames = 0;
    perf.t0 = now;
    if (loaded) {
      statline.textContent = `${loaded.mode} · ${(loaded.size / 1024).toFixed(1)} KB · ${loaded.ms.toFixed(0)} ms · ${loaded.parts.length} 零件 · ${fps.toFixed(0)} fps`;
    }
  }
}
tick();

/* 自动加载 A 作为初始示例 */
loadGLB('./asset.glb', '方案 A · GLB').then((size) => { szA.textContent = (size / 1024).toFixed(1) + ' KB'; }).catch(() => {});