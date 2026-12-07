/* 实体装配态材质（7 类物理材质着色）、特征棱边提取与线框材质 */
import * as THREE from '../vendor/three.module.js';
import { WIRE_COLOR, WIRE_OPACITY, DEG, PART_BY_ID } from '../core/state.js';

/* 极淡特征线框：装配态只显示外壳与键帽轮廓，
 * 内层线框随拆解进度渐入，避免从点阵缝隙里透出形成网格噪点 */
export const makeWireMat = () => new THREE.LineBasicMaterial({
  color: WIRE_COLOR,
  transparent: true,
  opacity: WIRE_OPACITY,
  depthTest: true,
  depthWrite: false,
});

/* 实体装配态材质：按三角面的 aMat 分类
 * 0 塑料 1 金属 2 PCB 阻焊 3 黑色封装 4 陶瓷 5 丝印 6 铜/金
 * 固定光向 + 平直法线 + 环境反光，不贴图、不追求照片感 */
export const SOLID_VERT = `
  attribute vec3 aColor;
  attribute vec3 aNormal;
  attribute vec3 aPartC;
  attribute float aMat;
  uniform vec3 uHoverC;
  uniform float uHoverPush;
  varying vec3 vColor;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vMat;
  void main() {
    vec3 pos = position;
    vec2 hv = aPartC.xz - uHoverC.xz;
    float hd = length(hv);
    pos.xz += (hv / max(hd, 0.001)) * (uHoverPush * (1.0 - smoothstep(12.0, 64.0, hd)));
    vec4 wp = modelMatrix * vec4(pos, 1.0);
    vWorld = wp.xyz;
    vNormal = normalize(mat3(modelMatrix) * aNormal);
    vColor = aColor;
    vMat = aMat;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const SOLID_FRAG = `
  uniform float uOpacity;
  uniform vec3 uCam;
  varying vec3 vColor;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vMat;
  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(uCam - vWorld);
    vec3 L = normalize(vec3(0.46, 0.74, 0.49));
    float lam = abs(dot(N, L));

    float diffBase, diffK, specK, shine, envK, fresK;
    vec3 base = vColor;
    vec3 specCol = vec3(1.0);
    float grain = fract(sin(dot(vWorld.xz * 11.0, vec2(12.9898, 78.233))) * 43758.5453);
    float brush = 0.5 + 0.5 * sin(vWorld.x * 130.0 + vWorld.z * 2.0);

    if (vMat > 0.5 && vMat < 1.5) {                 // 金属
      diffBase = 0.18; diffK = 0.52; specK = 0.60; shine = 42.0; envK = 0.40; fresK = 0.18;
      base = mix(vColor, vec3(0.68, 0.72, 0.78), 0.45);
      specCol = mix(vec3(1.0), base, 0.55);
    } else if (vMat > 1.5 && vMat < 2.5) {         // PCB 阻焊
      diffBase = 0.24; diffK = 0.55; specK = 0.12; shine = 28.0; envK = 0.08; fresK = 0.05;
    } else if (vMat > 2.5 && vMat < 3.5) {         // 黑色封装
      diffBase = 0.20; diffK = 0.50; specK = 0.12; shine = 22.0; envK = 0.07; fresK = 0.08;
    } else if (vMat > 3.5 && vMat < 4.5) {         // 陶瓷
      diffBase = 0.30; diffK = 0.55; specK = 0.08; shine = 12.0; envK = 0.05; fresK = 0.06;
    } else if (vMat > 4.5 && vMat < 5.5) {         // 丝印
      diffBase = 0.42; diffK = 0.55; specK = 0.02; shine = 6.0; envK = 0.03; fresK = 0.04;
    } else if (vMat > 5.5) {                        // 铜/金
      diffBase = 0.20; diffK = 0.48; specK = 0.50; shine = 38.0; envK = 0.30; fresK = 0.14;
      specCol = mix(vec3(1.0), vColor, 0.70);
    } else {                                        // 塑料
      diffBase = 0.30; diffK = 0.82; specK = 0.20; shine = 30.0; envK = 0.14; fresK = 0.08;
    }

    if (vMat < 0.5) {
      specK *= 0.88 + grain * 0.24;
      diffK *= 0.985 + grain * 0.03;
    } else if (vMat > 0.5 && vMat < 1.5) {
      specK *= 0.86 + brush * 0.28;
      envK *= 0.92 + brush * 0.16;
    }

    float diff = diffBase + diffK * pow(lam, 0.8);
    vec3 H = normalize(L + V);
    float spec = pow(abs(dot(N, H)), shine) * specK;
    float fres = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 3.0) * fresK;
    vec3 R = reflect(-V, N);
    float sky = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
    // 浅色摄影棚柔光箱环境反光：金属与哑光白壳更通透自然
    vec3 env = mix(vec3(0.46, 0.49, 0.54), vec3(0.92, 0.94, 0.97), sky);
    vec3 col = base * diff + env * (envK + fres) + specCol * spec;
    gl_FragColor = vec4(col, uOpacity);
  }
