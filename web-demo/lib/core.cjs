/**
 * Configuration, access control, daily limits and safe image decoding for the web demo.
 * Keys are read here and never leave the server.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');

const root = path.resolve(__dirname, '..', '..');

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

const PUBLIC = env('DEMO_PUBLIC') === '1' || Boolean(process.env.RENDER);
const config = {
  root,
  runwareKey: env('RUNWARE_API_KEY'),
  geminiKey: env('GEMINI_API_KEY'),
  public: PUBLIC,
  host: env('HOST') || (PUBLIC ? '0.0.0.0' : '127.0.0.1'),
  port: num('PORT', 8787),
  dailyBudget: num('DEMO_DAILY_BUDGET_USD', 0.30),
  // DEMO_EDITS_PER_USER is the older name of the per-person Runware limit.
  runsPerUser: num('DEMO_RUNS_PER_USER', num('DEMO_EDITS_PER_USER', 15)),
  geminiPerUser: num('DEMO_DETECTS_PER_USER', 60),
  maxSide: Math.min(2048, num('DEMO_MAX_SIDE', 1024)),
  maxConcurrentRuns: 2,
  dataDir: env('DEMO_DATA_DIR') || path.join(root, 'web-demo', '.data'),
  accessCode: env('DEMO_ACCESS_CODE'),
  generatedCode: false
};
if (!config.accessCode) {
  if (PUBLIC) {
    console.error('DEMO_ACCESS_CODE là bắt buộc khi chạy công khai.');
    process.exit(2);
  }
  config.accessCode = crypto.randomBytes(4).toString('hex');
  config.generatedCode = true;
}

// ---------- errors and HTTP helpers ----------
function httpError(status, message) { return Object.assign(new Error(message), { status }); }
function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function readJson(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) { reject(httpError(413, `Dữ liệu quá lớn (tối đa ${Math.round(maxBytes / 1048576)} MB).`)); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(httpError(400, 'Dữ liệu gửi lên không hợp lệ.')); }
    });
    req.on('error', reject);
  });
}

// ---------- usage, budget and lockout ----------
const usageFile = path.join(config.dataDir, 'usage.json');
const today = () => new Date().toISOString().slice(0, 10); // UTC day, matches the budget reset
let usage = { day: today(), spentUsd: 0, runs: 0, gemini: 0, users: {} };
try {
  const saved = JSON.parse(fs.readFileSync(usageFile, 'utf8'));
  if (saved && saved.day === usage.day) {
    usage = { ...usage, ...saved };
    usage.runs = Number(saved.runs ?? saved.edits) || 0;
    usage.gemini = Number(saved.gemini ?? saved.detects) || 0;
    usage.spentUsd = Number(saved.spentUsd) || 0;
  }
} catch { /* first run */ }
function rollDay() {
  if (usage.day !== today()) usage = { day: today(), spentUsd: 0, runs: 0, gemini: 0, users: {} };
}
function saveUsage() {
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(usageFile, JSON.stringify(usage));
  } catch { /* in-memory counters still apply */ }
}
let reservedUsd = 0;
let runsInFlight = 0;

function clientIp(req) {
  if (!config.public) return req.socket.remoteAddress || 'unknown';
  // Render sits behind Cloudflare, which sets CF-Connecting-IP itself. The last X-Forwarded-For entry
  // is an internal proxy that changes between requests, so it is only a fallback for other hosts;
  // its earlier entries come from the client and could be forged to dodge the per-person limits.
  const real = String(req.headers['cf-connecting-ip'] || '').trim();
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  return real || forwarded || req.socket.remoteAddress || 'unknown';
}
const userId = req => crypto.createHash('sha256').update(clientIp(req)).digest('hex').slice(0, 16);
function userUsage(id) {
  rollDay();
  const mine = usage.users[id] ||= { runs: 0, gemini: 0 };
  // Counters saved by the first demo used edits/detects.
  if (typeof mine.runs !== 'number') mine.runs = Number(mine.edits) || 0;
  if (typeof mine.gemini !== 'number') mine.gemini = Number(mine.detects) || 0;
  return mine;
}
function usageView(id) {
  const mine = userUsage(id);
  return {
    budgetUsd: config.dailyBudget,
    spentUsd: Number(usage.spentUsd.toFixed(4)),
    remainingUsd: Number(Math.max(0, config.dailyBudget - usage.spentUsd - reservedUsd).toFixed(4)),
    runsLeft: Math.max(0, config.runsPerUser - mine.runs),
    geminiLeft: Math.max(0, config.geminiPerUser - mine.gemini),
    maxSide: config.maxSide
  };
}

