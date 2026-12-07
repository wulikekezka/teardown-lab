/* 工程导出模块：透明底高清 PNG 截图导出 + 结构化拆解清单 JSON 导出 */
import { S, PARTS, view, renderer, scene, camera, canvas, DEG } from '../core/state.js';
import { hasGlbAsset } from '../core/glb-assets.js';
import { templateSpec } from '../templates/specs.js';

function triggerDownload(url, filename, revoke = false) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (revoke) setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function showToast(msg) {
  const el = document.getElementById('exportHint');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => { el.classList.remove('show'); }, 2600);
}
const showExportToast = showToast;

function safeFileSlug(raw) {
  return String(raw || 'device').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'device';
}

/* 导出透明底高清 PNG（同步重绘当前帧以确保 WebGL 缓冲最新且保留 Alpha 透明背景） */
export function exportPNG() {
  if (!renderer || !canvas) return;
  renderer.render(scene, camera);
  const dataUrl = canvas.toDataURL('image/png');
  const expPct = Math.round((S.eCur || 0) * 100);
  const filename = `teardown-lab-${safeFileSlug(S.template)}-e${expPct}.png`;
  triggerDownload(dataUrl, filename, false);
  showExportToast(`已导出 ${filename}（${canvas.width}×${canvas.height} 透明底）`);
}

/* 构建带溯源、可信度标记与人工确认状态的结构化拆解 JSON */
export function buildExportData() {
  const spec = S.spec || templateSpec(S.template);
  const prov = S.provenance || { source: 'default', input: '', model: '', colorObserved: false };
  const partsByGroup = new Map();
  for (const P of PARTS) {
    if (!partsByGroup.has(P.groupId)) partsByGroup.set(P.groupId, []);
    partsByGroup.get(P.groupId).push(P);
  }

  let observedCount = 0;
  let inferredCount = 0;
  let confirmedCount = 0;

  const layers = S.groups.map((G) => {
    const isObserved = !!(G.outer && prov.source === 'image');
    const credibility = isObserved ? 'observed' : 'inferred';
    const layerConfirmed = S.confirmed.has(`layer:${G.id}`);
    if (isObserved) observedCount++;
    else inferredCount++;
    if (layerConfirmed) confirmedCount++;

    const gParts = (partsByGroup.get(G.id) || []).map((P) => ({
      id: P.id,
      name: P.name,
      tris: P.tris.length,
      edu: P.edu || null,
      credibility,
      confirmed: layerConfirmed || S.confirmed.has(`part:${P.id}`),
      bbox: P.bbox ? {
        cx: +P.bbox.cx.toFixed(2), cy: +P.bbox.cy.toFixed(2), cz: +P.bbox.cz.toFixed(2),
        sx: +P.bbox.sx.toFixed(2), sy: +P.bbox.sy.toFixed(2), sz: +P.bbox.sz.toFixed(2),
      } : null,
      subs: (P.subs || []).map((s) => ({
        name: s.name,
        tris: s.tris.length,
        anchor: [+(s.x || 0).toFixed(2), +(s.y || 0).toFixed(2), +(s.z || 0).toFixed(2)],
      })),
    }));

    return {
      id: G.id,
      name: G.name,
      summary: G.parts || '',
      outer: !!G.outer,
      credibility,
      confirmed: layerConfirmed,
      points: G.points,
      explodeDir: G.explodeDir || [0, 1, 0],
      explodeTravel: +(G.explodeTravel || 0).toFixed(2),
      bbox: G.bbox ? {
        cx: +G.bbox.cx.toFixed(2), cy: +G.bbox.cy.toFixed(2), cz: +G.bbox.cz.toFixed(2),
        sx: +G.bbox.sx.toFixed(2), sy: +G.bbox.sy.toFixed(2), sz: +G.bbox.sz.toFixed(2),
      } : null,
      parts: gParts,
    };
  });

  return {
    schema: 'teardown.structure/v1',
    exportedAt: new Date().toISOString(),
    device: {
      category: spec.category,
      categoryName: spec.categoryName,
      variant: S.template,
      variantName: spec.variantName,
      sizeLabel: spec.statusSize,
      accentColor: S.accent,
      assetMode: S.blueprint
        ? (S.blueprint._cadKernel === 'opencascade-glb'
          ? 'glb+manifest'
          : ((S.blueprint._cadKernel === 'manifold' || S.blueprint._cadKernel === 'opencascade')
            ? `realtime-cad:${S.blueprint._cadKernel}`
            : 'ai-blueprint'))
        : (hasGlbAsset(S.template) ? 'glb+manifest' : 'parametric'),
      cadKernel: S.blueprint?._cadKernel || (hasGlbAsset(S.template) ? 'opencascade-glb' : 'parametric'),
      qaReport: S.blueprint?._qaReport || null,
      overview: spec.overview || null,
    },
    provenance: {
      source: prov.source,
      input: prov.input,
      model: prov.model || null,
      colorObserved: !!prov.colorObserved,
      note: '内部结构由品类参数化模板或资产清单推断生成，非实机拆解扫描测量结果。',
    },
    credibilitySummary: {
      observedLayers: observedCount,
      inferredLayers: inferredCount,
      confirmedLayers: confirmedCount,
      totalLayers: layers.length,
      totalParts: PARTS.length,
    },
    viewState: {
      explode: +S.eCur.toFixed(3),
      camera: {
        azDeg: +(view.az / DEG).toFixed(1),
        elDeg: +(view.el / DEG).toFixed(1),
        dist: +view.dist.toFixed(1),
        target: [+view.target.x.toFixed(1), +view.target.y.toFixed(1), +view.target.z.toFixed(1)],
      },
    },
    layers,
  };
}

