/* 耳机实体建模（旗舰头戴式 + 无缝曲面真无线 TWS + 真实比例长线有线入耳 + 头戴 GLB 管线） */
import * as THREE from '../vendor/three.module.js';
import { parseGLB } from '../core/glb.js';
import { TEMPLATES } from './specs.js';
import { PARTS, partState, beginPart, endPart, finalizeParts } from '../core/state.js';
import { tri, addBox, addCyl, addLathe, addTorusX, addSmoothTube, addArcBand, addStitchLine, evalSpline } from '../core/geom.js';

/* 把稀疏控制点用保形三次样条加密为高密度平滑旋转截面，彻底消除环状折面 */
function splineLathe(ctrlPts, steps = 22) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    out.push({ t, r: Math.max(0.2, evalSpline(ctrlPts, t)) });
  }
  return out;
}

/* 沿样条曲线生成扁平圆角矩形截面金属支架臂（替代细圆管，呈现真实 CNC 铝合金工业质感） */
function addFlatArm(T, pts, halfThick, halfWidth, col, mat, samples = 28) {
  const samplePt = (u) => {
    const n = pts.length - 1;
    const f = u * n;
    const i = Math.min(n - 1, Math.floor(f));
    const t = f - i;
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n, i + 2)];
    const t2 = t * t, t3 = t2 * t;
    const out = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      out[k] = 0.5 * (
        (2 * p1[k]) +
        (-p0[k] + p2[k]) * t +
        (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 +
        (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3
      );
    }
    return out;
  };

  const spine = [];
  for (let i = 0; i <= samples; i++) spine.push(samplePt(i / samples));

  // 圆角扁椭圆截面（14 顶点）
  const seg = 14;
  const profile = [];
  for (let j = 0; j < seg; j++) {
    const th = (j / seg) * Math.PI * 2;
    const ca = Math.cos(th), sa = Math.sin(th);
    // 超椭圆：比纯圆更扁平挺括，边缘圆润倒角
    const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.72) * halfThick;
    const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 0.72) * halfWidth;
    profile.push([sx, sy]);
  }

  const rings = [];
  for (let i = 0; i < spine.length; i++) {
    const p = spine[i];
    const prev = spine[Math.max(0, i - 1)];
    const next = spine[Math.min(spine.length - 1, i + 1)];
    let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;

    // 让厚度方向大致朝径向 X 外侧，宽度方向垂直于切线与径向
    let nx = 1, ny = 0, nz = 0;
    const dot = nx * tx + ny * ty + nz * tz;
    nx -= dot * tx; ny -= dot * ty; nz -= dot * tz;
    let nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-4) { nx = 0; ny = 0; nz = 1; nl = 1; }
    nx /= nl; ny /= nl; nz /= nl;
    const bx = ty * nz - tz * ny;
    const by = tz * nx - tx * nz;
    const bz = tx * ny - ty * nx;

    const ring = [];
    for (const [px, py] of profile) {
      ring.push([
        p[0] + nx * px + bx * py,
        p[1] + ny * px + by * py,
        p[2] + nz * px + bz * py,
      ]);
    }
    rings.push(ring);
  }

  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const j2 = (j + 1) % seg;
      tri(T, rings[i][j], rings[i + 1][j2], rings[i + 1][j], col, mat, true);
      tri(T, rings[i][j], rings[i][j2], rings[i + 1][j2], col, mat, true);
    }
  }
}

/* ---------------- 2.7 耳机实体入口 ---------------- */

export function buildHeadphoneParts(variant, accent) {
  if (variant === 'tws') return buildTWSParts(accent);
  if (variant === 'in') return buildInEarParts(accent);
  return buildOverEarParts(accent);
}

/* 通用局部坐标变换：先把零件建在局部列表 tmp（期间暂停写入 partState，避免未变换坐标混入零件），再整体旋转平移写入目标层 T */
function pushTransformed(dst, buildFn, xform) {
  const savedPart = partState.current;
  const savedSub = partState.sub;
  partState.current = null;
  partState.sub = null;
  const tmp = [];
  try {
    buildFn(tmp);
  } finally {
    partState.current = savedPart;
    partState.sub = savedSub;
  }
  for (const t of tmp) {
    tri(
      dst,
      xform(t.a),
      xform(t.b),
      xform(t.c),
      t.col,
      t.mat,
      t.smooth,
      t.normals
    );
  }
}

/* 通用薄壁伞状硅胶耳塞套（中空伞裙 + 内导管芯 + 防尘网），沿方向轴 [a -> b] 生成 */
function addUmbrellaTip(T, a, b, rOuter, rStem, colSil, colDark, seg = 28) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const ax = dx / len, ay = dy / len, az = dz / len;
  const pt = (t) => [a[0] + ax * len * t, a[1] + ay * len * t, a[2] + az * len * t];

  // 外伞裙（流线穹顶 + 底部微翻边，底部开口中空）
  addLathe(T, pt(0.05), pt(1.0), splineLathe([
    [0.00, rOuter * 0.94],
    [0.18, rOuter * 1.02],
    [0.48, rOuter * 0.95],
    [0.76, rOuter * 0.74],
    [0.92, rStem * 1.18],
    [1.00, rStem * 1.02],
  ], 18), seg, colSil, 0, { smooth: true, capStart: false, capEnd: false });

  // 伞裙内壁（真实薄壁厚度）
  addLathe(T, pt(0.07), pt(0.94), splineLathe([
    [0.00, rOuter * 0.84],
    [0.24, rOuter * 0.88],
    [0.68, rOuter * 0.66],
    [1.00, rStem * 0.94],
  ], 14), seg, colSil.clone().multiplyScalar(0.9), 0, { smooth: true, capStart: false, capEnd: false, inward: true });

  // 内导管芯 + 顶部透声防尘网
  addLathe(T, pt(0.0), pt(0.92), [
    { t: 0.0, r: rStem * 1.02 },
    { t: 1.0, r: rStem * 0.92 },
  ], 20, colSil.clone().multiplyScalar(0.84), 0, { smooth: true, capStart: false });
  addLathe(T, pt(0.90), pt(0.98), [
    { t: 0.0, r: rStem * 0.76 },
    { t: 1.0, r: rStem * 0.68 },
  ], 16, colDark, 3, { smooth: true });
}

