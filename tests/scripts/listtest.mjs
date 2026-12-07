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

try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.navigate', { url: BASE + '?e=0.8' });
  await sleep(3200);

  await evaluate(`document.querySelectorAll('#list .row')[0]?.click()`);
  await sleep(1100);
  console.log('cap groups:', await evaluate(`[...document.querySelectorAll('.pgroup')].map(b=>b.textContent.trim()).join(' | ')`));
  console.log('visible items:', await evaluate(`document.querySelectorAll('#partList .pitem').length`));
  await shot('list-groups.png');

  await evaluate(`document.querySelectorAll('.pgroup')[0]?.click()`);
  await sleep(300);
  console.log('after expand items:', await evaluate(`document.querySelectorAll('#partList .pitem').length`));
  await shot('list-open.png');

  await evaluate(`(() => { const el=document.getElementById('partSearch'); el.value='Space'; el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await sleep(300);
  console.log('search Space items:', await evaluate(`[...document.querySelectorAll('#partList .pitem')].map(b=>b.textContent.trim()).join(' | ')`));
  await shot('list-search.png');
  await evaluate(`document.querySelectorAll('#partList .pitem')[0]?.click()`);
  await sleep(1400);
  console.log('search-click focus:', await evaluate(`(document.getElementById('focusname')||{}).textContent`));

  await send('Input.dispatchKeyEvent', { type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 });
  await send('Input.dispatchKeyEvent', { type:'keyUp', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 });
  await sleep(1000);
  await send('Input.dispatchKeyEvent', { type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 });
  await send('Input.dispatchKeyEvent', { type:'keyUp', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 });
  await sleep(1200);

  await evaluate(`document.querySelectorAll('#list .row')[3]?.click()`);
  await sleep(1000);
  console.log('pcb groups:', await evaluate(`[...document.querySelectorAll('.pgroup')].map(b=>b.textContent.trim()).join(' | ')`));
  console.log('pcb items(visible):', await evaluate(`document.querySelectorAll('#partList .pitem').length`));
  await shot('list-pcb.png');
} catch(e) { console.error('FAILED', e); } finally { try{ws?.close();}catch{} proc.kill(); process.exit(0); }
