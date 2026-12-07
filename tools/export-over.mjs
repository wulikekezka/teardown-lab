/* 直接在 Node 中调用新版 buildOverEarParts 导出 tools/over.export.json，供 make-over-glb.mjs 打包 GLB */
import fs from 'node:fs';
import path from 'node:path';
import { PARTS, PART_BY_ID, partState } from '../prototype/core/state.js';
import { TEMPLATES } from '../prototype/templates/specs.js';
import { buildOverEarParts } from '../prototype/templates/headphone.js';

PARTS.length = 0;
PART_BY_ID.clear();
partState.seq = 0;

const built = buildOverEarParts('#8b95a3');
const spec = TEMPLATES.over;

const exportParts = PARTS.map((p) => {
  const subTriSet = new Map();
  if (p.subs) {
    for (const s of p.subs) {
      for (const t of s.tris) subTriSet.set(t, s.name);
    }
  }
  return {
    name: p.name,
    group: p.groupId,
    subs: (p.subs || []).map((s) => ({
      name: s.name,
      x: Math.round(s.x * 10) / 10,
      y: Math.round(s.y * 10) / 10,
      z: Math.round(s.z * 10) / 10,
    })),
    tris: p.tris.map((t) => ({
      a: t.a,
      b: t.b,
      c: t.c,
      col: [t.col.r, t.col.g, t.col.b],
      m: t.mat ?? 0,
      s: !!t.smooth,
      sub: subTriSet.get(t) || null,
      n: t.normals || null,
    })),
  };
});

const out = {
  W: built.W,
  D: built.D,
  spec: {
    gap: spec.gap,
    viewDist: spec.viewDist,
    viewMin: spec.viewMin,
    focusMin: spec.focusMin,
    totalPoints: spec.totalPoints,
    defaultGroup: spec.defaultGroup,
  },
  groups: spec.groups,
  parts: exportParts,
};

const outPath = path.resolve('tools/over.export.json');
fs.writeFileSync(outPath, JSON.stringify(out));
console.log('[export-over] wrote', outPath, 'parts:', exportParts.length, 'tris:', exportParts.reduce((a, p) => a + p.tris.length, 0));
