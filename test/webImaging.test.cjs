const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const sharp = require('sharp');
const { pathToFileURL } = require('url');
process.env.DEMO_NO_DOTENV = '1';
const imaging = require('../web-demo/lib/imaging.cjs');
const { parseCheck, checkEdit } = require('../web-demo/lib/check.cjs');
const browser = file => import(pathToFileURL(path.join(__dirname, '..', 'web-demo', 'public', 'js', file)).href);

// A picture with structure in both directions, so a shift or zoom can be measured.
async function scene(width, height) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#e7d7b5"/><stop offset="1" stop-color="#35506b"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/><circle cx="${width * 0.3}" cy="${height * 0.4}" r="${height * 0.15}" fill="#b03030"/><rect x="${width * 0.6}" y="${height * 0.2}" width="${width * 0.2}" height="${height * 0.5}" fill="#205030"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
const pixel = async (png, left, top) => [...await sharp(png).removeAlpha().extract({ left, top, width: 1, height: 1 }).raw().toBuffer()];

test('region edits keep every original pixel outside the boxes and report what the model had changed', async () => {
  const original = await scene(400, 300);
  const generated = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#00ff00' } }).png().toBuffer();
  const result = await imaging.keepOutsideRegions(original, generated, [{ sourceBox: [300, 300, 600, 600] }]);
  for (const [x, y] of [[5, 5], [390, 290], [60, 150]]) assert.deepEqual(await pixel(result.png, x, y), await pixel(original, x, y));
  const inside = await pixel(result.png, 180, 135);
  assert.ok(inside[1] > 230, `inside comes from the model: ${inside}`);
  assert.ok(result.changedPct > 90 && result.outsidePct > 60);
  const moved = await imaging.keepOutsideRegions(original, generated, [{ sourceBox: [0, 0, 200, 200], targetBox: [700, 700, 900, 900] }]);
  assert.ok((await pixel(moved.png, 320, 240))[1] > 230, 'the target box of a move is replaced too');
});

test('outpaint layout only grows the picture and refuses useless or extreme ratios', () => {
  const wide = imaging.outpaintLayout(1024, 768, '16:9');
  assert.deepEqual([wide.width, wide.height, wide.top], [1365, 768, 0]);
  assert.equal(wide.left + wide.right + 1024, 1365);
  const all = imaging.outpaintLayout(800, 600, 'all');
  assert.deepEqual([all.width, all.height], [1200, 900]);
  assert.throws(() => imaging.outpaintLayout(1600, 900, '16:9'), /đã ở tỉ lệ/);
  assert.throws(() => imaging.outpaintLayout(600, 1200, '16:9'), /quá nhiều/);
  assert.throws(() => imaging.outpaintLayout(100, 100, '../x'), /không hợp lệ/);
});

test('outpaint undoes a small zoom by the model and pastes the original back', async () => {
  const original = await scene(480, 360);
  const layout = imaging.outpaintLayout(480, 360, 'horizontal');
  const wide = imaging.withOverscan(layout);
  const canvas = await imaging.outpaintCanvas(original, wide);
  const faithful = await imaging.finishOutpaint(original, canvas, wide, layout);
  assert.equal(faithful.usable, true);
  const meta = await sharp(faithful.png).metadata();
  assert.deepEqual([meta.width, meta.height], [layout.width, layout.height]);
  assert.deepEqual(await pixel(faithful.png, layout.left + 240, 180), await pixel(original, 240, 180));

  const zoom = 1.04;
  const zoomed = await sharp(canvas).resize(Math.round(wide.width * zoom), Math.round(wide.height * zoom), { fit: 'fill' })
    .extract({ left: Math.round(wide.width * (zoom - 1) / 2), top: Math.round(wide.height * (zoom - 1) / 2), width: wide.width, height: wide.height }).png().toBuffer();
  const fixed = await imaging.finishOutpaint(original, zoomed, wide, layout);
  assert.ok(Math.abs(fixed.drift.sx - zoom) < 0.02, `found ${fixed.drift.sx}`);
  assert.match(imaging.outpaintPrompt(layout, { scene: 'A lamp', left: 'a wall.' }), /A lamp\. .*On the left side: a wall\. On the right side: the same background/);
  assert.doesNotMatch(imaging.outpaintPrompt(layout, null), /undefined|top:/);
  // Zoomed in, the model also cuts the sides that were not meant to grow; that must not come back as streaks.
  const strong = 1.12;
  const cut = await sharp(canvas).resize(Math.round(wide.width * strong), Math.round(wide.height * strong), { fit: 'fill' })
    .extract({ left: Math.round(wide.width * (strong - 1) / 2), top: Math.round(wide.height * (strong - 1) / 2), width: wide.width, height: wide.height }).png().toBuffer();
  assert.equal((await imaging.finishOutpaint(original, cut, wide, layout)).usable, false);
  // A picture that filled the whole frame has no new scenery to offer.
  const useless = await sharp(original).resize(wide.width, wide.height, { fit: 'fill' }).png().toBuffer();
  assert.equal((await imaging.finishOutpaint(original, useless, wide, layout)).usable, false);
});

