import {
  VISION_PROMPT, TEXT_PARSE_PROMPT, BLUEPRINT_PROMPT, REFINE_BLUEPRINT_PROMPT,
  normalizeVisionResult, evaluateBlueprintQuality,
} from './catalog.js';

const PROVIDER = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';
const MODELS = ['glm-4.6v-flash', 'glm-4.1v-thinking-flash', 'glm-4v-flash'];
const TEXT_MODELS = ['glm-4-flash-250414', 'glm-4-flash', 'glm-4.6v-flash'];
const MAX_BODY = 8_000_000;
const RATE_WINDOW = 10 * 60 * 1000;
const RATE_MAX = 24;
const hits = new Map();

const PROMPT = VISION_PROMPT;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function extractJson(text) {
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
    const first = candidate.indexOf('{');
    const last = candidate.lastIndexOf('}');
    if (first >= 0 && last > first) {
      try {
        const obj = JSON.parse(candidate.slice(first, last + 1));
        if (obj && typeof obj === 'object' && ('category' in obj || 'layers' in obj)) return obj;
      } catch {}
    }
    let tries = 0;
    for (let a = first; a >= 0 && tries < 60; a = candidate.indexOf('{', a + 1)) {
      for (let b = last; b > a && tries < 60; b = candidate.lastIndexOf('}', b - 1)) {
        tries++;
        try {
          const obj = JSON.parse(candidate.slice(a, b + 1));
          if (obj && typeof obj === 'object' && ('category' in obj || 'layers' in obj)) return obj;
        } catch {}
      }
    }
  }
  return null;
}

function normalize(raw) {
  return normalizeVisionResult(raw, { fallbackVariant: false, defaultColor: null, maxNotes: 60 });
}

function clientIp(req) {
  const forwarded = req.headers.get('x-forwarded-for');
  return (forwarded && forwarded.split(',')[0].trim()) || req.headers.get('x-real-ip') || 'unknown';
}

function limited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW);
  if (recent.length >= RATE_MAX) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  return false;
}

