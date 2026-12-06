#!/usr/bin/env node
/**
 * Live FLUX.3 Klein region-edit benchmark on Runware.
 *
 * Usage:  npm run compile && node scripts/benchmark-flux-klein.cjs [--cases cases.json] [--budget 0.20]
 *
 * The key comes from RUNWARE_API_KEY or the workspace .env (never printed). By default the script
 * first asks Klein to generate scenes with objects placed in known bounding boxes, then edits
 * those boxes, so every case is reproducible without private photos. A --cases file can add
 * real images: [{ "name", "image": "path.png", "instruction", "regions": [...] }].
 *
 * Output: benchmark/flux-klein/<timestamp>/ with source/result images, results.json and summary.md.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const { RunwareAdapter, FLUX_KLEIN_MODEL } = require('../out/services/ai/RunwareAdapter');

const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const argValue = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const budgetUsd = Number(argValue('--budget') || 0.2);

function readKey() {
  if (process.env.RUNWARE_API_KEY) return process.env.RUNWARE_API_KEY.trim();
  const envPath = path.join(root, '.env');
  if (!fs.existsSync(envPath)) return '';
  const match = fs.readFileSync(envPath, 'utf8').match(/^\s*RUNWARE_API_KEY\s*=\s*['"]?([^'"\r\n]+)['"]?/m);
  return match ? match[1].trim() : '';
}

/** Scenes generated with text-to-image bounding boxes so object positions are known. */
const SCENES = {
  livingRoom: {
    width: 1024, height: 768,
    prompt: 'A photorealistic cozy living room in daylight: <chair> stands on the left, <table> in the middle with <cup> on it, <painting> hangs on the wall, <lamp> on the right.',
    boxes: [
      { id: 'chair', description: 'a red velvet armchair', targetBox: [380, 40, 900, 340] },
      { id: 'table', description: 'a low wooden coffee table', targetBox: [620, 360, 880, 700] },
      { id: 'cup', description: 'a white ceramic coffee cup', targetBox: [540, 470, 640, 560] },
      { id: 'painting', description: 'a framed landscape painting', targetBox: [80, 380, 330, 680] },
      { id: 'lamp', description: 'a tall brass floor lamp', targetBox: [150, 780, 900, 940] }
    ]
  },
  portrait: {
    width: 768, height: 1024,
    prompt: 'A photorealistic street-style portrait of <person> standing on a city sidewalk, wearing <jacket>, holding <bag>.',
    boxes: [
      { id: 'person', description: 'a young woman', targetBox: [60, 200, 980, 800] },
      { id: 'jacket', description: 'a yellow rain jacket', targetBox: [280, 230, 640, 770] },
      { id: 'bag', description: 'a black leather handbag', targetBox: [560, 640, 740, 820] }
    ]
  }
};

const region = (scene, id, mode, extra = {}) => {
  const box = SCENES[scene].boxes.find(item => item.id === id);
  return { id, description: box.description, mode, sourceBox: box.targetBox, ...extra };
};

const DEFAULT_CASES = [
  { name: '01-doi-mau', scene: 'livingRoom', instruction: 'Change the armchair to navy blue velvet, keep its shape and lighting.',
    regions: [region('livingRoom', 'chair', 'edit')] },
  { name: '02-doi-chat-lieu', scene: 'livingRoom', instruction: 'Make the coffee table white marble instead of wood.',
    regions: [region('livingRoom', 'table', 'edit')] },
  { name: '03-nhieu-doi-tuong', scene: 'livingRoom', instruction: 'Make the armchair emerald green and turn the painting into an abstract artwork.',
    regions: [region('livingRoom', 'chair', 'edit'), region('livingRoom', 'painting', 'edit')] },
  { name: '04-di-chuyen', scene: 'livingRoom', instruction: '',
    regions: [region('livingRoom', 'cup', 'move', { targetBox: [560, 600, 660, 690] })] },
  { name: '05-xoa', scene: 'livingRoom', instruction: '',
    regions: [region('livingRoom', 'lamp', 'remove')] },
  { name: '06-ket-hop-3-che-do', scene: 'livingRoom', instruction: 'Make the armchair mustard yellow.',
    regions: [region('livingRoom', 'chair', 'edit'), region('livingRoom', 'cup', 'move', { targetBox: [560, 600, 660, 690] }),
      region('livingRoom', 'painting', 'remove')] },
  { name: '07-trang-phuc-anh-doc', scene: 'portrait', instruction: 'Change the jacket to a navy denim jacket.',
    regions: [region('portrait', 'jacket', 'edit')] },
  { name: '08-sat-mep-anh-4k', scene: 'livingRoom', upscaleTo: [3840, 2880], instruction: 'Make the lamp matte black.',
    regions: [{ ...region('livingRoom', 'lamp', 'edit'), sourceBox: [150, 780, 1000, 1000] }] }
];