/* ============================================================================
 * 1. 旗舰头戴式耳机（Over-Ear：圆角平顶铝合金耳罩 + 宽幅扁平金属转轴支架 + 厚实一体头梁）
 * ============================================================================ */

export function buildOverEarParts(accent) {
  const T = { padL: [], padR: [], cupL: [], cupR: [], driverL: [], driverR: [], hboard: [], band: [] };
  const cAccent = new THREE.Color(accent || '#cfd6df').lerp(new THREE.Color('#9aa4b2'), 0.22);
  const cBand = cAccent.clone().multiplyScalar(0.92);
  const cPads = new THREE.Color('#2d3138');
  const cMetal = new THREE.Color('#bcc6d2');
  const cMetalDark = new THREE.Color('#7f8996');
  const cDark = new THREE.Color('#1d2127');
  const cPCB = new THREE.Color('#367c5b');
  const cBatt = new THREE.Color('#7a8490');
  const cMag = new THREE.Color('#565d67');
  const cThread = new THREE.Color('#9ca5b0');
  const cInner = new THREE.Color('#383d45');
  const cFoamInner = new THREE.Color('#252930');
  const cMesh = new THREE.Color('#868f98');
  const cCopper = new THREE.Color('#b89262');

  const CY = 84;
  const CX = 64;
  const tiltZ = 11.5 * (Math.PI / 180); // 自然贴耳内倾夹紧角
  const yawY = 7.0 * (Math.PI / 180);   // 自然包覆脸颊前倾角

  const makeCupXform = (s) => {
    const cz = Math.cos(-s * tiltZ), sz = Math.sin(-s * tiltZ);
    const cy = Math.cos(s * yawY), sy = Math.sin(s * yawY);
    return (p) => {
      let x = p[0], y = p[1], z = p[2];
      const x1 = x * cz - y * sz;
      const y1 = x * sz + y * cz;
      const x2 = x1 * cy + z * sy;
      const z2 = -x1 * sy + z * cy;
      return [s * CX + x2, CY + y1, z2];
    };
  };

  /* ---- 左右耳罩、厚实蛋白皮耳垫、40mm 倾斜动圈单元、宽幅铝合金支架 ---- */
  for (const s of [-1, 1]) {
    const side = s < 0 ? '左' : '右';
    const padKey = s < 0 ? 'padL' : 'padR';
    const cupKey = s < 0 ? 'cupL' : 'cupR';
    const drvKey = s < 0 ? 'driverL' : 'driverR';
    const xf = makeCupXform(s);

    /* 饱满厚实的人体工学记忆棉耳垫（跑道椭圆轮廓，贴耳侧厚实圆润） */
    beginPart(padKey, `${side}记忆棉耳垫`);
    pushTransformed(T[padKey], (padTmp) => {
      // 主环面：更厚实宽阔的蛋白皮记忆棉
      addTorusX(padTmp, s * -7.5, 0, 0, 31.8, 12.6, 64, 34, cPads, 0, { kY: 1.24, kZ: 0.90 });
      // 耳垫背板硬质卡扣基环
      addTorusX(padTmp, s * 2.0, 0, 0, 38.2, 2.2, 64, 14, cDark, 0, { kY: 1.24, kZ: 0.90 });
      // 内侧声学防尘透声网布
      addLathe(padTmp, [s * -4.8, 0, 0], [s * -3.8, 0, 0], [
        { t: 0, r: 23.5 }, { t: 1, r: 23.0 },
      ], 36, cFoamInner, 0, { smooth: true, scaleUV: [0.88, 1.22] });
    }, xf);
    endPart();

    /* 旗舰圆角微平顶铝合金耳罩壳（AirPods Max / Sony XM5 融合工业轮廓，告别鸡蛋感） */
    beginPart(cupKey, `${side}铝合金罩壳`);
    pushTransformed(T[cupKey], (cupTmp) => {
      // 外壳主轮廓：直壁大 R 角过渡至微弧平顶，现代旗舰感极强
      addLathe(cupTmp, [s * 2.0, 0, 0], [s * 34.0, 0, 0], splineLathe([
        [0.00, 39.6],
        [0.10, 41.2],
        [0.35, 41.4],
        [0.62, 40.2],
        [0.78, 37.6],
        [0.90, 32.0],
        [0.96, 24.0],
        [1.00, 12.0],
      ], 26), 64, cAccent, 1, { smooth: true, scaleUV: [0.90, 1.24], capStart: false });
      // 外侧细腻微凸一体平顶盖
      addLathe(cupTmp, [s * 33.4, 0, 0], [s * 35.0, 0, 0], [
        { t: 0, r: 12.6 }, { t: 0.7, r: 8.5 }, { t: 1, r: 2.0 },
      ], 40, cAccent, 1, { smooth: true, scaleUV: [0.90, 1.24] });
      // 内声学腔壁
      addLathe(cupTmp, [s * 3.5, 0, 0], [s * 31.0, 0, 0], splineLathe([
        [0.00, 36.8], [0.20, 38.2], [0.65, 36.8], [0.88, 30.2], [1.00, 10.0],
      ], 16), 44, cInner, 0, { smooth: true, scaleUV: [0.90, 1.24], capStart: false, capEnd: true, inward: true });
      // 内部吸音阻尼海绵
      addLathe(cupTmp, [s * 20.0, 0, 0], [s * 24.5, 0, 0], [
        { t: 0, r: 25.0 }, { t: 0.7, r: 25.0 }, { t: 1, r: 21.5 },
      ], 32, cFoamInner, 0, { smooth: true, scaleUV: [0.90, 1.24] });
      // 精致细微 CNC 高光装饰倒角环
      addTorusX(cupTmp, s * 29.8, 0, 0, 33.2, 0.75, 64, 12, cMetal, 1, { kY: 1.24, kZ: 0.90 });
      // 顶部 & 前侧隐藏式主动降噪麦克风细槽（贴面精致开孔）
      addBox(cupTmp, s * 20.5, 42.2, 6.0, 2.2, 1.6, 8.5, cDark, 3);
      addBox(cupTmp, s * 17.5, -18.0, 33.8, 2.0, 7.2, 1.6, cDark, 3);
    }, xf);
    endPart();

    /* 左右侧功能接口与物理控制件（无外伸大头麦，高级旗舰设计） */
    if (s < 0) {
      beginPart('cupL', '接口与状态灯');
      pushTransformed(T.cupL, (ctrlTmp) => {
        // 底部 USB-C 充电口金属环 + 3.5mm 音频接口
        addLathe(ctrlTmp, [-15, -45.5, 4], [-15, -48.5, 4], [
          { t: 0, r: 4.2 }, { t: 1, r: 3.8 },
        ], 18, cMetalDark, 1, { smooth: true, scaleUV: [1.4, 0.7] });
        addLathe(ctrlTmp, [-15, -47.2, 4], [-15, -48.8, 4], [
          { t: 0, r: 2.6 }, { t: 1, r: 2.4 },
        ], 14, cDark, 3, { smooth: true, scaleUV: [1.4, 0.65] });
        addLathe(ctrlTmp, [-15, -45.2, -10], [-15, -48.0, -10], [
          { t: 0, r: 3.1 }, { t: 1, r: 2.8 },
        ], 16, cMetal, 1, { smooth: true });
        addLathe(ctrlTmp, [-15, -47.0, -10], [-15, -48.2, -10], [
          { t: 0, r: 1.8 }, { t: 1, r: 1.8 },
        ], 12, cDark, 3, { smooth: true });
      }, xf);
      endPart();
    } else {
      beginPart('cupR', '数码旋钮与降噪键');
      pushTransformed(T.cupR, (rCtrl) => {
        // 右耳罩顶部 CNC 数码音量旋钮（Digital Crown 风格）
        addLathe(rCtrl, [18.5, 43.0, -9.0], [18.5, 48.2, -9.0], [
          { t: 0, r: 5.2 }, { t: 0.18, r: 5.6 }, { t: 0.85, r: 5.6 }, { t: 1, r: 4.8 },
        ], 24, cMetal, 1, { smooth: true });
        // 顶部后侧长条形降噪/通透切换键
        addBox(rCtrl, 18.0, 44.6, -24.5, 4.8, 3.2, 11.5, cMetalDark, 1);
      }, xf);
      endPart();
    }

    /* 40mm 倾斜动圈单元：折环球顶振膜 + 钕磁路 + 音圈 + 护网 */
    const drvCenterA = xf([s * -1, 0, 0]);
    const drvCenterB = xf([s * 12, 0, 0]);
    const subs = [
      { name: '振膜', x: drvCenterA[0], y: drvCenterA[1], z: drvCenterA[2], tris: [] },
      { name: '磁路', x: drvCenterB[0], y: drvCenterB[1], z: drvCenterB[2], tris: [] },
    ];
    beginPart(drvKey, `${side}动圈单元`, { subs });
    partState.sub = subs[0];
    pushTransformed(T[drvKey], (d0) => {
      addLathe(d0, [s * 3.5, 0, 0], [s * 0.2, 0, 0], [
        { t: 0, r: 34.5 }, { t: 0.7, r: 33.5 }, { t: 1, r: 31.5 },
      ], 36, cMetal, 1, { smooth: true, scaleUV: [0.90, 1.24] });
      addLathe(d0, [s * 0.4, 0, 0], [s * -2.6, 0, 0], [
        { t: 0, r: 24.5 }, { t: 0.45, r: 22.0 }, { t: 0.85, r: 15.0 }, { t: 1, r: 6.5 },
      ], 32, cDark, 3, { smooth: true, scaleUV: [0.90, 1.24] });
    }, xf);

    partState.sub = subs[1];
    pushTransformed(T[drvKey], (d1) => {
      addLathe(d1, [s * 3.5, 0, 0], [s * 7.8, 0, 0], [
        { t: 0, r: 15.5 }, { t: 1, r: 15.5 },
      ], 26, cCopper, 6, { smooth: true });
      addLathe(d1, [s * 7.8, 0, 0], [s * 16.5, 0, 0], [
        { t: 0, r: 24.5 }, { t: 0.55, r: 23.5 }, { t: 1, r: 14.5 },
      ], 28, cMag, 1, { smooth: true, scaleUV: [0.90, 1.24] });
    }, xf);
    partState.sub = null;
    endPart();

    beginPart(drvKey, `${side}声学护网`);
    pushTransformed(T[drvKey], (grTmp) => {
      const gx = s * -2.2;
      addTorusX(grTmp, gx, 0, 0, 28.4, 1.2, 48, 8, cMetal, 1, { kY: 1.24, kZ: 0.90 });
      addTorusX(grTmp, gx, 0, 0, 19.8, 0.55, 40, 6, cMesh, 1, { kY: 1.24, kZ: 0.90 });
      addTorusX(grTmp, gx, 0, 0, 11.4, 0.55, 32, 6, cMesh, 1, { kY: 1.24, kZ: 0.90 });
      for (let a = 0; a < 12; a++) {
        const ph = (a / 12) * Math.PI * 2;
        const pA = [gx, Math.cos(ph) * 5.2 * 1.24, Math.sin(ph) * 5.2 * 0.90];
        const pB = [gx, Math.cos(ph) * 28.0 * 1.24, Math.sin(ph) * 28.0 * 0.90];
        addLathe(grTmp, pA, pB, [{ t: 0, r: 0.45 }, { t: 1, r: 0.45 }], 5, cMesh, 1, { smooth: true });
      }
      addLathe(grTmp, [gx - 0.7, 0, 0], [gx + 0.7, 0, 0], [
        { t: 0, r: 5.4 }, { t: 0.6, r: 5.0 }, { t: 1, r: 3.4 },
      ], 16, cDark, 3, { smooth: true, scaleUV: [0.90, 1.24] });
    }, xf);
    endPart();

    /* 旗舰扁平宽幅 CNC 铝合金支架臂 + 精密阻尼转轴套筒 + 实心伸缩滑臂 */
    beginPart('band', s < 0 ? '左转轴与伸缩臂' : '右转轴与伸缩臂');
    const cupTopCenter = xf([s * 17.5, 46.5, 0]);
    const pivotF = xf([s * 17.0, 2.0, 38.0]);
    const pivotB = xf([s * 17.0, 2.0, -38.0]);
    const hingeTop = [s * 84.5, 146.0, 0];
    const sliderTop = [s * 80.5, 165.0, 0];

    // 扁平宽幅铝合金双翼叉臂（截面 2.8mm 厚 × 6.2mm 宽，告别细铁丝感）
    addFlatArm(T.band, [
      hingeTop,
      [s * 88.5, 134, 17],
      [s * 90.0, 112, 33],
      pivotF,
    ], 2.6, 5.4, cMetal, 1, 28);
    addFlatArm(T.band, [
      hingeTop,
      [s * 88.5, 134, -17],
      [s * 90.0, 112, -33],
      pivotB,
    ], 2.6, 5.4, cMetal, 1, 28);

    // 耳罩顶部隐藏式中央转轴支柱（与双翼形成稳固工业机械连接）
    addLathe(T.band, [cupTopCenter[0], cupTopCenter[1] - 3, 0], [hingeTop[0] - s * 1.5, hingeTop[1] - 6, 0], [
      { t: 0, r: 5.4 }, { t: 0.5, r: 4.8 }, { t: 1, r: 5.2 },
    ], 20, cMetalDark, 1, { smooth: true });

    // 耳罩前后 CNC 金属转轴端盖
    for (const [piv, zs] of [[pivotF, 1], [pivotB, -1]]) {
      addLathe(T.band, [piv[0], piv[1], piv[2] - zs * 3.8], [piv[0], piv[1], piv[2] + zs * 2.8], [
        { t: 0, r: 5.6 }, { t: 0.72, r: 6.2 }, { t: 1, r: 4.2 },
      ], 24, cMetal, 1, { smooth: true });
    }

    // 顶部精密阻尼旋转套筒（Swivel Housing）
    addLathe(T.band, [hingeTop[0] + s * 0.8, hingeTop[1] - 7.5, 0], [hingeTop[0] - s * 1.6, hingeTop[1] + 6.5, 0], [
      { t: 0, r: 7.4 }, { t: 0.25, r: 8.6 }, { t: 0.78, r: 8.6 }, { t: 1, r: 7.6 },
    ], 28, cBand, 0, { smooth: true, scaleUV: [0.85, 1.22] });

    // 扁平宽幅金属伸缩滑轨（顺滑嵌入头梁两端）
    addFlatArm(T.band, [
      [hingeTop[0] - s * 0.5, hingeTop[1] + 4, 0],
      [s * 83.0, 156, 0],
      sliderTop,
    ], 3.8, 9.2, cMetal, 1, 14);
    endPart();
  }

  /* ---- 内部主板、软包锂电池、头梁内穿线 ---- */
  const xfR = makeCupXform(1);
  const xfL = makeCupXform(-1);

  beginPart('hboard', '蓝牙降噪主板');
  pushTransformed(T.hboard, (pcbTmp) => {
    addBox(pcbTmp, 22, 0, 0, 1.6, 32, 34, cPCB, 2);
    addBox(pcbTmp, 23.4, 7, 3, 2.2, 8.5, 9.5, cMetal, 1);
    addBox(pcbTmp, 23.2, -9, -7, 1.6, 6.2, 7.2, cDark, 3);
    addBox(pcbTmp, 23.2, -2, 11, 1.2, 4.2, 5.2, cCopper, 6);
  }, xfR);
  endPart();

  beginPart('hboard', '软包锂电池');
  pushTransformed(T.hboard, (batTmp) => {
    addBox(batTmp, -22.5, 0, 0, 6.2, 36, 28, cBatt, 1);
    addBox(batTmp, -22.5, 19.2, 0, 4.8, 2.4, 24, cCopper, 6);
  }, xfL);
  endPart();

  beginPart('hboard', '头梁穿线');
  const wire = [[-80, 118, 0]];
  for (let i = 0; i <= 28; i++) {
    const t = i / 28;
    wire.push([-77.5 + 155 * t, 161 + 52 * Math.sin(Math.PI * t), 0]);
  }
  wire.push([80, 118, 0]);
  addSmoothTube(T.hboard, wire, 1.35, 8, cDark, 0, { samples: 44 });
  endPart();

  /* ---- 宽厚一体化记忆棉头梁（32mm 宽 × 11.5mm 厚，大气稳重） ---- */
  beginPart('band', '宽幅一体头梁');
  addArcBand(T.band, -80.5, 80.5, 161, 56, 11.2, 32, 72, cBand, 0, { taper: 0.36, corner: 4.8, smooth: true, cornerSeg: 8 });
  // 头梁外侧中心缝线装饰棱
  addArcBand(T.band, -80.5, 80.5, 162.4, 56, 11.4, 5.6, 64, cBand.clone().multiplyScalar(0.88), 0, { taper: 0.36, corner: 1.5, smooth: true, cornerSeg: 5 });
  endPart();

  beginPart('band', '记忆棉头垫');
  addArcBand(T.band, -80.5, 80.5, 154, 56, 11.2, 27, 52, cPads, 0, { tStart: 0.12, tEnd: 0.88, taper: 0.20, corner: 5.0, smooth: true, cornerSeg: 8 });
  addStitchLine(T.band, -80.5, 80.5, 154, 56, 11.2, 27, 0.20, 0.12, 0.88, 1, cThread);
  addStitchLine(T.band, -80.5, 80.5, 154, 56, 11.2, 27, 0.20, 0.12, 0.88, -1, cThread);
  endPart();

  finalizeParts();
  return { T, m: { device: 'headphone', variant: 'over' }, W: 194, D: 100 };
}