async function handler(req) {
  if (req.method === 'GET') {
    return json(200, {
      ok: true,
      configured: !!Deno.env.get('API_KEY'),
      provider: 'zhipu',
      model: MODELS[0],
      models: MODELS,
    });
  }
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const contentType = (req.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) return json(415, { error: 'json_required' });

  const raw = await req.text();
  if (!raw || raw.length > MAX_BODY) return json(413, { error: '图片过大' });

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json(400, { error: 'bad_request' });
  }
  const action = String(payload?.action || '').trim().toLowerCase();
  const isBlueprintMode = action === 'blueprint';
  const textQuery = typeof payload?.text === 'string' ? payload.text.trim().slice(0, 200) : '';
  const image = payload && payload.image;
  const isTextMode = !isBlueprintMode && !image && !!textQuery;

  let base64 = '';
  if (!isTextMode && !(isBlueprintMode && !image)) {
    if (typeof image !== 'string' || !image.startsWith('data:image/')) {
      return json(400, { error: 'image_required' });
    }
    const comma = image.indexOf(',');
    const meta = comma > 0 ? image.slice(0, comma) : '';
    base64 = comma > 0 ? image.slice(comma + 1) : '';
    if (!meta.includes(';base64') || base64.length < 128) {
      return json(400, { error: '图片格式无效' });
    }
    if (base64.length > MAX_BODY) {
      return json(413, { error: '图片过大' });
    }
  }

  const key = Deno.env.get('API_KEY');
  if (!key) return json(503, { error: '未配置模型 Key' });

  if (limited(clientIp(req))) {
    return json(429, { error: '请求过于频繁，请稍后再试' });
  }

  const attempts = [];
  const hasImg = !!base64;
  const modelList = (isTextMode || (isBlueprintMode && !hasImg)) ? TEXT_MODELS : MODELS;
  const totalBudgetMs = isBlueprintMode ? 44000 : 22000;
  const perModelMaxMs = isBlueprintMode ? 26000 : 12000;
  const startedAt = Date.now();
  for (const model of modelList) {
    const remainingMs = totalBudgetMs - (Date.now() - startedAt);
    if (remainingMs < 3500) break;
    const timeoutMs = Math.min(perModelMaxMs, remainingMs);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let messages;
      if (isBlueprintMode) {
        const refineFrom = payload?.refineFrom && typeof payload.refineFrom === 'object' ? payload.refineFrom : null;
        const instruction = String(payload?.instruction || '').trim().slice(0, 160);
        if (refineFrom && instruction) {
          messages = [
            { role: 'system', content: REFINE_BLUEPRINT_PROMPT },
            { role: 'user', content: `现有蓝图 JSON：\n${JSON.stringify(refineFrom)}\n\n用户微调要求：${instruction}` },
          ];
        } else {
          const objName = String(payload?.objectName || textQuery || '智能设备').trim().slice(0, 60);
          const arch = String(payload?.archetype || 'slab').trim();
          const col = String(payload?.color || '#dfe7f2').trim();
          const userText = `请为「${objName}」生成一份面向大众和学生的 3D 科普拆解 Blueprint JSON v1。建议参考原语：${arch}（若设备为飞机/无人机/车辆等异形结构，请直接用多条 cadOps 拼装真实外形，切勿退化为圆柱或方块）；外观主色：${col}。`;
          messages = hasImg
            ? [
              { role: 'system', content: BLUEPRINT_PROMPT },
              { role: 'user', content: [{ type: 'image_url', image_url: { url: base64 } }, { type: 'text', text: userText }] },
            ]
            : [
              { role: 'system', content: BLUEPRINT_PROMPT },
              { role: 'user', content: userText },
            ];
        }
      } else if (isTextMode) {
        messages = [
          { role: 'system', content: TEXT_PARSE_PROMPT },
          { role: 'user', content: textQuery },
        ];
      } else {
        messages = [
          { role: 'system', content: PROMPT },
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: base64 } },
              { type: 'text', text: '识别这张照片里的物品是否为内置模板品类、其他可拆解消费电子/机电设备，或非机电物品。' },
            ],
          },
        ];
      }
      const reqBody: Record<string, unknown> = {
        model,
        temperature: 0.15,
        max_tokens: isBlueprintMode ? 3600 : 500,
        messages,
      };
      // 文本 JSON 生成强制 json_object 防止多余解释拖慢耗时，并关闭慢思考
      if (!hasImg && !model.includes('v-')) {
        reqBody.response_format = { type: 'json_object' };
      }
      if (model.includes('4.6v') || model.includes('thinking')) {
        reqBody.thinking = { type: 'disabled' };
      }
      let upstream = await fetch(PROVIDER, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + key,
        },
        body: JSON.stringify(reqBody),
        signal: controller.signal,
      });

      // 若模型不兼容 response_format 返回 400，去掉该参数立刻同模型重试一次
      if (upstream.status === 400 && reqBody.response_format) {
        delete reqBody.response_format;
        upstream = await fetch(PROVIDER, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer ' + key,
          },
          body: JSON.stringify(reqBody),
          signal: controller.signal,
        });
      }

      if (!upstream.ok) {
        attempts.push(model + ':' + upstream.status);
        console.error('vision upstream', model, upstream.status);
        if (upstream.status === 401 || upstream.status === 403) {
          return json(502, { error: '识别服务鉴权失败', code: 'upstream_auth' });
        }
        if (upstream.status === 400 || upstream.status === 429 || upstream.status >= 500) continue;
        return json(502, { error: '识别服务异常', code: 'upstream_error' });
      }

      const data = await upstream.json().catch(() => null);
      const content = data && data.choices && data.choices[0]
        && data.choices[0].message && data.choices[0].message.content;
      const text = typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.map((item) => (item && item.text) || '').join('')
          : '';
      const parsed = extractJson(text);
      if (!parsed) {
        attempts.push(model + ':bad_json');
        continue;
      }
      if (isBlueprintMode) {
        if (!Array.isArray(parsed.layers) || parsed.layers.length === 0) {
          attempts.push(model + ':bad_blueprint');
          continue;
        }
        const isRefine = !!(payload?.refineFrom && payload?.instruction);
        const objName = String(payload?.objectName || textQuery || parsed.name || '').trim();
        let bestBp = parsed;
        let qa = evaluateBlueprintQuality(parsed, objName);
        let selfRefined = false;

        // 质量门禁：非微调模式且首轮得分 < 65（如偷懒画成光秃方盒/漏核心特征），在预算允许时自动做 1 轮自审重写
        const leftForCritique = totalBudgetMs - (Date.now() - startedAt);
        if (!isRefine && qa.score < 65 && qa.issues.length && leftForCritique >= 11000) {
          const critiqueCtrl = new AbortController();
          const critiqueTimer = setTimeout(() => critiqueCtrl.abort(), Math.min(18000, leftForCritique - 1000));
          try {
            const critiqueBody: Record<string, unknown> = {
              model,
              temperature: 0.15,
              max_tokens: 3600,
              messages: [
                { role: 'system', content: BLUEPRINT_PROMPT },
                {
                  role: 'user',
                  content: `上次为「${objName}」生成的蓝图 JSON 存在以下结构缺陷（得分 ${qa.score}/100）：\n- ${qa.issues.join('\n- ')}\n\n原始草稿：${JSON.stringify(parsed)}\n\n请针对上述缺陷严格修正，补齐缺失的外部标志特征件与 cadOps 造型，保证 Y-up 坐标系与左右镜像对称，直接输出修正后的紧凑单行 JSON。`,
                },
              ],
            };
            if (!model.includes('v-')) critiqueBody.response_format = { type: 'json_object' };
            if (model.includes('4.6v') || model.includes('thinking')) critiqueBody.thinking = { type: 'disabled' };
            const r2 = await fetch(PROVIDER, {
              method: 'POST',
              headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
              body: JSON.stringify(critiqueBody),
              signal: critiqueCtrl.signal,
            });
            if (r2.ok) {
              const d2 = await r2.json().catch(() => null);
              const c2 = d2?.choices?.[0]?.message?.content;
              const t2 = typeof c2 === 'string' ? c2 : (Array.isArray(c2) ? c2.map((i) => i?.text || '').join('') : '');
              const p2 = extractJson(t2);
              if (p2 && Array.isArray(p2.layers) && p2.layers.length) {
                const qa2 = evaluateBlueprintQuality(p2, objName);
                if (qa2.score >= qa.score) {
                  bestBp = p2;
                  qa = qa2;
                  selfRefined = true;
                }
              }
            }
          } catch {
            // 自审重写超时或异常不影响已有首轮有效蓝图
          } finally {
            clearTimeout(critiqueTimer);
          }
        }
        return json(200, { blueprint: bestBp, model, qaScore: qa.score, selfRefined });
      }
      return json(200, { ...normalize(parsed), model });
    } catch (err) {
      attempts.push(model + ':' + (err && err.name ? err.name : 'error'));
      if (err && err.name !== 'AbortError') {
        console.error('vision model error', model, err && err.message ? err.message : 'unknown');
      }
    } finally {
      clearTimeout(timer);
    }
  }
  const detail = attempts.slice(0, 4).join(', ');
  console.error('vision all models failed', detail);
  return json(429, { error: `AI 模型响应超时或繁忙（${detail || 'upstream'}）`, code: 'upstream_429', detail });
}

Deno.serve((req) => handler(req).catch((err) => {
  console.error('vision unhandled', err && err.message ? err.message : 'unknown');
  return json(500, { error: '识别服务异常' });
}));