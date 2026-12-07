/* 场景装配与销毁：串联模板几何、采样、材质、线框与爆炸规划 */
import * as THREE from '../vendor/three.module.js';
import { S, root, view, PARTS, PART_BY_ID, partState, legendState, GLOW_BOOST, WIRE_OPACITY } from './state.js';
import { templateSpec, templatePoints, scaledCounts } from '../templates/specs.js';
import { buildKeyboardParts, buildLegends } from '../templates/keyboard.js';
import { buildMouseParts } from '../templates/mouse.js';
import { buildHeadphoneParts } from '../templates/headphone.js';
import { buildFromGLB, getGlbAsset, forceProcedural } from './glb-assets.js';
import { blueprintToSpec, validateAndNormalizeBlueprint } from '../blueprint/schema.js';
import { buildBlueprintParts } from '../blueprint/builder.js';
import { makeGlow } from '../render/glow.js';
import { buildFeatureEdgeData, buildWirePositions, buildSolidGeometry, makeWireMat, solidMat } from '../render/solid-mat.js';
import { sampleTris } from '../render/sampler.js';
import { planExplode } from '../interaction/explode.js';
import { resetFocusState } from '../interaction/focus.js';
import { renderList, updateStatus } from '../ui/panels.js';
import { renderTemplateChips } from '../ui/import-wizard.js';

export function disposeAll() {
  resetFocusState();
  if (legendState.mesh) {
    legendState.mesh.geometry.dispose();
    legendState.mat.map.dispose();
    legendState.mat.dispose();
    legendState.mesh = null;
    legendState.mat = null;
    legendState.shader = null;
  }
  S.groups.forEach((G) => {
    root.remove(G.wrap);
    G.core.geometry.dispose();
    G.core.material.dispose();
    G.halo.material.dispose();
    G.solid.geometry.dispose();
    G.solid.material.dispose();
    G.wire.geometry.dispose();
    G.wire.material.dispose();
  });
  S.groups = [];
  PARTS.length = 0;
  PART_BY_ID.clear();
  partState.seq = 0;
}

