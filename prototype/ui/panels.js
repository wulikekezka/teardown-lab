/* 左侧层列表、右侧硬件科普卡、零件搜索与分组树、状态栏 */
import { S, PARTS } from '../core/state.js';
import { templateSpec } from '../templates/specs.js';
import { resolvePartEdu, resolveDeviceOverview } from '../data/edu-library.js';
import { updateLabels } from './labels.js';
import { toggleFocus, enterPartFocus, enterFocus } from '../interaction/focus.js';

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
}

/* ---------------- 10. 面板 ---------------- */

const listEl = document.getElementById('list');
const statusText = document.getElementById('statusText');
const analysisEl = document.getElementById('analysis');
const analysisThumb = document.getElementById('analysisThumb');
const layerInfo = document.getElementById('layerInfo');
const selHint = document.getElementById('selHint');
const subtitle = document.getElementById('subtitle');
const partListEl = document.getElementById('partList');
const partSearchEl = document.getElementById('partSearch');

export function partGroupOf(P, G) {
  const cut = P.name.indexOf(' · ');
  const prefix = cut > 0 ? P.name.slice(0, cut) : '';
  if (G.id === 'cap' && P.key) return { key: `row-${P.key.y}`, label: `第 ${P.key.y + 1} 排键帽` };
  if (G.id === 'sw' && P.key) {
    if (prefix === '卫星轴') return { key: 'stab', label: '卫星轴' };
    return { key: `row-${P.key.y}`, label: `第 ${P.key.y + 1} 排轴体` };
  }
  if (G.id === 'pcb' && prefix === '轴座') return { key: 'pcb-socket', label: '轴座' };
  if (G.id === 'pcb' && prefix === '二极管') return { key: 'pcb-diode', label: '二极管' };
  if (G.id === 'pcb' && prefix === '陶瓷电容') return { key: 'pcb-cap', label: '陶瓷电容' };
  if (G.id === 'pcb') return { key: 'pcb-body', label: '板体与芯片' };
  if (G.id === 'case' && prefix) return { key: `case-${prefix}`, label: prefix };
  if (G.id === 'case') return { key: 'case-body', label: '主体' };
  if (prefix) return { key: `g-${prefix}`, label: prefix };
  return { key: 'misc', label: G.name };
}

export function renderPartEdu(G) {
  const host = document.getElementById('partEdu');
  const hint = document.getElementById('eduHint');
  if (!host) return;
  const focused = S.partFocus && S.partFocus.P;
  if (!focused) {
    host.hidden = true;
    host.innerHTML = '';
    if (hint) hint.hidden = !G;
    return;
  }
  if (hint) hint.hidden = true;
  const edu = resolvePartEdu(focused, G || S.selected);
  host.hidden = false;
  host.innerHTML = `
    <div class="edu-head">
      <b>${esc(focused.name)}</b>
      <span class="edu-tag">${esc(edu.tag)}</span>
    </div>
    <div class="edu-row"><span class="edu-k">作用</span><span class="edu-v">${esc(edu.role)}</span></div>
    ${edu.principle ? `<div class="edu-row"><span class="edu-k">原理</span><span class="edu-v">${esc(edu.principle)}</span></div>` : ''}
    ${edu.material ? `<div class="edu-row"><span class="edu-k">材质</span><span class="edu-v">${esc(edu.material)}</span></div>` : ''}
    ${edu.tip ? `<div class="edu-tip">💡 ${esc(edu.tip)}</div>` : ''}
  `;
}

export function renderParts(G) {
  if (!partListEl) return;
  renderPartEdu(G);
  partListEl.innerHTML = '';
  if (!G) return;
  const q = (S.partQuery || '').trim().toLowerCase();
  const items = PARTS.filter((P) => P.groupId === G.id && (!q || P.name.toLowerCase().includes(q)));
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'pempty';
    empty.textContent = q ? '没有匹配的零件' : '该层没有零件';
    partListEl.appendChild(empty);
    return;
  }
  const groups = new Map();
  for (const P of items) {
    const info = partGroupOf(P, G);
    if (!groups.has(info.key)) groups.set(info.key, { ...info, items: [] });
    groups.get(info.key).items.push(P);
  }
  const autoOpen = !!q || items.length <= 12;
  const makeItem = (P) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pitem' + (S.partFocus && S.partFocus.P === P ? ' on' : '');
    const edu = resolvePartEdu(P, G);
    b.innerHTML = `<span>${esc(P.name)}</span><span class="ptag">${esc(edu.tag)}</span>`;
    b.onclick = () => enterPartFocus(P, G);
    partListEl.appendChild(b);
  };
  if (groups.size === 1 && !q) {
    for (const grp of groups.values()) for (const P of grp.items) makeItem(P);
  } else {
    for (const grp of groups.values()) {
      const focusedHere = S.partFocus && grp.items.includes(S.partFocus.P);
      const open = !!q || focusedHere ||
        (S.closedGroups.has(grp.key) ? false : (S.openGroups.has(grp.key) || autoOpen));
      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'pgroup';
      head.innerHTML = `<i>${open ? '▾' : '▸'}</i><span>${esc(grp.label)}</span><em>${grp.items.length}</em>`;
      head.onclick = () => {
        if (q) return;
        if (open) {
          S.closedGroups.add(grp.key);
          S.openGroups.delete(grp.key);
        } else {
          S.openGroups.add(grp.key);
          S.closedGroups.delete(grp.key);
        }
        renderParts(G);
      };
      partListEl.appendChild(head);
      if (!open) continue;
      for (const P of grp.items) makeItem(P);
    }
  }
  if (S.partFocus && S.selected === G) {
    const on = partListEl.querySelector('.pitem.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
  }
}

