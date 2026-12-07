/* 导入反馈测试：代理断开 → 本地分析可见；代理 mock → 视觉识别可见；手动改选 → 按此拆解 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9341;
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
  `--user-data-dir=${path.join(os.tmpdir(), 'teardown-edge-import15')}`,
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
async function shot(name) {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(s.data, 'base64'));
}
async function injectImage() {
  return evaluate(`(async () => {
    const cv = document.createElement('canvas'); cv.width=900; cv.height=420;
    const g = cv.getContext('2d');
    g.fillStyle='#101418'; g.fillRect(0,0,900,420);
    g.fillStyle='#c8ced8'; g.fillRect(120,120,660,200);
    g.fillStyle='#8892a0';
    for (let r=0;r<3;r++) for (let c=0;c<15;c++) g.fillRect(140+c*42, 140+r*58, 34, 46);
    const blob = await new Promise((res)=>cv.toBlob(res,'image/png'));
    const file = new File([blob],'demo.png',{type:'image/png'});
    const dt = new DataTransfer(); dt.items.add(file);
    const input = document.getElementById('file'); input.files = dt.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  })()`);
}
const analysis = () => evaluate(`(document.getElementById('analysis')||{}).innerText || ''`);
const wstatus = () => evaluate(`(document.querySelector('#wizard .wstatus')||{}).textContent || ''`);
const statusLine = () => evaluate(`(document.getElementById('statusText')||{}).textContent || ''`);

try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });

  // A. 代理断开
  await send('Page.navigate', { url: BASE + '?e=0.8' });
  await sleep(3200);
  await evaluate(`localStorage.setItem('teardown.visionProxy','http://127.0.0.1:8799')`);
  await send('Page.reload');
  await sleep(3200);
  await injectImage();
  await sleep(1200);
  console.log('[offline wizard]', await wstatus());
  console.log('[offline analysis]', (await analysis()).replace(/\n/g, ' / '));
  await shot('import15-offline.png');
  if ((await analysis()).includes('识别中')) console.log('FAIL: analysis still stuck at 识别中');
  await evaluate(`document.getElementById('wConfirm').click()`);
  await sleep(1500);
  console.log('[offline built] status:', await statusLine());
  await shot('import15-offline-built.png');

  // B. 手动改选耳机
  await injectImage();
  await sleep(1000);
  await evaluate(`[...document.querySelectorAll('#wizard .cat')].find(b=>b.textContent.includes('耳机'))?.click()`);
  await sleep(200);
  console.log('[manual analysis]', (await analysis()).replace(/\n/g, ' / '));
  await evaluate(`document.getElementById('wConfirm').click()`);
  await sleep(2500);
  console.log('[manual over] status:', await statusLine());
  await shot('import15-manual-over.png');

  // C. 代理 mock
  await send('Page.navigate', { url: BASE + '?e=0.8' });
  await sleep(3000);
  await evaluate(`localStorage.setItem('teardown.visionProxy','http://127.0.0.1:8787')`);
  await send('Page.reload');
  await sleep(3200);
  await injectImage();
  await sleep(2200);
  console.log('[mock wizard]', await wstatus());
  console.log('[mock analysis]', (await analysis()).replace(/\n/g, ' / '));
  await shot('import15-mock.png');
  await evaluate(`document.getElementById('wConfirm').click()`);
  await sleep(1600);
  console.log('[mock built] status:', await statusLine());
  console.log('[mock built] analysis:', (await analysis()).replace(/\n/g, ' / '));
  await shot('import15-mock-built.png');

  // D. 当前模板先验：耳机模板下导入，代理断开时默认预选耳机/头戴
  await send('Page.navigate', { url: BASE + '?template=over&e=0' });
  await sleep(4200);
  await evaluate(`localStorage.setItem('teardown.visionProxy','http://127.0.0.1:8799')`);
  await send('Page.reload');
  await sleep(4200);
  await injectImage();
  await sleep(1200);
  console.log('[over default status]', await statusLine());
  console.log('[over default analysis]', (await analysis()).replace(/\n/g, ' / '));
  await shot('import15-over-default.png');
} catch (e) {
  console.error('FAILED', e);
} finally {
  try { ws?.close(); } catch {}
  proc.kill(); process.exit(0);
}