`;

export const solidMat = new THREE.ShaderMaterial({
  uniforms: {
    uOpacity: { value: 1 },
    uCam: { value: new THREE.Vector3() },
    uHoverC: { value: new THREE.Vector3() },
    uHoverPush: { value: 0 },
  },
  vertexShader: SOLID_VERT,
  fragmentShader: SOLID_FRAG,
  transparent: true,
  depthTest: true,
  depthWrite: true,
  side: THREE.DoubleSide,
});

/* 特征棱边：只保留相邻面法线夹角 ≥20° 的棱边，
 * 去掉共面三角形之间的对角线，得到干净的零件轮廓 */
export function buildFeatureEdgeData(T) {
  const map = new Map();
  const key = (p) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)},${Math.round(p[2] * 1000)}`;

  for (const t of T) {
    const ux = t.b[0] - t.a[0], uy = t.b[1] - t.a[1], uz = t.b[2] - t.a[2];
    const vx = t.c[0] - t.a[0], vy = t.c[1] - t.a[1], vz = t.c[2] - t.a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    const n = [nx / len, ny / len, nz / len];
    const vs = [t.a, t.b, t.c];

    for (let i = 0; i < 3; i++) {
      const a = vs[i], b = vs[(i + 1) % 3], c = vs[(i + 2) % 3];
      const ka = key(a), kb = key(b);
      const k = ka < kb ? ka + '|' + kb : kb + '|' + ka;
      let e = map.get(k);
      if (!e) { e = { a, b, faces: [] }; map.set(k, e); }
      e.faces.push({ n, col: t.col, c, part: t.part ?? -1 });
    }
  }

  const COS = Math.cos(20 * DEG);
  const edges = [];
  for (const e of map.values()) {
    let keep = e.faces.length < 2;
    if (!keep) {
      for (let i = 0; i < e.faces.length && !keep; i++) {
        for (let j = i + 1; j < e.faces.length; j++) {
          const a = e.faces[i].n, b = e.faces[j].n;
          if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < COS) { keep = true; break; }
        }
      }
    }
    if (!keep) continue;

    const dx = e.b[0] - e.a[0], dy = e.b[1] - e.a[1], dz = e.b[2] - e.a[2];
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-4) continue;
    edges.push({ a: e.a, b: e.b, faces: e.faces, len });
  }
  return edges;
}

export function buildWirePositions(edges) {
  const out = [];
  for (const e of edges) {
    // 沿相邻面法线平均方向外推 0.18mm，避免线被同表面的点精灵深度挡掉
    let ax = 0, ay = 0, az = 0;
    for (const f of e.faces) { ax += f.n[0]; ay += f.n[1]; az += f.n[2]; }
    const al = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
    const ox = (ax / al) * 0.18, oy = (ay / al) * 0.18, oz = (az / al) * 0.18;
    out.push(
      e.a[0] + ox, e.a[1] + oy, e.a[2] + oz,
      e.b[0] + ox, e.b[1] + oy, e.b[2] + oz
    );
  }
  return new Float32Array(out);
}

/* 装配态实体：三角面直接生成平直着色的实体网格，
 * 与点云共用同一份几何和同一套法线明暗，不贴图、不做照片感 */
export function buildSolidGeometry(T, baseMat = 0) {
  const n = T.length;
  const pos = new Float32Array(n * 9);
  const nor = new Float32Array(n * 9);
  const col = new Float32Array(n * 9);
  const mat = new Float32Array(n * 3);
  const pc = new Float32Array(n * 9);
  const flat = new Float32Array(n * 3);
  const keyOf = (p) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)},${Math.round(p[2] * 100)}`;
  const sums = new Map();
  let anySmooth = false;

  for (let ti = 0; ti < n; ti++) {
    const t = T[ti];
    const ux = t.b[0] - t.a[0], uy = t.b[1] - t.a[1], uz = t.b[2] - t.a[2];
    const vx = t.c[0] - t.a[0], vy = t.c[1] - t.a[1], vz = t.c[2] - t.a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    flat[ti * 3] = nx / len;
    flat[ti * 3 + 1] = ny / len;
    flat[ti * 3 + 2] = nz / len;
    if (t.smooth) {
      anySmooth = true;
      for (const p of [t.a, t.b, t.c]) {
        const k = keyOf(p);
        const s = sums.get(k) || [0, 0, 0];
        s[0] += nx / len; s[1] += ny / len; s[2] += nz / len;
        sums.set(k, s);
      }
    }
  }

  let o = 0, mo = 0;
  for (let ti = 0; ti < n; ti++) {
    const t = T[ti];
    const vs = [t.a, t.b, t.c];
    const m = t.mat ?? baseMat;
    const pb = PART_BY_ID.get(t.part)?.bbox;
    const px = pb ? pb.cx : 0, py = pb ? pb.cy : 0, pz = pb ? pb.cz : 0;
    for (let i = 0; i < 3; i++) {
      const p = vs[i];
      let NX = flat[ti * 3], NY = flat[ti * 3 + 1], NZ = flat[ti * 3 + 2];
      if (t.normals && t.normals[i]) {
        const nn = t.normals[i];
        const l = Math.hypot(nn[0], nn[1], nn[2]) || 1;
        NX = nn[0] / l; NY = nn[1] / l; NZ = nn[2] / l;
      } else if (anySmooth && t.smooth) {
        const s = sums.get(keyOf(p));
        if (s) {
          const l = Math.sqrt(s[0] * s[0] + s[1] * s[1] + s[2] * s[2]) || 1;
          NX = s[0] / l; NY = s[1] / l; NZ = s[2] / l;
        }
      }
      pos[o] = p[0]; pos[o + 1] = p[1]; pos[o + 2] = p[2];
      nor[o] = NX; nor[o + 1] = NY; nor[o + 2] = NZ;
      col[o] = t.col.r; col[o + 1] = t.col.g; col[o + 2] = t.col.b;
      mat[mo] = m;
      pc[o] = px; pc[o + 1] = py; pc[o + 2] = pz;
      o += 3;
      mo += 1;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aNormal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 1));
  g.setAttribute('aPartC', new THREE.BufferAttribute(pc, 3));
  return g;
}
