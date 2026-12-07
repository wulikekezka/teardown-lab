/* 生成 Blender 接入示例资产：同一套三角面，导出 GLB（方案A）与自定义 JSON（方案B）
 * 说明：示例几何由脚本生成，用于演示管线；真实项目替换为 Blender 导出的同名网格即可 */
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('prototype/demo');
fs.mkdirSync(OUT, { recursive: true });

const parts = [];
const begin = (name, material, color) => {
  const p = { name, material, color, tris: [] };
  parts.push(p);
  return p;
};
const tri = (p, a, b, c) => p.tris.push([a, b, c]);

/* 绕 X 轴的椭圆旋转体 */
function latheX(p, x0, x1, sections, seg, ky = 1, kz = 1) {
  const rings = [];
  for (const s of sections) {
    const x = x0 + (x1 - x0) * s.t;
    const ring = [];
    for (let i = 0; i < seg; i++) {
      const th = (i / seg) * Math.PI * 2;
      ring.push([x, Math.cos(th) * s.r * ky, Math.sin(th) * s.r * kz]);
    }
    rings.push(ring);
  }
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < seg; i++) {
      const i2 = (i + 1) % seg;
      const a = rings[k][i], b = rings[k][i2], c = rings[k + 1][i2], d = rings[k + 1][i];
      tri(p, a, c, b); tri(p, a, d, c);
    }
  }
  const cap = (ring, cx, sign) => {
    for (let i = 0; i < seg; i++) {
      const i2 = (i + 1) % seg;
      const a = ring[i], b = ring[i2];
      const C = [cx, 0, 0];
      if (sign > 0) tri(p, C, a, b);
      else tri(p, C, b, a);
    }
  };
  cap(rings[0], x0, -1);
  cap(rings[rings.length - 1], x1, 1);
}

/* 绕 X 轴的椭圆圆环 */
function torusX(p, cx, majorR, tubeR, segMajor, segTube, ky = 1, kz = 1) {
  const row = [];
  for (let j = 0; j <= segMajor; j++) {
    const phi = (j / segMajor) * Math.PI * 2;
    const rr = [];
    for (let i = 0; i <= segTube; i++) {
      const th = (i / segTube) * Math.PI * 2;
      const rad = majorR + Math.cos(th) * tubeR;
      rr.push([cx + Math.sin(th) * tubeR, Math.cos(phi) * rad * ky, Math.sin(phi) * rad * kz]);
    }
    row.push(rr);
  }
  for (let j = 0; j < segMajor; j++) {
    for (let i = 0; i < segTube; i++) {
      const a = row[j][i], b = row[j][i + 1], c = row[j + 1][i + 1], d = row[j + 1][i];
      tri(p, a, b, c); tri(p, a, c, d);
    }
  }
}

function cylX(p, cx0, cx1, r, seg, ky = 1, kz = 1) {
  latheX(p, cx0, cx1, [{ t: 0, r }, { t: 1, r }], seg, ky, kz);
}

function tubeX(p, x, a, b, rad, seg = 6) {
  const ax = a[0] - b[0], ay = a[1] - b[1], az = a[2] - b[2];
  const L = Math.hypot(ax, ay, az) || 1;
  const dx = ax / L, dy = ay / L, dz = az / L;
  const up = Math.abs(dy) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let ux = dy * up[2] - dz * up[1], uy = dz * up[0] - dx * up[2], uz = dx * up[1] - dy * up[0];
  const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
  const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
  const ring = (c) => {
    const rr = [];
    for (let i = 0; i < seg; i++) {
      const th = (i / seg) * Math.PI * 2;
      const c1 = Math.cos(th), s1 = Math.sin(th);
      rr.push([c[0] + (ux * c1 + vx * s1) * rad, c[1] + (uy * c1 + vy * s1) * rad, c[2] + (uz * c1 + vz * s1) * rad]);
    }
    return rr;
  };
  const ra = ring(a), rb = ring(b);
  for (let i = 0; i < seg; i++) {
    const i2 = (i + 1) % seg;
    tri(p, ra[i], rb[i], rb[i2]); tri(p, ra[i], rb[i2], ra[i2]);
  }
}

const KY = 1.12, KZ = 0.86;

/* 1. 罩壳 */
const shell = begin('罩壳', 'plastic', '#c9ced6');
latheX(shell, -18, 22, [
  { t: 0, r: 40 }, { t: 0.06, r: 42 }, { t: 0.45, r: 42 },
  { t: 0.74, r: 39 }, { t: 0.92, r: 27 }, { t: 1, r: 6 },
], 40, KY, KZ);

/* 2. 耳垫 */
const pad = begin('耳垫', 'leather', '#2b2d31');
torusX(pad, -15, 32, 10, 56, 18, KY, KZ);

/* 3. 单元 */
const drv = begin('单元', 'driver', '#5a616b');
cylX(drv, -12, -5, 26, 36, KY, KZ);
cylX(drv, -4, 2, 20, 30, KY, KZ);

/* 4. 喇叭网 */
const grille = begin('喇叭网', 'mesh', '#8a929b');
torusX(grille, -17.2, 28.6, 1.2, 48, 8, KY, KZ);
torusX(grille, -17.2, 20, 0.55, 40, 6, KY, KZ);
torusX(grille, -17.2, 11.5, 0.55, 32, 6, KY, KZ);
for (let a = 0; a < 12; a++) {
  const ph = (a / 12) * Math.PI * 2;
  const A = [-17.2, Math.cos(ph) * 5.5 * KY, Math.sin(ph) * 5.5 * KZ];
  const B = [-17.2, Math.cos(ph) * 28 * KY, Math.sin(ph) * 28 * KZ];
  tubeX(grille, -17.2, A, B, 0.45, 5);
}
cylX(grille, -18, -16.4, 5.5, 16, KY, KZ);

