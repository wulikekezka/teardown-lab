/* 由导出的头戴式结构与三角面生成占位 GLB + manifest */
import fs from 'node:fs';
import path from 'node:path';

const SRC = 'tools/over.export.json';
const OUT = path.resolve('prototype/assets');
fs.mkdirSync(OUT, { recursive: true });
const data = JSON.parse(fs.readFileSync(SRC, 'utf8'));

const MAT_NAMES = ['plastic', 'metal', 'pcb', 'black', 'ceramic', 'silk', 'copper'];
const accessors = [], bufferViews = [];
const chunks = [];
let binLen = 0;
function pushView(arr, target) {
  const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  const off = binLen;
  chunks.push(buf);
  binLen += buf.length;
  while (binLen % 4) { chunks.push(Buffer.from([0])); binLen++; }
  bufferViews.push({ buffer: 0, byteOffset: off, byteLength: buf.length, target });
  return bufferViews.length - 1;
}
function addAccessor(arr, comps, type, componentType) {
  const bv = pushView(arr, componentType === 5125 ? 34963 : 34962);
  const acc = { bufferView: bv, componentType, count: arr.length / comps, type };
  if (type === 'VEC3' && componentType === 5126) {
    let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < arr.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = arr[i + k];
        if (v < mn[k]) mn[k] = v;
        if (v > mx[k]) mx[k] = v;
      }
    }
    acc.min = mn; acc.max = mx;
  }
  accessors.push(acc);
  return accessors.length - 1;
}

