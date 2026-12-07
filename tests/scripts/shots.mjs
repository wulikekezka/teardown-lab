/* 临时验收截图：CDP 驱动 Edge（真实 GPU），1440x900，DPR1 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9334;
const BASE = 'http://127.0.0.1:8010/solid.html';
const OUT = 'D:/vibecoding/qoder_pro/teardown-handoff/shots';
fs.mkdirSync(OUT, { recursive: true });

const SHOTS = [
  { name: '01-e0', query: '?e=0' },
  { name: '02-e08', query: '?e=0.8' },
  { name: '03-low', query: '?e=0&az=-35&el=8&dist=760' },
  { name: '04-userangle', query: '?e=0&az=-50&el=22&dist=650' },
  { name: '05-focus-sw', query: '?focus=sw&e=0.8' },
  { name: '06-focus-cap', query: '?focus=cap' },
  { name: '07-focus-case', query: '?focus=case' },
  { name: '08-focus-plate', query: '?focus=plate' },
  { name: '09-focus-pcb', query: '?focus=pcb' },
  { name: '10-closeup', query: '?e=0&az=-38&el=30&dist=600' },
  { name: '11-focus-case-back', query: '?focus=case&az=160&el=22' },
  { name: '12-focus-case-under', query: '?focus=case&az=-25&el=-28' },
];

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
  `--user-data-dir=${path.join(os.tmpdir(), 'teardown-edge-shots')}`,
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

  for (const s of SHOTS) {
    await send('Page.navigate', { url: BASE + s.query });
    await sleep(3200);
    const diag = await evaluate(`(() => {
      const overlay = [...document.body.children].find(n => n.style && n.style.position === 'fixed');
      return {
        status: (document.getElementById('statusText') || {}).textContent || '',
        overlay: overlay ? overlay.textContent : '',
        perf: window.__perf || null,
        error: window.__lastError || null,
      };
    })()`);
    console.log(s.name, JSON.stringify(diag));
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, `${s.name}.png`), Buffer.from(shot.data, 'base64'));
  }
} catch (e) {
  console.error('FAILED', e);
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  process.exit(0);
}
