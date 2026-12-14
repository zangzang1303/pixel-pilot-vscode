#!/usr/bin/env node
/**
 * Live multi-turn Copilot evaluation: compares the offline rules with Gemini models on the
 * dialog dataset (src/evals/copilot/dialogDataset.ts). Gemini only, no Runware spend.
 *
 * Usage: npm run compile && node scripts/eval-copilot-dialog-live.cjs [--models gemini-flash-lite-latest,gemini-flash-latest]
 *        [--modes hybrid,model] [--tier hard] [--delay 4500]
 * hybrid = rules first, Gemini for what the rules cannot read (the product setting);
 * model  = Gemini answers every safe turn (measures the model's own dialogue skill).
 * Writes evals/copilot/dialog_live_report.json and DIALOG_LIVE.md. Reads GEMINI_API_KEY from the
 * environment or .env without printing it. Quota or network errors are counted as fallback turns,
 * never hidden: the report lists the note for every failed turn.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const { runDialogEvaluation } = require(path.join(root, 'out/evals/copilot/dialogEvalRunner'));
const { DIALOG_EVAL_CASES } = require(path.join(root, 'out/evals/copilot/dialogDataset'));

const args = process.argv.slice(2);
const value = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const models = (value('--models') || 'gemini-flash-lite-latest,gemini-flash-latest').split(',').map(m => m.trim()).filter(Boolean);
const tier = value('--tier');
const modes = (value('--modes') || 'hybrid,model').split(',').filter(m => m === 'hybrid' || m === 'model');
const delayMs = Math.max(0, Number(value('--delay') ?? 4500) || 0);
const cases = tier ? DIALOG_EVAL_CASES.filter(c => c.tier === tier) : DIALOG_EVAL_CASES;

function geminiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  const envFile = path.join(root, '.env');
  if (!fs.existsSync(envFile)) return '';
  const match = /^GEMINI_API_KEY\s*=(.*)$/m.exec(fs.readFileSync(envFile, 'utf8'));
  return match ? match[1].trim() : '';
}

/** Fetcher that never lets Gemini silently fall back to another model: we want each model measured alone. */
function singleModelFetcher(model) {
  return async (url, init, timeoutMs) => {
    if (!url.includes(`/models/${model}:`)) return new Response('{}', { status: 400, statusText: 'model fallback disabled in eval' });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try { return await fetch(url, { ...init, signal: controller.signal }); } finally { clearTimeout(timer); }
  };
}

const pct = v => `${(v * 100).toFixed(1)}%`;

(async () => {
  const apiKey = geminiKey();
  if (!apiKey) { console.error('GEMINI_API_KEY is not set (environment or .env).'); process.exit(2); }
  const reports = [await runDialogEvaluation({ cases, label: 'rules' })];
  for (const model of models) {
    for (const mode of modes) {
      console.log(`Running ${cases.length} conversations on ${model} (${mode}) ...`);
      reports.push(await runDialogEvaluation({ cases, mode, label: `${model} · ${mode === 'model' ? 'chỉ model' : 'luật + model'}`, delayMs, gemini: { apiKey, model, fetcher: singleModelFetcher(model), timeoutMs: 25_000 } }));
    }
  }
  const outDir = path.join(root, 'evals/copilot');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'dialog_live_report.json'), JSON.stringify({ createdAt: new Date().toISOString(), tier: tier || 'all', reports }, null, 2));

  const skills = [...new Set(reports.flatMap(r => Object.keys(r.bySkill)))].sort();
  const lines = [
    '# Copilot nhiều lượt: luật so với Gemini (đo thật)', '',
    `Ngày chạy: ${new Date().toISOString().slice(0, 10)}. Bộ dữ liệu: ${cases.length} hội thoại${tier ? ` (tier ${tier})` : ''}, ${reports[0].turns} lượt. Mỗi lượt chấm loại kết quả, công cụ, chế độ, đối tượng, vùng.`, '',
    '| Cấu hình | Đúng theo lượt | Hội thoại đúng hết | Core | Hard | An toàn | Lượt Gemini trả lời | Lượt Gemini lỗi → luật | p50 | p95 |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...reports.map(r => `| ${r.config} | ${r.turnsPassed}/${r.turns} (${pct(r.turnAccuracy)}) | ${r.conversationsPassed}/${r.conversations} | ${pct(r.core.accuracy)} | ${pct(r.hard.accuracy)} | ${r.safety.passed}/${r.safety.total} | ${r.sources.gemini} | ${r.sources.fallback} | ${r.latencyMs.p50} ms | ${r.latencyMs.p95} ms |`),
    '', '## Theo kỹ năng', '',
    `| Kỹ năng | ${reports.map(r => r.config).join(' | ')} |`, `|---|${reports.map(() => '---').join('|')}|`,
    ...skills.map(skill => `| ${skill} | ${reports.map(r => r.bySkill[skill] ? `${r.bySkill[skill].passed}/${r.bySkill[skill].total}` : '-').join(' | ')} |`),
    '', '## Lượt sai', ''
  ];
  for (const r of reports) {
    lines.push(`### ${r.config}`, '');
    if (!r.failures.length) lines.push('Không có.', '');
    for (const f of r.failures) lines.push(`- ${f.id} lượt ${f.turn} "${f.text}" → ${f.actual} [${f.source}]${f.note ? ` (${f.note})` : ''}`);
    lines.push('');
  }
  fs.writeFileSync(path.join(outDir, 'DIALOG_LIVE.md'), lines.join('\n'));
  for (const r of reports) console.log(`${r.config.padEnd(26)} turns ${r.turnsPassed}/${r.turns}  core ${pct(r.core.accuracy)}  hard ${pct(r.hard.accuracy)}  gemini ${r.sources.gemini}  fallback ${r.sources.fallback}  p50 ${r.latencyMs.p50}ms`);
})().catch(error => { console.error('Eval failed:', error.message); process.exit(1); });
