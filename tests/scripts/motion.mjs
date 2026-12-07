/* 交互手感测试：把滑块推到 80%，记录阻尼曲线和错峰层位置 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9335;
const BASE = 'http://127.0.0.1:8010/solid.html';
const OUT = 'D:/vibecoding/qoder_pro/teardown-handoff/shots';
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const getJSON = (url) => new Promise((res, rej) => {
  http.get(url, (r) => {
    let d = '';
    r.on('data', c => d += c);
    r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } });
  }).on('error', rej);
});

const proc = spawn(EDGE, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${path.join(os.tmpdir(), 'teardown-edge-motion')}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--hide-scrollbars', '--window-size=1440,900',
  '--force-device-scale-factor=1',
  '--use-angle=d3d11',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  'about:blank',
], { stdio: 'ignore' });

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
    if (m.method === 'Runtime.exceptionThrown') {
      console.log('EXCEPTION', JSON.stringify(m.params.exceptionDetails || null));
    }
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

try {
  await connect();
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.navigate', { url: BASE + '?e=0' });
  await sleep(3000);
  const diag = await evaluate(`({
    ready: document.readyState,
    perf: window.__perf || null,
    motion: window.__motion || null,
    status: (document.getElementById('statusText') || {}).textContent || '',
    rows: document.querySelectorAll('#list .row').length,
  })`);
  console.log('diag', JSON.stringify(diag));

  await evaluate(`(() => {
    const ex = document.getElementById('exp');
    ex.value = 80;
    ex.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);

  const times = [0, 60, 150, 300, 600, 1000];
  let last = 0;
  const rows = [];
  for (const t of times) {
    await sleep(t - last);
    last = t;
    const m = await evaluate(`window.__motion || null`);
    rows.push({ t, ...(m || {}) });
    if (t === 150 || t === 300 || t === 700) {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT, `motion-${t}ms.png`), Buffer.from(shot.data, 'base64'));
    }
  }
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'motion-1000ms.png'), Buffer.from(shot.data, 'base64'));

  console.log('t(ms)\ttarget\tcap-e\tlayerE\tlayerY');
  for (const r of rows) {
    console.log(`${r.t}\t${r.target}\t${r.cur}\t${(r.layers || []).join(', ')}\t${(r.y || []).join(', ')}`);
  }
} catch (e) {
  console.error('FAILED', e);
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  process.exit(0);
}
