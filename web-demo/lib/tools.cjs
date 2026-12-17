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
const { keepOutsideRegions, outpaintLayout, withOverscan, outpaintCanvas, outpaintKeep, finishOutpaint, describePrompt, outpaintPrompt } = require('./imaging.cjs');
const { checkEdit, extensionLooksGood } = require('./check.cjs');

const out = rel => require(path.join(config.root, 'out', rel));
const { RunwareAdapter, buildRegionInpaintPrompt } = out('services/ai/RunwareAdapter');
const { ImageProcessor } = out('services/image/ImageProcessor');
const { detectRegions, toEnglishInstruction, looksEnglish } = out('services/ai/RegionDetector');
const { validateFluxRegions } = out('shared/tool-contracts');
const { regionAlphaMask, featherMask, opaqueMask, compositeInsideMask } = out('utils/regionMask');
const { buildIconSet, ICON_PLATFORMS } = out('utils/iconPresets');
const { compressionSummary } = out('utils/compressionSummary');
const { geminiOcr, geminiImageToCode, isCodeGenFramework } = out('services/ai/visionTasks');
const { postGemini, geminiText } = out('services/ai/geminiConfig');
const { fetchWithTimeout } = out('utils/fetchWithTimeout');

const MB = 1024 * 1024;
const imageProcessor = new ImageProcessor();
const runware = () => new RunwareAdapter(config.runwareKey);

// Reserve slightly above costs measured on Runware; the real cost is charged afterwards.
const fluxEstimate = side => (side <= 1024 ? 0.004 : side <= 1536 ? 0.015 : 0.03);
const ESTIMATE = { generate: 0.003, removeBackground: 0.004, upscale: 0.01, inpaint: 0.005, style: 0.006, replaceBackground: 0.006, edges: 0.003, caption: 0.003, vectorize: 0.01, extend: 0.006 };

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
  // FLUX mostly ignores Vietnamese: sending it untranslated costs money and returns the wrong picture.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    spendGemini(id);
    const { instruction, translated } = await toEnglishInstruction(config.geminiKey, clean, kind ? { kind } : {});
    if (translated) return instruction;
  }
  throw httpError(503, 'Gemini đang quá tải nên chưa dịch được yêu cầu sang tiếng Anh. Chưa tốn phí, hãy thử lại sau ít phút hoặc viết bằng tiếng Anh.');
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
    images.push({ image: await adapterImage(result), ai: 'generated', seed: result.seed, costUsd, latencyMs: result.metrics.latencyMs });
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
  // Klein repaints the whole frame. Put the visitor's own pixels back outside the boxes and also return the
  // untouched model output, so the page can switch between the two without another paid run.
  const raw = Buffer.from((await adapterImage(result)).split(',')[1], 'base64');
  const kept = await keepOutsideRegions(image.png, raw, regions);
  return {
    image: toDataUri(kept.png), rawImage: toDataUri(raw), outsidePct: kept.outsidePct, changedPct: kept.changedPct,
    ai: 'edited', costUsd, latencyMs: result.metrics.latencyMs, model: 'FLUX.3 Klein',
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
  return { image: toDataUri(output), ai: 'edited', costUsd, latencyMs: result.metrics.latencyMs, model: 'FLUX.1 schnell inpaint', sent: prompt };
}

const OUTPAINT_MAX_SIDE = 1536;
const OUTPAINT_TRIES = 3;
const OUTPAINT_PATIENCE_MS = 35_000; // per direction, once there is something usable to show

