/* 拆解台 · 三维曲面点云主入口
 * 模块化拆分后的薄入口：负责初始化交互、驱动主循环与处理 URL 调试参数 */
import { S, view, stage, svg, renderer, scene, camera, DEG, LIM, clamp } from './core/state.js';
import { buildAll } from './core/builder.js';
import { TEMPLATES, templateSpec } from './templates/specs.js';
import { findPresetBlueprint } from './blueprint/presets.js';
import { ensureTemplateReady, hasGlbAsset, forceProcedural } from './core/glb-assets.js';
import { ensureCadKernelReady } from './cad/kernel.js';
import { updateCamera, stepCamTween } from './interaction/camera.js';
import { applyExplode, stepExplode } from './interaction/explode.js';
import { enterFocus, stepHover, stepFocus, stepFocusExit, updateSubMarks, initFocusControls } from './interaction/focus.js';
import { initExplodeSlider, syncExplodeUI } from './interaction/pick.js';
import { buildLabels, updateLabels } from './ui/labels.js';
import { select } from './ui/panels.js';
import { renderTemplateChips } from './ui/import-wizard.js';
import { initExportControls } from './ui/export.js';
import { initOnboarding } from './ui/onboarding.js';

initFocusControls();
initExplodeSlider();
initExportControls();
initOnboarding();

/* ---------------- 12. 性能读数（临时，仅用于点数实测） ---------------- */

const showPerf = new URLSearchParams(location.search).get('perf') === '1';
const perfEl = document.createElement('div');
perfEl.style.cssText = 'position:fixed;left:22px;bottom:22px;z-index:99;font:11px/1.5 ui-monospace,Consolas,monospace;color:#475569;letter-spacing:.3px;opacity:.8;pointer-events:none';
if (showPerf) document.body.appendChild(perfEl);

const perf = { frames: 0, t0: performance.now(), last: performance.now(), fps: 0, p95: 0, dts: [] };
function perfTick(now) {
  const dt = now - perf.last;
  perf.last = now;
  perf.frames++;
  if (dt > 0) {
    perf.dts.push(dt);
    if (perf.dts.length > 240) perf.dts.shift();
  }
  if (now - perf.t0 >= 500) {
    perf.fps = (perf.frames * 1000) / (now - perf.t0);
    perf.frames = 0;
    perf.t0 = now;
    const ds = perf.dts.slice().sort((a, b) => a - b);
    perf.p95 = ds.length ? ds[Math.floor(ds.length * 0.95)] : 0;
    const total = S.groups.reduce((a, g) => a + g.points, 0);
    perfEl.textContent = `${perf.fps.toFixed(0)} fps · ${(total / 1000).toFixed(0)}k pts`;
    window.__perf = {
      fps: +perf.fps.toFixed(1),
      p95ms: +perf.p95.toFixed(2),
      points: total,
      dpr: renderer.getPixelRatio(),
    };
  }
}

/* ---------------- 13. 主循环 ---------------- */

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
}

let t0 = performance.now();

function tick() {
  requestAnimationFrame(tick);
  const now = performance.now();
  const t = (now - t0) / 1000;
  stepExplode(now);
  stepCamTween(now);
  updateCamera();
  S.groups.forEach((G) => {
    G.solid.material.uniforms.uCam.value.copy(camera.position);
    G.core.material.uniforms.uTime.value = t;
    G.halo.material.uniforms.uTime.value = t;
  });
  if (S.partFocus) S.partFocus.mat.uniforms.uCam.value.copy(camera.position);
  if (S.subFocus) {
    const F = S.subFocus;
    F.mat.uniforms.uCam.value.copy(camera.position);
    const st = clamp((now - F.t0) / 220, 0, 1);
    const se = st * st * (3 - 2 * st);
    F.mat.uniforms.uOpacity.value = se;
    F.wMat.opacity = 0.22 * se;
  }
  if (S.focusExitFade && S.focusExitFade.part) {
    S.focusExitFade.part.mat.uniforms.uCam.value.copy(camera.position);
  }
  if (S.hover) S.hover.mat.uniforms.uCam.value.copy(camera.position);
  stepHover(now);
  stepFocus(now);
  stepFocusExit(now);
  updateLabels();
  if (S.partFocus) updateSubMarks();
  renderer.render(scene, camera);
  perfTick(now);
}

resize();
window.addEventListener('resize', resize);
if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);

buildAll('tkl', '#dfe7f2');
buildLabels();
applyExplode();
const bootSpec = templateSpec('tkl');
select(S.groups.find((g) => g.id === bootSpec.defaultGroup) || S.groups[S.groups.length - 1]);

const q = new URLSearchParams(location.search);
(async () => {
  // 调试用：?template=... 直接载入精模或科普蓝图
  if (q.has('template')) {
    const t = q.get('template');
    const preset = findPresetBlueprint(t);
    if (preset) {
      if (!forceProcedural() && hasGlbAsset(preset.id)) {
        await ensureTemplateReady(preset.id);
      } else {
        await ensureCadKernelReady();
      }
      const defaultAccent = (!forceProcedural() && hasGlbAsset(preset.id)) ? '#dfe7f2' : (preset.accent || '#dfe7f2');
      buildAll(`bp:${preset.id}`, q.get('accent') || defaultAccent, preset);
      buildLabels();
      applyExplode();
      const sp = S.spec;
      select(S.groups.find((g) => g.id === sp.defaultGroup) || S.groups[S.groups.length - 1]);
      renderTemplateChips();
    } else if (TEMPLATES[t]) {
      await ensureTemplateReady(t);
      if (TEMPLATES[t]) {
        buildAll(t, q.get('accent') || '#dfe7f2');
        buildLabels();
        applyExplode();
        const sp = templateSpec(t);
        select(S.groups.find((g) => g.id === sp.defaultGroup) || S.groups[S.groups.length - 1]);
        renderTemplateChips();
      }
    }
  }
  if (q.has('e')) {
    const ev = Number(q.get('e'));
    if (Number.isFinite(ev)) {
      S.e = clamp(ev, 0, 1);
      S.eCur = S.e;
      S.layerE = S.groups.map(() => S.e);
      S.layerV = S.groups.map(() => 0);
      syncExplodeUI(S.e);
      applyExplode();
    }
  }
  // 调试用：?az=-90&el=10 直接指定机位
  if (q.has('az') && Number.isFinite(Number(q.get('az')))) view.az = Number(q.get('az')) * DEG;
  if (q.has('el') && Number.isFinite(Number(q.get('el')))) view.el = clamp(Number(q.get('el')) * DEG, LIM.elMin, LIM.elMax);
  if (q.has('dist') && Number.isFinite(Number(q.get('dist')))) view.dist = Number(q.get('dist'));
  // 调试用：?solo=case 只看某一层
  if (q.has('solo')) {
    const id = q.get('solo');
    S.groups.forEach((G) => { if (G.id !== id) G.wrap.visible = false; });
  }
  // 调试用：?focus=sw 直接进入某层聚焦
  if (q.has('focus')) {
    const G = S.groups.find((g) => g.id === q.get('focus'));
    if (G) enterFocus(G);
  }
})();

requestAnimationFrame(tick);