test('leftover filler and glued panels are measured in an extended picture', async () => {
  const noisy = async (width, height, mean) => sharp({ create: { width, height, channels: 3, background: '#000', noise: { type: 'gaussian', mean, sigma: 25 } } }).png().toBuffer();
  const layout = imaging.outpaintLayout(240, 180, 'vertical');
  const grey = async base => sharp(base).greyscale().raw().toBuffer();
  const whole = imaging.inspectNewArea(await grey(await noisy(layout.width, layout.height, 120)), layout, 240, 180);
  assert.ok(whole.seam < 0.35 && whole.detail > 0.8, JSON.stringify(whole));
  const filler = await sharp({ create: { width: layout.width, height: layout.height, channels: 3, background: '#777' } }).composite([{ input: await noisy(240, 180, 120), left: 0, top: layout.top }]).png().toBuffer();
  assert.ok(imaging.inspectNewArea(await grey(filler), layout, 240, 180).detail < 0.15);
  const bands = await sharp({ create: { width: layout.width, height: layout.height, channels: 3, background: '#202020' } }).composite([{ input: await sharp({ create: { width: 240, height: 180, channels: 3, background: '#b0b0b0' } }).png().toBuffer(), left: 0, top: layout.top }]).png().toBuffer();
  assert.ok(imaging.inspectNewArea(await grey(bands), layout, 240, 180).seam > 0.9);
});

test('edit check computes the verdict from each region and never trusts malformed answers', async () => {
  const regions = [{ id: 'r1', description: 'ghế', mode: 'edit', sourceBox: [0, 0, 500, 500] }, { id: 'r2', description: 'đèn', mode: 'remove', sourceBox: [0, 600, 500, 900] }];
  const answer = (a, b, extra = {}) => JSON.stringify({ items: [{ id: 'r1', done: a, note: 'x' }, { id: 'r2', done: b, note: 'y' }], ...extra });
  assert.equal(parseCheck(answer(true, true), regions).verdict, 'pass');
  assert.equal(parseCheck(answer(true, false, { suggestion: 'xoá hẳn đèn' }), regions).suggestion, 'xoá hẳn đèn');
  assert.equal(parseCheck(answer(false, false), regions).verdict, 'fail');
  assert.equal(parseCheck(answer(true, true, { problem: 'vết nối' }), regions).verdict, 'partial');
  const missing = parseCheck(JSON.stringify({ items: [{ id: 'r1', done: true }, { id: 'r9', done: true }] }), regions);
  assert.deepEqual([missing.verdict, missing.items[1].done], ['partial', null]);
  assert.throws(() => parseCheck('không phải JSON', regions), /không đọc được/);
  assert.throws(() => parseCheck('{"items":[]}', regions), /không đánh giá được/);

  const png = await scene(64, 48);
  let sent;
  const fetcher = async (url, init) => { sent = JSON.parse(init.body); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: answer(true, true) }] } }] })); };
  assert.equal((await checkEdit('fake', png, png, regions, 'ghế "xanh"', { fetcher })).verdict, 'pass');
  assert.equal(sent.contents[0].parts.filter(part => part.inlineData).length, 2);
});

test('exported PNG files carry the AI note, once, and Sharp reads it back', async () => {
  const { markPng, readProvenance } = await browser('provenance.js');
  const plain = `data:image/png;base64,${(await scene(32, 24)).toString('base64')}`;
  assert.equal(readProvenance(plain), '');
  assert.equal(markPng(plain, ''), plain);
  const marked = markPng(plain, 'edited');
  assert.equal(readProvenance(marked), 'edited');
  assert.equal(readProvenance(markPng(plain, 'generated')), 'generated');
  assert.equal(markPng(marked, 'edited'), marked);
  const meta = await sharp(Buffer.from(marked.split(',')[1], 'base64')).metadata();
  assert.match(meta.xmp.toString(), /compositeWithTrainedAlgorithmicMedia/);
  assert.equal(meta.width, 32);
});
