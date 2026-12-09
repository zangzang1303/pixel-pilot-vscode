/**
 * API handlers for the four tabs (Sinh ảnh, Chỉnh sửa, Dev Tools, Copilot). Everything reuses
 * the extension's compiled code in out/: RunwareAdapter (cloud mode), ImageProcessor (Sharp),
 * RegionDetector and the Copilot parser/planner, so the web behaves like the VS Code Canvas.
 */
const path = require('path');
const sharp = require('sharp');
const {
  config, httpError, sendJson, readJson, usageView, spendGemini, withRunwareBudget, decodeImage, toDataUri
} = require('./core.cjs');
const { createZip } = require('./zip.cjs');

const out = rel => require(path.join(config.root, 'out', rel));
const { RunwareAdapter, buildRegionInpaintPrompt } = out('services/ai/RunwareAdapter');
const { ImageProcessor } = out('services/image/ImageProcessor');
const { detectRegions, toEnglishInstruction, looksEnglish } = out('services/ai/RegionDetector');
const { parseObjectEditIntent } = out('services/copilot/ObjectEditIntent');
const { RulePlanner } = out('services/planner/RulePlanner');
const { validateFluxRegions } = out('shared/tool-contracts');
const { regionAlphaMask, featherMask, opaqueMask, compositeInsideMask } = out('utils/regionMask');
const { buildIconSet, ICON_PLATFORMS } = out('utils/iconPresets');
const { compressionSummary } = out('utils/compressionSummary');
const { geminiOcr, geminiImageToCode, isCodeGenFramework } = out('services/ai/visionTasks');
const { fetchWithTimeout } = out('utils/fetchWithTimeout');

const MB = 1024 * 1024;
const imageProcessor = new ImageProcessor();
const runware = () => new RunwareAdapter(config.runwareKey);

// Reserve slightly above costs measured on Runware; the real cost is charged afterwards.
const fluxEstimate = side => (side <= 1024 ? 0.004 : side <= 1536 ? 0.015 : 0.03);
const ESTIMATE = { generate: 0.003, removeBackground: 0.004, upscale: 0.01, inpaint: 0.005, style: 0.006, replaceBackground: 0.006, edges: 0.003, caption: 0.003, vectorize: 0.01 };

const STYLE_PRESETS = {
  photorealistic: ', highly detailed, 8k resolution, photorealistic, professional photography, soft lighting',
  pixel: ', pixel art style, 16-bit, vibrant colors, clean sprite sheet aesthetic',
  anime: ', anime masterpiece, Makoto Shinkai style, studio ghibli color palette, high contrast',
  cyberpunk: ', cyberpunk neon lighting, volumetric fog, futuristic city, cinematic composition',
  icon: ', flat vector graphic, clean SVG aesthetic, modern minimalist UI icon, transparent background'
};
const TRANSFER_STYLES = ['anime', '3d_pixar', 'pixel_art', 'cyberpunk', 'oil_painting', 'sketch'];

/** Turn an adapter image output (data URI or https URL) into a PNG data URI. */
async function adapterImage(result) {
  const uri = result.outputImageUri;
  if (!uri) throw new Error('Nhà cung cấp không trả về ảnh.');
  let buffer;
  if (/^https:\/\//i.test(uri)) {
    const response = await fetchWithTimeout(uri, {}, 60_000);
    if (!response.ok) throw new Error(`Không tải được ảnh kết quả (HTTP ${response.status}).`);
    buffer = Buffer.from(await response.arrayBuffer());
  } else {
    const match = /^data:image\/[a-z+.-]+;base64,(.+)$/i.exec(uri);
    if (!match) throw new Error('Định dạng ảnh kết quả không hỗ trợ.');
    buffer = Buffer.from(match[1], 'base64');
  }
  return toDataUri(await sharp(buffer).png().toBuffer());
}

async function english(id, text, kind) {
  const clean = String(text || '').trim();
  if (!clean || looksEnglish(clean) || !config.geminiKey) return clean;
  spendGemini(id);
  return (await toEnglishInstruction(config.geminiKey, clean, kind ? { kind } : {})).instruction;
}

