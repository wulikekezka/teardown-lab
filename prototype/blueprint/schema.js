/* 全品类 AI 结构蓝图（Blueprint JSON v1）协议校验、归一化与模板规格转换 */

export const SHELL_KINDS = new Set([
  'shell_slab',
  'shell_box',
  'shell_watch',
  'shell_gamepad',
  'shell_t_barrel',
  'shell_camera',
  'shell_cylinder',
]);

export const COMPONENT_KINDS = new Set([
  'pcb',
  'chip',
  'battery_pouch',
  'battery_cyl',
  'screen',
  'camera_island',
  'optical_lens',
  'cmos_sensor',
  'speaker',
  'motor_fan',
  'motor_rumble',
  'heater_coil',
  'coil_wireless',
  'controls',
  'sensor_ppg',
  'cooling_frame',
  'module_box',
]);

export const ALL_KINDS = new Set([...SHELL_KINDS, ...COMPONENT_KINDS]);

const HEX_RE = /^#[0-9a-f]{6}$/i;
const CAD_OP_MODES = new Set(['add', 'cut', 'intersect']);
const CAD_SHAPES = new Set(['rounded_box', 'hollow_box', 'box', 'cylinder', 'tube', 'sphere', 'cone', 'revolve', 'cut_grid']);
const CAD_OPEN_SIDES = new Set(['front', 'back', 'top', 'bottom', 'left', 'right', 'both', 'none']);

function normalizeCadOps(rawOps, sx, sy, sz, dims, partPos = [0, 0, 0]) {
  if (!Array.isArray(rawOps) || !rawOps.length) return [];
  const limX = Math.max(8, sx * 1.35, (dims?.w || sx) * 1.15);
  const limY = Math.max(8, sy * 1.35, (dims?.h || sy) * 1.15);
  const limZ = Math.max(8, sz * 1.35, (dims?.d || sz) * 1.15);
  const parsed = [];
  for (const item of rawOps.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const op = CAD_OP_MODES.has(item.op) ? item.op : 'add';
    const shape = CAD_SHAPES.has(item.shape) ? item.shape : 'rounded_box';
    const size = Array.isArray(item.size) && item.size.length >= 3
      ? [
        num(item.size[0], sx, 0.5, limX),
        num(item.size[1], sy, 0.5, limY),
        num(item.size[2], sz, 0.5, limZ),
      ]
      : [sx, sy, sz];
    const pos = Array.isArray(item.pos) && item.pos.length >= 3
      ? [
        num(item.pos[0], 0, -limX * 0.85, limX * 0.85),
        num(item.pos[1], 0, -limY * 0.85, limY * 0.85),
        num(item.pos[2], 0, -limZ * 0.85, limZ * 0.85),
      ]
      : [0, 0, 0];
    const rot = Array.isArray(item.rot) && item.rot.length >= 3
      ? [
        num(item.rot[0], 0, -360, 360),
        num(item.rot[1], 0, -360, 360),
        num(item.rot[2], 0, -360, 360),
      ]
      : [0, 0, 0];
    const clean = { op, shape, size, pos, rot };
    if (['x', 'y', 'z'].includes(item.axis)) clean.axis = item.axis;
    if (item.r != null) clean.r = num(item.r, 2, 0, Math.min(size[0], size[1], size[2]) * 0.48);
    if (item.rTop != null) clean.rTop = num(item.rTop, size[0] * 0.3, 0.15, Math.max(size[0], size[2]) * 0.7);
    if (item.bevel != null) clean.bevel = num(item.bevel, 0.6, 0, Math.min(size[0], size[1], size[2]) * 0.35);
    if (item.wall != null) clean.wall = num(item.wall, 2.0, 0.8, Math.min(size[0], size[1], size[2]) * 0.42);
    if (CAD_OPEN_SIDES.has(item.openSide)) clean.openSide = item.openSide;
    if (item.cols != null) clean.cols = Math.round(num(item.cols, 4, 1, 4));
    if (item.rows != null) clean.rows = Math.round(num(item.rows, 3, 1, 3));
    if (shape === 'cut_grid') {
      const c = clean.cols || 4;
      const r = clean.rows || 3;
      if (c * r > 12) {
        clean.cols = Math.min(4, c);
        clean.rows = Math.max(1, Math.floor(12 / clean.cols));
      }
    }
    if (item.holeR != null) clean.holeR = num(item.holeR, 1.5, 0.4, 16);
    if (shape === 'revolve' && Array.isArray(item.profile) && item.profile.length >= 3) {
      clean.profile = item.profile.slice(0, 16).map((pt) => [
        num(pt?.[0], 4, 0.05, Math.max(limX, limZ) * 0.6),
        num(pt?.[1], 0, -limY * 0.6, limY * 0.6),
      ]);
    }
    parsed.push(clean);
  }
  if (!parsed.length) return [];

  // 1. 保证 add 永远在 cut/intersect 之前执行（避免 AI 首条写 cut 导致无底模切空）
  const adds = parsed.filter((o) => o.op === 'add');
  const cuts = parsed.filter((o) => o.op !== 'add').slice(0, 4); // B-Rep 算力预算：单件最多 4 次布尔切割/求交
  const out = [...adds, ...cuts];
  if (!adds.length) return [];

  // 2. 检测并修正 AI 误将世界坐标 part.pos 重复写入局部 cadOps.pos 的双重偏移问题
  for (let k = 0; k < 3; k++) {
    const pv = Number(partPos[k]) || 0;
    if (Math.abs(pv) < 12) continue;
    const allAddsDup = adds.every((o) => Math.abs(o.pos[k] - pv) <= 2.5);
    if (allAddsDup) {
      for (const o of out) {
        if (Math.abs(o.pos[k] - pv) <= Math.max(Math.abs(pv) * 0.6, 12)) {
          o.pos[k] = +(o.pos[k] - pv).toFixed(2);
        }
      }
    }
  }
  return out;
}

