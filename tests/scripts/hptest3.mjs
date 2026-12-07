/* 递进交互测试：总览点击进层 → 悬停放大预览 → 点击进单件 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9338;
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
  `--user-data-dir=${path.join(os.tmpdir(), 'teardown-edge-hover')}`,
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
async function move(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
}
async function wheel(x, y, deltaY) {
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY });
}
async function hoverState() {
  return evaluate('window.__hoverState ? window.__hoverState() : null');
}
async function shot(name) {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(s.data, 'base64'));
}
async function focusName() {
  return evaluate(`(document.getElementById('focusname') || {}).textContent || ''`);
}
async function tipText() {
  return evaluate(`(() => { const t = document.getElementById('hovertip'); return t && !t.hidden ? t.textContent : ''; })()`);
}

async function injectImage(){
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
async function wstatus(){ return evaluate(`(document.querySelector('#wizard .wstatus')||{}).textContent || ''`); }
try {
  await connect(); await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.navigate', { url: BASE + '?e=0.8' }); await sleep(3400);
  await evaluate(`localStorage.setItem('teardown.visionProxy','http://127.0.0.1:8787')`);
  await injectImage();
  await sleep(1600);
  await evaluate(`[...document.querySelectorAll('#wizard .cat')].find(b=>b.dataset.cat==='headphone')?.click()`);
  await sleep(300);
  console.log('hp vars:', await evaluate(`[...document.querySelectorAll('#wizard .var')].map(b=>b.textContent.trim()+(b.disabled?'(禁用)':'')).join(' | ')`));
  await evaluate(`document.getElementById('wConfirm').click()`);
  await sleep(1800);
  console.log('over built:', await evaluate(`document.getElementById('statusText').textContent`));
  await shot('import-hp-over.png');
  await evaluate(`[...document.querySelectorAll('#wizard .var')].find(b=>b.textContent.includes('入耳'))?.click()`);
  await evaluate(`document.getElementById('wConfirm').click()`);
  await sleep(1800);
  console.log('in built:', await evaluate(`document.getElementById('statusText').textContent`));
  await shot('import-hp-in.png');
} catch(e){ console.error('FAILED', e); } finally { try{ws?.close();}catch{} proc.kill(); process.exit(0); }
