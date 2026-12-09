#!/usr/bin/env node
/**
 * Pixel Pilot Web Demo: a small server that lets invited people (teacher, team) try
 * FLUX.3 Klein region editing, Gemini smart select and the Copilot object-edit parser
 * in a browser, using the group's keys without ever sending them to the browser.
 *
 * Run:   npm run compile && node web-demo/server.cjs
 * Env:   RUNWARE_API_KEY, GEMINI_API_KEY        provider keys (or read from .env; never printed)
 *        DEMO_ACCESS_CODE                       code people type to enter (required when public)
 *        DEMO_DAILY_BUDGET_USD   (0.30)         total Runware spend allowed per UTC day
 *        DEMO_EDITS_PER_USER     (10)           FLUX runs per visitor per day
 *        DEMO_DETECTS_PER_USER   (40)           Gemini calls per visitor per day
 *        DEMO_MAX_SIDE           (1024)         uploads are scaled down to this long side
 *        DEMO_DATA_DIR           (web-demo/.data) where daily usage counters are kept
 *        PORT (8787), HOST (127.0.0.1; 0.0.0.0 when DEMO_PUBLIC=1 or on Render)
 *
 * Everything reuses the extension's compiled code in out/, so the demo behaves like the
 * Canvas: same validation, same Klein prompt, same Gemini prompt and parser.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'out');
if (!fs.existsSync(path.join(outDir, 'services/ai/RunwareAdapter.js'))) {
  console.error('Chưa có bản build. Chạy "npm run compile" trước.');
  process.exit(2);
}
const sharp = require('sharp');
const { RunwareAdapter } = require(path.join(outDir, 'services/ai/RunwareAdapter'));
const { detectRegions, toEnglishInstruction, looksEnglish } = require(path.join(outDir, 'services/ai/RegionDetector'));
const { parseObjectEditIntent } = require(path.join(outDir, 'services/copilot/ObjectEditIntent'));
const { describeProviderError } = require(path.join(outDir, 'utils/providerErrors'));
const { validateFluxRegions } = require(path.join(outDir, 'shared/tool-contracts'));

// ---------- configuration ----------
function readDotEnv() {
  const file = path.join(root, '.env');
  if (!fs.existsSync(file)) return {};
  const values = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*['"]?([^'"\r\n]*)['"]?\s*$/.exec(line);
    if (match) values[match[1]] = match[2].trim();
  }
  return values;
}
// Tests set DEMO_NO_DOTENV=1 so a developer's real keys can never be used by accident.
const dotEnv = process.env.DEMO_NO_DOTENV === '1' ? {} : readDotEnv();
const env = name => (process.env[name] ?? dotEnv[name] ?? '').trim();
const num = (name, fallback) => { const value = Number(env(name)); return Number.isFinite(value) && value > 0 ? value : fallback; };

const RUNWARE_KEY = env('RUNWARE_API_KEY');
const GEMINI_KEY = env('GEMINI_API_KEY');
const PUBLIC = env('DEMO_PUBLIC') === '1' || Boolean(process.env.RENDER);
const HOST = env('HOST') || (PUBLIC ? '0.0.0.0' : '127.0.0.1');
const PORT = num('PORT', 8787);
const DAILY_BUDGET = num('DEMO_DAILY_BUDGET_USD', 0.30);
const EDITS_PER_USER = num('DEMO_EDITS_PER_USER', 10);
const DETECTS_PER_USER = num('DEMO_DETECTS_PER_USER', 40);
const MAX_SIDE = Math.min(2048, num('DEMO_MAX_SIDE', 1024));
const MAX_BODY = 15 * 1024 * 1024;
const MAX_CONCURRENT_EDITS = 2;
// Measured on Runware: $0.0036 for a 1024px edit, $0.0261 at 2048px. Reserve a bit more.
const estimateCost = side => (side <= 1024 ? 0.004 : side <= 1536 ? 0.015 : 0.03);

let ACCESS_CODE = env('DEMO_ACCESS_CODE');
if (!ACCESS_CODE) {
  if (PUBLIC) {
    console.error('DEMO_ACCESS_CODE là bắt buộc khi chạy công khai.');
    process.exit(2);
  }
  ACCESS_CODE = crypto.randomBytes(4).toString('hex');
  console.log(`Chưa đặt DEMO_ACCESS_CODE, dùng mã tạm cho lần chạy này: ${ACCESS_CODE}`);
}

// ---------- usage, budget and lockout ----------
const dataDir = env('DEMO_DATA_DIR') || path.join(__dirname, '.data');
const usageFile = path.join(dataDir, 'usage.json');
const today = () => new Date().toISOString().slice(0, 10); // UTC day, matches the budget reset
let usage = { day: today(), spentUsd: 0, edits: 0, detects: 0, users: {} };
try {
  const saved = JSON.parse(fs.readFileSync(usageFile, 'utf8'));
  if (saved && saved.day === usage.day) usage = { ...usage, ...saved };
} catch { /* first run */ }
function rollDay() {
  if (usage.day !== today()) usage = { day: today(), spentUsd: 0, edits: 0, detects: 0, users: {} };
}
function saveUsage() {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(usageFile, JSON.stringify(usage));
  } catch { /* the demo keeps working with in-memory counters */ }
}
let reservedUsd = 0;
let editsInFlight = 0;
const failedLogins = new Map(); // ip -> { since, count, until }

