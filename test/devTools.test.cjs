const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { encodeIco, buildIconSet } = require('../out/utils/iconPresets');
const { compressionSummary, formatBytes } = require('../out/utils/compressionSummary');
const { buildFluxRegionPrompt } = require('../out/services/ai/RunwareAdapter');

const square = () => sharp({ create: { width: 600, height: 600, channels: 4, background: { r: 20, g: 120, b: 200, alpha: 0.5 } } }).png().toBuffer();

test('ICO container has a valid header and one PNG entry per size', async () => {
  const pngs = [];
  for (const size of [16, 32, 48]) pngs.push({ size, buffer: await sharp(await square()).resize(size, size).png().toBuffer() });
  const ico = encodeIco(pngs);
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);
  for (let i = 0; i < 3; i++) {
    const entry = 6 + i * 16;
    assert.equal(ico[entry], pngs[i].size);
    const length = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    assert.equal(length, pngs[i].buffer.length);
    assert.ok(ico.subarray(offset, offset + length).equals(pngs[i].buffer));
  }
});

test('icon presets produce the files each platform expects', async () => {
  const input = await square();
  const web = await buildIconSet(input, 'web', 'Demo App');
  const webPaths = web.files.map(file => file.path.replace('web/', ''));
  for (const expected of ['favicon.ico', 'apple-touch-icon.png', 'android-chrome-192x192.png', 'android-chrome-512x512.png', 'site.webmanifest']) {
    assert.ok(webPaths.includes(expected), `missing ${expected}`);
  }
  assert.match(web.htmlSnippet, /favicon\.ico/);
  const manifest = JSON.parse(web.files.find(file => file.path === 'web/site.webmanifest').buffer.toString('utf8'));
  assert.equal(manifest.name, 'Demo App');
  const touch = await sharp(web.files.find(file => file.path === 'web/apple-touch-icon.png').buffer).metadata();
  assert.equal(touch.width, 180);
  assert.equal(touch.hasAlpha, false);

  const ios = await buildIconSet(input, 'ios');
  const contents = ios.files.find(file => file.path.endsWith('Contents.json'));
  assert.ok(contents);
  for (const image of JSON.parse(contents.buffer.toString('utf8')).images) {
    assert.ok(ios.files.some(file => file.path.endsWith(image.filename)), `Contents.json names missing ${image.filename}`);
  }
  const android = await buildIconSet(input, 'android');
  assert.ok(android.files.some(file => file.path.includes('mipmap-xxxhdpi')));
  const all = await buildIconSet(input, 'all');
  assert.equal(all.files.length, web.files.length + ios.files.length + android.files.length);
  assert.ok(all.files.every(file => !file.path.includes('..') && !file.path.startsWith('/')));
});

test('compression summary reports sizes and relative change', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(compressionSummary(1024 * 1024, 256 * 1024), '1.00 MB → 256.0 KB (−75%)');
  assert.match(compressionSummary(1000, 1200), /\(\+20%\)$/);
  assert.match(compressionSummary(0, 10), /±0%/);
});

test('Klein prompt describes the finished picture for every mode', () => {
  const prompt = buildFluxRegionPrompt([
    { id: 'chair', description: 'armchair', mode: 'edit', sourceBox: [1, 1, 2, 2] },
    { id: 'cup', description: 'cup', mode: 'move', sourceBox: [1, 1, 2, 2], targetBox: [3, 3, 4, 4] },
    { id: 'lamp', description: 'lamp', mode: 'remove', sourceBox: [5, 5, 6, 6] }
  ], 'Make the armchair yellow.');
  for (const id of ['<chair>', '<cup>', '<lamp>']) assert.ok(prompt.includes(id), id);
  assert.match(prompt, /<lamp> \(lamp\) is gone/);
  assert.match(prompt, /Make the armchair yellow\./);
  // Imperative "Remove <id>" left objects in place in live Klein tests.
  assert.doesNotMatch(prompt, /\bRemove </);
});