if (partSearchEl) {
  partSearchEl.addEventListener('input', () => {
    S.partQuery = partSearchEl.value;
    renderParts(S.selected);
  });
}

export function renderList() {
  listEl.innerHTML = '';
  S.groups.slice().reverse().forEach((G) => {
    const partCount = PARTS.filter((P) => P.groupId === G.id).length;
    const b = document.createElement('button');
    b.className = 'row' + (G === S.selected ? ' on' : '');
    b.innerHTML = `<span class="dot" style="background:${G.color}"></span>
      <span class="nm">${esc(G.name)}</span>
      <span class="cnt">${partCount} 件</span>`;
    b.onclick = () => toggleFocus(G);
    listEl.appendChild(b);
  });
}

export function select(G) {
  if (S.selected !== G) {
    S.partQuery = '';
    S.openGroups.clear();
    S.closedGroups.clear();
    if (partSearchEl) partSearchEl.value = '';
  }
  S.selected = G;
  S.groups.forEach((q) => q.label && q.label.classList.toggle('on', q === G));
  renderList();
  if (!G) {
    selHint.textContent = '未选中层';
    layerInfo.textContent = '—';
    renderParts(null);
    return;
  }
  const layerParts = PARTS.filter((P) => P.groupId === G.id);
  selHint.textContent = `${G.name} · 共 ${layerParts.length} 个主要零件`;
  const isObserved = !!(G.outer && S.provenance && S.provenance.source === 'image');
  const isCadGlb = !!(S.blueprint && S.blueprint._cadKernel === 'opencascade-glb');
  const isRealtimeCad = !!(S.blueprint && (S.blueprint._cadKernel === 'manifold' || S.blueprint._cadKernel === 'opencascade'));
  const isAIBlueprint = S.category === 'blueprint' && !isCadGlb && !isRealtimeCad;
  const key = `layer:${G.id}`;
  const isConfirmed = S.confirmed.has(key);
  const rtLabel = S.blueprint?._cadKernel === 'opencascade' ? '实时 OCCT' : '实时 CAD';
  const rtTitle = S.blueprint?._cadKernel === 'opencascade'
    ? '浏览器 OpenCASCADE.js WASM 原生 B-Rep NURBS 实时建模'
    : '浏览器 Manifold-3D WASM 实时布尔 CAD 建模';
  const badgeHtml = isConfirmed
    ? '<span class="badge ok">已人工确认</span>'
    : (isObserved
      ? '<span class="badge obs">外观观测</span>'
      : (isCadGlb
        ? '<span class="badge ok" title="OpenCASCADE 参数化 CAD 预制精模">CAD 精模</span>'
        : (isRealtimeCad
          ? `<span class="badge cad" title="${rtTitle}">${rtLabel}</span>`
          : (isAIBlueprint ? '<span class="badge ai">AI 结构推断</span>' : '<span class="badge infer">模板推断</span>'))));
  const overview = resolveDeviceOverview(S.spec);
  const overviewHtml = overview ? `<div class="edu-overview">${esc(overview)}</div>` : '';
  const canUpgradeOcct = !!(S.blueprint && S.blueprint._cadKernel === 'manifold');
  const upgradeHtml = canUpgradeOcct
    ? '<button type="button" class="cad-upgrade-btn" id="upgradeOcct" title="下载并切换至 OpenCASCADE B-Rep 高精度实时建模">切换至 OpenCASCADE 高精度</button>'
    : '';
  layerInfo.innerHTML = `${overviewHtml}<div class="layer-desc">${esc(G.parts)}</div><div class="cred-row">${badgeHtml}<button type="button" class="cred-btn" id="toggleConfirm">${isConfirmed ? '取消确认' : '标记已确认'}</button></div>${upgradeHtml}`;
  const refineBox = document.getElementById('refineBox');
  if (refineBox) refineBox.hidden = !S.blueprint;
  const btn = document.getElementById('toggleConfirm');
  if (btn) {
    btn.onclick = () => {
      if (S.confirmed.has(key)) S.confirmed.delete(key);
      else S.confirmed.add(key);
      select(G);
    };
  }
  const upgBtn = document.getElementById('upgradeOcct');
  if (upgBtn) {
    upgBtn.onclick = () => {
      upgBtn.disabled = true;
      window.dispatchEvent(new CustomEvent('teardown:upgrade-cad'));
    };
  }
  renderParts(G);
}

export function updateStatus() {
  const spec = S.spec || templateSpec(S.template);
  const total = S.groups.reduce((a, g) => a + g.points, 0);
  statusText.innerHTML = `<b>${esc(spec.statusLabel)}</b> · ${esc(spec.statusSize)} · ${(total / 1000).toFixed(0)}k 曲面点`;
  subtitle.textContent = `${spec.categoryName} · ${spec.variantName}`;
}

export function setAnalysisThumb(src) {
  if (!analysisThumb) return;
  if (src) {
    analysisThumb.src = src;
    analysisThumb.hidden = false;
  } else {
    analysisThumb.hidden = true;
    analysisThumb.removeAttribute('src');
  }
}
