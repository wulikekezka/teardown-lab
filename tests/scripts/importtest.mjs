import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchTemplateText } from '../../prototype/templates/catalog.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const shotsDir = path.resolve(root, '..', 'shots');
const cases = [
  ['拆开一台87键机械键盘', 'keyboard', 'tkl'],
  ['60% 键盘里面长什么样', 'keyboard', '60'],
  ['对称鼠标', 'mouse', 'sym'],
  ['人体工学鼠标', 'mouse', 'ergo'],
  ['头戴式蓝牙耳机', 'headphone', 'over'],
  ['入耳式耳机', 'headphone', 'in'],
  ['in-ear headphones', 'headphone', 'in'],
  ['keyboard', 'keyboard', 'tkl'],
];
for (const [text, category, variant] of cases) {
  const match = matchTemplateText(text);
  assert.equal(match.category, category, text);
  assert.equal(match.variant, variant, text);
}
assert.equal(matchTemplateText('拆开一台手机').matched, false);
assert.equal(matchTemplateText('').matched, false);

const profile = await fs.mkdtemp(path.join(shotsDir, '.import-test-'));
const proc = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  '--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
  `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--window-size=1440,900', '--force-device-scale-factor=1',
  '--use-angle=d3d11', '--disable-background-timer-throttling', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
let ws, sessionId, seq = 0;
const pending = new Map();
const errors = [];
const exited = new Promise((resolve) => proc.once('exit', resolve));
function send(method, params = {}, browser = false) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 90000);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (err) => { clearTimeout(timer); reject(err); },
    });
    ws.send(JSON.stringify({ id, method, params, ...(!browser && sessionId ? { sessionId } : {}) }));
  });
}
async function evaluate(fn, ...args) {
  const result = await send('Runtime.evaluate', {
    expression: `(${fn.toString()})(${args.map((arg) => JSON.stringify(arg)).join(',')})`,
    returnByValue: true, awaitPromise: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}
async function screenshot(name) {
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  await fs.writeFile(path.join(shotsDir, name), Buffer.from(shot.data, 'base64'));
}

try {
  const endpoint = await new Promise((resolve, reject) => {
    let text = '';
    const timer = setTimeout(() => reject(new Error('Edge startup timeout')), 30000);
    proc.once('error', (err) => { clearTimeout(timer); reject(err); });
    proc.stderr.on('data', (chunk) => {
      text += chunk;
      const match = text.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
  });
  ws = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails);
    if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) errors.push(msg.params.args);
    if (msg.id && pending.has(msg.id)) {
      const task = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? task.reject(new Error(JSON.stringify(msg.error))) : task.resolve(msg.result);
    }
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, true);
  ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }, true));
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    const originalFetch = window.fetch.bind(window);
    window.visionMock = { offline: false, defer: '', pending: [], result: { category: 'mouse', variant: 'ergo', confidence: 0.98, color: '#aabbcc', notes: '测试响应' } };
    window.fetch = async (input, init) => {
      const url = String(input);
      const health = url.endsWith('/api/health') || (url.endsWith('/functions/v1/app') && !init?.method);
      const parseText = url.endsWith('/api/parse-text');
      const recognize = url.endsWith('/api/recognize') || (url.endsWith('/functions/v1/app') && init?.method === 'POST');
      if (health || recognize || parseText) {
        const mock = window.visionMock;
        const result = health
          ? { ok: true, configured: !mock.offline }
          : (parseText ? { category: 'keyboard', variant: 'tkl', confidence: 0.9, notes: '测试语义' } : structuredClone(mock.result));
        if (mock.defer === (health ? 'health' : 'recognize')) await new Promise((resolve) => mock.pending.push(resolve));
        return new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('over-hp.glb') && window.visionMock.defer === 'asset') await new Promise((resolve) => window.visionMock.pending.push(resolve));
      return originalFetch(input, init);
    };
  ` });
  const url = process.env.TEARDOWN_TEST_URL || 'http://127.0.0.1:8010/solid.html?pts=30000';
  await send('Page.navigate', { url });
  await evaluate(async () => {
    const until = async (check) => {
      const deadline = performance.now() + 20000;
      while (!check()) {
        if (performance.now() > deadline) throw new Error('Timed out waiting for UI');
        await new Promise(requestAnimationFrame);
      }
    };
    await until(() => document.querySelector('.tchip.on'));
    const check = (condition, message) => { if (!condition) throw new Error(message); };
    const submit = (text) => { document.getElementById('textPrompt').value = text; document.getElementById('textImport').requestSubmit(); };
    const active = () => document.querySelector('.tchip.on')?.dataset.t;
    const confirm = async (variant) => { document.getElementById('wConfirm').click(); await until(() => active() === variant && document.getElementById('wizardField').hidden); };
    const cv = document.createElement('canvas'); cv.width = 600; cv.height = 300;
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#101418'; ctx.fillRect(0, 0, 600, 300); ctx.fillStyle = '#c8ced8'; ctx.fillRect(100, 80, 400, 140);
    const blob = await new Promise((resolve) => cv.toBlob(resolve, 'image/png'));
    const image = (target = 'file', file = new File([blob], 'fixture.png', { type: 'image/png' })) => {
      const dt = new DataTransfer(); dt.items.add(file);
      const el = document.getElementById(target);
      if (target === 'file') { el.files = dt.files; el.dispatchEvent(new Event('change', { bubbles: true })); }
      else el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    };
    window.testUI = { until, check, submit, active, confirm, image };
    check(document.getElementById('stage').clientWidth > 800, 'Desktop stage must be visible');
  });
  console.log('PASS desktop startup');

  await evaluate(async () => {
    const { submit, until, check, confirm } = testUI;
    visionMock.defer = 'asset';
    submit('头戴耳机'); document.getElementById('wConfirm').click();
    await until(() => visionMock.pending.length === 1);
    check([...document.querySelectorAll('#wizard button')].every((b) => (b.id === 'wCancel' ? !b.disabled : b.disabled)), 'Lock choices during asset loading (cancel remains enabled)');
    submit('60%键盘');
    visionMock.defer = ''; visionMock.pending.shift()();
    await confirm('60');
  });
  console.log('PASS new input supersedes asset loading');

  for (const [text, category, variant] of cases.slice(0, 6)) {
    await evaluate(async (text, category, variant) => {
      const { submit, active, check, confirm } = testUI;
      const before = active(); submit(text);
      const card = document.querySelector('.wconfirm-card');
      check(card?.dataset.cat === category, 'Wrong text category: ' + text);
      check(card?.dataset.var === variant, 'Wrong text variant: ' + text);
      check(active() === before, 'Text must await confirmation');
      await confirm(variant);
    }, text, category, variant);
  }
  console.log('PASS six text templates and confirmation');
  await evaluate(async () => {
    const { submit, until, check, confirm } = testUI;
    submit('拆开一台手机');
    check(document.querySelector('.wconfirm-card')?.dataset.var === 'blueprint', 'Smartphone should match CAD blueprint preset');
    document.getElementById('wManual').click();
    document.querySelector('[data-cat="mouse"]').click(); document.querySelector('[data-var="ergo"]').click();
    await confirm('ergo');
    visionMock.offline = true;
    submit('拆开一台未收录设备xyz');
    await until(() => document.querySelector('.wstatus')?.textContent.includes('未自动匹配到设备'));
    check(document.getElementById('wConfirm').disabled, 'Unknown text offline must require manual selection');
    document.querySelector('[data-cat="keyboard"]').click(); document.querySelector('[data-var="60"]').click();
    check(document.querySelector('.wstatus').textContent.includes('已手动选择'), 'Manual correction status');
    visionMock.offline = false;
  });
  await screenshot('closure-text-confirm.png');
  await evaluate(async () => {
    await testUI.confirm('60');
    const exp = document.getElementById('exp'); exp.value = '80'; exp.dispatchEvent(new Event('input'));
    testUI.check(document.getElementById('expv').textContent === '80%', 'Explode slider');
  });
  await screenshot('closure-text-built.png');
  console.log('PASS unknown text, manual correction, explode');

  for (const [, category, variant] of cases.slice(0, 6)) {
    await evaluate(async (category, variant) => {
      const { image, until, check, active, confirm } = testUI;
      const before = active();
      visionMock.result = { category, variant, confidence: 0.97, color: '#aabbcc', notes: '本地模拟响应' };
      image();
      await until(() => document.querySelector('.wconfirm-conf')?.textContent.includes('97%'));
      const card = document.querySelector('.wconfirm-card');
      check(card?.dataset.cat === category, 'Wrong photo category');
      check(card?.dataset.var === variant, 'Wrong photo variant');
      check(!document.getElementById('analysisThumb').hidden, 'Photo thumbnail');
      check(active() === before, 'Photo must await confirmation');
      await confirm(variant);
    }, category, variant);
  }
  console.log('PASS six simulated photo results and confirmation');
  await evaluate(async () => {
    const { image, until, check } = testUI;
    visionMock.offline = true; image('drop');
    await until(() => document.querySelector('.wstatus')?.textContent.includes('未配置模型 Key'));
    check(document.getElementById('wConfirm').disabled, 'Offline photo must not falsely pre-select old template');
    document.querySelector('[data-cat="mouse"]').click(); document.querySelector('[data-var="ergo"]').click();
    check(!document.getElementById('wConfirm').disabled, 'Offline manual selection enables confirm');
  });
  await screenshot('closure-image-offline.png');
  await evaluate(async () => { await testUI.confirm('ergo'); visionMock.offline = false; });
  console.log('PASS image drop and offline manual fallback');

  await evaluate(async () => {
    const { image, submit, until, check, confirm } = testUI;
    image(); submit('入耳式耳机');
    await confirm('in');
    await until(() => document.getElementById('file').value === '');
    check(document.getElementById('analysis').textContent.includes('输入 入耳式耳机'), 'Old image decode overwrote new text');
    for (const phase of ['health', 'recognize']) {
      visionMock.defer = phase; image();
      await until(() => visionMock.pending.length === 1);
      document.getElementById('wManual').click();
      document.querySelector('[data-cat="mouse"]').click(); document.querySelector('[data-var="sym"]').click();
      await confirm('sym');
      const before = document.getElementById('analysis').textContent;
      visionMock.defer = ''; visionMock.pending.shift()();
      await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
      check(document.getElementById('analysis').textContent === before, 'Late ' + phase + ' overwrote confirmation');
    }
    visionMock.defer = 'recognize'; image();
    await until(() => visionMock.pending.length === 1);
    submit('87键键盘'); visionMock.defer = ''; visionMock.pending.shift()();
    await confirm('tkl');
    check(document.getElementById('analysis').textContent.includes('输入 87键键盘'), 'Late recognition overwrote text');
  });
  console.log('PASS decode, health and recognition races');

  await evaluate(async () => {
    const { image, until, check, submit, confirm } = testUI;
    visionMock.result = { category: 'unknown', variant: 'unknown', confidence: 0, notes: '<img src=x onerror="window.injected=1">' };
    image('stage');
    await until(() => document.querySelector('.wstatus')?.textContent.includes('置信 0%'));
    check(document.getElementById('wConfirm').disabled, 'Unknown photo must not force current template');
    check(!document.querySelector('#wizard img'), 'Vision notes must be escaped');
    submit('<img src=x onerror="window.injected=1">键盘');
    check(!document.querySelector('#analysis img'), 'Text must be escaped before confirmation');
    await until(() => document.getElementById('wConfirm'));
    await confirm('tkl');
    check(!document.querySelector('#analysis img') && !window.injected, 'Text must be escaped after confirmation');
    image('file', new File(['broken'], 'bad.png', { type: 'image/png' }));
    await until(() => document.getElementById('analysis').textContent.includes('读不出来'));
    check(!document.getElementById('wizardField').hidden && document.getElementById('templateField').hidden, 'Broken photo displays error popover');
    image('drop', new File(['plain'], 'test.txt', { type: 'text/plain' }));
    check(document.getElementById('analysis').textContent.includes('请选择图片'), 'Non-image message');
    document.getElementById('wizClose').click();
    document.getElementById('tplToggle').click();
    document.querySelector('.tchip[data-t="ergo"]').click();
    await until(() => testUI.active() === 'ergo');
    document.querySelector('#list .row').click();
    await until(() => !document.getElementById('focusbar').hidden);
    const search = document.getElementById('partSearch'); search.value = '不存在的零件'; search.dispatchEvent(new Event('input'));
    check(document.querySelector('.pempty')?.textContent.includes('没有匹配'), 'Part search empty state');
    search.value = ''; search.dispatchEvent(new Event('input'));
    document.getElementById('focusback').click();
    await until(() => document.getElementById('focusbar').hidden);
  });
  await screenshot('closure-image-built.png');
  console.log('PASS unknown photo, escaped input, invalid files, template chips, focus and part search');
  assert.deepEqual(errors, [], 'Browser runtime errors or warnings');
  console.log('PASS browser console clean');
} catch (err) {
  console.error('FAIL', err);
  process.exitCode = 1;
} finally {
  try {
    if (ws?.readyState === WebSocket.OPEN) await send('Browser.close', {}, true);
    else proc.kill();
  } catch { proc.kill(); }
  await exited;
  ws?.close();
  await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