function failIfNot(result) {
  if (!result.success) throw new Error(result.error || 'Không thể hoàn tất thao tác.');
}

// ---------- Sinh ảnh ----------
async function generateImages(id, { prompt, style, width, height, seed, count }) {
  const base = String(prompt || '').trim().slice(0, 600);
  if (!base) throw httpError(400, 'Hãy nhập mô tả ảnh.');
  const englishPrompt = await english(id, base);
  const fullPrompt = englishPrompt + (STYLE_PRESETS[style] || '');
  const w = [512, 768, 1024].includes(Number(width)) ? Number(width) : 1024;
  const h = [512, 576, 768, 1024].includes(Number(height)) ? Number(height) : 1024;
  const n = Math.min(4, Math.max(1, Number(count) || 1));
  const firstSeed = Number.isInteger(seed) && seed >= 0 ? seed : Math.floor(Math.random() * 2147483647);
  const images = [];
  for (let i = 0; i < n; i += 1) {
    const { result, costUsd } = await withRunwareBudget(id, ESTIMATE.generate, 'generate', async () => ({
      result: await runware().generateImage(fullPrompt, { width: w, height: h, seed: firstSeed + i })
    }));
    if (!result.success) {
      if (images.length) break; // keep the images already made
      failIfNot(result);
    }
    images.push({ image: await adapterImage(result), seed: result.seed, costUsd, latencyMs: result.metrics.latencyMs });
  }
  return { images, prompt: fullPrompt };
}

async function apiGenerate(req, res, id) {
  const body = await readJson(req, 1 * MB);
  const result = await generateImages(id, body);
  sendJson(res, 200, { ...result, usage: usageView(id) });
}

// ---------- Chỉnh sửa ----------
async function fluxEdit(id, image, rawRegions, rawInstruction) {
  let regions;
  try { regions = validateFluxRegions(rawRegions); } catch (error) { throw httpError(400, error.message); }
  // Klein expects English; translate Vietnamese object names and the request like the Canvas does.
  const translated = [];
  for (const region of regions) translated.push({ ...region, description: await english(id, region.description, 'object') });
  const instruction = await english(id, String(rawInstruction || '').slice(0, 500));
  const estimate = fluxEstimate(Math.max(image.width, image.height));
  const { result, costUsd } = await withRunwareBudget(id, estimate, `flux ${regions.length} regions`, async () => ({
    result: await runware().editRegions(image.dataUri, translated, instruction)
  }));
  failIfNot(result);
  return {
    image: result.outputImageUri, costUsd, latencyMs: result.metrics.latencyMs, model: 'FLUX.3 Klein',
    sent: `${translated.map(region => `${region.id} (${region.mode}): ${region.description}`).join('; ')}${instruction ? ` · ${instruction}` : ''}`
  };
}

/** Boxes → feathered mask → FLUX.1 inpaint → composite inside the mask (same as the Canvas fallback). */
async function regionInpaint(id, image, rawRegions, rawInstruction) {
  let regions;
  try { regions = validateFluxRegions(rawRegions); } catch (error) { throw httpError(400, error.message); }
  if (regions.some(region => region.mode === 'move')) throw httpError(400, 'Inpaint không di chuyển được đối tượng. Hãy đổi vùng đó sang Sửa hoặc Xoá.');
  const translated = [];
  for (const region of regions) translated.push({ ...region, description: await english(id, region.description, 'object') });
  const instruction = await english(id, String(rawInstruction || '').slice(0, 500));
  const hard = await regionAlphaMask(image.width, image.height, translated.map(region => region.sourceBox));
  const alpha = await featherMask(hard, Math.max(4, Math.round(Math.min(image.width, image.height) * 0.03)));
  const prompt = buildRegionInpaintPrompt(translated, instruction);
  const maskUri = toDataUri(await opaqueMask(alpha));
  const { result, costUsd } = await withRunwareBudget(id, ESTIMATE.inpaint, 'inpaint', async () => ({
    result: await runware().inpaint(image.dataUri, maskUri, prompt)
  }));
  failIfNot(result);
  const raw = Buffer.from((await adapterImage(result)).split(',')[1], 'base64');
  const output = await compositeInsideMask(image.png, raw, alpha);
  return { image: toDataUri(output), costUsd, latencyMs: result.metrics.latencyMs, model: 'FLUX.1 schnell inpaint', sent: prompt };
}

