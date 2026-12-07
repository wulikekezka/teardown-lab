/* 首次访问新手引导：常驻一键示例胶囊 + 四步非阻塞气泡引导（含拍照按钮专属引导） + 手势微提示 */
import { canvas } from '../core/state.js';
import { startTextImport } from './import-wizard.js';

const STORAGE_KEY = 'teardown.onboarded.v2';

const STEPS = [
  {
    id: 'explode',
    pos: 'bottom',
    title: '① 一键炸开内部结构',
    desc: '拖动底部「拆解」滑块，或点左侧 ▶ 按钮一键展开内部结构。',
  },
  {
    id: 'explore',
    pos: 'left',
    title: '② 360° 旋转与逐层聚焦',
    desc: '拖动空白旋转视角，点击左侧层级或 3D 零件可放大细看内部。',
  },
  {
    id: 'input',
    pos: 'top',
    title: '③ 文字或模板切换设备',
    desc: '输入产品名（如“白色鼠标”）、点下方常驻示例或「模板 ▾」切换设备。',
  },
  {
    id: 'camera',
    pos: 'camera',
    title: '④ 拍照 / 传图自动识别拆解',
    desc: '点击高亮的相机按钮上传产品照片，或直接把图片拖进画面，自动匹配模板与配色。',
  },
];

let stepIdx = -1;

function isDone() {
  try { return localStorage.getItem(STORAGE_KEY) === '1'; } catch { return false; }
}

function markDone() {
  try { localStorage.setItem(STORAGE_KEY, '1'); } catch {}
}

function hideGestureHint() {
  const el = document.getElementById('gestureHint');
  if (el) el.classList.add('gone');
}

function clearTplDot() {
  const btn = document.getElementById('tplToggle');
  if (btn) btn.classList.remove('has-dot');
}

function clearCoachTarget() {
  const drop = document.getElementById('drop');
  if (drop) drop.classList.remove('coach-target');
}

function renderCoach() {
  const box = document.getElementById('coach');
  if (!box) return;
  clearCoachTarget();
  if (stepIdx < 0 || stepIdx >= STEPS.length) {
    box.hidden = true;
    box.style.top = '';
    box.style.left = '';
    document.body.classList.remove('coach-open');
    return;
  }
  const st = STEPS[stepIdx];
  box.dataset.pos = st.pos;
  box.hidden = false;
  document.body.classList.add('coach-open');

  if (st.pos === 'top' || st.pos === 'camera') {
    const tf = document.getElementById('templateField');
    const wf = document.getElementById('wizardField');
    if (tf) tf.hidden = true;
    if (wf) wf.hidden = true;
  }

  if (st.pos === 'top') {
    const qt = document.getElementById('quickTry');
    box.style.left = '';
    box.style.top = (qt && !qt.hidden) ? '108px' : '74px';
  } else if (st.pos === 'camera') {
    const drop = document.getElementById('drop');
    if (drop) {
      drop.classList.add('coach-target');
      const r = drop.getBoundingClientRect();
      const cx = Math.min(window.innerWidth - 150, Math.max(150, r.left + r.width / 2));
      box.style.left = `${Math.round(cx)}px`;
      box.style.top = `${Math.round(r.bottom + 14)}px`;
    } else {
      box.style.left = '50%';
      box.style.top = '74px';
    }
  } else {
    box.style.top = '';
    box.style.left = '';
  }

  const isLast = stepIdx === STEPS.length - 1;
  box.innerHTML = `
    <div class="coach-top">
      <b>${st.title}</b>
      <span class="coach-idx">${stepIdx + 1} / ${STEPS.length}</span>
    </div>
    <p>${st.desc}</p>
    <div class="coach-act">
      <button type="button" class="coach-skip" id="coachSkip">跳过</button>
      <button type="button" class="coach-next" id="coachNext">${isLast ? '开始探索' : '下一步'}</button>
    </div>
  `;
  const skipBtn = document.getElementById('coachSkip');
  const nextBtn = document.getElementById('coachNext');
  if (skipBtn) skipBtn.onclick = finishCoach;
  if (nextBtn) {
    nextBtn.onclick = () => {
      if (isLast) finishCoach();
      else { stepIdx++; renderCoach(); }
    };
  }
}

