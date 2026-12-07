/* 拆解台 · 本地识别与语义解析代理
 * 目的：把模型 Key 留在本机环境变量里，浏览器不接触 Key；同时解决 CORS。
 * 零依赖，Node 18+：
 *   VISION_API_KEY=... node server/vision-proxy.mjs
 * 可选环境变量：
 *   PORT=8787  VISION_BASE_URL=https://api.openai.com/v1  VISION_MODEL=gpt-4o-mini
 *   VISION_MOCK=1            本地演示结果，不调用模型
 *   VISION_JSON_MODE=0       有些兼容接口不支持 response_format 时关掉
 *   VISION_IMAGE_MODE=raw    智谱等只收裸 Base64 的服务；默认传 data URL
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {
  CATEGORIES, VISION_PROMPT, TEXT_PARSE_PROMPT, BLUEPRINT_PROMPT, REFINE_BLUEPRINT_PROMPT,
  matchTemplateText, normalizeVisionResult, evaluateBlueprintQuality,
} from '../prototype/templates/catalog.js';
import { matchPresetBlueprintText, BLUEPRINT_PRESETS } from '../prototype/blueprint/presets.js';
import { validateAndNormalizeBlueprint } from '../prototype/blueprint/schema.js';

/* 零依赖自动加载根目录 .env（不覆盖外部已传入环境变量） */
const envPath = path.resolve(import.meta.dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (k && !(k in process.env)) process.env[k] = v;
  }
}