/** One edit-tab tool on the current image. Returns { image?, text?, costUsd, latencyMs, model }. */
async function runTool(id, tool, image, options = {}) {
  const sharpResult = async (label, fn) => {
    const started = Date.now();
    return { image: toDataUri(await sharp(await fn()).png().toBuffer()), costUsd: 0, latencyMs: Date.now() - started, model: label };
  };
  const cloud = async (estimate, label, call, model) => {
    const { result, costUsd } = await withRunwareBudget(id, estimate, label, async () => ({ result: await call() }));
    failIfNot(result);
    return {
      image: result.outputImageUri ? await adapterImage(result) : undefined,
      text: result.textResult, costUsd, latencyMs: result.metrics.latencyMs, model: model || result.metrics.model
    };
  };
  switch (tool) {
    case 'removeBackground':
      return cloud(ESTIMATE.removeBackground, 'removeBackground', () => runware().removeBackground(image.dataUri), 'Runware BiRefNet');
    case 'upscale': {
      const factor = Number(options.factor) === 4 ? 4 : 2;
      // Keep the result at most 2048px so the response stays a reasonable size.
      const small = await decodeImage(image.dataUri, Math.floor(2048 / factor));
      return cloud(ESTIMATE.upscale, `upscale x${factor}`, () => runware().upscale(small.dataUri, factor), `Runware upscale ×${factor}`);
    }
    case 'enhance':
      return sharpResult('Sharp: tăng nét và tương phản (cơ bản)', () => imageProcessor.enhance(image.png, 'clarity'));
    case 'fluxEdit':
      return fluxEdit(id, image, options.regions, options.instruction);
    case 'inpaint':
      return regionInpaint(id, image, options.regions, options.instruction);
    case 'style': {
      const style = TRANSFER_STYLES.includes(options.style) ? options.style : 'anime';
      return cloud(ESTIMATE.style, `style ${style}`, () => runware().styleTransfer(image.dataUri, style));
    }
    case 'replaceBackground': {
      const prompt = await english(id, String(options.prompt || '').slice(0, 300));
      if (!prompt) throw httpError(400, 'Hãy mô tả nền mới.');
      return cloud(ESTIMATE.replaceBackground, 'replaceBackground', () => runware().replaceBackground(image.dataUri, prompt));
    }
    case 'edges':
      return cloud(ESTIMATE.edges, 'edges', () => runware().detectEdges(image.dataUri, 'canny'));
    case 'depth':
      return cloud(ESTIMATE.edges, 'depth', () => runware().detectEdges(image.dataUri, 'depth'));
    case 'caption':
      return cloud(ESTIMATE.caption, 'caption', () => runware().generateCaption(image.dataUri));
    case 'vectorize': {
      const outcome = await cloud(ESTIMATE.vectorize, 'vectorize', () => runware().vectorize(image.dataUri), 'Runware vectorize');
      return { ...outcome, image: undefined, svg: outcome.text && outcome.text.includes('<svg') ? outcome.text : undefined, text: undefined };
    }
    case 'extend': {
      const direction = ['all', 'horizontal', 'vertical'].includes(options.direction) ? options.direction : 'all';
      return sharpResult('Sharp: mở rộng khung bằng viền màu (cơ bản)', () => imageProcessor.extendCanvas(image.png, direction));
    }
    case 'recolor':
      throw httpError(400, 'Đổi màu chọn lọc cần model ONNX chạy trên máy nên chưa có trên web. Hãy dùng FLUX.3: khoanh vùng, chọn Sửa và ghi màu mới.');
    default:
      throw httpError(400, 'Công cụ không hỗ trợ.');
  }
}

async function apiTool(req, res, id) {
  const body = await readJson(req, 15 * MB);
  const image = await decodeImage(body.image);
  const result = await runTool(id, String(body.tool || ''), image, body.options || {});
  sendJson(res, 200, { ...result, source: image.dataUri, usage: usageView(id) });
}