function finishCoach() {
  stepIdx = -1;
  markDone();
  renderCoach();
}

function advanceIf(expectedIdx) {
  if (stepIdx !== expectedIdx) return;
  if (stepIdx >= STEPS.length - 1) finishCoach();
  else {
    stepIdx++;
    renderCoach();
  }
}

export function replayOnboarding() {
  const qt = document.getElementById('quickTry');
  if (qt) qt.hidden = false;
  const gh = document.getElementById('gestureHint');
  if (gh) gh.classList.remove('gone');
  const tpl = document.getElementById('tplToggle');
  if (tpl) tpl.classList.add('has-dot');
  stepIdx = 0;
  renderCoach();
}

export function initOnboarding() {
  const q = new URLSearchParams(location.search);
  const hasDebugParam = q.has('e') || q.has('focus') || q.has('solo') || q.has('template');
  const firstVisit = !isDone();

  /* 1. 顶部“试试看”示例胶囊（常驻显示，不随点击隐藏） */
  const quickTry = document.getElementById('quickTry');
  if (quickTry) {
    quickTry.hidden = hasDebugParam;
    quickTry.querySelectorAll('[data-sample]').forEach((btn) => {
      btn.onclick = () => {
        advanceIf(2);
        const text = btn.dataset.sample;
        const input = document.getElementById('textPrompt');
        if (input) input.value = text;
        startTextImport(text);
      };
    });
  }

  /* 2. 监听真实操作：自动消隐手势提示 & 自动推进四步气泡 */
  const exp = document.getElementById('exp');
  const playBtn = document.getElementById('expPlay');
  const onExplodeAct = () => { advanceIf(0); };
  if (exp) exp.addEventListener('input', onExplodeAct);
  if (playBtn) playBtn.addEventListener('click', onExplodeAct);

  if (canvas) {
    canvas.addEventListener('pointerdown', () => {
      hideGestureHint();
      advanceIf(1);
    });
  }

  const listEl = document.getElementById('list');
  if (listEl) {
    listEl.addEventListener('click', () => {
      hideGestureHint();
      advanceIf(1);
    });
  }

  const textForm = document.getElementById('textImport');
  if (textForm) {
    textForm.addEventListener('submit', () => {
      advanceIf(2);
    });
  }

  const tplToggle = document.getElementById('tplToggle');
  if (tplToggle) {
    if (firstVisit && !hasDebugParam) tplToggle.classList.add('has-dot');
    tplToggle.addEventListener('click', () => {
      clearTplDot();
      advanceIf(2);
    });
  }

  const drop = document.getElementById('drop');
  if (drop) {
    drop.addEventListener('click', () => {
      advanceIf(3);
    });
  }

  window.addEventListener('resize', () => {
    if (stepIdx >= 0 && STEPS[stepIdx] && STEPS[stepIdx].pos === 'camera') renderCoach();
  });

  /* 3. 右上角「?」内增加“重新查看引导”入口 */
  const replayBtn = document.getElementById('replayGuide');
  if (replayBtn) {
    replayBtn.onclick = () => {
      replayBtn.blur();
      replayOnboarding();
    };
  }

  /* 4. 默认保持未拆解整机状态（0%），仅调试参数模式隐藏手势提示 */
  if (hasDebugParam) {
    hideGestureHint();
  }

  /* 5. 首次访问启动四步轻量非阻塞引导 */
  if (firstVisit && !hasDebugParam) {
    setTimeout(() => {
      if (stepIdx < 0 && !isDone()) {
        stepIdx = 0;
        renderCoach();
      }
    }, 900);
  }
}