/* 5. 支架 */
const yoke = begin('支架', 'metal', '#aeb8c4');
for (const zs of [-1, 1]) tubeX(yoke, 0, [0, 25, zs * 40], [0, 72, zs * 40], 3.2, 8);
tubeX(yoke, 0, [0, 72, -40], [0, 72, 40], 3.2, 8);
tubeX(yoke, 0, [0, 0, -41], [0, 0, 41], 4.2, 10);

/* 写出 */
function bounds(list) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const t of list) for (const p of t) {
    if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
    if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
    if (p[2] < z0) z0 = p[2]; if (p[2] > z1) z1 = p[2];
  }
  return [x0, y0, z0, x1, y1, z1];
}

const hex = (c) => [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255, 1];

/* GLB：每零件一个节点/网格，位置去重 + 索引 */
const binParts = [];
const gParts = [];
for (const p of parts) {
  const map = new Map();
  const pos = [], idx = [];
  let vc = 0;
  for (const t of p.tris) for (const v of t) {
    const k = `${Math.round(v[0] * 1000)},${Math.round(v[1] * 1000)},${Math.round(v[2] * 1000)}`;
    let i = map.get(k);
    if (i === undefined) { i = vc++; map.set(k, i); pos.push(v[0], v[1], v[2]); }
    idx.push(i);
  }
  binParts.push({ pos: new Float32Array(pos), idx: new Uint32Array(idx) });
  gParts.push({ p, count: pos.length / 3, tris: idx.length / 3, bb: bounds(p.tris) });
}
const chunks = [];
let offset = 0;
const bv = [], acc = [];
for (let i = 0; i < gParts.length; i++) {
  const { pos, idx } = binParts[i];
  const pb = Buffer.from(pos.buffer);
  const ib = Buffer.from(idx.buffer);
  const po = offset; chunks.push(pb); offset += pb.length;
  while (offset % 4) { chunks.push(Buffer.from([0])); offset++; }
  const io = offset; chunks.push(ib); offset += ib.length;
  while (offset % 4) { chunks.push(Buffer.from([0])); offset++; }
  bv.push({ buffer: 0, byteOffset: po, byteLength: pb.length, target: 34962 });
  bv.push({ buffer: 0, byteOffset: io, byteLength: ib.length, target: 34963 });
  const bb = gParts[i].bb;
  acc.push({
    bufferView: bv.length - 2, componentType: 5126, count: gParts[i].count, type: 'VEC3',
    min: [bb[0], bb[1], bb[2]], max: [bb[3], bb[4], bb[5]],
  });
  acc.push({
    bufferView: bv.length - 1, componentType: 5125, count: idx.length, type: 'SCALAR',
    min: [0], max: [gParts[i].count - 1],
  });
}
const bin = Buffer.concat(chunks);
const gltf = {
  asset: { version: '2.0', generator: 'teardown-demo' },
  scene: 0,
  scenes: [{ nodes: parts.map((_, i) => i) }],
  nodes: parts.map((p, i) => ({ name: p.name, mesh: i })),
  meshes: parts.map((p, i) => ({
    name: p.name,
    primitives: [{ attributes: { POSITION: i * 2 }, indices: i * 2 + 1, material: i }],
  })),
  materials: parts.map((p) => ({
    name: p.material,
    pbrMetallicRoughness: { baseColorFactor: hex(p.color), metallicFactor: p.material === 'metal' || p.material === 'mesh' ? 0.8 : 0.05, roughnessFactor: 0.6 },
  })),
  accessors: acc,
  bufferViews: bv,
  buffers: [{ byteLength: bin.length }],
};
let jsonBuf = Buffer.from(JSON.stringify(gltf));
while (jsonBuf.length % 4) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(' ')]);
const total = 12 + 8 + jsonBuf.length + 8 + bin.length;
const head = Buffer.alloc(12);
head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(jsonBuf.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
fs.writeFileSync(path.join(OUT, 'asset.glb'), Buffer.concat([head, jh, jsonBuf, bh, bin]));

/* JSON：三角面汤 + 零件/材质语义 */
const asset = {
  generator: 'teardown-demo',
  note: 'stand-in asset; replace with Blender export of the same parts',
  parts: parts.map((p) => {
    const flat = [];
    for (const t of p.tris) for (const v of t) flat.push(+v[0].toFixed(3), +v[1].toFixed(3), +v[2].toFixed(3));
    return { name: p.name, material: p.material, color: p.color, tris: p.tris.length, bounds: bounds(p.tris), positions: flat };
  }),
};
fs.writeFileSync(path.join(OUT, 'asset.json'), JSON.stringify(asset));

const glbSize = fs.statSync(path.join(OUT, 'asset.glb')).size;
const jsonSize = fs.statSync(path.join(OUT, 'asset.json')).size;
console.log('parts', parts.map((p) => `${p.name}:${p.tris.length}`).join(' '));
console.log('glb', (glbSize / 1024).toFixed(1) + 'KB', 'json', (jsonSize / 1024).toFixed(1) + 'KB');