const meshes = [];
const nodes = [];
const roots = [];
function meshOf(tris, name) {
  const byMat = new Map();
  for (const t of tris) {
    if (!byMat.has(t.m)) byMat.set(t.m, []);
    byMat.get(t.m).push(t);
  }
  const prims = [];
  for (const [mat, list] of byMat.entries()) {
    // 对标记为 smooth (t.s) 的曲面按顶点位置累积面积加权法线，彻底消除 GLB 扁平折面感
    const posKey = (v) => `${Math.round(v[0] * 1000)},${Math.round(v[1] * 1000)},${Math.round(v[2] * 1000)}`;
    const smoothSum = new Map();
    const faceNormals = [];
    for (const t of list) {
      const ux = t.b[0] - t.a[0], uy = t.b[1] - t.a[1], uz = t.b[2] - t.a[2];
      const vx = t.c[0] - t.a[0], vy = t.c[1] - t.a[1], vz = t.c[2] - t.a[2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      const fl = Math.hypot(cx, cy, cz) || 1;
      faceNormals.push([cx / fl, cy / fl, cz / fl]);
      if (t.s && !t.n) {
        for (const v of [t.a, t.b, t.c]) {
          const pk = posKey(v);
          let acc = smoothSum.get(pk);
          if (!acc) { acc = [0, 0, 0]; smoothSum.set(pk, acc); }
          acc[0] += cx; acc[1] += cy; acc[2] += cz;
        }
      }
    }
    const map = new Map();
    const pos = [], col = [], nor = [], idx = [];
    for (let ti = 0; ti < list.length; ti++) {
      const t = list[ti];
      const fn = faceNormals[ti];
      const vs = [t.a, t.b, t.c];
      for (let k = 0; k < 3; k++) {
        const v = vs[k];
        let n;
        if (t.n && t.n[k]) {
          n = t.n[k];
        } else if (t.s) {
          const acc = smoothSum.get(posKey(v));
          const al = acc ? Math.hypot(acc[0], acc[1], acc[2]) : 0;
          n = al > 1e-6 ? [acc[0] / al, acc[1] / al, acc[2] / al] : fn;
        } else {
          n = fn;
        }
        const key = v.map((n2) => Math.round(n2 * 10000)).join(',') + '|' +
          t.col.map((n2) => Math.round(n2 * 10000)).join(',') + '|' +
          n.map((n2) => Math.round(n2 * 10000)).join(',');
        let i = map.get(key);
        if (i === undefined) {
          i = pos.length / 3;
          map.set(key, i);
          pos.push(v[0], v[1], v[2]);
          col.push(t.col[0], t.col[1], t.col[2]);
          nor.push(n[0], n[1], n[2]);
        }
        idx.push(i);
      }
    }
    const pAcc = addAccessor(new Float32Array(pos), 3, 'VEC3', 5126);
    const cAcc = addAccessor(new Float32Array(col), 3, 'VEC3', 5126);
    const nAcc = addAccessor(new Float32Array(nor), 3, 'VEC3', 5126);
    const iAcc = addAccessor(new Uint32Array(idx), 1, 'SCALAR', 5125);
    prims.push({ attributes: { POSITION: pAcc, COLOR_0: cAcc, NORMAL: nAcc }, indices: iAcc, material: mat });
  }
  meshes.push({ name, primitives: prims });
  return meshes.length - 1;
}

const manifestParts = [];
for (const p of data.parts) {
  const partNode = `${p.group}__${p.name}`;
  const subs = (p.subs || []).map((s) => ({ ...s, node: `${partNode}__sub_${s.name}` }));
  const accent = p.name.includes('罩壳') ? 1 : (p.group === 'band' && p.name.includes('头梁') ? 0.92 : 0);
  if (subs.length) {
    const children = [];
    const body = p.tris.filter((t) => !t.sub);
    if (body.length) {
      const m = meshOf(body, partNode + '__body');
      const ni = nodes.length;
      nodes.push({ name: partNode + '__body', mesh: m });
      children.push(ni);
    }
    for (const s of subs) {
      const tris = p.tris.filter((t) => t.sub === s.name);
      if (!tris.length) continue;
      const m = meshOf(tris, s.node);
      const ni = nodes.length;
      nodes.push({ name: s.node, mesh: m });
      children.push(ni);
    }
    const ni = nodes.length;
    nodes.push({ name: partNode, children });
    roots.push(ni);
  } else {
    const m = meshOf(p.tris, partNode);
    const ni = nodes.length;
    nodes.push({ name: partNode, mesh: m });
    roots.push(ni);
  }
  manifestParts.push({
    name: p.name, group: p.group, node: partNode,
    accent, subs: subs.map((s) => ({ name: s.name, node: s.node, x: s.x, y: s.y, z: s.z })),
  });
}

const gltf = {
  asset: { version: '2.0', generator: 'teardown-placeholder-export' },
  scene: 0,
  scenes: [{ nodes: roots }],
  nodes,
  meshes,
  materials: MAT_NAMES.map((name) => ({
    name,
    pbrMetallicRoughness: {
      baseColorFactor: [1, 1, 1, 1],
      metallicFactor: (name === 'metal' || name === 'copper' || name === 'mesh') ? 0.85 : 0.05,
      roughnessFactor: 0.6,
    },
  })),
  accessors: [],
  bufferViews: [],
  buffers: [{ byteLength: 0 }],
};
// accessors/bufferViews 已收集，注入
gltf.accessors = accessors;
gltf.bufferViews = bufferViews;
const bin = Buffer.concat(chunks);
gltf.buffers[0].byteLength = bin.length;
let jsonBuf = Buffer.from(JSON.stringify(gltf));
while (jsonBuf.length % 4) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(' ')]);
const total = 12 + 8 + jsonBuf.length + 8 + bin.length;
const head = Buffer.alloc(12);
head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(jsonBuf.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
fs.writeFileSync(path.join(OUT, 'over-hp.glb'), Buffer.concat([head, jh, jsonBuf, bh, bin]));

const manifest = {
  asset: 'over-ear-placeholder',
  version: 1,
  generator: 'procedural-placeholder-export',
  meta: { device: 'headphone', variant: 'over', W: data.W, D: data.D, spec: data.spec },
  groups: data.groups.map((g) => ({ ...g })),
  materials: Object.fromEntries(MAT_NAMES.map((n, i) => [n, i])),
  parts: manifestParts,
};
fs.writeFileSync(path.join(OUT, 'over-hp.manifest.json'), JSON.stringify(manifest, null, 1));

const glbSize = fs.statSync(path.join(OUT, 'over-hp.glb')).size;
const manSize = fs.statSync(path.join(OUT, 'over-hp.manifest.json')).size;
console.log('parts', manifestParts.length, 'nodes', nodes.length, 'meshes', meshes.length, 'tris', data.parts.reduce((a, p) => a + p.tris.length, 0));
console.log('glb', (glbSize / 1024).toFixed(0) + 'KB', 'manifest', (manSize / 1024).toFixed(1) + 'KB');
console.log('accent parts', manifestParts.filter((p) => p.accent).map((p) => p.name).join(','));