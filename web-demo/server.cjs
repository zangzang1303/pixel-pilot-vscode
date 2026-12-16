#!/usr/bin/env node
/**
 * Pixel Pilot Web Demo: lets invited people (teacher, team) try the four tabs of the extension
 * in a browser (Sinh ảnh, Chỉnh sửa, Dev Tools, Copilot) using the group's keys, which never
 * leave this server.
 *
 * Run:   npm run compile && node web-demo/server.cjs      (or: npm run demo:web)
 * Env:   RUNWARE_API_KEY, GEMINI_API_KEY        provider keys (or read from .env; never printed)
 *        DEMO_ACCESS_CODE                       code people type to enter (required when public)
 *        DEMO_DAILY_BUDGET_USD   (0.30)         total Runware spend allowed per UTC day
 *        DEMO_RUNS_PER_USER      (15)           Runware calls per visitor per day
 *        DEMO_DETECTS_PER_USER   (40)           Gemini calls per visitor per day
 *        DEMO_MAX_SIDE           (1024)         images sent to models are scaled to this long side
 *        DEMO_DATA_DIR           (web-demo/.data) where daily usage counters are kept
 *        PORT (8787), HOST (127.0.0.1; 0.0.0.0 when DEMO_PUBLIC=1 or on Render)
 * See web-demo/README.md.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
if (!fs.existsSync(path.join(rootDir, 'out', 'services', 'ai', 'visionTasks.js'))) {
  console.error('Chưa có bản build mới. Chạy "npm run compile" trước.');
  process.exit(2);
}
const { config, httpError, sendJson, userId, usageView, checkAccess } = require('./lib/core.cjs');
const { routes: toolRoutes, legacyEdit } = require('./lib/tools.cjs');
const { routes: copilotRoutes } = require('./lib/copilot.cjs');
const routes = { ...toolRoutes, ...copilotRoutes };
const { describeProviderError } = require(path.join(rootDir, 'out', 'utils', 'providerErrors'));

const publicDir = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};
function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const relative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const file = path.resolve(publicDir, relative);
  if (!file.startsWith(publicDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile() || !TYPES[path.extname(file)]) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Không tìm thấy');
    return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': relative.startsWith('samples/') ? 'public, max-age=86400' : 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

const SECURITY_HEADERS = {
  // frame-src blob: lets the Image→Code preview render generated HTML in a sandboxed frame.
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; frame-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
};

function friendly(error) {
  if (error && error.status) return { status: error.status, message: error.message };
  const described = describeProviderError(error);
  return { status: 502, message: described.message, code: described.code };
}

const server = http.createServer(async (req, res) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  const { pathname } = new URL(req.url, 'http://x');
  try {
    if (pathname === '/healthz') { sendJson(res, 200, { ok: true }); return; }
    if (pathname === '/api/session' && req.method === 'POST') {
      checkAccess(req);
      sendJson(res, 200, { ok: true, providers: { runware: Boolean(config.runwareKey), gemini: Boolean(config.geminiKey) }, usage: usageView(userId(req)) });
      return;
    }
    const handler = routes[pathname] || (pathname === '/api/edit' ? legacyEdit : null);
    if (handler) {
      if (req.method !== 'POST') throw httpError(405, 'Method not allowed');
      checkAccess(req);
      await handler(req, res, userId(req));
      return;
    }
    if (pathname.startsWith('/api/')) throw httpError(404, 'Không có API này.');
    if (req.method !== 'GET' && req.method !== 'HEAD') throw httpError(405, 'Method not allowed');
    serveStatic(req, res);
  } catch (error) {
    const { status, message, code } = friendly(error);
    if (status >= 500) console.log(`[error] ${pathname}: ${message}`);
    if (!res.headersSent) sendJson(res, status, { error: message, code });
    else res.end();
  }
});

server.listen(config.port, config.host, () => {
  console.log(`Pixel Pilot Web Demo: http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`);
  if (config.generatedCode) console.log(`Chưa đặt DEMO_ACCESS_CODE, dùng mã tạm cho lần chạy này: ${config.accessCode}`);
  console.log(`Runware key: ${config.runwareKey ? 'có' : 'THIẾU'} · Gemini key: ${config.geminiKey ? 'có' : 'THIẾU'} · ngân sách/ngày: $${config.dailyBudget} · ${config.runsPerUser} lượt Runware/người/ngày · ảnh tối đa ${config.maxSide}px`);
});
