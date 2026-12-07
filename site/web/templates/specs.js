/* 模板规格：层定义、爆开间距、总点数、默认机位与默认选中层 */

export const KEYBOARD_GROUPS = [
  { id: 'case',  name: '底壳',   color: '#6d7f96', count: 17000, outer: true, visibleAtRest: true, baseMat: 1, wireColor: 0xe6eef6, wireBase: 0.30, parts: 'CNC 铝合金外壳 · 支撑柱 · 螺丝 · USB-C 开孔 · 硅胶脚垫' },
  { id: 'pcb',   name: 'PCB',    color: '#3f9c72', count: 9000,  baseMat: 2, parts: '主控 MCU · Type-C 座 · 87 组轴座 · 二极管' },
  { id: 'plate', name: '定位板', color: '#9aa6b6', count: 15000, visibleAtRest: true, baseMat: 1, parts: '1.5mm 钢板 · 87 个轴孔 · 宽键卫星轴开孔' },
  { id: 'sw',    name: '轴体',   color: '#d8c49a', count: 20000, parts: '87 颗机械轴 · 十字轴心 · 金属针脚 · 宽键卫星轴' },
  { id: 'cap',   name: '键帽',   color: '#dfe7f2', count: 32000, outer: true, visibleAtRest: true, parts: '87 颗 PBT 键帽 · 二色成型字符' },
];

export const MOUSE_GROUPS = [
  { id: 'base',     name: '底壳',   color: '#666f7b', count: 23000, outer: true, visibleAtRest: true, parts: '内收侧裙底壳 · PTFE 脚贴 · 光学透镜窗 · 电源开关' },
  { id: 'battery',  name: '电池',   color: '#7f8b99', count: 7000,  parts: '软包锂电池 · 保护板 · 连接线束' },
  { id: 'board',    name: '主板',   color: '#4f9c76', count: 24000, baseMat: 2, parts: '异形 PCB · 光学传感器 · 左右微动 · 编码器 · USB-C' },
  { id: 'controls', name: '滚轮',   color: '#b9c2cc', count: 9000,  outer: true, visibleAtRest: true, parts: '防滑胶圈 · 金属轮毂 · 转轴' },
  { id: 'shell',    name: '上壳',   color: '#8b95a3', count: 30000, outer: true, visibleAtRest: true, wireBase: 0.06, parts: '饱满流线掌托 · 圆角分体左右键 · 跑道滚轮槽 · 左侧胶囊双侧键' },
];

export const OVER_GROUPS = [
  { id: 'padL',    name: '耳垫·左',   color: '#4a4e55', count: 10000, outer: true, visibleAtRest: true, explodeDir: [-1, 0, 0], explodeTravel: 18, parts: '左人体工学记忆棉耳垫 · 蛋白皮包裹 · 透声防尘布' },
  { id: 'padR',    name: '耳垫·右',   color: '#4a4e55', count: 10000, outer: true, visibleAtRest: true, explodeDir: [1, 0, 0],  explodeTravel: 18, parts: '右人体工学记忆棉耳垫 · 蛋白皮包裹 · 透声防尘布' },
  { id: 'driverL', name: '单元·左',   color: '#b9c2cc', count: 7500, baseMat: 1, explodeDir: [-1, 0, 0], explodeTravel: 48, parts: '40mm 倾斜动圈 · 球顶振膜 · 钕磁路 · 护网' },
  { id: 'driverR', name: '单元·右',   color: '#b9c2cc', count: 7500, baseMat: 1, explodeDir: [1, 0, 0],  explodeTravel: 48, parts: '40mm 倾斜动圈 · 球顶振膜 · 钕磁路 · 护网' },
  { id: 'cupL',    name: '耳罩壳·左', color: '#8b95a3', count: 14000, outer: true, visibleAtRest: true, explodeDir: [-1, 0, 0], explodeTravel: 86, parts: '左铝合金圆角平顶腔体 · 降噪麦克风孔 · USB-C 与 3.5mm 接口' },
  { id: 'cupR',    name: '耳罩壳·右', color: '#8b95a3', count: 14000, outer: true, visibleAtRest: true, explodeDir: [1, 0, 0],  explodeTravel: 86, parts: '右铝合金圆角平顶腔体 · 数码旋钮 · 降噪切换键' },
  { id: 'hboard',  name: '主板与电池', color: '#4f9c76', count: 10000, baseMat: 2, explodeDir: [0, 1, 0], explodeTravel: 34, parts: '蓝牙降噪主板 · 软包锂电池 · 头梁穿线' },
  { id: 'band',    name: '头梁与支架', color: '#7f8a97', count: 20000, outer: true, visibleAtRest: true, explodeDir: [0, 1, 0], explodeTravel: 74, parts: '宽幅一体记忆棉头梁 · CNC 金属伸缩臂 · 阻尼转轴支架' },
];