export function buildAll(template, accent, rawBlueprint = null) {
  disposeAll();
  S.template = template;
  S.accent = accent;
  S.legendItems = null;

  let spec;
  let built;
  if (rawBlueprint) {
    const bp = validateAndNormalizeBlueprint(rawBlueprint, accent);
    if (rawBlueprint._refined) bp._refined = true;
    S.blueprint = bp;
    const glbAsset = (!forceProcedural() && !bp._refined) ? getGlbAsset(bp.id) : null;
    if (glbAsset) {
      const man = glbAsset.manifest;
      const ms = (man.meta && man.meta.spec) || {};
      spec = {
        category: 'blueprint',
        categoryName: bp.name,
        variantName: bp.subtitle,
        statusLabel: `${bp.name} · ${bp.subtitle}`,
        statusSize: ms.statusSize || `约 ${Math.round(bp.dimensions.w)} × ${Math.round(bp.dimensions.h)} × ${Math.round(bp.dimensions.d)} mm`,
        overview: bp.overview,
        blueprintId: bp.id,
        groups: man.groups,
        gap: ms.gap ?? 34,
        viewDist: ms.viewDist ?? 380,
        viewMin: ms.viewMin ?? 140,
        focusMin: ms.focusMin ?? 75,
        totalPoints: ms.totalPoints ?? 360000,
        defaultGroup: ms.defaultGroup || (man.groups[man.groups.length - 1]?.id || ''),
      };
      built = buildFromGLB(glbAsset, bp.id, accent);
      S.blueprint._cadKernel = 'opencascade-glb';
    } else {
      built = buildBlueprintParts(bp, accent);
      S.blueprint = built.blueprint || bp;
      spec = blueprintToSpec(S.blueprint);
      S.blueprint._cadKernel = built.cadKernel || 'procedural';
      S.blueprint._cadStats = built.cadStats || null;
      S.blueprint._qaReport = built.qaReport || null;
    }
  } else {
    S.blueprint = null;
    spec = templateSpec(template);
    const glbAsset = !forceProcedural() ? getGlbAsset(template) : null;
    if (glbAsset) built = buildFromGLB(glbAsset, template, accent);
    else if (spec.category === 'mouse') built = buildMouseParts(template, accent);
    else if (spec.category === 'headphone') built = buildHeadphoneParts(template, accent);
    else built = buildKeyboardParts(template, accent);
  }
  S.spec = spec;
  S.category = spec.category;
  S.gap = spec.gap;
  const { T, m, W, D } = built;
  S.meta = m;
  S.size = { w: W, d: D };

  const totalPoints = templatePoints(spec);
  const edgeTotal = Math.round(totalPoints * 0.2);
  const surfaceTotal = totalPoints - edgeTotal;
  // 浅色展厅单通道高密度粒子：关闭多余的 halo 柔晕绘制（省去 60%+ GPU 填充开销，且轮廓更锐利）
  const haloSize = 1.0;
  const haloOpacity = 0;
  const coreSize = 2.3;
  const coreOpacity = 0.78;
  S.glow = { halo: haloOpacity, core: coreOpacity };

  const surfaceCounts = scaledCounts(surfaceTotal, spec.groups);
  const edgeDataAll = spec.groups.map((g) => buildFeatureEdgeData(T[g.id] || []));
  const edgeWeights = edgeDataAll.map((edges) => edges.reduce((a, e) => a + e.len * e.faces.length, 0));
  const wSum = edgeWeights.reduce((a, b) => a + b, 0) || 1;
  const edgeCounts = edgeWeights.map((w) => Math.round((edgeTotal * w) / wSum));
  edgeCounts[edgeCounts.length - 1] += edgeTotal - edgeCounts.reduce((a, b) => a + b, 0);

  spec.groups.forEach((g, i) => {
    const tris = T[g.id] || [];
    const edgeData = edgeDataAll[i];
    const { pos, col, count, pointPart } = sampleTris(tris, surfaceCounts[i], edgeData, edgeCounts[i]);
    const triPart = tris.map((t) => t.part ?? -1);

    let xmin = Infinity, xmax = -Infinity;
    let ymin = Infinity, ymax = -Infinity;
    let zmin = Infinity, zmax = -Infinity;
    for (let k = 0; k < pos.length; k += 3) {
      const x = pos[k], y = pos[k + 1], z = pos[k + 2];
      if (x < xmin) xmin = x;
      if (x > xmax) xmax = x;
      if (y < ymin) ymin = y;
      if (y > ymax) ymax = y;
      if (z < zmin) zmin = z;
      if (z > zmax) zmax = z;
    }
    const bbox = {
      cx: (xmin + xmax) / 2, cy: (ymin + ymax) / 2, cz: (zmin + zmax) / 2,
      sx: xmax - xmin, sy: ymax - ymin, sz: zmax - zmin,
    };

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(
      new Float32Array(count).map(() => Math.random()), 1));
    const partC = new Float32Array(count * 3);
    for (let k = 0; k < count; k++) {
      const pb = PART_BY_ID.get(pointPart[k])?.bbox;
      if (pb) {
        partC[k * 3] = pb.cx;
        partC[k * 3 + 1] = pb.cy;
        partC[k * 3 + 2] = pb.cz;
      }
    }
    geo.setAttribute('aPartC', new THREE.Float32BufferAttribute(partC, 3));
    geo.computeBoundingSphere();

    const wrap = new THREE.Group();
    const halo = new THREE.Points(geo, makeGlow({ size: haloSize, soft: 0.02, hot: 0, opacity: haloOpacity, depthWrite: false }));
    const core = new THREE.Points(geo, makeGlow({ size: coreSize, soft: 0.92, hot: 0.45, opacity: coreOpacity, depthWrite: true }));

    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(buildWirePositions(edgeData), 3));
    const wire = new THREE.LineSegments(wireGeo, makeWireMat());
    if (g.wireColor) wire.material.color.set(g.wireColor);
    wire.frustumCulled = false;

    const baseMat = g.baseMat ?? 0;
    const solid = new THREE.Mesh(buildSolidGeometry(tris, baseMat), solidMat.clone());
    solid.frustumCulled = false;

    solid.renderOrder = i * 4;
    halo.renderOrder = i * 4 + 1;
    core.renderOrder = i * 4 + 2;
    wire.renderOrder = i * 4 + 3;
    halo.frustumCulled = false;
    core.frustumCulled = false;
    wrap.add(solid);
    wrap.add(halo);
    wrap.add(core);
    wrap.add(wire);
    if (g.id === 'cap') {
      const L = buildLegends(m, W, D);
      legendState.mesh = L.mesh;
      legendState.mat = L.mat;
      S.legendItems = L.items;
      wrap.add(legendState.mesh);
    }
    root.add(wrap);

    S.groups.push({
      ...g, wrap, solid, core, halo, wire, idx: i, points: count, ymin, ymax, bbox,
      pointPart, triPart, alpha: 1, wireBase: g.wireBase ?? WIRE_OPACITY,
    });
  });

  planExplode();

  if (S.layerE.length !== spec.groups.length) {
    S.layerE = spec.groups.map(() => S.e);
    S.layerV = spec.groups.map(() => 0);
  }
  if (!S.focus) {
    view.dist = spec.viewDist || view.dist;
    view.target.x = 0;
    view.target.z = spec.targetZ || 0;
    S.camTween = null;
  }

  renderList();
  updateStatus();
  renderTemplateChips();
  const refineMsg = document.getElementById('refineMsg');
  const refineInput = document.getElementById('refineInput');
  if (refineMsg && !(rawBlueprint && rawBlueprint._keepRefineMsg)) refineMsg.textContent = '';
  if (refineInput && !(rawBlueprint && rawBlueprint._keepRefineMsg)) refineInput.value = '';
}