async function apiDetect(req, res, id) {
  const body = await readJson(req, 15 * MB);
  const query = String(body.query || '').trim().slice(0, 200);
  if (!query) throw httpError(400, 'Hãy nhập đối tượng cần tìm.');
  const image = await decodeImage(body.image);
  spendGemini(id);
  const result = await detectRegions(config.geminiKey, image.png, 'image/png', query);
  sendJson(res, 200, { regions: result.regions, latencyMs: result.latencyMs, usage: usageView(id) });
}

// ---------- Dev Tools (Sharp is free; OCR and Image→Code use Gemini) ----------
const DEV_MAX_SIDE = 4096;
async function compressOne(image, { format, quality, maxWidth }) {
  const fmt = ['webp', 'avif', 'jpeg', 'png'].includes(format) ? format : 'webp';
  const q = Number.isInteger(quality) ? Math.min(100, Math.max(30, quality)) : 80;
  const width = Number.isInteger(maxWidth) && maxWidth > 0 ? Math.min(maxWidth, DEV_MAX_SIDE) : undefined;
  // JPEG has no alpha: flatten transparent pixels onto white instead of Sharp's default black.
  const source = fmt === 'jpeg' ? await sharp(image.png).flatten({ background: '#ffffff' }).toBuffer() : image.png;
  const buffer = await imageProcessor.processImage(source, { format: fmt, quality: q, width });
  const mime = { webp: 'image/webp', avif: 'image/avif', jpeg: 'image/jpeg', png: 'image/png' }[fmt];
  return { buffer, mime, ext: fmt === 'jpeg' ? 'jpg' : fmt, format: fmt, quality: q };
}

async function apiCompress(req, res, id) {
  const body = await readJson(req, 25 * MB);
  const image = await decodeImage(body.image, DEV_MAX_SIDE);
  const result = await compressOne(image, body);
  const meta = await sharp(result.buffer).metadata();
  sendJson(res, 200, {
    file: toDataUri(result.buffer, result.mime), fileName: `pixel-pilot.${result.ext}`,
    beforeBytes: image.originalBytes, afterBytes: result.buffer.length, width: meta.width, height: meta.height,
    summary: compressionSummary(image.originalBytes, result.buffer.length), usage: usageView(id)
  });
}

async function apiIcons(req, res, id) {
  const body = await readJson(req, 25 * MB);
  const platform = ICON_PLATFORMS.includes(body.platform) ? body.platform : 'web';
  const image = await decodeImage(body.image, DEV_MAX_SIDE);
  const set = await buildIconSet(image.png, platform, String(body.appName || 'App').slice(0, 40));
  const zip = createZip(set.files);
  sendJson(res, 200, {
    zip: `data:application/zip;base64,${zip.toString('base64')}`, fileName: `icons-${platform}.zip`,
    files: set.files.map(file => file.path), htmlSnippet: set.htmlSnippet || '', usage: usageView(id)
  });
}

async function apiOcr(req, res, id) {
  const body = await readJson(req, 25 * MB);
  const image = await decodeImage(body.image, 2048);
  spendGemini(id);
  const result = await geminiOcr(config.geminiKey, image.png, 'image/png');
  sendJson(res, 200, { text: result.fullText, lines: result.lines.length, usage: usageView(id) });
}

async function apiCode(req, res, id) {
  const body = await readJson(req, 25 * MB);
  const framework = isCodeGenFramework(body.framework) ? body.framework : 'react-tailwind';
  const image = await decodeImage(body.image, 2048);
  spendGemini(id);
  const result = await geminiImageToCode(config.geminiKey, image.png, 'image/png', framework);
  sendJson(res, 200, { ...result, usage: usageView(id) });
}