export const TWS_GROUPS = [
  { id: 'shell', name: '后壳与耳机柄', color: '#dfe7f2', count: 28000, outer: true, visibleAtRest: true, explodeDir: [1, 0, 0],  explodeTravel: 46, parts: '无缝流线后壳 · 平滑过渡耳机柄 · 力度感应槽 · 底部金属充电环' },
  { id: 'board', name: '主板与电池',   color: '#4f9c76', count: 18000, baseMat: 2, explodeDir: [1, 0, 0],  explodeTravel: 22, parts: 'SiP 降噪主板 · 耳机柄柱形锂电池 · 镀金触点' },
  { id: 'unit',  name: '动圈单元',     color: '#b9c2cc', count: 18000, baseMat: 1, explodeDir: [0, 0, 0],  explodeTravel: 0,  parts: '11mm 定制动圈 · 球顶振膜 · 钕磁路 · FPC 软排线' },
  { id: 'front', name: '前腔与导管',   color: '#c9d0d8', count: 20000, outer: true, visibleAtRest: true, explodeDir: [-1, 0, 0], explodeTravel: 24, parts: 'C1 连续贴耳前腔 · 椭圆声学导管 · 贴面泄压网 · 佩戴传感器' },
  { id: 'tip',   name: '伞状耳塞套',   color: '#e5ebf2', count: 14000, outer: true, visibleAtRest: true, explodeDir: [-1, 0, 0], explodeTravel: 48, parts: '薄壁伞状硅胶套 · 内导管芯 · 防尘网' },
];

export const IN_GROUPS = [
  { id: 'cable', name: '长线材与插头', color: '#2a2e34', count: 35000, outer: true, visibleAtRest: true, explodeDir: [0, -1, 0], explodeTravel: 26, parts: '纤细柔顺长线缆 · 三键线控麦克风 · 金属分线器 · 3.5mm 镀金直插头' },
  { id: 'body',  name: '入耳腔体',     color: '#8b95a3', count: 26000, outer: true, visibleAtRest: true, explodeDir: [0, 0, 0],  explodeTravel: 0,  parts: '人体工学圆润腔体 · 金属声学背盖 · 防拉尾柄 · 倾斜出音嘴' },
  { id: 'unit',  name: '声学单元',     color: '#b9c2cc', count: 20000, baseMat: 1, explodeDir: [-1, 0, 0], explodeTravel: 22, parts: '10mm 动圈振膜 · 钕磁路 · 动铁高音 · 分频小板' },
  { id: 'tip',   name: '伞状耳塞套',   color: '#cfd6de', count: 12000, outer: true, visibleAtRest: true, explodeDir: [-1, 0, 0], explodeTravel: 46, parts: '薄壁伞状硅胶套 · 内导管芯 · 防尘网' },
];

/* 每个模板：层规格、爆开间距、总点数、初始机位、默认选中层 */
export const TEMPLATES = {
  tkl: {
    category: 'keyboard', categoryName: '键盘', variantName: 'TKL 87 键',
    statusLabel: 'TKL 87 键', statusSize: '18.4 × 6 u',
    groups: KEYBOARD_GROUPS, gap: 115, viewDist: 1000, viewMin: 380, focusMin: 380, totalPoints: 650000, defaultGroup: 'cap',
  },
  '60': {
    category: 'keyboard', categoryName: '键盘', variantName: '60% 61 键',
    statusLabel: '60% 61 键', statusSize: '15 × 5 u',
    groups: KEYBOARD_GROUPS, gap: 115, viewDist: 1000, viewMin: 380, focusMin: 380, totalPoints: 650000, defaultGroup: 'cap',
  },
  sym: {
    category: 'mouse', categoryName: '鼠标', variantName: '对称型',
    statusLabel: '鼠标 · 对称型', statusSize: '约 125 × 63.5 × 40 mm',
    groups: MOUSE_GROUPS, gap: 42, viewDist: 380, viewMin: 140, focusMin: 90, totalPoints: 360000, defaultGroup: 'shell',
  },
  ergo: {
    category: 'mouse', categoryName: '鼠标', variantName: '人体工学',
    statusLabel: '鼠标 · 人体工学', statusSize: '约 128 × 68 × 43 mm',
    groups: MOUSE_GROUPS, gap: 42, viewDist: 390, viewMin: 140, focusMin: 90, totalPoints: 360000, defaultGroup: 'shell',
  },
  over: {
    category: 'headphone', categoryName: '耳机', variantName: '头戴式',
    statusLabel: '耳机 · 头戴式', statusSize: '约 192 × 214 × 98 mm',
    groups: OVER_GROUPS, gap: 52, viewDist: 760, viewMin: 260, focusMin: 70, totalPoints: 420000, defaultGroup: 'cupR',
  },
  tws: {
    category: 'headphone', categoryName: '耳机', variantName: '真无线入耳',
    statusLabel: '耳机 · 真无线入耳', statusSize: '单耳约 31 × 22 × 24 mm',
    groups: TWS_GROUPS, gap: 24, viewDist: 280, viewMin: 90, focusMin: 28, totalPoints: 300000, defaultGroup: 'shell',
  },
  in: {
    category: 'headphone', categoryName: '耳机', variantName: '有线入耳',
    statusLabel: '耳机 · 有线入耳', statusSize: '双耳 + 收纳长线约 1.2 m',
    groups: IN_GROUPS, gap: 26, viewDist: 420, viewMin: 150, focusMin: 30, totalPoints: 280000, defaultGroup: 'body', targetZ: 4,
  },
};

export function templateSpec(id) {
  return TEMPLATES[id] || TEMPLATES.tkl;
}

export function templatePoints(spec) {
  const v = Number(new URLSearchParams(location.search).get('pts'));
  if (Number.isFinite(v) && v > 0) return Math.round(v);
  return spec.totalPoints || 700000;
}

export function scaledCounts(total, groups = KEYBOARD_GROUPS) {
  const base = groups.reduce((a, g) => a + g.count, 0);
  const out = groups.map((g) => Math.max(1, Math.round((g.count / base) * total)));
  out[out.length - 1] += total - out.reduce((a, b) => a + b, 0);
  return out;
}