/** Count one Gemini call against the visitor's daily allowance. */
function spendGemini(id) {
  if (!config.geminiKey) throw httpError(503, 'Server chưa cấu hình Gemini key.');
  const mine = userUsage(id);
  if (mine.gemini >= config.geminiPerUser) throw httpError(429, `Bạn đã dùng hết ${config.geminiPerUser} lượt Gemini hôm nay.`);
  mine.gemini += 1;
  usage.gemini += 1;
  saveUsage();
}

/**
 * Run one paid Runware call: checks the visitor's runs, the daily budget (reserving the estimate
 * while the call is in flight) and concurrency; records the cost Runware reports.
 * fn() resolves to { result, costUsd? } where result.success tells whether to charge.
 */
async function withRunwareBudget(id, estimateUsd, label, fn) {
  if (!config.runwareKey) throw httpError(503, 'Server chưa cấu hình Runware key.');
  const mine = userUsage(id);
  if (mine.runs >= config.runsPerUser) throw httpError(429, `Bạn đã dùng hết ${config.runsPerUser} lượt Runware hôm nay.`);
  if (usage.spentUsd + reservedUsd + estimateUsd > config.dailyBudget) throw httpError(429, 'Đã hết ngân sách dùng thử hôm nay. Quay lại vào ngày mai nhé.');
  if (runsInFlight >= config.maxConcurrentRuns) throw httpError(429, 'Server đang xử lý yêu cầu khác, thử lại sau vài giây.');
  mine.runs += 1;
  usage.runs += 1;
  reservedUsd += estimateUsd;
  runsInFlight += 1;
  saveUsage();
  let charged = 0;
  try {
    const outcome = await fn();
    const ok = Boolean(outcome && outcome.result && outcome.result.success);
    const metrics = (outcome && outcome.result && outcome.result.metrics) || {};
    // Adapters fall back to Sharp when Runware refuses a task; nothing was billed then.
    const local = /(local|sharp)/i.test(String(metrics.model || ''));
    charged = !ok ? 0 : typeof metrics.costUsd === 'number' ? metrics.costUsd : local ? 0 : estimateUsd;
    if (!ok) { mine.runs -= 1; usage.runs -= 1; }
    return { ...outcome, costUsd: charged };
  } catch (error) {
    mine.runs -= 1;
    usage.runs -= 1;
    throw error;
  } finally {
    usage.spentUsd += charged;
    reservedUsd -= estimateUsd;
    runsInFlight -= 1;
    saveUsage();
    console.log(`[runware] ${label} cost=${charged} spent=${usage.spentUsd.toFixed(4)}`);
  }
}

// ---------- access code ----------
const failedLogins = new Map(); // ip -> { since, count, until }
function codeMatches(given) {
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(config.accessCode).digest();
  return crypto.timingSafeEqual(a, b);
}
function checkAccess(req) {
  const ip = clientIp(req);
  const lock = failedLogins.get(ip);
  const now = Date.now();
  if (lock && lock.until > now) throw httpError(429, 'Nhập sai mã quá nhiều lần. Thử lại sau 15 phút.');
  if (codeMatches(req.headers['x-access-code'])) { failedLogins.delete(ip); return; }
  // Count wrong codes in a 15-minute window; the 8th locks the address for 15 minutes.
  const fresh = lock && now - lock.since < 15 * 60_000 && lock.until <= now;
  const next = fresh ? { since: lock.since, count: lock.count + 1, until: 0 } : { since: now, count: 1, until: 0 };
  if (next.count >= 8) next.until = now + 15 * 60_000;
  failedLogins.set(ip, next);
  throw httpError(401, 'Mã truy cập không đúng.');
}

// ---------- images ----------
/**
 * Accept only a base64 data URI of a real image, re-encode it with Sharp and scale it down.
 * Adapters also accept file paths, so nothing the browser sends reaches them unchecked.
 */
async function decodeImage(dataUri, maxSide = config.maxSide) {
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUri || ''));
  if (!match) throw httpError(400, 'Hãy tải lên ảnh PNG, JPEG hoặc WebP.');
  const original = Buffer.from(match[2], 'base64');
  try {
    const png = await sharp(original, { limitInputPixels: 50_000_000 })
      .rotate()
      .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    const meta = await sharp(png).metadata();
    return { png, original, originalBytes: original.length, width: meta.width, height: meta.height, dataUri: toDataUri(png) };
  } catch {
    throw httpError(400, 'Không đọc được ảnh này.');
  }
}
const toDataUri = (buffer, mime = 'image/png') => `data:${mime};base64,${buffer.toString('base64')}`;

module.exports = {
  config, env, httpError, sendJson, readJson, userId, usageView, spendGemini, withRunwareBudget,
  checkAccess, decodeImage, toDataUri
};