/* ============================================================================
 * 2. 真无线入耳式耳机（TWS：C1 连续无缝前后壳 + 平滑过渡耳机柄 + 水平横向拆解）
 * ============================================================================ */

export function buildTWSParts(accent) {
  const T = { shell: [], board: [], unit: [], front: [], tip: [] };
  const cShell = new THREE.Color(accent || '#eef2f6').lerp(new THREE.Color('#e2e7ee'), 0.2);
  const cFront = cShell.clone().multiplyScalar(0.985);
  const cSilicone = new THREE.Color('#f2f5f9');
  const cDark = new THREE.Color('#1d2127');
  const cMetal = new THREE.Color('#bcc6d1');
  const cPCB = new THREE.Color('#367c5b');
  const cBatt = new THREE.Color('#7a8490');
  const cCopper = new THREE.Color('#c89c56');

  /* 两只耳机沿 Z 轴错落陈列，共享同一水平 X 声学装配轴（耳塞套朝 -X、后壳朝 +X），
   * 拆解时 5 层沿 ±X 水平拉出，完全零重叠 */
  const buds = [
    { side: '左', ox: 0, oy: 24, oz: -18, yaw: 0.10 },
    { side: '右', ox: 0, oy: 24, oz: 18,  yaw: -0.10 },
  ];

  // 统一连续腰线控制点（x ∈ [-10.5, +10.2]，在 x=0 处水平切线 r=9.1，前后壳严丝合缝无台阶）
  const backProfile = splineLathe([
    [0.00, 9.10],
    [0.18, 9.05],
    [0.45, 8.55],
    [0.72, 7.10],
    [0.88, 5.10],
    [0.96, 3.20],
    [1.00, 1.40],
  ], 20);
  const frontProfile = splineLathe([
    [0.00, 9.10],
    [0.18, 9.02],
    [0.44, 8.20],
    [0.68, 6.55],
    [0.88, 4.75],
    [1.00, 4.15],
  ], 20);

  for (const bud of buds) {
    const cy = Math.cos(bud.yaw), sy = Math.sin(bud.yaw);
    const xf = (p) => [
      bud.ox + p[0] * cy + p[2] * sy,
      bud.oy + p[1],
      bud.oz - p[0] * sy + p[2] * cy,
    ];

    /* 1. 无缝后壳 + 平滑喇叭口过渡耳机柄 */
    beginPart('shell', `${bud.side}后壳与耳机柄`);
    pushTransformed(T.shell, (sh) => {
      // 后腔（x: 0 -> +10.2，与前腔共享完全一致的截面参数与法线切线）
      addLathe(sh, [0, 0, 0], [10.2, 0, 0], backProfile, 36, cShell, 0, {
        smooth: true, scaleUV: [0.92, 1.08], capStart: false,
      });
      // 外侧贴面超薄椭圆形降噪麦克风网（紧贴曲面，不再方盒凸出）
      addLathe(sh, [6.2, 5.6, 0], [7.3, 6.5, 0], [
        { t: 0, r: 2.3 }, { t: 0.7, r: 2.2 }, { t: 1, r: 1.6 },
      ], 18, cDark, 3, { smooth: true, scaleUV: [0.55, 1.35] });

      // 耳机柄与后壳之间的平滑喇叭形过渡领口（消除硬切圆柱割裂感）
      addLathe(sh, [3.2, -5.8, 0], [4.2, -11.8, 0.3], splineLathe([
        [0.00, 5.40],
        [0.25, 4.35],
        [0.55, 3.45],
        [0.82, 3.05],
        [1.00, 2.95],
      ], 14), 24, cShell, 0, { smooth: true, scaleUV: [0.94, 1.04], capStart: false, capEnd: false });

      // 流线微斜耳机柄主体
      addSmoothTube(sh, [
        [4.1, -11.4, 0.25],
        [4.7, -18.0, 0.75],
        [5.2, -24.2, 1.25],
      ], 2.95, 22, cShell, 0, { samples: 20 });

      // 柄身前侧微凹触控力度感应区
      addLathe(sh, [4.8, -17.5, 2.55], [4.8, -17.5, 2.95], [
        { t: 0, r: 1.5 }, { t: 1, r: 1.3 },
      ], 16, cShell.clone().multiplyScalar(0.86), 0, { smooth: true, scaleUV: [0.65, 2.2] });

      // 柄底镀铬金属充电环 + 底部通话麦克风网
      addLathe(sh, [5.15, -23.8, 1.22], [5.3, -25.8, 1.4], [
        { t: 0, r: 2.95 }, { t: 0.68, r: 2.85 }, { t: 1, r: 2.0 },
      ], 22, cMetal, 1, { smooth: true });
      addLathe(sh, [5.3, -25.7, 1.4], [5.32, -26.1, 1.42], [
        { t: 0, r: 1.35 }, { t: 1, r: 1.15 },
      ], 14, cDark, 3, { smooth: true });
    }, xf);
    endPart();

    /* 2. C1 连续无缝前腔 + 椭圆声学出音导管 */
    beginPart('front', `${bud.side}前腔与导管`);
    pushTransformed(T.front, (fr) => {
      // 前腔（x: 0 -> -10.5，在 x=0 处与后壳 100% 重合无缝）
      addLathe(fr, [0, 0, 0], [-10.5, 0, 0], frontProfile, 36, cFront, 0, {
        smooth: true, scaleUV: [0.92, 1.08], capStart: false,
      });
      // 椭圆金属出音嘴导管（自然沿 -X 微微上扬）
      addLathe(fr, [-9.8, 0, 0], [-14.2, 0.6, 0], [
        { t: 0, r: 4.2 }, { t: 0.85, r: 4.0 }, { t: 1, r: 3.5 },
      ], 24, cMetal, 1, { smooth: true, scaleUV: [0.86, 1.12] });
      // 贴面内侧泄压网与皮肤光学传感器（薄贴片，无穿模黑洞）
      addLathe(fr, [-3.8, 6.4, 2.2], [-4.1, 7.1, 2.5], [
        { t: 0, r: 1.85 }, { t: 1, r: 1.5 },
      ], 16, cDark, 3, { smooth: true, scaleUV: [0.7, 1.4] });
      addLathe(fr, [-3.6, -5.6, 3.6], [-3.9, -6.2, 4.1], [
        { t: 0, r: 1.45 }, { t: 1, r: 1.2 },
      ], 14, cDark, 3, { smooth: true });
    }, xf);
    endPart();

    /* 3. 薄壁伞状硅胶耳塞套 */
    beginPart('tip', `${bud.side}耳塞套`);
    pushTransformed(T.tip, (tp) => {
      addUmbrellaTip(tp, [-11.5, 0.3, 0], [-19.8, 1.2, 0], 6.9, 3.4, cSilicone, cDark, 28);
    }, xf);
    endPart();

    /* 4. 11mm 定制动圈单元（振膜 + 钕磁路 + FPC 软排线） */
    const dA = xf([-4.6, 0, 0]);
    const dB = xf([-0.4, 0, 0]);
    const subs = [
      { name: '振膜', x: dA[0], y: dA[1], z: dA[2], tris: [] },
      { name: '磁路', x: dB[0], y: dB[1], z: dB[2], tris: [] },
    ];
    beginPart('unit', `${bud.side}动圈单元`, { subs });
    partState.sub = subs[0];
    pushTransformed(T.unit, (u0) => {
      addLathe(u0, [-2.2, 0, 0], [-6.2, 0.2, 0], [
        { t: 0, r: 6.5 }, { t: 0.65, r: 6.2 }, { t: 1, r: 5.3 },
      ], 26, cMetal, 1, { smooth: true });
      addLathe(u0, [-5.8, 0.2, 0], [-7.4, 0.3, 0], [
        { t: 0, r: 4.8 }, { t: 1, r: 2.0 },
      ], 22, cDark, 3, { smooth: true });
    }, xf);
    partState.sub = subs[1];
    pushTransformed(T.unit, (u1) => {
      addLathe(u1, [1.8, 0, 0], [-2.2, 0, 0], [
        { t: 0, r: 5.3 }, { t: 0.7, r: 6.1 }, { t: 1, r: 6.3 },
      ], 24, cDark, 3, { smooth: true });
      addBox(u1, 2.5, -3.4, 0, 1.0, 6.2, 3.2, cCopper, 6);
    }, xf);
    partState.sub = null;
    endPart();

    /* 5. 主板与柱形锂电池（SiP 堆叠降噪主板 + 耳机柄柱形电芯 + 镀金触点） */
    beginPart('board', `${bud.side}主板与电池`);
    pushTransformed(T.board, (bd) => {
      addBox(bd, 4.4, 0.4, 0, 2.2, 9.8, 8.2, cPCB, 2);
      addBox(bd, 5.8, 1.0, 0, 1.2, 5.2, 5.2, cDark, 3);
      addLathe(bd, [4.2, -7.2, 0.1], [5.0, -22.2, 1.1], [
        { t: 0, r: 2.0 }, { t: 1, r: 2.0 },
      ], 18, cBatt, 1, { smooth: true });
      addBox(bd, 5.1, -23.4, 1.2, 2.6, 1.2, 2.6, cCopper, 6);
    }, xf);
    endPart();
  }

  finalizeParts();
  return { T, m: { device: 'headphone', variant: 'tws' }, W: 88, D: 62 };
}