async function main() {
  const key = readKey();
  if (!key) throw new Error('RUNWARE_API_KEY is missing (environment or .env).');
  const adapter = new RunwareAdapter(key);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outDir = path.join(root, 'benchmark', 'flux-klein', stamp);
  fs.mkdirSync(outDir, { recursive: true });
  let spent = 0;
  const results = [];
  const overBudget = () => spent >= budgetUsd;

  // 1. Generate scene sources.
  const sources = {};
  const usedScenes = new Set(DEFAULT_CASES.map(item => item.scene));
  for (const sceneName of usedScenes) {
    if (overBudget()) break;
    const scene = SCENES[sceneName];
    const taskUUID = crypto.randomUUID();
    const started = Date.now();
    const { data } = await adapter.dispatchTasks([{
      taskType: 'imageInference', taskUUID, model: FLUX_KLEIN_MODEL, positivePrompt: scene.prompt,
      width: scene.width, height: scene.height, steps: 16, seed: 20261206,
      settings: { boundingBoxes: scene.boxes.map(({ id, description, targetBox }) => ({ id, description, targetBox })) },
      outputFormat: 'PNG', outputType: 'base64Data'
    }], undefined, 120_000);
    const result = (Array.isArray(data) ? data : [data]).find(item => item.taskUUID === taskUUID) || data[0];
    const buffer = Buffer.from(result.imageBase64Data || result.base64Data, 'base64');
    const file = path.join(outDir, `scene-${sceneName}.png`);
    fs.writeFileSync(file, buffer);
    sources[sceneName] = buffer;
    spent += typeof result.cost === 'number' ? result.cost : 0;
    results.push({ name: `scene-${sceneName}`, kind: 'generate', latencyMs: Date.now() - started, costUsd: result.cost, size: `${scene.width}x${scene.height}` });
    console.log(`scene ${sceneName}: ${Date.now() - started} ms, $${result.cost}`);
  }

  // 2. Region edits.
  const extra = argValue('--cases') ? JSON.parse(fs.readFileSync(argValue('--cases'), 'utf8')) : [];
  for (const item of [...DEFAULT_CASES, ...extra]) {
    if (overBudget()) { console.log(`Budget $${budgetUsd} reached; skipping ${item.name}.`); continue; }
    let input = item.image ? fs.readFileSync(path.resolve(item.image)) : sources[item.scene];
    if (!input) { console.log(`No source for ${item.name}; skipped.`); continue; }
    if (item.upscaleTo) input = await sharp(input).resize(item.upscaleTo[0], item.upscaleTo[1], { fit: 'fill' }).png().toBuffer();
    const meta = await sharp(input).metadata();
    const source = `data:image/png;base64,${input.toString('base64')}`;
    const started = Date.now();
    const result = await adapter.editRegions(source, item.regions, item.instruction);
    const wallMs = Date.now() - started;
    const row = { name: item.name, kind: 'edit', modes: item.regions.map(r => r.mode).join('+'), regions: item.regions.length,
      inputSize: `${meta.width}x${meta.height}`, success: result.success, error: result.error,
      latencyMs: result.metrics.latencyMs, wallMs, costUsd: result.metrics.costUsd, costStatus: result.metrics.costStatus };
    if (result.success) {
      const output = Buffer.from(result.outputImageUri.split(',')[1], 'base64');
      const outMeta = await sharp(output).metadata();
      row.outputSize = `${outMeta.width}x${outMeta.height}`;
      row.sizePreserved = outMeta.width === meta.width && outMeta.height === meta.height;
      fs.writeFileSync(path.join(outDir, `${item.name}-before.png`), input);
      fs.writeFileSync(path.join(outDir, `${item.name}-after.png`), output);
      spent += result.metrics.costUsd || 0;
    }
    results.push(row);
    console.log(`${item.name}: ${result.success ? 'ok' : 'FAIL ' + result.error} ${wallMs} ms, $${row.costUsd ?? '?'}`);
  }

  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ model: FLUX_KLEIN_MODEL, budgetUsd, spentUsd: spent, results }, null, 2));
  const lines = [
    `# FLUX.3 Klein live benchmark — ${stamp}`, '',
    `Model: \`${FLUX_KLEIN_MODEL}\` · Tổng chi phí thật: **$${spent.toFixed(4)}** (ngân sách $${budgetUsd})`, '',
    '| Case | Chế độ | Kích thước vào | Kết quả | Giữ kích thước | Thời gian (s) | Chi phí (USD) |',
    '|---|---|---|---|---|---|---|',
    ...results.filter(r => r.kind === 'edit').map(r => `| ${r.name} | ${r.modes} | ${r.inputSize} | ${r.success ? 'OK' : 'Lỗi: ' + r.error} | ${r.sizePreserved ? 'Có' : r.success ? 'Không' : '-'} | ${(r.wallMs / 1000).toFixed(1)} | ${r.costUsd ?? 'không rõ'} |`),
    '', 'Ảnh trước/sau: `<case>-before.png`, `<case>-after.png`. Chấm rubric chất lượng (1–5) thủ công trong BENCHMARK_RESULTS.md.'
  ];
  fs.writeFileSync(path.join(outDir, 'summary.md'), lines.join('\n') + '\n');
  console.log(`\nSpent $${spent.toFixed(4)}. Results: ${path.relative(root, outDir)}`);
}

main().catch(error => { console.error(error.message || error); process.exit(1); });
