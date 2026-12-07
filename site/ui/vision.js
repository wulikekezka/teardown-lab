/* 视觉识别与自然语言语义解析适配层：只与本地代理或云函数通信，Key 不进入浏览器 */

const DEFAULT_PROXY = 'http://127.0.0.1:8787';
const SITE_FUNCTION = '/functions/v1/app';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function isSiteFunction(base) {
  return base === SITE_FUNCTION || base.endsWith('/functions/v1/app');
}

export function visionProxyBase() {
  try {
    const saved = localStorage.getItem('teardown.visionProxy');
    if (saved) return saved.replace(/\/+$/, '');
  } catch {}
  return LOCAL_HOSTS.has(location.hostname) ? DEFAULT_PROXY : SITE_FUNCTION;
}

function visionEndpoints() {
  const base = visionProxyBase();
  return isSiteFunction(base)
    ? { health: base, recognize: base, parseText: base, blueprint: base }
    : {
      health: base + '/api/health',
      recognize: base + '/api/recognize',
      parseText: base + '/api/parse-text',
      blueprint: base + '/api/blueprint',
    };
}

export function imageToDataURL(file, maxDim = 900) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, maxDim / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.width * s));
      cv.height = Math.max(1, Math.round(img.height * s));
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      try {
        resolve(cv.toDataURL('image/jpeg', 0.82));
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image decode failed'));
    };
    img.src = url;
  });
}

let lastFailAt = 0;
let lastFailBase = '';

export async function visionHealth(timeout, { fresh = false } = {}) {
  const base = visionProxyBase();
  const isLocal = !isSiteFunction(base);
  const ms = timeout ?? (isLocal ? 900 : 2500);
  // 本地代理刚确认离线时短暂缓存 2s，避免连点白等；传 fresh:true 时强制重检
  if (!fresh && isLocal && lastFailBase === base && (Date.now() - lastFailAt) < 2000) {
    return null;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(visionEndpoints().health, { signal: ctrl.signal });
    if (!r.ok) {
      if (isLocal) { lastFailBase = base; lastFailAt = Date.now(); }
      return null;
    }
    lastFailAt = 0;
    return await r.json();
  } catch {
    if (isLocal) { lastFailBase = base; lastFailAt = Date.now(); }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function recognizeImage(dataUrl, timeout = 30000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(visionEndpoints().recognize, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ image: dataUrl }),
      signal: ctrl.signal,
    });
    if (!r.ok) {
      let msg = 'HTTP ' + r.status;
      try {
        const j = await r.json();
        if (j && j.error) msg = j.error === 'vision_not_configured' ? '未配置模型 Key' : j.error;
      } catch {}
      return { error: msg };
    }
    return await r.json();
  } catch (e) {
    return { error: e.name === 'AbortError' ? '识别超时' : '识别服务未连接' };
  } finally {
    clearTimeout(timer);
  }
}

export async function parseTextIntent(text, timeout = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(visionEndpoints().parseText, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: String(text || '').trim() }),
      signal: ctrl.signal,
    });
    if (!r.ok) {
      let msg = 'HTTP ' + r.status;
      try {
        const j = await r.json();
        if (j && j.error) msg = j.error === 'vision_not_configured' ? '未配置模型 Key' : j.error;
      } catch {}
      return { error: msg };
    }
    return await r.json();
  } catch (e) {
    return { error: e.name === 'AbortError' ? '语义解析超时' : '语义服务未连接' };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateBlueprint(payload, timeout = 55000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(visionEndpoints().blueprint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'blueprint', ...payload }),
      signal: ctrl.signal,
    });
    if (!r.ok) {
      let msg = 'HTTP ' + r.status;
      try {
        const j = await r.json();
        if (j && j.error) msg = j.error === 'vision_not_configured' ? '未配置模型 Key' : j.error;
      } catch {}
      return { error: msg };
    }
    return await r.json();
  } catch (e) {
    return { error: e.name === 'AbortError' ? '蓝图生成超时' : '蓝图服务未连接' };
  } finally {
    clearTimeout(timer);
  }
}
