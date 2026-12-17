/**
 * Copilot routes. The dialog engine (out/services/copilot/dialog) is the same one the VS Code
 * extension uses. Dialog state and approved plans stay on the server: the browser only sends text,
 * its picture and the boxes it drew, so it can never add steps to a plan.
 */
const crypto = require('crypto');
const path = require('path');
const { config, httpError, sendJson, readJson, usageView, spendGemini, decodeImage } = require('./core.cjs');
const { OUTPAINT_TARGETS } = require('./imaging.cjs');
const { runTool, generateImages, ESTIMATE, MB } = require('./tools.cjs');

const out = rel => require(path.join(config.root, 'out', rel));
const dialog = out('services/copilot/dialog');
const { detectRegions } = out('services/ai/RegionDetector');

const SESSION_TTL_MS = 30 * 60_000;
const PLAN_TTL_MS = Math.max(1, Number(process.env.DEMO_PLAN_TTL_MS) || 10 * 60_000);
const MAX_SESSIONS = 500;
const sessions = new Map(); // sessionId -> { state, plans: Map, usedAt }

/** The random session id alone is the key: a visitor's address can change between two messages. */
function sessionKey(body) {
  const sessionId = String(body.sessionId || '');
  if (!/^[A-Za-z0-9-]{16,64}$/.test(sessionId)) throw httpError(400, 'Thiếu mã phiên Copilot. Hãy tải lại trang.');
  return sessionId;
}
function openSession(key) {
  const now = Date.now();
  for (const [other, session] of sessions) if (now - session.usedAt > SESSION_TTL_MS) sessions.delete(other);
  let session = sessions.get(key);
  if (!session) {
    while (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
    session = { state: dialog.newDialogState(), plans: new Map() };
  }
  session.usedAt = now;
  sessions.delete(key); // re-insert so the oldest session is always first
  sessions.set(key, session);
  return session;
}

/** What Copilot currently remembers, shown to the user above the chat. */
const contextView = state => ({
  turns: state.turns.length,
  lastAction: state.lastAction ? state.lastAction.summary : '',
  focusObject: state.focusObject || '',
  waiting: Boolean(state.pending)
});

const OUTPAINT_MAX_USD = 0.011; // three tries of about $0.0036 per direction
const estimateOf = step => (step.tool === 'enhance' ? 0 : step.tool === 'extend' ? OUTPAINT_MAX_USD * (step.args.direction === 'all' ? 2 : 1) : ESTIMATE[step.tool] ?? 0.005);

/** Local ONNX recolor is VS Code only: on the web one recolor step becomes a FLUX.3 object edit. */
function forWeb(result) {
  if (result.type !== 'plan' || !result.steps.some(step => step.tool === 'recolor')) return result;
  if (result.steps.length > 1) {
    return { type: 'chat', text: 'Trên web, đổi màu chạy bằng FLUX.3 theo vùng nên phải làm riêng một lượt. Hãy gửi lần lượt từng yêu cầu nhé.' };
  }
  const { target, color } = result.steps[0].args;
  const object = dialog.recolorTargetLabel(target);
  const request = { mode: 'edit', object, instruction: `đổi ${object} sang màu ${color}` };
  return { type: 'objectEdit', request, summary: dialog.objectEditSummary(request) };
}

/**
 * "mở rộng ảnh sang 16:9", "nới ảnh theo chiều ngang": outpainting exists only on the web, so the shared
 * dialog engine does not know it. Anything less explicit still goes to the engine.
 */
function extendTarget(text) {
  const clean = text.toLowerCase().normalize('NFC');
  if (!/^(hãy |giúp (mình|tôi) |bạn )*(mở rộng|nới( rộng)?|vẽ (tiếp|thêm))\s+(ảnh|khung|hình|nền|bức ảnh|khung ảnh|khung hình)/.test(clean)) return '';
  if (/(,|\srồi\s|\svà\s|\ssau đó\s)/.test(clean)) return '';
  const ratio = /\b(16|9|1|4|3)\s*[:x/]\s*(9|16|1|5|2)\b/.exec(clean);
  if (ratio) return OUTPAINT_TARGETS.includes(`${ratio[1]}:${ratio[2]}`) ? `${ratio[1]}:${ratio[2]}` : '';
  if (/ngang|hai bên|trái|phải|bề rộng/.test(clean)) return 'horizontal';
  if (/dọc|trên|dưới|chiều cao/.test(clean)) return 'vertical';
  return 'all';
}
const EXTEND_LABEL = { all: 'bốn phía', horizontal: 'sang hai bên', vertical: 'lên trên và xuống dưới' };
const labelOf = step => (step.tool === 'extend' ? `Vẽ tiếp khung ${EXTEND_LABEL[step.args.direction] || `sang ${step.args.direction}`}` : dialog.stepLabel(step));

async function objectEditReply(id, request, image) {
  const intent = { mode: request.mode, object: request.object };
  if (request.regionIds && request.regionIds.length) {
    return { type: 'regions', intent, regionIds: request.regionIds, regions: [], instruction: request.instruction };
  }
  let reason = 'Gemini chưa phản hồi được';
  try {
    spendGemini(id);
    const found = await detectRegions(config.geminiKey, image.png, 'image/png', request.object);
    return { type: 'regions', intent, regions: found.regions, instruction: request.instruction };
  } catch (error) {
    if (error.status === 429) reason = 'Bạn đã hết lượt Gemini hôm nay';
    else if (error.status === 503) reason = 'Server chưa cấu hình Gemini';
  }
  const verb = { edit: 'đổi vùng 1 thành …', remove: 'xoá vùng 1', move: 'di chuyển vùng 1 sang phải' }[request.mode];
  return { type: 'chat', message: `${reason} nên mình không tự tìm được "${request.object}". Hãy khoanh vật đó trên ảnh ở tab Chỉnh sửa rồi nhắn "${verb}".` };
}

async function apiCopilot(req, res, id) {
  const body = await readJson(req, 15 * MB);
  const key = sessionKey(body);
  const text = String(body.text || '').trim().slice(0, 400);
  if (!text) throw httpError(400, 'Hãy nhập yêu cầu.');
  const image = body.image ? await decodeImage(body.image) : null;

  const session = openSession(key);
  session.state = dialog.withContext(session.state, {
    image: image ? { width: image.width, height: image.height } : undefined,
    regions: image ? body.regions : []
  });
  const target = image && !session.state.pending ? extendTarget(text) : '';
  const extendSteps = target ? [{ tool: 'extend', args: { direction: target } }] : null;
  const reply = extendSteps ? {
    result: { type: 'plan', steps: extendSteps, summary: labelOf(extendSteps[0]) }, source: 'rules',
    state: { ...session.state, turns: [...session.state.turns, { role: 'user', text }, { role: 'assistant', text: labelOf(extendSteps[0]) }].slice(-12) }
  } : await dialog.respond(session.state, text, {
    hasImage: Boolean(image),
    gemini: config.geminiKey ? { apiKey: config.geminiKey, timeoutMs: 8_000 } : undefined,
    beforeGemini: () => spendGemini(id)
  });
  session.state = reply.state;

  const result = forWeb(reply.result);
  let answer;
  if (result.type === 'plan') {
    const now = Date.now();
    for (const [planId, plan] of session.plans) if (now - plan.createdAt > PLAN_TTL_MS) session.plans.delete(planId);
    const planId = crypto.randomUUID();
    session.plans.set(planId, { steps: result.steps, createdAt: now });
    const steps = result.steps.map(step => ({ tool: step.tool, label: labelOf(step), estimateUsd: estimateOf(step) }));
    answer = { type: 'plan', planId, summary: result.summary, steps, totalEstimateUsd: Number(steps.reduce((sum, step) => sum + step.estimateUsd, 0).toFixed(4)) };
  } else if (result.type === 'objectEdit') answer = await objectEditReply(id, result.request, image);
  else if (result.type === 'clarify') answer = { type: 'clarify', message: result.question, options: result.options };
  else if (result.type === 'undo') answer = { type: 'undo' };
  else answer = { type: result.type, message: result.text, options: result.options };

  sendJson(res, 200, { ...answer, source: reply.source, note: reply.note, context: contextView(session.state), usage: usageView(id) });
}

/** Run exactly the plan the user approved. Each planId runs once. */
async function apiCopilotRun(req, res, id) {
  const body = await readJson(req, 15 * MB);
  const key = sessionKey(body);
  const session = sessions.get(key);
  const planId = String(body.planId || '');
  const plan = session && session.plans.get(planId);
  if (!plan || Date.now() - plan.createdAt > PLAN_TTL_MS) throw httpError(400, 'Kế hoạch này đã chạy hoặc hết hạn. Hãy gửi lại yêu cầu.');
  let image = body.image ? await decodeImage(body.image) : null;
  if (!image && plan.steps[0].tool !== 'generate') throw httpError(400, 'Cần có ảnh trước.');
  if (!session.plans.delete(planId)) throw httpError(400, 'Kế hoạch này đang chạy.');

  let source = image ? image.dataUri : null;
  const done = [];
  let changed = false;
  let ai;
  let caption = '';
  let svg;
  let failed;
  for (const step of plan.steps) {
    const label = labelOf(step);
    try {
      let result;
      if (step.tool === 'generate') {
        const batch = await generateImages(id, { prompt: step.args.prompt, width: 1024, height: 1024, count: 1 });
        result = batch.images[0];
      } else result = await runTool(id, step.tool, image, step.args);
      if (result.image) { image = await decodeImage(result.image, 2048); changed = true; }
      if (result.source && !done.length) source = result.source; // outpaint: the original placed in its new frame
      if (result.ai) ai = ai || result.ai;
      if (result.text) caption = result.text;
      if (result.svg) svg = result.svg;
      done.push({ label, costUsd: result.costUsd || 0 });
    } catch (error) {
      if (!done.length) { session.plans.set(planId, plan); throw error; } // nothing ran: the user may retry
      failed = { label, error: error.status && error.status < 500 ? error.message : 'Nhà cung cấp báo lỗi ở bước này.' };
      console.log(`[copilot] step failed after ${done.length} ok: ${error.message}`);
      break;
    }
  }
  if (caption) session.state = dialog.setCaption(session.state, caption);
  sendJson(res, 200, {
    image: changed ? image.dataUri : null, ai, source, caption, svg, steps: done, failed,
    costUsd: Number(done.reduce((sum, step) => sum + step.costUsd, 0).toFixed(4)), context: contextView(session.state), usage: usageView(id)
  });
}

async function apiCopilotReset(req, res, id) {
  const body = await readJson(req, 10_000);
  sessions.delete(sessionKey(body));
  sendJson(res, 200, { ok: true, usage: usageView(id) });
}

module.exports = {
  routes: { '/api/copilot': apiCopilot, '/api/copilot/run': apiCopilotRun, '/api/copilot/reset': apiCopilotReset }
};