/* ============================================================================
 * 3. 真实有线入耳式耳机（精致圆润入耳腔体 + 纤细优雅双圈长盘线 + 线控 + 真实比例 3.5mm 插头）
 * ============================================================================ */

export function buildInEarParts(accent) {
  const T = { cable: [], body: [], unit: [], tip: [] };
  const cBody = new THREE.Color(accent || '#cfd6df').lerp(new THREE.Color('#9aa4b2'), 0.2);
  const cFace = cBody.clone().lerp(new THREE.Color('#e8edf4'), 0.38);
  const cSilicone = new THREE.Color('#e6ebf2');
  const cDark = new THREE.Color('#1f2329');
  const cCable = new THREE.Color('#272b33');
  const cMetal = new THREE.Color('#bcc6d2');
  const cCopper = new THREE.Color('#cfa355');
  const cPCB = new THREE.Color('#367c5b');

  /* 两只耳机位于上方，统一朝 -X 出音（方便水平横向拆出耳塞套与单元，线材向下平滑脱开） */
  const buds = [
    { side: '左', bx: -4, by: 36, bz: -15 },
    { side: '右', bx: -4, by: 36, bz: 15 },
  ];

  for (const bud of buds) {
    const { bx, by, bz } = bud;

    /* 1. 精致流线入耳式腔体 + 金属声学背盖 + 斜向出音嘴 + 底部防折尾柄 */
    beginPart('body', `${bud.side}入耳腔体`);
    // 紧凑圆润的声学主腔（长 15mm，直径 ~13.5mm，与真实经典入耳耳机等比）
    addLathe(T.body, [bx + 7.5, by, bz], [bx - 7.5, by, bz], splineLathe([
      [0.00, 3.2],
      [0.10, 5.8],
      [0.32, 7.0],
      [0.62, 6.7],
      [0.86, 5.2],
      [1.00, 3.6],
    ], 22), 32, cBody, 0, { smooth: true, scaleUV: [0.94, 1.06] });
    // 外侧拉丝金属圆盖 + 微细调音环
    addLathe(T.body, [bx + 6.4, by, bz], [bx + 8.0, by, bz], [
      { t: 0, r: 5.7 }, { t: 0.72, r: 5.5 }, { t: 1, r: 4.2 },
    ], 28, cFace, 1, { smooth: true });
    // 倾斜 CNC 金属出音嘴
    addLathe(T.body, [bx - 6.8, by, bz], [bx - 12.2, by - 1.2, bz], [
      { t: 0, r: 3.6 }, { t: 0.78, r: 3.3 }, { t: 0.90, r: 3.7 }, { t: 1, r: 3.1 },
    ], 22, cMetal, 1, { smooth: true });
    // 底部一体化流线防折尾柄（SR Strain Relief，平滑衔接耳机线）
    addLathe(T.body, [bx + 2.2, by - 5.2, bz], [bx + 2.4, by - 14.2, bz], splineLathe([
      [0.00, 2.8],
      [0.35, 2.1],
      [0.75, 1.65],
      [1.00, 1.35],
    ], 12), 18, cDark, 0, { smooth: true });
    endPart();

    /* 2. 薄壁伞状硅胶耳塞套 */
    beginPart('tip', `${bud.side}耳塞套`);
    addUmbrellaTip(
      T.tip,
      [bx - 10.2, by - 0.8, bz],
      [bx - 17.6, by - 2.2, bz],
      6.2,
      3.1,
      cSilicone,
      cDark,
      26
    );
    endPart();

    /* 3. 10mm 动圈 + 动铁声学单元 */
    const subs = [
      { name: '动圈振膜', x: bx - 3.2, y: by, z: bz, tris: [] },
      { name: '钕磁路与分频', x: bx + 1.8, y: by, z: bz, tris: [] },
    ];
    beginPart('unit', `${bud.side}声学单元`, { subs });
    partState.sub = subs[0];
    addLathe(T.unit, [bx - 1.0, by, bz], [bx - 4.8, by - 0.3, bz], [
      { t: 0, r: 5.2 }, { t: 0.7, r: 4.8 }, { t: 1, r: 3.6 },
    ], 24, cMetal, 1, { smooth: true });
    partState.sub = subs[1];
    addLathe(T.unit, [bx + 3.2, by, bz], [bx - 1.0, by, bz], [
      { t: 0, r: 4.4 }, { t: 1, r: 5.0 },
    ], 22, cDark, 3, { smooth: true });
    addBox(T.unit, bx + 2.8, by + 3.0, bz, 1.4, 3.6, 4.2, cPCB, 2);
    partState.sub = null;
    endPart();

    /* 4a. 左右纤细耳机支线（真实线径 r=0.82mm，从尾柄柔顺自然下垂汇入分线器） */
    beginPart('cable', `${bud.side}耳支线`);
    addSmoothTube(T.cable, [
      [bx + 2.4, by - 13.8, bz],
      [bx + 3.0, by - 24.0, bz * 0.96],
      [bx + 2.2, by - 36.0, bz * 0.72],
      [bx + 0.8, by - 46.0, bz * 0.32],
      [0, -14.0, bz * 0.08],
      [0, -16.5, 0],
    ], 0.82, 10, cCable, 0, { samples: 40 });
    endPart();
  }

  /* 4b. 右侧纤薄三键线控麦克风（自然串接在右支线上） */
  beginPart('cable', '三键线控麦克风');
  addLathe(T.cable, [bxLine(1.9), 2.5, 11.4], [bxLine(1.3), -6.5, 6.2], [
    { t: 0, r: 1.2 }, { t: 0.14, r: 2.5 }, { t: 0.86, r: 2.5 }, { t: 1, r: 1.2 },
  ], 18, cDark, 0, { smooth: true, scaleUV: [0.78, 1.15] });
  // 三颗金属微凸按键（+ / 播放 / -）
  for (const k of [-2.4, 0, 2.4]) {
    addBox(T.cable, 0.2, -2.0 + k * 0.85, 8.8 + k * 0.55, 1.2, 1.5, 1.4, cMetal, 1);
  }
  endPart();

  /* 4c. 小巧金属分线器 + 束线滑扣 */
  beginPart('cable', '金属分线器');
  addLathe(T.cable, [0, -15.2, 0], [0, -23.5, 0], [
    { t: 0, r: 1.8 }, { t: 0.25, r: 2.8 }, { t: 0.8, r: 2.6 }, { t: 1, r: 1.7 },
  ], 20, cMetal, 1, { smooth: true });
  // 束线滑扣（分线器上方）
  addLathe(T.cable, [0, -11.5, 0], [0, -14.0, 0], [
    { t: 0, r: 2.0 }, { t: 1, r: 2.0 },
  ], 16, cDark, 0, { smooth: true });
  endPart();

  /* 4d. 优雅双圈盘绕长主线（真实长线收纳形态，视觉展开约 480mm，告别短粗假线） */
  beginPart('cable', '双圈收纳长主线');
  const coilPts = [[0, -23.2, 0], [2, -31.0, 4], [14, -36.5, 10]];
  const turns = 1.92;
  const N = 46;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const th = -0.35 + u * turns * Math.PI * 2;
    const rx = 31 + 3.2 * Math.sin(u * Math.PI);
    const rz = 21 + 2.6 * Math.cos(u * Math.PI);
    const y = -37.0 - u * 5.0; // 两圈微微错层叠放，不穿模
    coilPts.push([Math.cos(th) * rx, y, Math.sin(th) * rz]);
  }
  // 从收纳圈自然顺滑引出至 3.5mm 插头尾端
  coilPts.push([32, -41.5, 10], [42, -41.5, 16], [50, -41.5, 20]);
  addSmoothTube(T.cable, coilPts, 0.92, 10, cCable, 0, { samples: 120 });
  endPart();

  /* 4e. 真实比例纤细 3.5mm 镀金直插头（插针直径 3.2mm，与耳机腔体尺寸完全协调） */
  beginPart('cable', '3.5mm 镀金直插头');
  const px = 50, py = -41.5, pz = 20;
  // 沿 [0.89, 0, 0.45] 方向自然延伸
  const dir = [0.894, 0, 0.447];
  const pp = (d) => [px + dir[0] * d, py, pz + dir[2] * d];
  // 柔性阶梯防折尾套
  addLathe(T.cable, pp(0), pp(6.5), [
    { t: 0, r: 1.35 }, { t: 0.4, r: 1.8 }, { t: 1, r: 2.35 },
  ], 16, cDark, 0, { smooth: true });
  // 金属圆柱插头握柄
  addLathe(T.cable, pp(6.5), pp(21.5), [
    { t: 0, r: 2.65 }, { t: 0.15, r: 2.85 }, { t: 0.85, r: 2.85 }, { t: 1, r: 2.35 },
  ], 20, cMetal, 1, { smooth: true });
  // 标准 3.5mm 镀金四极（TRRS）插针
  addLathe(T.cable, pp(21.5), pp(35.5), [
    { t: 0, r: 1.75 }, { t: 0.88, r: 1.65 }, { t: 0.95, r: 1.80 }, { t: 1, r: 0.75 },
  ], 18, cCopper, 6, { smooth: true });
  // 三道黑色绝缘环
  for (const dRing of [24.8, 28.0, 31.2]) {
    addLathe(T.cable, pp(dRing), pp(dRing + 0.75), [
      { t: 0, r: 1.72 }, { t: 1, r: 1.72 },
    ], 14, cDark, 3, { smooth: true });
  }
  endPart();

  finalizeParts();
  return { T, m: { device: 'headphone', variant: 'in' }, W: 116, D: 84 };
}

function bxLine(v) { return v; }

/* ---------------- 2.8 GLB 资产管线转发（统一由 core/glb-assets.js 管理） ---------------- */
import { ensureTemplateReady, buildFromGLB, getGlbAsset, forceProcedural } from '../core/glb-assets.js';

export { ensureTemplateReady, forceProcedural };
export function getGlbOver() { return getGlbAsset('over'); }
export function buildOverFromGLB(asset, accent) {
  return buildFromGLB({ ...asset, device: 'headphone' }, 'over', accent);
}
