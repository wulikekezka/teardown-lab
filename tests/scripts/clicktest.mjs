/* 复现：点击构件后画面卡住。覆盖 3D 点击 / 返回 / 再进 / 列表点击 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9341;
const BASE = 'http://127.0.0.1:8010/solid.html';
const OUT = 'D:/vibecoding/qoder_pro/teardown-handoff/shots';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const getJSON = (url) => new Promise((res, rej) => { http.get(url, (r) => { let d=''; r.on('data', c=>d+=c); r.on('end', ()=>{ try{res(JSON.parse(d));}catch(e){rej(e);} }); }).on('error', rej); });
const proc = spawn(EDGE, ['--headless=new',`--remote-debugging-port=${PORT}`,`--user-data-dir=${path.join(os.tmpdir(),'teardown-edge-clicktest')}`,'--no-first-run','--no-default-browser-check','--disable-extensions','--hide-scrollbars','--window-size=1440,900','--force-device-scale-factor=1','--use-angle=d3d11','--disable-background-timer-throttling','--disable-renderer-backgrounding','about:blank'], { stdio: 'ignore' });
let ws, seq=0; const pending=new Map(); let exceptions=0;
async function connect(){ let ver; for(let i=0;i<60;i++){ try{ ver=await getJSON(`http://127.0.0.1:${PORT}/json/version`); break;}catch{ await sleep(250);} } if(!ver) throw new Error('no cdp'); const list=await getJSON(`http://127.0.0.1:${PORT}/json/list`); const page=list.find(t=>t.type==='page'); ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise((res,rej)=>{ ws.onopen=res; ws.onerror=rej; }); ws.onmessage=(ev)=>{ const m=JSON.parse(ev.data); if(m.method==='Runtime.exceptionThrown'){ exceptions++; console.log('EXCEPTION', JSON.stringify(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text)); } if(m.id&&pending.has(m.id)){ const {res,rej}=pending.get(m.id); pending.delete(m.id); m.error?rej(new Error(JSON.stringify(m.error))):res(m.result);} }; }
function send(method, params={}){ return new Promise((res,rej)=>{ const id=++seq; pending.set(id,{res,rej}); ws.send(JSON.stringify({id,method,params})); }); }
async function evaluate(expr){ const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true}); return r.result?.value; }
async function click(x,y){ await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1}); await sleep(60); await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1}); }
async function move(x,y){ await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y,button:'none'}); }
async function shot(name){ const s=await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(path.join(OUT,name),Buffer.from(s.data,'base64')); }
async function focusName(){ return evaluate(`(document.getElementById('focusname') || {}).textContent || ''`); }
async function state(){ return evaluate('window.__focusState ? window.__focusState() : null'); }

try{
  await connect(); await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Page.navigate',{url:BASE+'?e=0.8'}); await sleep(3500);

  // 1) 直接点击层内构件（不先悬停）
  await evaluate(`document.querySelectorAll('#list .row')[1]?.click()`); await sleep(1000);
  console.log('[1 layer]', await focusName());
  await click(650, 380); await sleep(1500);
  console.log('[2 direct part]', await focusName(), 'exceptions', exceptions);
  await shot('clicktest-1-direct.png');

  // 2) 点击空白退出单件
  await click(300, 700); await sleep(1500);
  console.log('[3 exit by empty]', await focusName(), 'exiting', (await state())?.exiting, 'exceptions', exceptions);
  await shot('clicktest-2-exit.png');

  // 3) 键帽层：悬停后点击
  await evaluate(`document.querySelectorAll('#list .row')[0]?.click()`); await sleep(1000);
  await move(650, 350); await sleep(500);
  console.log('[4 cap hover tip]', await evaluate(`(()=>{const t=document.getElementById('hovertip');return t&&!t.hidden?t.textContent:'';})()`));
  await click(650, 350); await sleep(1500);
  console.log('[5 cap part]', await focusName(), 'exceptions', exceptions);
  await shot('clicktest-3-cappart.png');

  // 4) 返回总览按钮
  await evaluate(`document.getElementById('focusback').click()`); await sleep(1500);
  console.log('[6 after back]', await focusName(), 'exceptions', exceptions);
  await shot('clicktest-4-back.png');

  // 5) PCB 层：列表点击一个元件
  await evaluate(`document.querySelectorAll('#list .row')[3]?.click()`); await sleep(1000);
  await evaluate(`document.querySelectorAll('#partList .pitem')[0]?.click()`); await sleep(1500);
  console.log('[7 pcb part]', await focusName(), 'exceptions', exceptions);
  await shot('clicktest-5-pcbpart.png');

  console.log('TOTAL EXCEPTIONS', exceptions);
}catch(e){ console.error('FAILED', e); }finally{ try{ws?.close();}catch{} proc.kill(); process.exit(0); }
