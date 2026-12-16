#!/usr/bin/env node
/** Live latency/cost of Runware BiRefNet on the five test images. Key comes from env/.env and is never printed.
 * Usage: npm run compile && node scripts/benchmark-remove-bg-live.cjs [--runs 3] */
const fs = require('fs');
const path = require('path');
const { RunwareAdapter } = require('../out/services/ai/RunwareAdapter');
const root = path.resolve(__dirname, '..');
const runs = Number(process.argv[process.argv.indexOf('--runs') + 1]) || 3;
const out = path.join(root, 'benchmark', 'report-2026-12-16');
const BUDGET = 0.05;
const key = process.env.RUNWARE_API_KEY?.trim()
  || (fs.readFileSync(path.join(root, '.env'), 'utf8').match(/^\s*RUNWARE_API_KEY\s*=\s*['"]?([^'"\r\n]+)/m) || [])[1]?.trim();
if (!key) { console.error('Missing RUNWARE_API_KEY'); process.exit(1); }
(async () => {
  const adapter = new RunwareAdapter(key);
  const rows = []; let spent = 0;
  for (let run = 1; run <= runs; run++) for (const id of ['TC1', 'TC2', 'TC3', 'TC4', 'TC5']) {
    if (spent > BUDGET) throw new Error('Budget reached');
    const uri = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(root, 'test_images/01_original', id + '.jpg')).toString('base64');
    const started = Date.now();
    const r = await adapter.removeBackground(uri);
    const wallMs = Date.now() - started;
    spent += r.metrics.costUsd || 0;
    const row = { id, run, success: r.success, latencyMs: r.metrics.latencyMs, wallMs, costUsd: r.metrics.costUsd ?? null, costStatus: r.metrics.costStatus, error: r.error?.slice(0, 160) };
    rows.push(row); console.log(JSON.stringify(row));
    if (r.success && run === 1) fs.writeFileSync(path.join(out, `${id}-birefnet-live.png`), Buffer.from(r.outputImageUri.split(',')[1], 'base64'));
  }
  fs.writeFileSync(path.join(out, 'remove_bg_live.json'), JSON.stringify({ date: new Date().toISOString(), model: 'runware:112@5', runs, spentUsd: spent, rows }, null, 2));
  console.log('spent', spent);
})();