function clientIp(req) {
  // Behind Render's proxy the last X-Forwarded-For entry is the one the proxy added; earlier
  // entries come from the client and could be forged to dodge the per-person limits.
  const forwarded = PUBLIC ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() : '';
  return forwarded || req.socket.remoteAddress || 'unknown';
}
const userId = req => crypto.createHash('sha256').update(clientIp(req)).digest('hex').slice(0, 16);
function userUsage(id) {
  rollDay();
  usage.users[id] ||= { edits: 0, detects: 0 };
  return usage.users[id];
}
function usageView(id) {
  const mine = userUsage(id);
  return {
    budgetUsd: DAILY_BUDGET,
    spentUsd: Number(usage.spentUsd.toFixed(4)),
    remainingUsd: Number(Math.max(0, DAILY_BUDGET - usage.spentUsd - reservedUsd).toFixed(4)),
    editsLeft: Math.max(0, EDITS_PER_USER - mine.edits),
    detectsLeft: Math.max(0, DETECTS_PER_USER - mine.detects),
    maxSide: MAX_SIDE,
    estimateUsd: estimateCost(MAX_SIDE)
  };
}

function codeMatches(given) {
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(ACCESS_CODE).digest();
  return crypto.timingSafeEqual(a, b);
}
function checkAccess(req) {
  const ip = clientIp(req);
  const lock = failedLogins.get(ip);
  if (lock && lock.until > Date.now()) throw httpError(429, 'Nhập sai mã quá nhiều lần. Thử lại sau 15 phút.');
  if (codeMatches(req.headers['x-access-code'])) { failedLogins.delete(ip); return; }
  // Count wrong codes in a 15-minute window; the 8th locks the address for 15 minutes.
  const now = Date.now();
  const fresh = lock && now - lock.since < 15 * 60_000 && lock.until <= now;
  const next = fresh ? { since: lock.since, count: lock.count + 1, until: 0 } : { since: now, count: 1, until: 0 };
  if (next.count >= 8) next.until = now + 15 * 60_000;
  failedLogins.set(ip, next);
  throw httpError(401, 'Mã truy cập không đúng.');
}

// ---------- helpers ----------
function httpError(status, message) { return Object.assign(new Error(message), { status }); }
function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(httpError(413, 'Ảnh quá lớn (tối đa khoảng 10 MB).')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(httpError(400, 'Dữ liệu gửi lên không hợp lệ.')); }
    });
    req.on('error', reject);
  });
}

/**
 * Accept only a base64 data URI of a real image, re-encode it, and scale it down. The adapter
 * also accepts file paths, so nothing the browser sends is ever passed to it unchecked.
 */
async function decodeImage(dataUri) {
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUri || ''));
  if (!match) throw httpError(400, 'Hãy tải lên ảnh PNG, JPEG hoặc WebP.');
  try {
    const png = await sharp(Buffer.from(match[2], 'base64'), { limitInputPixels: 50_000_000 })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    const meta = await sharp(png).metadata();
    return { png, width: meta.width, height: meta.height, dataUri: `data:image/png;base64,${png.toString('base64')}` };
  } catch {
    throw httpError(400, 'Không đọc được ảnh này.');
  }
}

function friendly(error) {
  if (error && error.status) return { status: error.status, message: error.message };
  const described = describeProviderError(error);
  return { status: 502, message: described.message, code: described.code };
}

function spendDetect(id) {
  if (!GEMINI_KEY) throw httpError(503, 'Server chưa cấu hình Gemini key.');
  const mine = userUsage(id);
  if (mine.detects >= DETECTS_PER_USER) throw httpError(429, `Bạn đã dùng hết ${DETECTS_PER_USER} lượt Gemini hôm nay.`);
  mine.detects += 1;
  usage.detects += 1;
  saveUsage();
}

// ---------- API ----------
async function apiDetect(req, res, id) {
  const body = await readJson(req);
  const query = String(body.query || '').trim().slice(0, 200);
  if (!query) throw httpError(400, 'Hãy nhập đối tượng cần tìm.');
  const image = await decodeImage(body.image);
  spendDetect(id);
  const result = await detectRegions(GEMINI_KEY, image.png, 'image/png', query);
  sendJson(res, 200, { regions: result.regions, latencyMs: result.latencyMs, usage: usageView(id) });
}