/** What should appear beyond the edges. Optional: without Gemini the prompt stays general. */
async function describeSurroundings(id, png, layout) {
  try {
    spendGemini(id);
    const picture = await sharp(png).flatten({ background: '#ffffff' }).resize({ width: 768, height: 768, fit: 'inside', withoutEnlargement: true }).jpeg().toBuffer();
    const { json } = await postGemini(config.geminiKey, {
      contents: [{ parts: [{ text: describePrompt(layout) }, { inlineData: { mimeType: 'image/jpeg', data: picture.toString('base64') } }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0 }
    }, { label: 'Gemini surroundings', timeoutMs: 12_000, signal: AbortSignal.timeout(12_000) });
    return JSON.parse(geminiText(json));
  } catch { return null; }
}

/**
 * Paint new scenery around the picture. The original pixels are pasted back, only their edge is blended.
 * Each result is measured (moved picture, leftover blur, visible seam); a bad one is retried.
 */
async function outpaint(id, image, target) {
  // Growing all four sides at once makes Klein zoom in (seen in every live trial), so that takes two rounds.
  // The short direction goes first: very wide or tall canvases make the model zoom too.
  const passes = target !== 'all' ? [target] : image.width >= image.height ? ['vertical', 'horizontal'] : ['horizontal', 'vertical'];
  outpaintLayout(image.width, image.height, target); // reject a bad target before paying
  let current = image.png;
  let costUsd = 0;
  let latencyMs = 0;
  let warning = '';
  const place = { left: 0, top: 0 }; // where the visitor's picture sits in the result
  for (const pass of passes) {
    const size = await sharp(current).metadata();
    const layout = outpaintLayout(size.width, size.height, pass);
    const wide = withOverscan(layout);
    const canvas = toDataUri(await outpaintCanvas(current, wide));
    const prompt = outpaintPrompt(layout, await describeSurroundings(id, current, layout));
    let best = null;
    const started = Date.now();
    for (let attempt = 0; attempt < OUTPAINT_TRIES && !(best && (best.clean || Date.now() - started > OUTPAINT_PATIENCE_MS)); attempt += 1) {
      let run;
      try {
        run = await withRunwareBudget(id, ESTIMATE.extend, `outpaint ${pass}`, async () => ({
          // Pinning the picture stops zooming but tends to leave a visible panel, so it alternates.
          result: await runware().redrawWithKlein(canvas, prompt, { maxSide: OUTPAINT_MAX_SIDE, keep: attempt % 2 ? outpaintKeep(wide, size.width, size.height) : undefined })
        }));
        failIfNot(run.result);
      } catch (error) {
        if (best || current !== image.png) break; // keep what is already paid for
        throw error;
      }
      costUsd += run.costUsd;
      latencyMs += run.result.metrics.latencyMs;
      const finished = await finishOutpaint(current, Buffer.from((await adapterImage(run.result)).split(',')[1], 'base64'), wide, layout);
      // Measured first (free); a long straight edge beside the picture can be a door frame,
      // so Gemini decides there. Above or below, live trials showed only real seams, which Gemini sometimes let pass.
      let clean = finished.usable && finished.filled && !finished.suspicious;
      if (!clean && layout.left && finished.usable && finished.filled) {
        try { spendGemini(id); clean = await extensionLooksGood(config.geminiKey, finished.png); } catch { /* no second opinion: try again */ }
      }
      console.log(`[outpaint] ${pass} #${attempt + 1} usable=${finished.usable} seam=${finished.seam} detail=${finished.detail} clean=${clean}`);
      const flaw = result => (result.clean ? 0 : 1) + (result.filled ? 0 : 1) + result.seam / 10;
      const candidate = { ...finished, clean };
      if (candidate.usable && (!best || flaw(candidate) < flaw(best))) best = candidate;
    }
    if (!best) {
      if (current === image.png) throw httpError(422, `Model vẽ lệch so với ảnh gốc ở cả ${OUTPAINT_TRIES} lần thử nên kết quả bị loại (vẫn tốn khoảng $0.01). Hãy thử hướng hoặc tỉ lệ khác.`);
      warning = `Mới nới được ${pass === 'vertical' ? 'hai bên: chiều dọc' : 'trên và dưới: chiều ngang'} bị lệch ở mọi lần thử nên đã bỏ.`;
      break;
    }
    if (!best.clean) warning = 'Còn thấy vết nối hoặc phần mờ ở cảnh mới sau khi đã thử lại. Hãy xem kỹ trước khi áp dụng.';
    current = best.png;
    place.left += layout.left;
    place.top += layout.top;
  }
  const size = await sharp(current).metadata();
  // Same frame as the result, so the before/after slider lines up.
  const source = await sharp({ create: { width: size.width, height: size.height, channels: 3, background: '#2a2d3a' } }).composite([{ input: image.png, ...place }]).png().toBuffer();
  return { image: toDataUri(current), source: toDataUri(source), ai: 'edited', warning, costUsd, latencyMs, model: 'FLUX.3 Klein (vẽ tiếp khung)' };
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
    case 'enhance': {
      const strength = ['light', 'strong'].includes(options.strength) ? options.strength : 'normal';
      const label = { light: 'nhẹ', normal: 'cơ bản', strong: 'mạnh' }[strength];
      return sharpResult(`Sharp: tăng nét và tương phản (${label})`, () => imageProcessor.enhance(image.png, 'clarity', strength));
    }
    case 'fluxEdit':
      return fluxEdit(id, image, options.regions, options.instruction);
    case 'inpaint':
      return regionInpaint(id, image, options.regions, options.instruction);
    case 'style': {
      const style = TRANSFER_STYLES.includes(options.style) ? options.style : 'anime';
      return { ...await cloud(ESTIMATE.style, `style ${style}`, () => runware().styleTransfer(image.dataUri, style)), ai: 'edited' };
    }
    case 'replaceBackground': {
      const prompt = await english(id, String(options.prompt || '').slice(0, 300));
      if (!prompt) throw httpError(400, 'Hãy mô tả nền mới.');
      return { ...await cloud(ESTIMATE.replaceBackground, 'replaceBackground', () => runware().replaceBackground(image.dataUri, prompt)), ai: 'edited' };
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
      const direction = String(options.direction || 'all');
      if (options.fill !== 'border') return outpaint(id, image, direction);
      const simple = ['all', 'horizontal', 'vertical'].includes(direction) ? direction : 'all';
      return sharpResult('Sharp: mở rộng khung bằng viền màu (cơ bản)', () => imageProcessor.extendCanvas(image.png, simple));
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
  sendJson(res, 200, { source: image.dataUri, ...result, usage: usageView(id) });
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

/** Gemini compares before and after and says, per region, whether the request was met. */
async function apiCheck(req, res, id) {
  const body = await readJson(req, 25 * MB);
  let regions;
  try { regions = validateFluxRegions(body.regions); } catch (error) { throw httpError(400, error.message); }
  const before = await decodeImage(body.before);
  const after = await decodeImage(body.after);
  spendGemini(id);
  let result;
  try { result = await checkEdit(config.geminiKey, before.png, after.png, regions, String(body.instruction || '').slice(0, 500), { signal: AbortSignal.timeout(40_000) }); } catch (error) {
    console.log(`[check] ${error.message}`);
    throw httpError(503, 'Gemini đang bận. Kết quả sửa ảnh vẫn dùng được, bạn hãy tự xem lại trước khi áp dụng.');
  }
  sendJson(res, 200, { ...result, usage: usageView(id) });
}

// ---------- Dev Tools (Sharp is free; OCR and Image→Code use Gemini) ----------
const DEV_MAX_SIDE = 4096;
async function compressOne(image, { format, quality, maxWidth }) {
  const fmt = ['webp', 'avif', 'jpeg', 'png'].includes(format) ? format : 'webp';
  const q = Number.isInteger(quality) ? Math.min(100, Math.max(30, quality)) : 80;
  const width = Number.isInteger(maxWidth) && maxWidth > 0 ? Math.min(maxWidth, DEV_MAX_SIDE) : undefined;
  const mime = { webp: 'image/webp', avif: 'image/avif', jpeg: 'image/jpeg', png: 'image/png' };
  const before = await sharp(image.original).metadata();
  let pipeline = sharp(image.png);
  if (width) pipeline = pipeline.resize({ width, withoutEnlargement: true });
  // JPEG has no alpha: flatten transparent pixels onto white instead of Sharp's default black.
  if (fmt === 'jpeg') pipeline = pipeline.flatten({ background: '#ffffff' });
  // Keep the AI provenance note (XMP) that the page wrote into the source file.
  if (before.xmp && before.xmp.length < 64 * 1024 && before.xmp.includes('digitalsourcetype')) pipeline = pipeline.withXmp(before.xmp.toString('utf8'));
  const encode = { webp: { quality: q, effort: 4 }, avif: { quality: q, effort: 4 }, jpeg: { quality: q, mozjpeg: true }, png: { quality: q, compressionLevel: 9 } };
  const buffer = await pipeline[fmt](encode[fmt]).toBuffer();
  // Already well-compressed pictures can grow when re-encoded: then the original file is the better answer.
  const shrunk = width && before.width > width;
  if (!shrunk && buffer.length >= image.original.length && mime[before.format]) {
    return { buffer: image.original, mime: mime[before.format], ext: before.format === 'jpeg' ? 'jpg' : before.format, format: before.format, quality: q, kept: true };
  }
  return { buffer, mime: mime[fmt], ext: fmt === 'jpeg' ? 'jpg' : fmt, format: fmt, quality: q, kept: false };
}

async function apiCompress(req, res, id) {
  const body = await readJson(req, 25 * MB);
  const image = await decodeImage(body.image, DEV_MAX_SIDE);
  const result = await compressOne(image, body);
  const meta = await sharp(result.buffer).metadata();
  sendJson(res, 200, {
    file: toDataUri(result.buffer, result.mime), fileName: `pixel-pilot.${result.ext}`,
    beforeBytes: image.originalBytes, afterBytes: result.buffer.length, width: meta.width, height: meta.height,
    kept: result.kept,
    summary: result.kept ? `Giữ nguyên tệp gốc: nén lại sang ${body.format || 'webp'} sẽ không nhỏ hơn` : compressionSummary(image.originalBytes, result.buffer.length), usage: usageView(id)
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
      manifest.push({ input: file.name, output: `${name}.${result.ext}`, beforeBytes: image.originalBytes, afterBytes: result.buffer.length, status: 'ok', keptOriginal: result.kept });
    } catch (error) {
      manifest.push({ input: file.name, status: 'error', error: error.message });
    }
  }
  outputs.push({ path: 'manifest.json', buffer: Buffer.from(JSON.stringify({ createdAt: new Date().toISOString(), format: body.format, quality: body.quality, items: manifest }, null, 2)) });
  const zip = createZip(outputs);
  sendJson(res, 200, { zip: `data:application/zip;base64,${zip.toString('base64')}`, fileName: 'batch-nen-anh.zip', manifest, usage: usageView(id) });
}

module.exports = {
  routes: {
    '/api/generate': apiGenerate,
    '/api/tool': apiTool,
    '/api/detect': apiDetect,
    '/api/check': apiCheck,
    '/api/compress': apiCompress,
    '/api/icons': apiIcons,
    '/api/ocr': apiOcr,
    '/api/code': apiCode,
    '/api/batch': apiBatch
  },
  // Shared with the Copilot routes (lib/copilot.cjs).
  runTool, generateImages, english, ESTIMATE, MB,
  // Kept for the older single-purpose route used by the first web demo.
  legacyEdit: async (req, res, id) => {
    const body = await readJson(req, 15 * MB);
    const image = await decodeImage(body.image);
    const result = await fluxEdit(id, image, body.regions, body.instruction);
    sendJson(res, 200, { source: image.dataUri, ...result, usage: usageView(id) });
  }
};