async function apiBatch(req, res, id) {
  const body = await readJson(req, 40 * MB);
  const files = Array.isArray(body.files) ? body.files.slice(0, 10) : [];
  if (!files.length) throw httpError(400, 'Hãy chọn ít nhất một ảnh.');
  const outputs = [];
  const manifest = [];
  for (const [index, file] of files.entries()) {
    const name = String(file.name || `anh-${index + 1}`).replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/\.[^.]+$/, '').slice(0, 60) || `anh-${index + 1}`;
    try {
      const image = await decodeImage(file.image, DEV_MAX_SIDE);
      const result = await compressOne(image, body);
      outputs.push({ path: `${name}.${result.ext}`, buffer: result.buffer });
      manifest.push({ input: file.name, output: `${name}.${result.ext}`, beforeBytes: image.originalBytes, afterBytes: result.buffer.length, status: 'ok' });
    } catch (error) {
      manifest.push({ input: file.name, status: 'error', error: error.message });
    }
  }
  outputs.push({ path: 'manifest.json', buffer: Buffer.from(JSON.stringify({ createdAt: new Date().toISOString(), format: body.format, quality: body.quality, items: manifest }, null, 2)) });
  const zip = createZip(outputs);
  sendJson(res, 200, { zip: `data:application/zip;base64,${zip.toString('base64')}`, fileName: 'batch-nen-anh.zip', manifest, usage: usageView(id) });
}

// ---------- Copilot ----------
const STEP_LABELS = { removeBackground: 'Tách nền (Runware BiRefNet)', upscale: 'Phóng to', generate: 'Sinh ảnh mới (FLUX.1 schnell)', caption: 'Mô tả ảnh' };
const RECOLOR_TARGETS = { clothes: 'clothes', hair: 'hair', shirt: 'shirt', car: 'car', wall: 'wall', sky: 'sky', background: 'background' };

/** Map the extension's rule plan onto tools the web demo can run. */
function webPlan(text, hasImage) {
  const plan = RulePlanner.plan(text, hasImage ? { currentImageId: 'web' } : {});
  const steps = [];
  const unsupported = [];
  for (const step of plan.steps) {
    if (step.toolName === 'image.remove_background') steps.push({ tool: 'removeBackground', options: {} });
    else if (step.toolName === 'upscale_image') steps.push({ tool: 'upscale', options: { factor: step.args.factor === 4 ? 4 : 2 } });
    else if (step.toolName === 'image.generate') steps.push({ tool: 'generate', options: { prompt: step.args.prompt, width: step.args.width, height: step.args.height } });
    else if (step.toolName === 'image.analyze') steps.push({ tool: 'caption', options: {} });
    else unsupported.push(step);
  }
  return { plan, steps, unsupported };
}
const stepEstimate = step => ESTIMATE[step.tool] || 0.005;
const describeStep = step => `${STEP_LABELS[step.tool] || step.tool}${step.tool === 'upscale' ? ` ×${step.options.factor}` : ''}${step.tool === 'generate' ? `: "${step.options.prompt}"` : ''}`;

async function proposeObjectEdit(id, image, intent, text) {
  spendGemini(id);
  const found = await detectRegions(config.geminiKey, image.png, 'image/png', intent.object);
  const instruction = intent.mode === 'remove' ? '' : await english(id, text);
  return { type: 'regions', intent, regions: found.regions, instruction, latencyMs: found.latencyMs };
}

