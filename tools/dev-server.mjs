/* 一键本地联调启动器：同时拉起静态预览服（8010）与视觉/蓝图代理（8787） */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const STATIC_DIR = path.join(ROOT, 'prototype');
const WEB_PORT = Number(process.env.WEB_PORT || 8010);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const web = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${WEB_PORT}`);
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/solid.html';
  const filePath = path.resolve(STATIC_DIR, '.' + rel);
  if (!filePath.startsWith(STATIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': 'no-cache',
  });
  fs.createReadStream(filePath).pipe(res);
});

web.listen(WEB_PORT, '127.0.0.1', () => {
  console.log(`[dev-server] 前端预览：http://127.0.0.1:${WEB_PORT}/`);
});

const proxy = spawn(process.execPath, [path.join(ROOT, 'server', 'vision-proxy.mjs')], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env },
});

const shutdown = () => {
  proxy.kill();
  web.close(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