const PORT = Number(process.env.PORT || 8787);
const BASE = (process.env.VISION_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
const MODEL = process.env.VISION_MODEL || 'gpt-4o-mini';
const TEXT_MODEL = process.env.TEXT_MODEL || MODEL;
const KEY = process.env.VISION_API_KEY || '';
const MOCK = process.env.VISION_MOCK === '1';
const JSON_MODE = process.env.VISION_JSON_MODE !== '0';
const IMAGE_MODE = process.env.VISION_IMAGE_MODE === 'raw' ? 'raw' : 'dataurl';
const blueprintCache = new Map();

function cors(res) {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');
  res.setHeader('access-control-allow-headers', 'content-type');
}

function send(res, code, obj) {
  cors(res);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('body_too_large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function extractTextContent(data) {
  const content = data && data.choices && data.choices[0]
    && data.choices[0].message && data.choices[0].message.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((item) => (item && item.text) || '').join('');
  return '';
}

function extractJSON(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const candidates = [];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/gi);
  if (fenced) {
    for (const block of fenced) {
      candidates.push(block.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim());
    }
  }
  candidates.push(text.trim());
  for (const candidate of candidates) {
    try {
      const obj = JSON.parse(candidate);
      if (obj && typeof obj === 'object') return obj;
    } catch {}
    const a = candidate.indexOf('{');
    const b = candidate.lastIndexOf('}');
    if (a >= 0 && b > a) {
      try {
        const obj = JSON.parse(candidate.slice(a, b + 1));
        if (obj && typeof obj === 'object') return obj;
      } catch {}
    }
  }
  return null;
}

async function callModel(messages, timeoutMs = 30000, model = MODEL, maxTokens = 800) {
  if (!KEY) {
    const err = new Error('vision_not_configured');
    err.status = 503;
    throw err;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const body = { model, temperature: 0.15, max_tokens: maxTokens, messages };
    if (JSON_MODE) body.response_format = { type: 'json_object' };
    const r = await fetch(BASE + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) {
      const msg = data && data.error && data.error.message ? data.error.message : 'provider_http_' + r.status;
      const err = new Error(String(msg).slice(0, 200));
      err.status = 502;
      throw err;
    }
    const parsed = extractJSON(extractTextContent(data));
    if (!parsed) {
      const err = new Error('provider_bad_json');
      err.status = 502;
      throw err;
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

async function recognize(image) {
  if (MOCK) {
    await new Promise((r) => setTimeout(r, 350));
    return normalizeVisionResult({
      category: 'custom', variant: 'blueprint', objectName: '智能手机', archetype: 'slab',
      disassemblable: true, confidence: 0.91, color: '#dce4ef', notes: '本地演示识别（mock）',
    }, { fallbackVariant: false, defaultColor: '#dfe7f2', maxNotes: 40 });
  }
  const imageUrl = IMAGE_MODE === 'raw' ? image.replace(/^data:[^;]+;base64,/, '') : image;
  const parsed = await callModel([
    { role: 'system', content: VISION_PROMPT },
    {
      role: 'user',
      content: [
        { type: 'text', text: '识别这张照片里的物品是否为内置模板品类、其他可拆解消费电子/机电设备，或非机电物品。' },
        { type: 'image_url', image_url: { url: imageUrl } },
      ],
    },
  ], 30000, MODEL);
  return normalizeVisionResult(parsed, { fallbackVariant: true, defaultColor: '#dfe7f2', maxNotes: 48 });
}

async function parseText(text) {
  const q = String(text || '').trim().slice(0, 200);
  if (MOCK) {
    await new Promise((r) => setTimeout(r, 200));
    const m = matchTemplateText(q);
    if (m.matched) {
      return normalizeVisionResult({
        category: m.category, variant: m.variant, disassemblable: true,
        confidence: 0.9, color: m.color || '', notes: `Mock 语义命中 ${m.keyword}`,
      }, { fallbackVariant: false, defaultColor: null, maxNotes: 48 });
    }
    const preset = matchPresetBlueprintText(q);
    if (preset) {
      return normalizeVisionResult({
        category: 'custom', variant: 'blueprint', objectName: preset.name,
        archetype: preset.blueprint.archetype, disassemblable: true,
        confidence: 0.92, color: m.color || preset.blueprint.accent,
        notes: `Mock 命中科普蓝图：${preset.name}`,
      }, { fallbackVariant: false, defaultColor: null, maxNotes: 48 });
    }
    const nonDevice = /猫|狗|苹果|香蕉|奶茶|汉堡|衣服|鞋子|沙发|树|花|书本/.test(q);
    if (nonDevice) {
      return normalizeVisionResult({
        category: 'unknown', variant: 'unknown', objectName: q, disassemblable: false,
        confidence: 0.9, notes: '非机电类物品，暂不支持结构拆解',
      }, { fallbackVariant: false, defaultColor: null, maxNotes: 48 });
    }
    const cleanObj = q.replace(/拆开|拆解|内部结构|里面长什么样|看看|的/g, '').replace(/^(?:一个|一台|一只|一把|一部|一款)/, '').trim() || '电子设备';
    const guessArch = /音箱|音响|喇叭|风扇|水杯|电筒|牙刷/.test(cleanObj) ? 'cylinder' : 'slab';
    return normalizeVisionResult({
      category: 'custom', variant: 'blueprint', objectName: cleanObj,
      archetype: guessArch, disassemblable: true, confidence: 0.82, color: m.color || '',
      notes: 'Mock 推断为可拆解电子设备',
    }, { fallbackVariant: false, defaultColor: null, maxNotes: 48 });
  }
  const parsed = await callModel([
    { role: 'system', content: TEXT_PARSE_PROMPT },
    { role: 'user', content: q },
  ], 15000, TEXT_MODEL);
  return normalizeVisionResult(parsed, { fallbackVariant: false, defaultColor: null, maxNotes: 48 });
}

function makeMockBlueprint(objectName, color, archetype = 'slab') {
  const preset = matchPresetBlueprintText(objectName);
  if (preset) return validateAndNormalizeBlueprint(preset.blueprint, color || null);
  const name = String(objectName || '智能设备').trim() || '电子设备';
  const accent = color || '#dce4ef';
  if (/音箱|音响|喇叭/.test(name) || archetype === 'cylinder') {
    return validateAndNormalizeBlueprint({
      version: 1,
      id: 'custom_speaker_' + Date.now().toString(36),
      name,
      subtitle: '实时布尔 CAD · 360° 声学腔体架构',
      archetype: 'cylinder',
      dimensions: { w: 84, h: 128, d: 84 },
      accent,
      explode: { axis: 'y', gap: 36, viewDist: 440 },
      overview: `${name}采用中空声学筒体与顶部高音/全频扬声器分层堆叠，底部集成双 18650 电池包与蓝牙功放主板。`,
      defaultGroup: 'outer_shell',
      layers: [
        {
          id: 'base_cap', name: '底座与配重垫', color: '#2b323c', outer: true, visibleAtRest: true,
          baseMat: 0, explodeDir: [0, -1, 0], explodeTravel: 64,
          summary: '防滑减震底座与底部 USB-C 供电开口',
          parts: [{
            name: '防滑减震底座', kind: 'shell_cylinder', pos: [0, -56, 0], size: [82, 16, 82], color: '#2b323c', mat: 0,
            cadOps: [
              { op: 'add', shape: 'cylinder', axis: 'y', size: [82, 16, 82], rTop: 41 },
              { op: 'cut', shape: 'rounded_box', axis: 'z', pos: [0, 0, 39], size: [14, 7, 12], r: 2.5 },
            ],
            edu: { tag: '减震底座', role: '隔离低音大振幅带来的桌面共振杂音', principle: '高阻尼底座配重降低重心，避免音箱播放低频时移位', material: '硅胶防滑垫 + ABS 阻燃底盖', tip: '放置在实木桌面可增强低频反射效果' },
          }],
        },
        {
          id: 'power_pcb', name: '功放主板与电池', color: '#256f50', outer: false, visibleAtRest: false,
          baseMat: 2, explodeDir: [0, -1, 0], explodeTravel: 22,
          summary: 'D 类数字功放蓝牙主板与双圆柱锂电芯',
          parts: [
            { name: '蓝牙 D 类功放主板', kind: 'pcb', pos: [0, -30, 0], size: [56, 6, 56], color: '#226b4d', mat: 2, edu: { tag: '电路主板', role: '完成蓝牙音频解码与高效率数字功放驱动', principle: 'D 类功放通过高频 PWM 开关放大信号，发热量低续航更久', material: '多层 FR-4 PCB + 金属屏蔽罩', tip: '蓝牙音频延迟主要取决于主控芯片支持的编码协议' } },
            { name: '双串 18650 锂电芯', kind: 'battery_cyl', pos: [0, 6, 0], size: [42, 62, 22], color: '#3375a6', mat: 0, opts: { count: 2 }, edu: { tag: '能源供电', role: '为功放和扬声器大动态瞬态爆发提供充沛电流', principle: '双节圆柱锂电芯提供高倍率放电能力', material: '钢壳 18650 锂离子电芯', tip: '避免长期满电高温暴晒以延长电池循环寿命' } },
          ],
        },
        {
          id: 'acoustic_driver', name: '全频扬声器单元', color: '#39424f', outer: false, visibleAtRest: false,
          baseMat: 1, explodeDir: [0, 1, 0], explodeTravel: 34,
          summary: '大口径钕磁全频扬声器与铜质防尘音圈',
          parts: [{
            name: '全频钕磁扬声器', kind: 'speaker', pos: [0, 38, 0], size: [66, 26, 66], color: '#39424f', mat: 1, opts: { axis: 'y' },
            edu: { tag: '声学发声', role: '将电信号转化为空气声波振动', principle: '通电铜音圈在永磁体磁场中受力往复推动振膜发声', material: '稀土钕铁硼磁铁 + 铜漆包线 + 纸浆复合振膜', tip: '音箱密闭声学腔体容积直接影响低音下潜深度' },
          }],
        },
        {
          id: 'outer_shell', name: '透声网孔外壳', color: accent, outer: true, visibleAtRest: true,
          baseMat: 0, explodeDir: [0, 1, 0], explodeTravel: 74,
          summary: '中空圆柱主壳体与前后布尔透声网孔阵列',
          parts: [{
            name: '中空圆柱声学外壳', kind: 'shell_cylinder', pos: [0, 4, 0], size: [84, 112, 84], useAccent: true, color: accent, mat: 0,
            cadOps: [
              { op: 'add', shape: 'tube', axis: 'y', size: [84, 112, 84], wall: 4.5, openSide: 'bottom' },
              { op: 'cut', shape: 'cut_grid', axis: 'z', pos: [0, 14, 38], size: [44, 48, 22], cols: 5, rows: 4, holeR: 2.6 },
              { op: 'cut', shape: 'cut_grid', axis: 'y', pos: [0, 54, 0], size: [48, 14, 48], cols: 4, rows: 4, holeR: 2.8 },
            ],
            edu: { tag: '结构外壳', role: '形成独立密封声学音腔并保护内部喇叭单元', principle: '前端与顶部精密开孔率保证高频声波无遮挡透出', material: '高刚度 ABS/PC 声学复合材料', tip: '外壳刚性越高越不容易在大音量下产生箱声失真' },
          }],
        },
      ],
    }, color || null);
  }
  const base = BLUEPRINT_PRESETS.smartphone;
  const clone = JSON.parse(JSON.stringify(base));
  clone.id = 'custom_' + Date.now().toString(36);
  clone.name = name;
  clone.subtitle = '实时布尔 CAD · 通用电子架构';
  clone.overview = `${name}采用典型的“中空防护外壳 + 核心控制主板 + 供电电池 + 功能执行模块”分层堆叠结构。`;
  return validateAndNormalizeBlueprint(clone, color || null);
}

async function buildBlueprint(payload) {
  const objectName = String(payload?.objectName || payload?.text || '智能设备').trim().slice(0, 60);
  const color = typeof payload?.color === 'string' ? payload.color.trim() : '';
  const archetype = String(payload?.archetype || 'slab').trim();
  const refineFrom = payload?.refineFrom && typeof payload.refineFrom === 'object' ? payload.refineFrom : null;
  const instruction = String(payload?.instruction || '').trim().slice(0, 160);

  if (MOCK) {
    await new Promise((r) => setTimeout(r, 350));
    if (refineFrom) {
      const next = JSON.parse(JSON.stringify(refineFrom));
      if (color) next.accent = color;
      next.subtitle = `已微调 · ${instruction.slice(0, 10) || '结构更新'}`;
      return { blueprint: validateAndNormalizeBlueprint(next, color || null), model: 'mock' };
    }
    return { blueprint: makeMockBlueprint(objectName, color, archetype), model: 'mock' };
  }

  if (refineFrom && instruction) {
    const parsed = await callModel([
      { role: 'system', content: REFINE_BLUEPRINT_PROMPT },
      { role: 'user', content: `现有蓝图 JSON：\n${JSON.stringify(refineFrom)}\n\n用户微调要求：${instruction}` },
    ], 40000, TEXT_MODEL, 4096);
    return { blueprint: validateAndNormalizeBlueprint(parsed, color || null), model: TEXT_MODEL };
  }

  const cacheKey = `${objectName}|${archetype}|${color}`;
  if (!payload?.image && blueprintCache.has(cacheKey)) {
    return { blueprint: blueprintCache.get(cacheKey), model: TEXT_MODEL, cached: true };
  }

  const userPrompt = `请为「${objectName}」生成一份面向大众和学生的 3D 科普拆解 Blueprint JSON v1。建议外壳原语：${archetype}；外观主色：${color || '#dfe7f2'}。`;
  const messages = payload?.image && typeof payload.image === 'string' && payload.image.startsWith('data:image/')
    ? [
      { role: 'system', content: BLUEPRINT_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: userPrompt },
          { type: 'image_url', image_url: { url: IMAGE_MODE === 'raw' ? payload.image.replace(/^data:[^;]+;base64,/, '') : payload.image } },
        ],
      },
    ]
    : [
      { role: 'system', content: BLUEPRINT_PROMPT },
      { role: 'user', content: userPrompt },
    ];
  const usedModel = payload?.image ? MODEL : TEXT_MODEL;
  let bestParsed = await callModel(messages, 45000, usedModel, 3600);
  let qa = evaluateBlueprintQuality(bestParsed, objectName);
  let selfRefined = false;
  if (qa.score < 65 && qa.issues.length) {
    try {
      const p2 = await callModel([
        { role: 'system', content: BLUEPRINT_PROMPT },
        {
          role: 'user',
          content: `上次为「${objectName}」生成的蓝图 JSON 存在以下结构缺陷（得分 ${qa.score}/100）：\n- ${qa.issues.join('\n- ')}\n\n原始草稿：${JSON.stringify(bestParsed)}\n\n请针对上述缺陷严格修正并补齐特征 cadOps，直接输出修正后的紧凑单行 JSON。`,
        },
      ], 25000, TEXT_MODEL, 3600);
      const qa2 = evaluateBlueprintQuality(p2, objectName);
      if (qa2.score >= qa.score) {
        bestParsed = p2;
        qa = qa2;
        selfRefined = true;
      }
    } catch {
      // 自审重写失败不影响已有首轮蓝图
    }
  }
  const bp = validateAndNormalizeBlueprint(bestParsed, color || null);
  if (!payload?.image) {
    if (blueprintCache.size > 40) blueprintCache.delete(blueprintCache.keys().next().value);
    blueprintCache.set(cacheKey, bp);
  }
  return { blueprint: bp, model: usedModel, qaScore: qa.score, selfRefined };
}

function parseJsonBody(raw) {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    const err = new Error('bad_json');
    err.status = 400;
    throw err;
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'OPTIONS') {
    cors(res);
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/health') {
    send(res, 200, { ok: true, configured: !!(KEY || MOCK), mock: MOCK, model: MODEL });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/recognize') {
    try {
      const raw = await readBody(req);
      const payload = parseJsonBody(raw);
      if (!payload.image || typeof payload.image !== 'string' || !payload.image.startsWith('data:image/')) {
        send(res, 400, { error: 'image_required' });
        return;
      }
      const result = await recognize(payload.image);
      send(res, 200, result);
    } catch (e) {
      const code = e.status || (e.message === 'body_too_large' ? 413 : 500);
      send(res, code, { error: e.message || 'vision_failed' });
    }
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/parse-text') {
    try {
      const raw = await readBody(req, 64 * 1024);
      const payload = parseJsonBody(raw);
      if (!payload.text || typeof payload.text !== 'string' || !payload.text.trim()) {
        send(res, 400, { error: 'text_required' });
        return;
      }
      const result = await parseText(payload.text);
      send(res, 200, result);
    } catch (e) {
      const code = e.status || (e.message === 'body_too_large' ? 413 : 500);
      send(res, code, { error: e.message || 'parse_failed' });
    }
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/blueprint') {
    try {
      const raw = await readBody(req);
      const payload = parseJsonBody(raw);
      const result = await buildBlueprint(payload);
      send(res, 200, result);
    } catch (e) {
      const code = e.status || (e.message === 'body_too_large' ? 413 : 500);
      send(res, code, { error: e.message || 'blueprint_failed' });
    }
    return;
  }
  send(res, 404, { error: 'not_found' });
});

server.listen(PORT, '127.0.0.1', () => {
  const state = MOCK ? 'mock 模式' : (KEY ? `已配置 ${MODEL}` : '未配置 Key（仅手动选择）');
  console.log(`[vision-proxy] http://127.0.0.1:${PORT} · ${state}`);
  console.log(`[vision-proxy] 品类: ${CATEGORIES.map((c) => c.id + '(' + c.variants.map((v) => v.id).join('/') + ')').join(' ')}`);
});