async function apiCopilot(req, res, id) {
  const body = await readJson(req, 15 * MB);
  const text = String(body.text || '').trim().slice(0, 400);
  if (!text) throw httpError(400, 'Hãy nhập yêu cầu.');
  const image = body.image ? await decodeImage(body.image) : null;

  const intent = parseObjectEditIntent(text);
  if (intent && image) { sendJson(res, 200, { ...(await proposeObjectEdit(id, image, intent, text)), usage: usageView(id) }); return; }

  const { plan, steps, unsupported } = webPlan(text, Boolean(image));
  const recolor = unsupported.find(step => step.toolName === 'image.recolor');
  if (recolor && image) {
    // Local ONNX recolor is not on the web: find the object with Gemini and edit it with FLUX instead.
    const object = RECOLOR_TARGETS[recolor.args.target] || String(recolor.args.target || 'object');
    sendJson(res, 200, { ...(await proposeObjectEdit(id, image, { mode: 'edit', object, instruction: text }, text)), note: 'Đổi màu chạy bằng FLUX.3 trên web.', usage: usageView(id) });
    return;
  }
  if (steps.length) {
    const needsImage = steps.some(step => step.tool !== 'generate');
    if (needsImage && !image) { sendJson(res, 200, { type: 'chat', message: 'Hãy mở hoặc sinh một ảnh trước, rồi gửi lại yêu cầu này.', usage: usageView(id) }); return; }
    sendJson(res, 200, {
      type: 'plan', summary: plan.summary,
      steps: steps.map(step => ({ ...step, label: describeStep(step), estimateUsd: stepEstimate(step) })),
      totalEstimateUsd: Number(steps.reduce((sum, step) => sum + stepEstimate(step), 0).toFixed(4)),
      skipped: unsupported.map(step => step.toolName), usage: usageView(id)
    });
    return;
  }
  if (unsupported.some(step => step.toolName === 'image.inpaint')) {
    sendJson(res, 200, { type: 'chat', message: 'Hãy khoanh vùng cần sửa trên ảnh ở tab Chỉnh sửa (FLUX.3 hoặc Inpaint), hoặc gõ rõ đối tượng, ví dụ "xoá cái đèn".', usage: usageView(id) });
    return;
  }
  sendJson(res, 200, { type: 'chat', message: chatReply(plan), usage: usageView(id) });
}

function chatReply(plan) {
  if (/không hợp lệ|vi phạm/.test(plan.summary)) return 'Mình không thực hiện yêu cầu này. Mình chỉ giúp sinh và chỉnh sửa ảnh.';
  return 'Mình có thể: sinh ảnh ("tạo ảnh con mèo phi hành gia"), tách nền, phóng to 2x/4x, mô tả ảnh, '
    + 'hoặc sửa/xoá/di chuyển một đối tượng ("xoá cái đèn", "đổi chiếc ghế sang màu vàng", "di chuyển cái cốc sang phải").';
}

/** Re-plan on the server (never trust steps from the browser), then run the steps in order. */
async function apiCopilotRun(req, res, id) {
  const body = await readJson(req, 15 * MB);
  const text = String(body.text || '').trim().slice(0, 400);
  let image = body.image ? await decodeImage(body.image) : null;
  const { steps } = webPlan(text, Boolean(image));
  if (!steps.length) throw httpError(400, 'Không có bước nào để chạy.');
  const source = image ? image.dataUri : null;
  const done = [];
  let caption = '';
  let total = 0;
  for (const step of steps) {
    if (step.tool === 'generate') {
      const result = await generateImages(id, { prompt: step.options.prompt, width: step.options.width, height: step.options.height, count: 1 });
      image = await decodeImage(result.images[0].image);
      total += result.images[0].costUsd;
      done.push({ label: describeStep(step), costUsd: result.images[0].costUsd });
      continue;
    }
    if (!image) throw httpError(400, 'Cần có ảnh trước.');
    const result = await runTool(id, step.tool, image, step.options);
    total += result.costUsd || 0;
    done.push({ label: describeStep(step), costUsd: result.costUsd || 0 });
    if (result.text) caption = result.text;
    if (result.image) image = await decodeImage(result.image, 2048);
  }
  sendJson(res, 200, { image: image ? image.dataUri : null, source, caption, steps: done, costUsd: Number(total.toFixed(4)), usage: usageView(id) });
}

module.exports = {
  routes: {
    '/api/generate': apiGenerate,
    '/api/tool': apiTool,
    '/api/detect': apiDetect,
    '/api/compress': apiCompress,
    '/api/icons': apiIcons,
    '/api/ocr': apiOcr,
    '/api/code': apiCode,
    '/api/batch': apiBatch,
    '/api/copilot': apiCopilot,
    '/api/copilot/run': apiCopilotRun
  },
  // Kept for the older single-purpose route used by the first web demo.
  legacyEdit: async (req, res, id) => {
    const body = await readJson(req, 15 * MB);
    const image = await decodeImage(body.image);
    const result = await fluxEdit(id, image, body.regions, body.instruction);
    sendJson(res, 200, { ...result, source: image.dataUri, usage: usageView(id) });
  }
};
