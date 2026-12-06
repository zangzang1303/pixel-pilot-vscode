const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { PreviewService } = require('../out/services/session/PreviewService');
const { stageCanvasImagePreview } = require('../out/services/session/CanvasPreviewStageService');

const target = { sessionId: 'session-1', parentId: 'node-1' };
const makeImage = () => sharp({ create: { width: 24, height: 16, channels: 4, background: '#336699' } }).png().toBuffer();

test('staging an image only publishes a preview; apply commits once and discard commits nothing', async () => {
  const previews = new PreviewService();
  const image = await makeImage();
  const input = { previewId: 'preview-1', target, action: 'upscale', output: image, fileName: 'upscaled.png',
    options: { provider: 'sharp', model: 'Sharp Lanczos3', latencyMs: 1250 }, sourceRevision: 'node-1',
    originalUrl: 'data:image/png;base64,source' };
  const event = await stageCanvasImagePreview(previews, input);
  assert.equal(event.command, 'previewReady');
  assert.equal(event.planId, 'preview-1');
  assert.match(event.operationLabel, /Phóng to · Sharp Lanczos3 · 1\.3s · \$0/);
  assert.equal(previews.get('preview-1').payload.output, image);
  assert.ok(Buffer.from(event.previewUrl.split(',')[1], 'base64').equals(image));

  let commits = 0;
  const commit = async () => { commits++; return { savedPath: 'upscaled.png' }; };
  assert.equal(commits, 0);
  const first = await previews.apply('preview-1', () => 'node-1', commit);
  const second = await previews.apply('preview-1', () => 'node-1', commit);
  assert.equal(first.status, 'applied');
  assert.deepEqual(second, first);
  assert.equal(commits, 1);

  await stageCanvasImagePreview(previews, { ...input, previewId: 'preview-2' });
  assert.equal(previews.discard('preview-2'), true);
  assert.equal((await previews.apply('preview-2', () => 'node-1', commit)).status, 'expired');
  assert.equal(commits, 1);
});

test('SVG keeps the vector output while CompareView receives a PNG; cancellation stages nothing', async () => {
  const previews = new PreviewService();
  const png = await makeImage();
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="16"><rect width="24" height="16" fill="blue"/></svg>');
  const input = { previewId: 'svg-preview', target, action: 'vectorize', output: svg, preview: png,
    fileName: 'icon.svg', options: { provider: 'sharp', model: 'SVG tracer' },
    sourceRevision: 'node-1', originalUrl: 'data:image/png;base64,source' };
  const event = await stageCanvasImagePreview(previews, input);
  assert.ok(event.previewUrl.startsWith('data:image/png;base64,'));
  assert.equal(previews.get('svg-preview').payload.output, svg);
  assert.equal(previews.get('svg-preview').payload.preview, png);

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => stageCanvasImagePreview(previews, { ...input, previewId: 'cancelled', signal: controller.signal }), /cancelled/i);
  assert.equal(previews.get('cancelled'), undefined);
});
