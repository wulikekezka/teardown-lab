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
    const cv = document.createElement('canvas'); cv.width=900; cv.height=600;
    const g = cv.getContext('2d');
    g.fillStyle='#12161b'; g.fillRect(0,0,900,600);
    g.fillStyle='#9199a5'; g.beginPath(); g.ellipse(450,300,220,140,0,0,Math.PI*2); g.fill();
    const blob = await new Promise((res)=>cv.toBlob(res,'image/png'));
    const file = new File([blob],'mouse.png',{type:'image/png'});
    const dt = new DataTransfer(); dt.items.add(file);
    const input = document.getElementById('file'); input.files = dt.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  })()`);
}
async function state(){ return evaluate('window.__focusState ? window.__focusState() : null'); }
async function status(){ return evaluate(`document.getElementById('statusText').textContent`); }
try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.navigate', { url: BASE + '?e=0.8' });
  await sleep(3400);
  await evaluate(`localStorage.setItem('teardown.visionProxy','http://127.0.0.1:8799')`);

  await injectImage();
  await sleep(1100);
  await evaluate(`[...document.querySelectorAll('#wizard .cat')].find(b=>b.dataset.cat==='mouse').click()`);
  await sleep(200);
  console.log('mouse vars:', await evaluate(`[...document.querySelectorAll('#wizard .var')].map(b=>b.textContent.trim()).join(' | ')`));
  await evaluate(`document.getElementById('wConfirm').click()`);
  await sleep(1800);
  console.log('built:', await status());
  await shot('import-mouse-built.png');

  await evaluate(`(() => { const el=document.getElementById('exp'); el.value='0'; el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await sleep(1500);
  await shot('import-mouse-e0.png');

  await evaluate(`document.querySelectorAll('#list .row')[1]?.click()`);
  await sleep(1100);
  console.log('controls layer:', await evaluate(`(document.getElementById('layerInfo')||{}).textContent`));
  console.log('wheel parts:', await evaluate(`[...document.querySelectorAll('#partList .pitem')].map(b=>b.textContent.trim()).join(' | ')`));
  await evaluate(`document.querySelectorAll('#partList .pitem')[0]?.click()`);
  await sleep(1600);
  let s = await state();
  console.log('[wheel part]', JSON.stringify({focus:s.focus, part:s.part, sub:s.sub}), 'labels:', await evaluate(`[...document.querySelectorAll('.sublabel')].map(b=>b.textContent).join('|')`));
  await shot('mouse-wheel-part.png');

  await evaluate(`[...document.querySelectorAll('.sublabel')].find(b=>b.textContent==='胶圈')?.click()`);
  await sleep(1500);
  s = await state();
  console.log('[rubber sub]', JSON.stringify({part:s.part, sub:s.sub}), 'name:', await evaluate(`document.getElementById('focusname').textContent`));
  await shot('mouse-wheel-sub.png');

  await send('Input.dispatchKeyEvent', { type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 });
  await send('Input.dispatchKeyEvent', { type:'keyUp', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 });
  await sleep(1100);
  await send('Input.dispatchKeyEvent', { type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 });
  await send('Input.dispatchKeyEvent', { type:'keyUp', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 });
  await sleep(1100);

  await evaluate(`[...document.querySelectorAll('#wizard .var')].find(b=>b.textContent.includes('人体工学'))?.click()`);
  await evaluate(`document.getElementById('wConfirm').click()`);
  await sleep(1700);
  console.log('ergo:', await status());
  await shot('import-mouse-ergo.png');
} catch(e) { console.error('FAILED', e); } finally { try{ws?.close();}catch{} proc.kill(); process.exit(0); }