function num(v, fallback, min = -Infinity, max = Infinity) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function safeColor(c, fallback) {
  return typeof c === 'string' && HEX_RE.test(c.trim()) ? c.trim().toLowerCase() : fallback;
}

function safeVec3(v, fallback) {
  if (!Array.isArray(v) || v.length < 3) return [...fallback];
  return [
    num(v[0], fallback[0], -500, 500),
    num(v[1], fallback[1], -500, 500),
    num(v[2], fallback[2], -500, 500),
  ];
}

function safeDir(v, fallback) {
  const d = safeVec3(v, fallback);
  const len = Math.hypot(d[0], d[1], d[2]);
  if (len < 1e-4) return [...fallback];
  return [+(d[0] / len).toFixed(3), +(d[1] / len).toFixed(3), +(d[2] / len).toFixed(3)];
}

export function inferKindFromName(name, outer = false) {
  const s = String(name || '').toLowerCase();
  if (/心率|血氧|ppg|光电传感/.test(s)) return 'sensor_ppg';
  if (/无线充|nfc|线圈|感应圈/.test(s)) return 'coil_wireless';
  if (/cmos|ccd|感光|图像传感|快门/.test(s)) return 'cmos_sensor';
  if (/镜头组|变焦|光圈|镜筒|光学镜头/.test(s)) return 'optical_lens';
  if (/摄像头|相机模组|多摄|三摄|双摄|潜望/.test(s)) return 'camera_island';
  if (/发热|电热丝|加热|云母|恒温/.test(s)) return 'heater_coil';
  if (/风扇|叶轮|无刷电机|风机|马达叶/.test(s)) return 'motor_fan';
  if (/震动|振动|线性马达|taptic|转子马达/.test(s)) return 'motor_rumble';
  if (/摇杆|十字键|按键|扳机|表冠|旋钮|微动|开关/.test(s)) return 'controls';
  if (/18650|21700|圆柱电芯|电芯组/.test(s)) return 'battery_cyl';
  if (/电池|电芯|锂电|供电/.test(s)) return 'battery_pouch';
  if (/屏幕|显示|oled|lcd|amoled|表镜|盖板玻璃|翻转屏/.test(s)) return 'screen';
  if (/扬声器|喇叭|动圈|音腔|发声/.test(s)) return 'speaker';
  if (/散热|铜管|均热|滤网|进风网|中框|骨架|防尘网/.test(s)) return 'cooling_frame';
  if (/芯片|处理器|soc|mcu|isp|主控|屏蔽罩|sip/.test(s)) return 'chip';
  if (/主板|pcb|电路板|电源板|控制板|小板/.test(s)) return 'pcb';
  if (outer) {
    if (/吹风|风筒|电钻|筋膜枪/.test(s)) return 'shell_t_barrel';
    if (/手柄/.test(s)) return 'shell_gamepad';
    if (/表壳|手表/.test(s)) return 'shell_watch';
    if (/相机|微单|单反/.test(s)) return 'shell_camera';
    if (/圆柱|圆盘|音箱筒|水杯/.test(s)) return 'shell_cylinder';
    if (/盒|壳|框|底盘|机腹|机盖|机身/.test(s)) return 'shell_box';
    return 'shell_slab';
  }
  return 'module_box';
}

