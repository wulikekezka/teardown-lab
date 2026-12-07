/* 零件聚焦测试：3D 点选轴体、键帽、MCU，截图检查单件实体/字符/取景 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9337;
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
  `--user-data-dir=${path.join(os.tmpdir(), 'teardown-edge-partfocus')}`,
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
async function click(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await sleep(60);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}
async function shot(name) {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(s.data, 'base64'));
}
async function focusName() {
  return evaluate(`(document.getElementById('focusname') || {}).textContent || ''`);
}
async function exitFocus() {
  await evaluate(`document.getElementById('focusback').click()`);
  await sleep(1000);
}

try {
  await connect();
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });

  await send('Page.navigate', { url: BASE + '?e=0.8' });
  await sleep(3200);

  await click(650, 320);
  await sleep(1400);
  console.log('switch part:', await focusName());
  await shot('partfocus-switch.png');
  await exitFocus();

  await click(650, 180);
  await sleep(1400);
  console.log('cap part:', await focusName());
  await shot('partfocus-cap.png');
  await exitFocus();

  await click(650, 440);
  await sleep(1400);
  console.log('plate part:', await focusName());
  await shot('partfocus-plate.png');
  await exitFocus();

  await evaluate(`document.querySelectorAll('#list .row')[3].click()`);
  await sleep(1200);
  await evaluate(`[...document.querySelectorAll('#partList .pitem')].find(b => b.textContent.includes('主控'))?.click()`);
  await sleep(1400);
  console.log('pcb part:', await focusName());
  await shot('partfocus-mcu.png');
  await exitFocus();

  await send('Page.navigate', { url: BASE + '?e=0' });
  await sleep(3200);
  await click(700, 400);
  await sleep(1400);
  console.log('assembled part:', await focusName());
  await shot('partfocus-assembled.png');
} catch (e) {
  console.error('FAILED', e);
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  process.exit(0);
}