export function exportJSON() {
  const payload = buildExportData();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const filename = `teardown-lab-${safeFileSlug(S.template)}.json`;
  triggerDownload(url, filename, true);
  showExportToast(`已导出 ${filename}（${payload.layers.length} 层 · ${payload.credibilitySummary.totalParts} 零件）`);
}

/* 构建标准二进制 STL（80 字节头 + 4 字节面数 + 每三角面 50 字节），支持整机当前爆炸态 / 聚焦层 / 单零件 / 子零件导出 */
export function buildBinarySTL() {
  const sources = [];
  if (S.subFocus && S.subFocus.mesh && S.subFocus.mesh.geometry) {
    sources.push({ geo: S.subFocus.mesh.geometry, off: [0, 0, 0] });
  } else if (S.partFocus && S.partFocus.mesh && S.partFocus.mesh.geometry) {
    sources.push({ geo: S.partFocus.mesh.geometry, off: [0, 0, 0] });
  } else {
    const targetGroups = S.focus ? [S.focus] : S.groups;
    for (const G of targetGroups) {
      if (!G.solid || !G.solid.geometry) continue;
      if (!S.focus && G.wrap && !G.wrap.visible) continue;
      const p = G.wrap ? G.wrap.position : { x: 0, y: 0, z: 0 };
      sources.push({ geo: G.solid.geometry, off: [p.x || 0, p.y || 0, p.z || 0] });
    }
  }

  let totalTris = 0;
  for (const s of sources) {
    const pos = s.geo.getAttribute('position');
    const idx = s.geo.getIndex();
    if (pos) totalTris += Math.floor((idx ? idx.count : pos.count) / 3);
  }
  const buf = new ArrayBuffer(84 + totalTris * 50);
  const dv = new DataView(buf);
  const header = 'Teardown Lab Binary STL (units: mm)';
  for (let i = 0; i < header.length && i < 80; i++) dv.setUint8(i, header.charCodeAt(i));
  dv.setUint32(80, totalTris, true);

  let off = 84;
  for (const s of sources) {
    const pos = s.geo.getAttribute('position');
    if (!pos) continue;
    const arr = pos.array;
    const idx = s.geo.getIndex();
    const idxArr = idx ? idx.array : null;
    const [ox, oy, oz] = s.off;
    const nTris = Math.floor((idx ? idx.count : pos.count) / 3);
    for (let ti = 0; ti < nTris; ti++) {
      const i0 = idxArr ? idxArr[ti * 3] * 3 : ti * 9;
      const i1 = idxArr ? idxArr[ti * 3 + 1] * 3 : ti * 9 + 3;
      const i2 = idxArr ? idxArr[ti * 3 + 2] * 3 : ti * 9 + 6;
      const ax = arr[i0] + ox, ay = arr[i0 + 1] + oy, az = arr[i0 + 2] + oz;
      const bx = arr[i1] + ox, by = arr[i1 + 1] + oy, bz = arr[i1 + 2] + oz;
      const cx = arr[i2] + ox, cy = arr[i2 + 1] + oy, cz = arr[i2 + 2] + oz;
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;

      dv.setFloat32(off, nx, true); dv.setFloat32(off + 4, ny, true); dv.setFloat32(off + 8, nz, true);
      dv.setFloat32(off + 12, ax, true); dv.setFloat32(off + 16, ay, true); dv.setFloat32(off + 20, az, true);
      dv.setFloat32(off + 24, bx, true); dv.setFloat32(off + 28, by, true); dv.setFloat32(off + 32, bz, true);
      dv.setFloat32(off + 36, cx, true); dv.setFloat32(off + 40, cy, true); dv.setFloat32(off + 44, cz, true);
      dv.setUint16(off + 48, 0, true);
      off += 50;
    }
  }
  return { buffer: buf, tris: totalTris };
}

export function exportSTL() {
  const { buffer, tris } = buildBinarySTL();
  if (!tris) {
    showExportToast('当前无可导出的 3D 网格');
    return;
  }
  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const expPct = Math.round((S.eCur || 0) * 100);
  const suffix = S.subFocus ? 'sub' : (S.partFocus ? 'part' : (S.focus ? safeFileSlug(S.focus.id) : `e${expPct}`));
  const filename = `teardown-lab-${safeFileSlug(S.template)}-${suffix}.stl`;
  triggerDownload(url, filename, true);
  const triLabel = tris >= 1000 ? `${(tris / 1000).toFixed(1)}k` : `${tris}`;
  showExportToast(`已导出 ${filename}（${triLabel} 三角面）`);
}

export function initExportControls() {
  const btnPng = document.getElementById('exportPng');
  const btnJson = document.getElementById('exportJson');
  const btnStl = document.getElementById('exportStl');
  if (btnPng) btnPng.onclick = exportPNG;
  if (btnJson) btnJson.onclick = exportJSON;
  if (btnStl) btnStl.onclick = exportSTL;
}