export function inferEduTag(kind, name = '') {
  const s = String(name || '');
  if (SHELL_KINDS.has(kind)) return '结构外壳';
  switch (kind) {
    case 'pcb': return '电路主板';
    case 'chip': return '核心芯片';
    case 'battery_pouch':
    case 'battery_cyl': return '能源供电';
    case 'screen': return '显示交互';
    case 'camera_island':
    case 'optical_lens':
    case 'cmos_sensor': return '光学影像';
    case 'speaker': return '声学发声';
    case 'motor_fan':
    case 'motor_rumble': return '动力执行';
    case 'heater_coil': return '加热核心';
    case 'coil_wireless': return '无线感应';
    case 'controls': return '操控输入';
    case 'sensor_ppg': return '生物传感';
    case 'cooling_frame': return /滤网|防尘/.test(s) ? '防护进风' : '散热结构';
    default: return '功能模组';
  }
}

function normalizeEdu(rawEdu, kind, name, layerSummary) {
  const e = (rawEdu && typeof rawEdu === 'object') ? rawEdu : {};
  const tag = String(e.tag || inferEduTag(kind, name)).trim().slice(0, 12);
  const role = String(e.role || layerSummary || `${name}负责设备的对应核心功能模块`).trim().slice(0, 90);
  const principle = String(e.principle || '').trim().slice(0, 140);
  const material = String(e.material || '').trim().slice(0, 60);
  const tip = String(e.tip || '').trim().slice(0, 120);
  return { tag, role, principle, material, tip };
}

function defaultExplodeDir(axis, idx, total) {
  const centered = idx - (total - 1) / 2;
  const sign = centered >= 0 ? 1 : -1;
  if (axis === 'z') return [0, 0, sign];
  if (axis === 'x') return [sign, 0, 0];
  return [0, 1, 0];
}

