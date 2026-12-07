/* 同步脚本：以 prototype/ 为唯一前端源码目录，同步生成 site/、site/web/ 与云函数 catalog.js
 * 用法：node tools/sync-site.mjs */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'prototype');
const SITE = path.join(ROOT, 'site');
const SITE_WEB = path.join(SITE, 'web');
const SITE_FN = path.join(SITE, 'functions');

/* 这些目录/文件属于 site 专属配置，同步时保留 */
const KEEP_IN_SITE = new Set(['.拆解台.qoder.site', 'functions', 'web']);
/* 不需要发布到线上的本地调试目录 */
const EXCLUDE_FROM_SITE = new Set(['demo']);

function copyDir(srcDir, dstDir, exclude = new Set()) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (exclude.has(entry.name)) continue;
    const s = path.join(srcDir, entry.name);
    const d = path.join(dstDir, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function cleanDir(dir, keep = new Set()) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (keep.has(entry.name)) continue;
    fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true });
  }
}

/* 1. 清理旧的平铺产物并同步 prototype/ -> site/ */
cleanDir(SITE, KEEP_IN_SITE);
copyDir(SRC, SITE, EXCLUDE_FROM_SITE);
/* site 根入口统一以 solid.html 作为 index.html（与原部署结构保持一致） */
fs.copyFileSync(path.join(SRC, 'solid.html'), path.join(SITE, 'index.html'));
fs.rmSync(path.join(SITE, 'solid.html'), { force: true });

/* 2. 清理并同步 prototype/ -> site/web/ */
cleanDir(SITE_WEB);
copyDir(SRC, SITE_WEB, EXCLUDE_FROM_SITE);
fs.copyFileSync(path.join(SRC, 'solid.html'), path.join(SITE_WEB, 'index.html'));
fs.rmSync(path.join(SITE_WEB, 'solid.html'), { force: true });

/* 3. 同步共享品类注册表到 Deno 云函数目录，避免枚举与 Prompt 漂移 */
if (fs.existsSync(SITE_FN)) {
  fs.copyFileSync(
    path.join(SRC, 'templates', 'catalog.js'),
    path.join(SITE_FN, 'catalog.js')
  );
}

console.log('[sync-site] prototype/ -> site/ & site/web/ & site/functions/catalog.js 同步完成');