async function apiCopilot(req, res, id) {
  const body = await readJson(req);
  const text = String(body.text || '').trim().slice(0, 300);
  if (!text) throw httpError(400, 'Hãy nhập yêu cầu.');
  const intent = parseObjectEditIntent(text);
  if (!intent) {
    sendJson(res, 200, { understood: false, message: 'Mình chưa hiểu yêu cầu này. Thử: "xoá cái đèn", "đổi chiếc ghế sang màu vàng" hoặc "di chuyển cái cốc sang phải".', usage: usageView(id) });
    return;
  }
  const image = await decodeImage(body.image);
  spendDetect(id);
  const found = await detectRegions(GEMINI_KEY, image.png, 'image/png', intent.object);
  let instruction = '';
  if (intent.mode !== 'remove') {
    const english = await toEnglishInstruction(GEMINI_KEY, text);
    instruction = english.instruction;
  }
  sendJson(res, 200, { understood: true, intent, regions: found.regions, instruction, latencyMs: found.latencyMs, usage: usageView(id) });
}

async function apiEdit(req, res, id) {
  if (!RUNWARE_KEY) throw httpError(503, 'Server chưa cấu hình Runware key.');
  const body = await readJson(req);
  let regions;
  try { regions = validateFluxRegions(body.regions); } catch (error) { throw httpError(400, error.message); }
  const image = await decodeImage(body.image);
  const mine = userUsage(id);
  if (mine.edits >= EDITS_PER_USER) throw httpError(429, `Bạn đã dùng hết ${EDITS_PER_USER} lượt FLUX hôm nay.`);
  const estimate = estimateCost(Math.max(image.width, image.height));
  if (usage.spentUsd + reservedUsd + estimate > DAILY_BUDGET) throw httpError(429, 'Đã hết ngân sách dùng thử hôm nay. Quay lại vào ngày mai nhé.');
  if (editsInFlight >= MAX_CONCURRENT_EDITS) throw httpError(429, 'Server đang xử lý ảnh khác, thử lại sau vài giây.');

  mine.edits += 1;
  usage.edits += 1;
  reservedUsd += estimate;
  editsInFlight += 1;
  saveUsage();
  try {
    // Klein expects English; translate Vietnamese object names and the request like the Canvas does.
    const translated = [];
    for (const region of regions) {
      if (GEMINI_KEY && !looksEnglish(region.description)) {
        const english = await toEnglishInstruction(GEMINI_KEY, region.description, { kind: 'object' });
        translated.push({ ...region, description: english.instruction });
      } else translated.push(region);
    }
    let instruction = String(body.instruction || '').trim().slice(0, 500);
    if (instruction && GEMINI_KEY) instruction = (await toEnglishInstruction(GEMINI_KEY, instruction)).instruction;

    const adapter = new RunwareAdapter(RUNWARE_KEY);
    const result = await adapter.editRegions(image.dataUri, translated, instruction);
    const cost = typeof result.metrics?.costUsd === 'number' ? result.metrics.costUsd : estimate;
    usage.spentUsd += result.success ? cost : 0;
    if (!result.success) { mine.edits -= 1; usage.edits -= 1; }
    saveUsage();
    console.log(`[edit] ${result.success ? 'ok' : 'fail'} regions=${regions.length} cost=${result.success ? cost : 0} spent=${usage.spentUsd.toFixed(4)}`);
    if (!result.success) throw new Error(result.error);
    sendJson(res, 200, {
      image: result.outputImageUri,
      source: image.dataUri,
      costUsd: cost,
      latencyMs: result.metrics?.latencyMs,
      regions: translated.map(({ id: regionId, description, mode }) => ({ id: regionId, description, mode })),
      instruction,
      usage: usageView(id)
    });
  } finally {
    reservedUsd -= estimate;
    editsInFlight -= 1;
  }
}

// ---------- static files ----------
const publicDir = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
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
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
};

const routes = { '/api/detect': apiDetect, '/api/copilot': apiCopilot, '/api/edit': apiEdit };

const server = http.createServer(async (req, res) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  const { pathname } = new URL(req.url, 'http://x');
  try {
    if (pathname === '/healthz') { sendJson(res, 200, { ok: true }); return; }
    if (pathname === '/api/session' && req.method === 'POST') {
      checkAccess(req);
      sendJson(res, 200, { ok: true, providers: { runware: Boolean(RUNWARE_KEY), gemini: Boolean(GEMINI_KEY) }, usage: usageView(userId(req)) });
      return;
    }
    if (routes[pathname]) {
      if (req.method !== 'POST') throw httpError(405, 'Method not allowed');
      checkAccess(req);
      await routes[pathname](req, res, userId(req));
      return;
    }
    if (pathname.startsWith('/api/')) throw httpError(404, 'Không có API này.');
    if (req.method !== 'GET' && req.method !== 'HEAD') throw httpError(405, 'Method not allowed');
    serveStatic(req, res);
  } catch (error) {
    const { status, message, code } = friendly(error);
    if (!res.headersSent) sendJson(res, status, { error: message, code });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Pixel Pilot Web Demo: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Runware key: ${RUNWARE_KEY ? 'có' : 'THIẾU'} · Gemini key: ${GEMINI_KEY ? 'có' : 'THIẾU'} · ngân sách/ngày: $${DAILY_BUDGET} · ${EDITS_PER_USER} lượt FLUX/người/ngày · cạnh dài tối đa ${MAX_SIDE}px`);
});
