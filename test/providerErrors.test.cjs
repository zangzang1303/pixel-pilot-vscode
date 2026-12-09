const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { describeProviderError } = require('../out/utils/providerErrors');
const { regionAlphaMask, opaqueMask } = require('../out/utils/regionMask');
const { buildRegionInpaintPrompt } = require('../out/services/ai/RunwareAdapter');

test('provider errors map to friendly Vietnamese messages with a next step', () => {
  const blocked = describeProviderError(new Error('Runware HTTP 400: External inference tasks require a paid invoice or at least $5 credit. Please add your credit card'));
  assert.equal(blocked.code, 'runware_external_blocked');
  assert.equal(blocked.action, 'useInpaintFallback');
  assert.match(blocked.detail, /paid invoice/);

  assert.equal(describeProviderError('Insufficient credits, this request requires a minimum balance of 0.16 credits.').code, 'runware_insufficient_credits');
  const key = describeProviderError('Chưa cấu hình Runware API Key. Hãy nhập API Key');
  assert.equal(key.code, 'missing_or_invalid_key');
  assert.equal(key.action, 'openApiKeyPrompt');
  assert.equal(describeProviderError('Gemini HTTP 429: RESOURCE_EXHAUSTED').code, 'rate_limited');
  const offline = describeProviderError('connect ECONNREFUSED 127.0.0.1:8188');
  assert.equal(offline.code, 'local_server_offline');
  assert.equal(offline.action, 'diagnoseSetup');
  // ComfyUIAdapter's own "not ready" error gets the same Setup Doctor action instead of "unknown".
  const notReady = describeProviderError(new Error('ComfyUI hoặc model Stable Diffusion 1.5 chưa sẵn sàng'));
  assert.equal(notReady.code, 'local_server_offline');
  assert.equal(notReady.action, 'diagnoseSetup');
  assert.equal(describeProviderError('FLUX region edit is unavailable while Pixel Pilot offline mode is enabled.').code, 'offline_mode');
  assert.equal(describeProviderError('Cloud operation was not approved.').code, 'consent_denied');
  const unknown = describeProviderError('Something odd');
  assert.equal(unknown.code, 'unknown');
  assert.equal(unknown.message, 'Something odd');
});

test('region masks cover only the padded boxes and convert to opaque black/white', async () => {
  const mask = await regionAlphaMask(200, 100, [[0, 0, 500, 500]], 0);
  const { data, info } = await sharp(mask).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alphaAt = (x, y) => data[(y * info.width + x) * info.channels + 3];
  assert.equal(info.width, 200);
  assert.equal(info.height, 100);
  assert.equal(alphaAt(10, 10), 255, 'inside the box is editable');
  assert.equal(alphaAt(150, 80), 0, 'outside the box stays transparent');
  const opaque = await sharp(await opaqueMask(mask)).raw().toBuffer({ resolveWithObject: true });
  const pixel = (x, y) => opaque.data[(y * opaque.info.width + x) * opaque.info.channels];
  assert.equal(pixel(10, 10), 255);
  assert.equal(pixel(150, 80), 0);
});

test('region inpaint prompt names edits and removals but never moves', () => {
  const prompt = buildRegionInpaintPrompt([
    { id: 'a', mode: 'edit', description: 'white shirt', sourceBox: [0, 0, 10, 10] },
    { id: 'b', mode: 'remove', description: 'logo', sourceBox: [0, 0, 10, 10] }
  ], 'Make it a red ao dai');
  assert.match(prompt, /^Make it a red ao dai \(in place of the white shirt\)/);
  assert.match(prompt, /where the logo was, nothing there/);
});
