/* 可插拔实时 CAD 内核注册表与统一 CAD_IR 调度层
 * - 默认主内核：manifold（浏览器端 Manifold-3D WASM，~624KB 本地化，零 CDN，毫秒级真布尔 CSG）
 * - 预留内核槽：opencascade（方案 B：OpenCASCADE.js WASM 适配器，缺包时自动优雅降级至 manifold）
 * - 兜底方案：procedural（原有纯 JS 程序化引擎，保证极端环境永不白屏）
 *
 * 统一 CAD_IR 契约：
 *   kernel.compilePart(T, part, dims) -> { ok, kernel, triCount, opCount, ms, fallback }
 */
import { createManifoldKernel } from './manifold-kernel.js';
import { createOpenCascadeKernel } from './opencascade-kernel.js';

const KERNELS = new Map();
let activeKernel = null;
let lastRequestedName = 'opencascade';
let sessionPreferred = null;
let initPromise = null;

export function registerCadKernel(kernel) {
  if (!kernel || !kernel.id) throw new Error('Invalid CAD kernel');
  KERNELS.set(kernel.id, kernel);
}

registerCadKernel(createManifoldKernel());
registerCadKernel(createOpenCascadeKernel());

export function setSessionCadKernel(id) {
  if (id === 'procedural' || KERNELS.has(id)) sessionPreferred = id;
}

export function isCadKernelLoaded(id) {
  const k = KERNELS.get(id);
  return !!(k && k.ready);
}

export function preferredCadKernelId() {
  if (sessionPreferred) return sessionPreferred;
  try {
    const q = new URLSearchParams(globalThis.location?.search || '');
    const fromUrl = (q.get('cad') || '').trim().toLowerCase();
    if (fromUrl && (fromUrl === 'procedural' || KERNELS.has(fromUrl))) return fromUrl;
  } catch {}
  try {
    const saved = (globalThis.localStorage?.getItem('teardown.cadKernel') || '').trim().toLowerCase();
    if (saved && (saved === 'procedural' || KERNELS.has(saved))) return saved;
  } catch {}
  return 'opencascade';
}

export async function ensureCadKernelReady(preferred = null, opts = {}) {
  const want = (preferred || preferredCadKernelId() || 'opencascade').toLowerCase();
  if (want === 'procedural') {
    activeKernel = null;
    lastRequestedName = 'procedural';
    return { ready: false, id: 'procedural', name: '程序化几何回退', fallbackFrom: null };
  }
  if (activeKernel && activeKernel.ready && activeKernel.id === want) {
    lastRequestedName = want;
    return {
      ready: true,
      id: activeKernel.id,
      name: activeKernel.name,
      fallbackFrom: null,
    };
  }
  if (initPromise && lastRequestedName === want && !opts?.signal) return initPromise;

  lastRequestedName = want;
  const run = (async () => {
    const order = want === 'opencascade'
      ? ['opencascade', 'manifold']
      : [want, ...(want !== 'manifold' ? ['manifold'] : [])];

    let fallbackFrom = null;
    for (const id of order) {
      const k = KERNELS.get(id);
      if (!k) continue;
      try {
        const kOpts = id === want ? opts : {};
        const ok = await k.init(kOpts);
        if (ok && k.ready) {
          activeKernel = k;
          if (id !== want) fallbackFrom = want;
          return { ready: true, id: k.id, name: k.name, fallbackFrom };
        }
        if (id === want) fallbackFrom = want;
      } catch (err) {
        if (id === want) fallbackFrom = want;
        console.warn(`[CAD Kernel] ${id} 初始化失败，尝试回退:`, err?.message || err);
      }
    }
    activeKernel = null;
    return { ready: false, id: 'procedural', name: '程序化几何回退', fallbackFrom: want };
  })();

  initPromise = run;
  try {
    return await run;
  } finally {
    if (initPromise === run) initPromise = null;
  }
}

export function getActiveCadKernel() {
  if (!activeKernel || !activeKernel.ready) return null;
  return activeKernel;
}

export function getCadKernelInfo() {
  return {
    active: activeKernel ? activeKernel.id : 'procedural',
    activeName: activeKernel ? activeKernel.name : '程序化几何',
    requested: lastRequestedName,
    registered: [...KERNELS.values()].map((k) => ({
      id: k.id,
      name: k.name,
      ready: !!k.ready,
      capabilities: k.capabilities || {},
    })),
  };
}

export function compilePartWithCad(T, part, dims) {
  if (!activeKernel || !activeKernel.ready) {
    return { ok: false, kernel: 'procedural', triCount: 0, opCount: 0, ms: 0, fallback: true };
  }
  try {
    return activeKernel.compilePart(T, part, dims);
  } catch (err) {
    console.warn(`[CAD Kernel] ${activeKernel.id} 编译零件「${part?.name || ''}」异常，回退程序化:`, err?.message || err);
    return { ok: false, kernel: 'procedural', triCount: 0, opCount: 0, ms: 0, fallback: true };
  }
}
