import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9346;
const BASE = 'http://127.0.0.1:8010/solid.html';
const OUT = 'D:/vibecoding/qoder_pro/teardown-handoff/shots';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const getJSON = (url) => new Promise((res, rej) => { http.get(url, (r) => { let d=''; r.on('data', c=>d+=c); r.on('end', ()=>{ try{res(JSON.parse(d));}catch(e){rej(e);} }); }).on('error', rej); });
const proc = spawn(EDGE, ['--headless=new',`--remote-debugging-port=${PORT}`,`--user-data-dir=${path.join(os.tmpdir(),'teardown-edge-chip')}`,'--no-first-run','--no-default-browser-check','--disable-extensions','--hide-scrollbars','--window-size=1440,900','--force-device-scale-factor=1','--use-angle=d3d11','--disable-background-timer-throttling','--disable-renderer-backgrounding','about:blank'], { stdio: 'ignore' });
let ws, seq=0; const pending=new Map();
async function connect(){ let ver; for(let i=0;i<60;i++){ try{ ver=await getJSON(`http://127.0.0.1:${PORT}/json/version`); break;}catch{ await sleep(250);} } if(!ver) throw new Error('no cdp'); const list=await getJSON(`http://127.0.0.1:${PORT}/json/list`); const page=list.find(t=>t.type==='page'); ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise((res,rej)=>{ ws.onopen=res; ws.onerror=rej; }); ws.onmessage=(ev)=>{ const m=JSON.parse(ev.data); if(m.method==='Runtime.exceptionThrown'){ console.log('EXCEPTION', JSON.stringify(m.params.exceptionDetails?.exception?.description||m.params.exceptionDetails?.text)); } if(m.id&&pending.has(m.id)){ const {res,rej}=pending.get(m.id); pending.delete(m.id); m.error?rej(new Error(JSON.stringify(m.error))):res(m.result);} }; }
function send(method, params={}){ return new Promise((res,rej)=>{ const id=++seq; pending.set(id,{res,rej}); ws.send(JSON.stringify({id,method,params})); }); }
async function evaluate(expr){ const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true}); return r.result?.value; }
async function shot(name){ const s=await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(path.join(OUT,name),Buffer.from(s.data,'base64')); }
async function status(){ return evaluate(`document.getElementById('statusText').textContent`); }
try{
  await connect(); await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.navigate', { url: BASE }); await sleep(3400);
  console.log('chips:', await evaluate(`[...document.querySelectorAll('.tchip')].map(b=>b.textContent+(b.disabled?'(禁用)':'')).join(' | ')`));
  console.log('initial:', await status());
  await shot('templates-panel.png');
  await evaluate(`[...document.querySelectorAll('.tchip')].find(b=>b.dataset.t==='sym')?.click()`);
  await sleep(1600);
  console.log('sym:', await status(), 'analysis:', (await evaluate(`document.getElementById('analysis').textContent`)).replace(/\n/g,' / '));
  await shot('template-sym.png');
  await evaluate(`[...document.querySelectorAll('.tchip')].find(b=>b.dataset.t==='ergo')?.click()`);
  await sleep(1600);
  console.log('ergo:', await status());
  await shot('template-ergo.png');
  await evaluate(`[...document.querySelectorAll('.tchip')].find(b=>b.dataset.t==='tkl')?.click()`);
  await sleep(1600);
  console.log('back tkl:', await status());
}catch(e){ console.error('FAILED', e); }finally{ try{ws?.close();}catch{} proc.kill(); process.exit(0); }