export function validateAndNormalizeBlueprint(raw, accentOverride = null) {
  const src = (raw && typeof raw === 'object') ? raw : {};
  const dim = src.dimensions || {};
  const w = num(dim.w, 80, 20, 340);
  const h = num(dim.h, 130, 14, 340);
  const d = num(dim.d, 24, 6, 260);
  const maxSpan = Math.max(w, h, d);

  const axis = ['x', 'y', 'z'].includes(src.explode?.axis) ? src.explode.axis : 'y';
  const accent = safeColor(accentOverride || src.accent, '#dfe7f2');
  const rawLayers = Array.isArray(src.layers) ? src.layers.slice(0, 8) : [];

  const layers = rawLayers.map((L, idx) => {
    const id = String(L?.id || `layer_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || `layer_${idx + 1}`;
    const name = String(L?.name || `第 ${idx + 1} 层`).trim().slice(0, 24);
    const outer = !!L?.outer;
    const color = safeColor(L?.color, outer ? accent : '#7f8b99');
    const summary = String(L?.summary || L?.partsText || name).trim().slice(0, 120);
    const baseMat = num(L?.baseMat, outer ? 0 : 1, 0, 6);

    const hasDir = Array.isArray(L?.explodeDir) && L.explodeDir.length >= 3;
    const explodeDir = hasDir
      ? safeDir(L.explodeDir, [0, 1, 0])
      : defaultExplodeDir(axis, idx, rawLayers.length);

    const centeredRank = Math.abs(idx - (rawLayers.length - 1) / 2);
    const autoTravel = axis === 'y'
      ? idx * Math.max(22, Math.round(maxSpan * 0.24))
      : Math.round(centeredRank * Math.max(24, maxSpan * 0.28));
    const explodeTravel = L?.explodeTravel != null
      ? num(L.explodeTravel, autoTravel, 0, 260)
      : autoTravel;

    const rawParts = Array.isArray(L?.parts) ? L.parts.slice(0, 14) : [];
    const parts = rawParts.map((P, pi) => {
      const pName = String(P?.name || `${name}组件 ${pi + 1}`).trim().slice(0, 32);
      const rawKind = String(P?.kind || '').trim();
      const kind = ALL_KINDS.has(rawKind) ? rawKind : inferKindFromName(pName, outer);

      // 钳位零件尺寸和位置，避免 AI 输出离谱坐标破坏整机轮廓
      const limW = w * 1.35, limH = h * 1.35, limD = d * 1.6;
      const sx = num(P?.size?.[0], Math.min(w * 0.7, 36), 1.5, limW);
      const sy = num(P?.size?.[1], Math.min(h * 0.7, 36), 1.0, limH);
      const sz = num(P?.size?.[2], Math.min(d * 0.6, 14), 0.6, limD);

      const px = num(P?.pos?.[0], 0, -limW * 0.75, limW * 0.75);
      const py = num(P?.pos?.[1], 0, -limH * 0.75, limH * 0.75);
      const pz = num(P?.pos?.[2], 0, -limD * 0.85, limD * 0.85);

      const useAccent = !!P?.useAccent;
      const pColor = useAccent ? accent : safeColor(P?.color, color);
      const pMat = num(P?.mat, baseMat, 0, 6);
      const opts = (P?.opts && typeof P.opts === 'object') ? { ...P.opts } : {};
      const cadOps = normalizeCadOps(P?.cadOps, sx, sy, sz, { w, h, d }, [px, py, pz]);

      return {
        name: pName,
        kind,
        pos: [px, py, pz],
        size: [sx, sy, sz],
        color: pColor,
        useAccent,
        mat: pMat,
        opts,
        cadOps,
        edu: normalizeEdu(P?.edu, kind, pName, summary),
      };
    });

    return {
      id,
      name,
      color,
      outer,
      visibleAtRest: L?.visibleAtRest != null ? !!L.visibleAtRest : outer,
      baseMat,
      explodeDir,
      explodeTravel,
      summary,
      parts,
      wireBase: outer ? 0.08 : 0.12,
      count: num(L?.count, outer ? 26000 : 18000, 4000, 50000),
    };
  });

  // 确保至少有一个可见层
  if (layers.length && !layers.some((l) => l.visibleAtRest)) {
    layers[0].visibleAtRest = true;
    layers[0].outer = true;
  }

  // 结合爆炸展开后的最大包络跨度自动推算取景距离，避免 85% 爆炸态上下被命令条或 Dock 裁切
  let posX = 0, negX = 0, posY = 0, negY = 0, posZ = 0, negZ = 0;
  for (const L of layers) {
    const [dx, dy, dz] = L.explodeDir;
    const t = L.explodeTravel || 0;
    if (dx * t > posX) posX = dx * t;
    if (-dx * t > negX) negX = -dx * t;
    if (dy * t > posY) posY = dy * t;
    if (-dy * t > negY) negY = -dy * t;
    if (dz * t > posZ) posZ = dz * t;
    if (-dz * t > negZ) negZ = -dz * t;
  }
  const exX = w + posX + negX;
  const exY = h + posY + negY;
  const exZ = d + posZ + negZ;
  const autoViewDist = Math.round(Math.min(820, Math.max(260, maxSpan * 2.85, exY * 2.25, Math.max(exX, exZ) * 1.95)));
  const minSafeDist = Math.round(Math.min(780, Math.max(240, exY * 2.15, Math.max(exX, exZ) * 1.8)));

  const gap = num(src.explode?.gap, Math.max(24, Math.round(maxSpan * 0.24)), 14, 140);
  const rawViewDist = num(src.explode?.viewDist, autoViewDist, 180, 950);
  const viewDist = Math.max(rawViewDist, minSafeDist);

  return {
    version: 1,
    id: String(src.id || 'custom_device').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32),
    name: String(src.name || '智能设备').trim().slice(0, 28),
    subtitle: String(src.subtitle || 'AI 结构推演拆解').trim().slice(0, 40),
    archetype: String(src.archetype || 'slab').trim().slice(0, 24),
    disassemblable: src.disassemblable !== false,
    dimensions: { w, h, d },
    accent,
    explode: { axis, gap, viewDist },
    overview: String(src.overview || '基于常见消费电子工程堆叠逻辑生成的分层科普拆解结构。').trim().slice(0, 180),
    defaultGroup: String(src.defaultGroup || (layers[0] ? layers[0].id : '')),
    layers,
  };
}

export function blueprintToSpec(bp) {
  const maxSpan = Math.max(bp.dimensions.w, bp.dimensions.h, bp.dimensions.d);
  const groups = bp.layers.map((L) => ({
    id: L.id,
    name: L.name,
    color: L.color,
    count: L.count,
    outer: L.outer,
    visibleAtRest: L.visibleAtRest,
    baseMat: L.baseMat,
    wireBase: L.wireBase,
    explodeDir: L.explodeDir,
    explodeTravel: L.explodeTravel,
    parts: L.summary,
  }));
  return {
    category: 'blueprint',
    categoryName: bp.name,
    variantName: bp.subtitle,
    statusLabel: `${bp.name} · ${bp.subtitle}`,
    statusSize: `约 ${Math.round(bp.dimensions.w)} × ${Math.round(bp.dimensions.h)} × ${Math.round(bp.dimensions.d)} mm`,
    overview: bp.overview,
    blueprintId: bp.id,
    groups,
    gap: bp.explode.gap,
    viewDist: bp.explode.viewDist,
    viewMin: Math.round(Math.max(85, maxSpan * 0.9)),
    focusMin: Math.round(Math.max(42, maxSpan * 0.4)),
    totalPoints: 300000,
    defaultGroup: bp.defaultGroup || (groups[0] ? groups[0].id : ''),
  };
}
