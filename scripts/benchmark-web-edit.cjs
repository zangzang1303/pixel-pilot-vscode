/**
 * Live measurements for the web demo's newer features (report, chapter 5). Needs keys in .env.
 *   node scripts/benchmark-web-edit.cjs keep      free: pixels changed outside the boxes, before/after compositing
 *   node scripts/benchmark-web-edit.cjs check     Gemini: does the result checker agree with what the pictures show?
 *   node scripts/benchmark-web-edit.cjs outpaint  Runware, about $0.05: eight outpaints
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DEMO_RUNS_PER_USER = '60';
process.env.DEMO_DATA_DIR = path.join(os.tmpdir(), 'pp-benchmark-web');
const sharp = require('sharp');
const { config, decodeImage, toDataUri } = require('../web-demo/lib/core.cjs');
const { keepOutsideRegions } = require('../web-demo/lib/imaging.cjs');
const { checkEdit } = require('../web-demo/lib/check.cjs');
const { runTool } = require('../web-demo/lib/tools.cjs');

const root = path.join(__dirname, '..');
const pictures = path.join(root, 'benchmark/flux-klein/2026-12-06T11-03-22');
const out = path.join(root, 'benchmark/web-edit-2026-12-17');
fs.mkdirSync(out, { recursive: true });
const save = (name, data) => fs.writeFileSync(path.join(out, name), JSON.stringify(data, null, 1));
const B = { chair: [380, 40, 900, 340], table: [620, 360, 880, 700], cup: [540, 470, 640, 560], cup2: [560, 600, 660, 690], painting: [80, 380, 330, 680], lamp: [150, 780, 900, 940], jacket: [280, 230, 640, 770] };
const region = (id, description, mode, box, target) => ({ id, description, mode, sourceBox: B[box], ...(target ? { targetBox: B[target] } : {}) });
// [file, variants with the verdict a person gives, regions, request]. "before" = nothing was changed.
// 06 "after" is an earlier run whose chair came out olive instead of mustard yellow.
const CASES = [
  ['01-doi-mau', { after: 'pass', before: 'fail' }, [region('r1', 'armchair', 'edit', 'chair')], 'make the armchair navy blue velvet'],
  ['02-doi-chat-lieu', { after: 'pass', before: 'fail' }, [region('r1', 'coffee table', 'edit', 'table')], 'make the table white marble'],
  ['03-nhieu-doi-tuong', { after: 'pass', before: 'fail' }, [region('r1', 'armchair', 'edit', 'chair'), region('r2', 'painting', 'edit', 'painting')], 'emerald green armchair, modern abstract painting'],
  ['04-di-chuyen', { after: 'pass', before: 'fail' }, [region('r1', 'cup', 'move', 'cup', 'cup2')], ''],
  ['05-xoa', { 'after-v2': 'pass', before: 'fail' }, [region('r1', 'floor lamp', 'remove', 'lamp')], ''],
  ['06-ket-hop-3-che-do', { 'after-v2': 'pass', after: 'partial', before: 'fail' }, [region('r1', 'armchair', 'edit', 'chair'), region('r2', 'cup', 'move', 'cup', 'cup2'), region('r3', 'painting', 'remove', 'painting')], 'mustard yellow armchair'],
  ['07-trang-phuc-anh-doc', { after: 'pass', before: 'fail' }, [region('r1', 'jacket', 'edit', 'jacket')], 'change the jacket to blue denim']
];
const read = (name, variant) => fs.readFileSync(path.join(pictures, `${name}-${variant}.png`));

async function keep() {
  const rows = [];
  for (const [name, variants, regions] of CASES) {
    const variant = variants['after-v2'] ? 'after-v2' : 'after';
    const started = Date.now();
    const result = await keepOutsideRegions(read(name, 'before'), read(name, variant), regions);
    rows.push({ name, variant, outsidePct: result.outsidePct, changedByModelPct: result.changedPct, changedAfterKeepPct: 0, ms: Date.now() - started });
  }
  save('keep.json', rows);
  console.table(rows);
}
async function check() {
  const rows = [];
  for (let round = 1; round <= 2; round += 1) for (const [name, variants, regions, request] of CASES) for (const [variant, expected] of Object.entries(variants)) {
    const row = { round, name, variant, expected };
    try {
      const result = await checkEdit(config.geminiKey, read(name, 'before'), read(name, variant), regions, request);
      Object.assign(row, { verdict: result.verdict, agree: result.verdict === expected, latencyMs: result.latencyMs, model: result.model, items: result.items, problem: result.problem });
    } catch (error) { row.error = error.message.slice(0, 160); }
    rows.push(row);
    console.log(round, name, variant, expected, '->', row.verdict || row.error);
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  save('check.json', rows);
  const answered = rows.filter(row => row.verdict);
  console.log(`${answered.filter(row => row.agree).length}/${answered.length} agree, ${rows.length - answered.length} without an answer`);
}
async function outpaint() {
  const sample = name => path.join(root, 'web-demo/public/samples', name);
  const list = [['room', sample('phong-khach.png'), '16:9'], ['room', sample('phong-khach.png'), '1:1'], ['room', sample('phong-khach.png'), 'all'],
    ['person', sample('chan-dung.png'), '1:1'], ['person', sample('chan-dung.png'), 'vertical'], ['person', sample('chan-dung.png'), 'all'],
    ['lighthouse', path.join(root, 'docs/bao-cao-cuoi-ky/hinh/kq/gen0.png'), '16:9'], ['lighthouse', path.join(root, 'docs/bao-cao-cuoi-ky/hinh/kq/gen0.png'), '4:5']];
  const rows = [];
  for (const [name, file, direction] of list) {
    const image = await decodeImage(toDataUri(await sharp(file).png().toBuffer()));
    const row = { name, direction, from: `${image.width}x${image.height}` };
    try {
      const result = await runTool('benchmark', 'extend', image, { direction });
      const png = Buffer.from(result.image.split(',')[1], 'base64');
      const meta = await sharp(png).metadata();
      const fileName = `${name}-${direction.replace(':', 'x')}`;
      fs.writeFileSync(path.join(out, `${fileName}.jpg`), await sharp(png).jpeg({ quality: 90 }).toBuffer());
      Object.assign(row, { to: `${meta.width}x${meta.height}`, seconds: Number((result.latencyMs / 1000).toFixed(1)), costUsd: Number(result.costUsd.toFixed(4)), warning: result.warning || '', file: `${fileName}.jpg` });
    } catch (error) { row.error = error.message; }
    rows.push(row);
    console.log(JSON.stringify(row));
  }
  save('outpaint.json', rows);
}
const jobs = { keep, check, outpaint };
(async () => { for (const name of process.argv.slice(2)) await jobs[name](); })();
