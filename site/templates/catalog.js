/* 品类注册表：识别结果、自然语言语义映射与拆解模板的对照表
 * 前端向导、本地识别代理与云函数共用这份数据，避免枚举漂移 */
export const CATEGORIES = [
  {
    id: 'keyboard', name: '键盘', ready: true,
    variants: [
      { id: 'tkl', name: 'TKL 87 键', ready: true },
      { id: '60', name: '60% 61 键', ready: true },
    ],
  },
  {
    id: 'mouse', name: '鼠标', ready: true,
    variants: [
      { id: 'sym', name: '对称型', ready: true },
      { id: 'ergo', name: '人体工学', ready: true },
    ],
  },
  {
    id: 'headphone', name: '耳机', ready: true,
    variants: [
      { id: 'over', name: '头戴式', ready: true },
      { id: 'tws', name: '真无线入耳', ready: true },
      { id: 'in', name: '有线入耳', ready: true },
    ],
  },
];

export function findCategory(id) {
  return CATEGORIES.find((c) => c.id === id) || null;
}

export function findVariant(catId, varId) {
  const c = findCategory(catId);
  return c ? (c.variants.find((v) => v.id === varId) || null) : null;
}

const CATEGORY_TEXT = {
  keyboard: /键盘|键帽|机械轴|客制化|keyboard|keycap|hhkb|filco|keychron|wooting/i,
  mouse: /鼠标|滚轮|狗屁王|毒蝰|炼狱蝰蛇|巴塞利斯蛇|mouse|gpw|superlight|deathadder|viper|mx\s*master|g304|g305|g502/i,
  headphone: /耳机|耳麦|耳塞|降噪豆|大耳|headphones?|headset|earbuds?|earphones?|airpods|freebuds|tws|iem|wh-?1000|wf-?1000|qc\s*45|qc\s*ultra/i,
};

const VARIANT_TEXT = {
  tkl: /\btkl\b|87\s*键|tenkeyless|filco|87配列/i,
  '60': /60\s*(?:%|％|键|配列)|61\s*键|hhkb|anne\s*pro|wooting\s*60|poker/i,
  sym: /对称|左右通用|\bsym(?:metric)?\b|\bgpw\b|superlight|狗屁王|毒蝰|viper|g304|g305/i,
  ergo: /人体工学|人体工程|垂直鼠标|右手鼠|\bergo(?:nomic)?\b|炼狱蝰蛇|deathadder|mx\s*master|巴塞利斯蛇|basilisk|g502|ec2/i,
  over: /头戴|包耳|耳罩|耳麦|大耳|over[\s-]?ear|headset|airpods\s*max|wh-?1000|qc\s*45|qc\s*ultra|飓风|寒冰/i,
  tws: /真无线|无线入耳|蓝牙入耳|蓝牙耳机|无线耳机|降噪豆|柄状|airpods(?!\s*max)|freebuds|wf-?1000|galaxy\s*buds|\btws\b|earbuds?/i,
  in: /有线|监听|\biem\b|3\.5\s*mm|入耳|耳塞|耳道|in[\s-]?ear|earphones?|水月雨|舒尔|se215|ie200|ie900/i,
};

const COLOR_TEXT = [
  [/纯白|奶白|珍珠白|白色|白款|\bwhite\b/i, '#eef2f6'],
  [/磨砂黑|炭黑|纯黑|黑色|黑款|\bblack\b/i, '#2e333b'],
  [/樱花粉|粉色|粉红|\bpink\b/i, '#e6a5ba'],
  [/朱红|大红|红色|红款|\bred\b/i, '#c94c45'],
  [/海蓝|深蓝|天蓝|蓝色|\bblue\b/i, '#5c8fd6'],
  [/抹茶绿|墨绿|绿色|\bgreen\b/i, '#68a684'],
  [/银色|银灰|钛灰|钛色|灰色|\bsilver\b|\bgray\b|\bgrey\b/i, '#b6c0cb'],
  [/紫色|薰衣草|\bpurple\b/i, '#9c86c9'],
  [/黄色|柠檬黄|金色|\byellow\b|\bgold\b/i, '#d9b556'],
];

