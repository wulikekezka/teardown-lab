/* 临时性能实测脚本：CDP 驱动 Edge，读取页面内 window.__perf */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9333;
const BASE = 'http://127.0.0.1:8011/solid.html';
const HEADED = process.argv.includes('--headed');
const CAPPED = process.argv.includes('--capped');
const DPR = Number(process.argv.find(a => a.startsWith('--dpr='))?.split('=')[1] || 1);
const POINTS = (process.argv.find(a => a.startsWith('--points='))?.split('=')[1] || '100000,300000,400000,500000').split(',').map(Number);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const getJSON = (url) => new Promise((res, rej) => {
  http.get(url, (r) => {
    let d = '';
    r.on('data', c => d += c);
    r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } });
  }).on('error', rej);
});

const args = [
  HEADED ? '--start-maximized' : '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${path.join(os.tmpdir(), `teardown-edge-bench-${DPR}${CAPPED ? 'c' : 'u'}`)}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--hide-scrollbars', '--window-size=1440,900',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  ...(CAPPED ? [] : ['--disable-frame-rate-limit', '--disable-gpu-vsync']),
  `--force-device-scale-factor=${DPR}`,
  '--use-angle=d3d11',
  ...(HEADED ? ['--window-position=-32000,-32000'] : []),
  'about:blank',
];
console.log('launch:', HEADED ? 'headed-offscreen' : 'headless-new', 'dpr=', DPR);
const proc = spawn(EDGE, args, { stdio: 'ignore' });

let ws, seq = 0;
const pending = new Map();
async function connect() {
  let ver;
  for (let i = 0; i < 60; i++) {
    try { ver = await getJSON(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(250); }
  }
  if (!ver) throw new Error('CDP not up');
  const list = await getJSON(`http://127.0.0.1:${PORT}/json/list`);
  const page = list.find(t => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
    }
  };
}
function send(method, params = {}) {
  return new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  return r.result?.value;
}

async function measure(pts) {
  const url = `${BASE}?pts=${pts}&e=0.8`;
  await send('Page.navigate', { url });
  await sleep(1200);
  const adapter = await evaluate(`(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return 'no webgl2';
    const e = gl.getExtension('WEBGL_debug_renderer_info');
    return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown';
  })()`);
  const err = await evaluate(`window.__lastError || null`);
  const diag = await evaluate(`(async () => {
    const overlay = [...document.body.children].find(n => n.style && n.style.position === 'fixed' && n.style.left === '10px');
    const rafAlive = await Promise.race([
      new Promise(r => requestAnimationFrame(() => r(true))),
      new Promise(r => setTimeout(() => r(false), 1500)),
    ]);
    return {
      title: document.title,
      overlayText: overlay ? overlay.textContent : '(no overlay)',
      perf: window.__perf || null,
      rafAlive,
      pointsShown: (document.getElementById('statusText') || {}).textContent || '',
    };
  })()`);
  if (process.env.DIAG) console.log('diag', JSON.stringify(diag, null, 1));
  // 预热 4s 后采样 5 次，间隔 1.2s
  await sleep(4000);
  const samples = [];
  for (let i = 0; i < 5; i++) {
    await sleep(1200);
    const p = await evaluate(`window.__perf || null`);
    if (p) samples.push(p);
  }
  const fps = samples.map(s => s.fps);
  const p95 = samples.map(s => s.p95ms);
  const median = (a) => a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN;
  if (process.argv.includes('--shot')) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const out = `D:/vibecoding/qoder_pro/teardown-handoff/bench-${Math.round(pts / 1000)}k.png`;
    fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
    console.log('shot', out);
  }
  return {
    pts,
    actual: samples[0]?.points,
    dpr: samples[0]?.dpr,
    fps: fps.map(v => v.toFixed(1)).join(' / '),
    fpsMedian: median(fps).toFixed(1),
    p95ms: p95.map(v => v.toFixed(1)).join(' / '),
    adapter,
    err,
  };
}

try {
  await connect();
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  const dsf = await evaluate(`devicePixelRatio`);
  console.log('devicePixelRatio =', dsf);
  const results = [];
  for (const pts of POINTS) {
    console.log('--- measuring', pts);
    results.push(await measure(pts));
    console.log(JSON.stringify(results.at(-1)));
  }
  console.log('\n=== SUMMARY ===');
  for (const r of results) {
    console.log(`${String(r.pts).padStart(6)} pts | actual ${String(r.actual).padStart(6)} | ${r.dpr}x dpr | fps ${r.fps} (median ${r.fpsMedian}) | p95 frame ${r.p95ms} ms | ${r.adapter}`);
  }
} catch (e) {
  console.error('FAILED', e);
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  process.exit(0);
}
