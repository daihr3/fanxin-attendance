/**
 * server.js —— 零依赖静态服务器（可选，用于本地预览 / 内网演示）
 * 运行：node server.js   （默认 http://localhost:5173）
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 5173;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(url.parse(req.url).pathname);

  // 本地静态服务器没有 Functions，/api 必须明确 404，
  // 否则 SPA 回退会把 index.html 当成接口响应，导致前端误判为「远程同步模式」
  if (pathname.startsWith('/api/')) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, code: 'NO_FUNCTIONS', message: '本地静态服务器无 /api，请使用 wrangler pages dev' }));
    return;
  }

  let filePath = path.join(ROOT, pathname === '/' ? 'index.html' : pathname);

  // 防目录穿越
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || stat.isDirectory()) {
      // 单页应用：未知路径回退到 index.html
      filePath = path.join(ROOT, 'index.html');
    }
    fs.readFile(filePath, (e, buf) => {
      if (e) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(buf);
    });
  });
});

server.listen(PORT, () => {
  console.log(`梵欣考勤已启动：http://localhost:${PORT}`);
});