export function extractTextColor(text) {
  const q = String(text || '');
  const hex = q.match(/#[0-9a-f]{6}\b/i);
  if (hex) return hex[0].toLowerCase();
  for (const [re, color] of COLOR_TEXT) {
    if (re.test(q)) return color;
  }
  return null;
}

export function matchTemplateText(text) {
  const q = String(text || '').trim();
  let best = { score: 0, category: 'unknown', variant: 'unknown', keyword: '', explicitVariant: false };
  for (const c of CATEGORIES) {
    const categoryHit = q.match(CATEGORY_TEXT[c.id]);
    for (const v of c.variants) {
      const variantHit = q.match(VARIANT_TEXT[v.id]);
      const score = (categoryHit ? 2 : 0) + (variantHit ? 4 : 0);
      if (score > best.score) {
        best = {
          score,
          category: c.id,
          variant: v.id,
          keyword: (variantHit || categoryHit)[0],
          explicitVariant: !!variantHit,
        };
      }
    }
  }
  const color = extractTextColor(q);
  return { ...best, color, matched: best.score > 0 };
}

/* 视觉识别共享 Prompt 与结果归一化（供本地代理与云函数共用，避免枚举漂移） */
export const VISION_PROMPT = `你是硬件科普拆解台的物品识别器。只输出严格 JSON，不要解释：
{"category":"keyboard|mouse|headphone|custom|unknown","variant":"tkl|60|sym|ergo|over|tws|in|blueprint|unknown","objectName":"简洁中文设备名（如 智能手机/游戏手柄/蓝牙音箱/遥控飞机/扫地机器人）","archetype":"slab|watch|gamepad|t_barrel|camera_body|cylinder|clamshell|disc|box_appliance|wing_aircraft|quad_rotor|wheeled_vehicle","disassemblable":true,"confidence":0到1的小数,"color":"#rrggbb","notes":"不超过24字的中文依据"}
规则：
- 若照片是内置精模品类：keyboard（tkl / 60）、mouse（sym / ergo）、headphone（over / tws / in），按对应枚举输出，disassemblable 为 true。
- 若照片是内置精模之外的可拆解消费电子或机电小家电：category 输出 "custom"，variant 输出 "blueprint"，disassemblable 为 true，填写不含具体品牌名的中文 objectName，并准确归入 12 类工业构型之一（slab直板/watch表盘/gamepad手柄掌机/t_barrel风筒握把工具/camera_body相机/cylinder立柱/clamshell翻盖笔记本/disc扁圆盘扫地机/box_appliance盒式家电投影路由/wing_aircraft固定翼飞机/quad_rotor多旋翼无人机/wheeled_vehicle带轮车体）。
- 若照片是非机电类物品（如动物、食物、植物、风景、人物自拍、纯衣物、家具）：category 输出 "unknown"，variant 输出 "unknown"，disassemblable 输出 false，notes 说明非机电设备暂不支持拆解。
- color 取产品主体外观色 #rrggbb。`;

/* 自然语言语义解析共享 Prompt（支持内置精模 + 任意模板外消费电子/机电小家电识别） */
export const TEXT_PARSE_PROMPT = `你是硬件科普拆解台的意图解析器。用户会用自然语言描述想拆解的物品。只输出严格 JSON，不要解释：
{"category":"keyboard|mouse|headphone|custom|unknown","variant":"tkl|60|sym|ergo|over|tws|in|blueprint|unknown","objectName":"简洁中文设备名（不含品牌名）","archetype":"slab|watch|gamepad|t_barrel|camera_body|cylinder|clamshell|disc|box_appliance|wing_aircraft|quad_rotor|wheeled_vehicle","disassemblable":true,"confidence":0到1的小数,"color":"#rrggbb","notes":"不超过24字的中文映射依据"}
规则：
- 内置精模品类：keyboard（tkl / 60）、mouse（sym / ergo）、headphone（over / tws / in）。
- 模板外可拆解消费电子/机电小家电：category 输出 "custom"，variant 输出 "blueprint"，disassemblable 为 true，给出不含具体品牌的通用中文 objectName 与最匹配的 12 类构型（slab/watch/gamepad/t_barrel/camera_body/cylinder/clamshell/disc/box_appliance/wing_aircraft/quad_rotor/wheeled_vehicle）。
- 非机电类物品（如猫、苹果、书本、沙发、奶茶等）：category 输出 "unknown"，variant 输出 "unknown"，disassemblable 为 false，notes 说明不支持拆解非机电物品。
- 若用户提到了颜色，color 输出 #rrggbb，否则输出 ""。`;

/* AI 结构蓝图生成 Prompt（Blueprint JSON v1 · 12 构型骨架 + Y-up/+Z正面/±X对称契约） */
export const BLUEPRINT_PROMPT = `你是硬件结构科普专家，为消费电子或机电小家电生成 3D 分层拆解蓝图（Blueprint JSON v1）。只输出紧凑单行严格 JSON（不要代码块、不要缩进换行、不要解释）：
{"version":1,"id":"英文slug","name":"中文设备名(无品牌)","subtitle":"6~12字特征","archetype":"slab|watch|gamepad|t_barrel|camera_body|cylinder|clamshell|disc|box_appliance|wing_aircraft|quad_rotor|wheeled_vehicle","disassemblable":true,"dimensions":{"w":宽mm,"h":高mm,"d":厚mm},"accent":"#rrggbb","explode":{"axis":"x|y|z","gap":28},"overview":"35~60字整机科普导语","layers":[{"id":"层id","name":"3~6字层名","color":"#rrggbb","outer":true,"visibleAtRest":true,"baseMat":0,"explodeDir":[0,1,0],"explodeTravel":60,"summary":"12~24字概述","parts":[{"name":"零件名","kind":"允许列表之一","pos":[0,0,0],"size":[w,h,d],"color":"#rrggbb","useAccent":false,"mat":0,"opts":{},"cadOps":[{"op":"add","shape":"hollow_box|tube|rounded_box|cylinder|box","size":[w,h,d],"wall":2.6,"openSide":"bottom|top|front"}],"edu":{"tag":"4字标签","role":"12~22字作用","principle":"14~28字原理","material":"6~14字材质","tip":"12~24字贴士"}}]}]}
允许的 kind：
- 壳体：shell_slab, shell_box, shell_watch, shell_gamepad, shell_t_barrel, shell_camera, shell_cylinder
- 内部：pcb, chip, battery_pouch, battery_cyl, screen, camera_island, optical_lens, cmos_sensor, speaker, motor_fan, motor_rumble, heater_coil, coil_wireless, controls, sensor_ppg, cooling_frame, module_box
坐标系与构型硬性约束：
1. 严格遵循右手 Y-up 坐标系：+Y 朝上、-Y 朝下（轮子/底座）、+Z 朝正面（屏幕/镜头/机头/车头）、±X 左右镜像对称；cadOps.pos 为相对 part.pos 的局部坐标，切勿重复填写 part.pos。
2. 严格生成 4~5 层，全机总计 6~11 个零件；首尾 2 层为闭合外壳（outer=true, visibleAtRest=true），中间层为内部核心件（outer=false, visibleAtRest=false）；baseMat/mat 取 0塑料/1金属/2PCB/3玻璃黑封/4陶瓷/5丝印/6铜金。
3. 沿主爆开轴对称错开 explodeTravel（如 -68, -24, +24, +68）；左右成对件必须命名含“左/右”且 size/Y/Z 一致、X 互为相反数。
4. 外壳与外部标志性功能件必须使用多条 cadOps（首条必为 add，cut_grid 孔数 cols*rows<=12）真实拼出 12 类构型轮廓：严禁把固定翼飞机（机身+双翼+尾翼+螺旋桨+起落架）、无人机（X臂+四旋翼+云台）、车辆（车身+四轮）、扫地机（圆盘+左右轮+滚刷+边刷+防撞环+雷达）、笔记本（翻盖屏+键盘底座）、电钻/吹风（T型握把+筒身）退化成光秃圆柱或空方盒。
5. 按材质赋予高对比配色（主板绿#1f6f50、橡胶轮深炭#1e242c、金属银灰、屏幕/玻璃深黑#18202c），文案不含任何具体商业品牌名。`;

export const REFINE_BLUEPRINT_PROMPT = `你是硬件拆解蓝图编辑助手。你会收到一份现有 Blueprint JSON v1 和用户的局部修改要求。请只在必要位置微调 layers/parts/cadOps/colors/edu，保持严格合法的 Blueprint JSON v1 格式、Y-up 坐标系与允许的 kind 枚举，且所有坐标留在 dimensions 包围盒内。只输出完整修改后的 JSON，不要解释。`;

export const ARCHETYPES = new Set([
  'slab', 'watch', 'gamepad', 't_barrel', 'camera_body', 'cylinder',
  'clamshell', 'disc', 'box_appliance', 'wing_aircraft', 'quad_rotor', 'wheeled_vehicle',
]);

/* 蓝图质量评分门禁（0~100）：供云函数与本地代理在返回前端前拦截“敷衍方盒 / 缺核心特征 / 严重重叠”的 AI 输出 */
export function evaluateBlueprintQuality(bp, objectName = '') {
  const issues = [];
  if (!bp || typeof bp !== 'object' || !Array.isArray(bp.layers) || !bp.layers.length) {
    return { score: 0, issues: ['缺少有效的 layers 数组'] };
  }
  let score = 100;
  const layers = bp.layers;
  const allParts = layers.flatMap((l) => (Array.isArray(l?.parts) ? l.parts : []));
  const outerLayers = layers.filter((l) => l && l.outer);
  const innerLayers = layers.filter((l) => l && !l.outer);
  const nameAll = `${objectName || ''} ${bp.name || ''} ${bp.subtitle || ''}`;
  const partNames = allParts.map((p) => String(p?.name || '')).join(' ');
  const cadOpParts = allParts.filter((p) => Array.isArray(p?.cadOps) && p.cadOps.length > 0);

  if (layers.length < 3) {
    score -= 28;
    issues.push(`层数过少（仅 ${layers.length} 层，至少需 4 层）`);
  }
  if (allParts.length < 5) {
    score -= 26;
    issues.push(`零件总数过少（仅 ${allParts.length} 件，至少需 6 件以上才能体现内部结构）`);
  }
  if (outerLayers.length < 2 || innerLayers.length < 1) {
    score -= 22;
    issues.push('缺少完整的上下/前后双外壳与内部核心分层');
  }
  if (cadOpParts.length === 0) {
    score -= 24;
    issues.push('所有外壳与特征件均未编写 cadOps，容易退化成光秃方块');
  }

  // 检查是否大量零件完全堆叠在同一个原点 [0,0,0]
  if (allParts.length >= 4) {
    const posKeys = new Map();
    for (const p of allParts) {
      const pos = Array.isArray(p?.pos) ? p.pos : [0, 0, 0];
      const key = `${Math.round(Number(pos[0]) || 0)},${Math.round(Number(pos[1]) || 0)},${Math.round(Number(pos[2]) || 0)}`;
      posKeys.set(key, (posKeys.get(key) || 0) + 1);
    }
    const maxStack = Math.max(0, ...posKeys.values());
    if (maxStack >= Math.ceil(allParts.length * 0.65)) {
      score -= 22;
      issues.push('超过半数零件坐标完全重合在同一点，缺少合理空间排布');
    }
  }

  // 针对高辨识度异形/机电品类检查是否遗漏标志性特征件
  const requiredFeatures = [
    { re: /遥控飞机|航模|滑翔机|战斗机|固定翼|模型飞机/i, exclude: /无人机|四轴|多旋翼/i, must: [/机翼|主翼/, /尾翼|安定面/, /螺旋桨|桨叶/], label: '左右主翼、尾翼与机头螺旋桨' },
    { re: /无人机|四轴|多旋翼|航拍机/i, must: [/旋翼|桨叶|机臂/], label: 'X 型机臂与四角旋翼' },
    { re: /扫地机|扫地机器人|扫拖/i, must: [/轮/, /刷/, /雷达|激光|防撞/], label: '驱动轮、滚刷/边刷与防撞/雷达模组' },
    { re: /遥控车|赛车|小车|汽车|平衡车/i, must: [/轮/], label: '四轮/车轮行驶机构' },
    { re: /笔记本|翻盖|笔电/i, must: [/屏|显示/, /键盘|触控/], label: '翻盖显示屏与键盘底座' },
    { re: /路由器|光猫/i, must: [/天线/], label: '外置全向天线' },
    { re: /投影仪|投影机/i, must: [/镜头|光学/, /风扇|散热/], label: '投影光学镜头与散热风机' },
  ];
  for (const rule of requiredFeatures) {
    if (!rule.re.test(nameAll)) continue;
    if (rule.exclude && rule.exclude.test(nameAll)) continue;
    const missing = rule.must.filter((m) => !m.test(partNames));
    if (missing.length) {
      score -= Math.min(40, 22 * missing.length);
      issues.push(`品类「${objectName || bp.name}」缺少核心外轮廓特征：${rule.label}`);
    }
  }

  return { score: Math.max(0, Math.min(100, score)), issues };
}

export function normalizeVisionResult(raw, { fallbackVariant = false, defaultColor = '#dfe7f2', maxNotes = 60 } = {}) {
  const out = {
    category: 'unknown',
    variant: 'unknown',
    objectName: '',
    archetype: 'slab',
    disassemblable: true,
    confidence: 0,
    notes: '',
  };
  if (defaultColor) out.color = defaultColor;
  if (!raw || typeof raw !== 'object') return out;
  const rawCat = String(raw.category || '').trim().toLowerCase();
  const cat = findCategory(rawCat);
  if (cat) {
    out.category = cat.id;
    const v = findVariant(cat.id, String(raw.variant || ''));
    out.variant = v ? v.id : (fallbackVariant && cat.variants[0] ? cat.variants[0].id : 'unknown');
    out.disassemblable = true;
  } else if (rawCat === 'custom' && raw.disassemblable !== false) {
    out.category = 'custom';
    out.variant = 'blueprint';
    out.disassemblable = true;
  } else {
    out.disassemblable = raw.disassemblable === true;
  }
  out.objectName = String(raw.objectName || raw.object_name || '').replace(/\s+/g, ' ').trim().slice(0, 28);
  const arch = String(raw.archetype || '').trim().toLowerCase();
  if (ARCHETYPES.has(arch)) out.archetype = arch;
  const conf = Number(raw.confidence);
  out.confidence = Number.isFinite(conf) ? Math.min(1, Math.max(0, conf)) : 0;
  const color = String(raw.color || '');
  if (/^#[0-9a-f]{6}$/i.test(color)) out.color = color.toLowerCase();
  out.notes = String(raw.notes || '').replace(/\s+/g, ' ').slice(0, maxNotes);
  return out;
}
