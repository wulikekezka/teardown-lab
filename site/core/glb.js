/* 极简 GLB 解析：节点层级 / 顶点色 / 材质名 / 索引
 * 仅支持未压缩 GLB（无 Draco/Meshopt）；返回每个节点自己的三角面 */
import * as THREE from '../vendor/three.module.js';

function readAccessor(json, bin, index) {
  const a = json.accessors[index];
  const bv = json.bufferViews[a.bufferView];
  const comps = a.type === 'VEC3' ? 3 : a.type === 'VEC2' ? 2 : a.type === 'VEC4' ? 4 : 1;
  const cs = a.componentType === 5126 ? 4 : a.componentType === 5125 ? 4 : a.componentType === 5123 ? 2 : 1;
  const stride = bv.byteStride || comps * cs;
  const base = bin.byteOffset + (bv.byteOffset || 0) + (a.byteOffset || 0);
  const dv = new DataView(bin.buffer, base, a.count * stride);
  const norm = a.normalized ? (a.componentType === 5121 ? 255 : a.componentType === 5123 ? 65535 : 1) : 1;
  const out = new Float32Array(a.count * comps);
  for (let i = 0; i < a.count; i++) {
    for (let c = 0; c < comps; c++) {
      const off = i * stride + c * cs;
      let v;
      if (a.componentType === 5126) v = dv.getFloat32(off, true);
      else if (a.componentType === 5123) v = dv.getUint16(off, true) / norm;
      else if (a.componentType === 5125) v = dv.getUint32(off, true) / norm;
      else v = dv.getUint8(off) / norm;
      out[i * comps + c] = v;
    }
  }
  return { arr: out, comps };
}

export function parseGLB(buffer) {
  const dv = new DataView(buffer);
  if (buffer.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('不是有效的 GLB');
  const len = dv.getUint32(8, true);
  let off = 12, json = null, bin = null;
  while (off < len) {
    const cl = dv.getUint32(off, true);
    const ct = dv.getUint32(off + 4, true);
    const st = off + 8;
    if (ct === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, st, cl)));
    else if (ct === 0x004e4942) bin = new Uint8Array(buffer, st, cl);
    off = st + cl;
  }
  if (!json) throw new Error('GLB 缺少 JSON');
  if (json.extensionsRequired && json.extensionsRequired.length) {
    const unsupported = json.extensionsRequired.filter((e) => e !== 'KHR_materials_unlit');
    if (unsupported.length) throw new Error('不支持扩展：' + unsupported.join(', '));
  }
  const jnodes = json.nodes || [];
  const nodes = jnodes.map((n, i) => ({
    name: n.name || 'node' + i,
    children: (n.children || []).slice(),
    tris: [],
  }));
  const jmats = (json.materials || []).map((m, i) => ({
    name: m.name || 'mat' + i,
    base: (m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorFactor) || [0.8, 0.8, 0.8, 1],
  }));
  const addMesh = (node, meshIndex, world) => {
    const mesh = json.meshes[meshIndex];
    const v = new THREE.Vector3();
    const nv = new THREE.Vector3();
    const nMat = new THREE.Matrix3().getNormalMatrix(world);
    for (const prim of mesh.primitives) {
      if (!prim.attributes || prim.attributes.POSITION === undefined) continue;
      const pa = readAccessor(json, bin, prim.attributes.POSITION);
      const ca = prim.attributes.COLOR_0 !== undefined ? readAccessor(json, bin, prim.attributes.COLOR_0) : null;
      const na = prim.attributes.NORMAL !== undefined ? readAccessor(json, bin, prim.attributes.NORMAL) : null;
      const ia = prim.indices !== undefined ? readAccessor(json, bin, prim.indices) : null;
      const mat = prim.material !== undefined && jmats[prim.material] ? jmats[prim.material] : null;
      const matName = mat ? mat.name : 'plastic';
      const base = mat ? mat.base : [0.8, 0.8, 0.8, 1];
      const n = ia ? ia.arr.length : pa.arr.length / 3;
      const points = [];
      for (let i = 0; i < n; i++) {
        const vi = ia ? ia.arr[i] : i;
        v.set(pa.arr[vi * 3], pa.arr[vi * 3 + 1], pa.arr[vi * 3 + 2]).applyMatrix4(world);
        const col = ca
          ? [ca.arr[vi * ca.comps], ca.arr[vi * ca.comps + 1], ca.arr[vi * ca.comps + 2]]
          : [base[0], base[1], base[2]];
        let nx = null, ny = null, nz = null;
        if (na) {
          nv.set(na.arr[vi * 3], na.arr[vi * 3 + 1], na.arr[vi * 3 + 2]).applyMatrix3(nMat).normalize();
          nx = nv.x; ny = nv.y; nz = nv.z;
        }
        points.push([v.x, v.y, v.z, col[0], col[1], col[2], nx, ny, nz]);
      }
      for (let i = 0; i + 2 < points.length; i += 3) {
        const A = points[i], B = points[i + 1], C = points[i + 2];
        node.tris.push({
          a: [A[0], A[1], A[2]], b: [B[0], B[1], B[2]], c: [C[0], C[1], C[2]],
          col: [A[3], A[4], A[5]], mat: matName,
          n: A[6] == null ? null : [[A[6], A[7], A[8]], [B[6], B[7], B[8]], [C[6], C[7], C[8]]],
        });
      }
    }
  };
  const visit = (i, parentM) => {
    const n = jnodes[i];
    const local = new THREE.Matrix4();
    if (n.matrix) local.fromArray(n.matrix);
    else {
      local.compose(
        new THREE.Vector3().fromArray(n.translation || [0, 0, 0]),
        new THREE.Quaternion().fromArray(n.rotation || n.quaternion || [0, 0, 0, 1]),
        new THREE.Vector3().fromArray(n.scale || [1, 1, 1])
      );
    }
    const world = parentM.clone().multiply(local);
    if (n.mesh !== undefined) addMesh(nodes[i], n.mesh, world);
    for (const c of n.children || []) visit(c, world);
  };
  const scene = json.scenes && json.scenes[json.scene || 0];
  const roots = scene && scene.nodes ? scene.nodes : jnodes.filter((n) => true).map((_, i) => i).filter((i) => !jnodes.some((p) => (p.children || []).includes(i)));
  for (const r of roots) visit(r, new THREE.Matrix4());
  return { nodes, roots, materials: jmats };
}