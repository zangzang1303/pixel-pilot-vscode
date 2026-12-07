const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { evaluateQualityManifest } = require('./quality-eval.cjs');

function runKey(manifest, run, item, criteria) {
  return crypto.createHash('sha256').update(JSON.stringify([
    manifest.dataset.id, manifest.dataset.revision, manifest.rubric.version,
    item.id, item.sourceSha256, run.task, run.provider, run.model,
    run.configSha256, run.outputSha256,
    criteria.map(id => [id, manifest.rubric.criteria[id]])
  ])).digest('hex');
}

function verifyImage(root, relativePath, expectedHash) {
  if (!root) return;
  if (typeof relativePath !== 'string' || !relativePath || path.isAbsolute(relativePath) || !/^[a-f0-9]{64}$/.test(expectedHash || '')) {
    throw new Error('Review images need relative paths and SHA-256 hashes.');
  }
  const absolute = path.resolve(root, relativePath);
  const relative = path.relative(root, absolute);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('Review image path must stay inside the dataset directory.');
  }
  const actualHash = crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
  if (actualHash !== expectedHash) throw new Error(`Review image hash mismatch: ${relativePath}`);
}

function reviewSheet(manifest, raterId, datasetRoot) {
  if (!raterId || typeof raterId !== 'string' || !raterId.trim()) throw new Error('A non-empty rater ID is required.');
  if (!manifest?.dataset?.id || !manifest.dataset.revision || !Array.isArray(manifest.runs) || !manifest.runs.length) {
    throw new Error('Manifest needs a dataset ID, revision, and output runs.');
  }
  if (manifest.dataset.rightsConfirmed !== true || !manifest.dataset.rightsSource?.trim()) {
    throw new Error('Dataset rights must be confirmed with a recorded source before review.');
  }
  if (!Array.isArray(manifest.requiredGroups) || !manifest.requiredGroups.length) {
    throw new Error('List the required task/provider/model groups before review.');
  }
  const runGroups = new Set(manifest.runs.map(run => JSON.stringify([run.task, run.provider, run.model])));
  for (const group of manifest.requiredGroups) {
    if (!group || !runGroups.has(JSON.stringify([group.task, group.provider, group.model]))) {
      throw new Error('Every required task/provider/model group needs output runs before review.');
    }
  }
  const items = new Map((manifest.dataset.items || []).map(item => [item.id, item]));
  const seen = new Set();
  const reviews = manifest.runs.map(run => {
    const item = items.get(run.itemId);
    const criteria = manifest.rubric?.criteriaByTask?.[run.task];
    if (!item || item.split !== 'holdout' || !Array.isArray(criteria) || !criteria.length ||
        criteria.some(id => !manifest.rubric?.criteria?.[id])) {
      throw new Error(`Run ${run.itemId || '?'} needs a holdout item and known rubric criteria.`);
    }
    verifyImage(datasetRoot, item.sourcePath, item.sourceSha256);
    verifyImage(datasetRoot, run.outputPath, run.outputSha256);
    const key = runKey(manifest, run, item, criteria);
    if (seen.has(key)) throw new Error(`Duplicate run ${run.itemId}.`);
    seen.add(key);
    return {
      runKey: key, itemId: run.itemId, task: run.task,
      sourcePath: item.sourcePath, outputPath: run.outputPath,
      criteria: Object.fromEntries(criteria.map(id => [id, manifest.rubric.criteria[id]])),
      scores: Object.fromEntries(criteria.map(id => [id, null])),
      severeFailure: null
    };
  });
  return { schemaVersion: 1, datasetId: manifest.dataset.id, datasetRevision: manifest.dataset.revision,
    raterId: raterId.trim(), reviews };
}

function mergeReviewSheets(manifest, sheetA, sheetB, datasetRoot) {
  const expectedA = reviewSheet(manifest, sheetA?.raterId, datasetRoot);
  const expectedB = reviewSheet(manifest, sheetB?.raterId, datasetRoot);
  if (expectedA.raterId === expectedB.raterId) throw new Error('Two different raters are required.');
  const completed = [sheetA, sheetB].map((sheet, sheetIndex) => {
    const expected = sheetIndex === 0 ? expectedA : expectedB;
    if (sheet.schemaVersion !== 1 || sheet.datasetId !== expected.datasetId ||
        sheet.datasetRevision !== expected.datasetRevision || !Array.isArray(sheet.reviews) ||
        sheet.reviews.length !== expected.reviews.length) {
      throw new Error(`Rater ${expected.raterId}: sheet does not match the dataset or run count.`);
    }
    const byKey = new Map();
    for (const review of sheet.reviews) {
      if (!review || typeof review.runKey !== 'string' || byKey.has(review.runKey)) {
        throw new Error(`Rater ${expected.raterId}: duplicate or missing run key.`);
      }
      byKey.set(review.runKey, review);
    }
    if (expected.reviews.some(template => !byKey.has(template.runKey))) {
      throw new Error(`Rater ${expected.raterId}: sheet contains a stale or unknown run key.`);
    }
    return expected.reviews.map(template => {
      const review = byKey.get(template.runKey);
      if (!review || review.severeFailure === null || typeof review.severeFailure !== 'boolean') {
        throw new Error(`Rater ${expected.raterId}: complete the severe failure field for ${template.itemId}.`);
      }
      const ids = Object.keys(template.criteria);
      if (!review.scores || Object.keys(review.scores).length !== ids.length ||
          ids.some(id => !Number.isInteger(review.scores[id]) || review.scores[id] < 1 || review.scores[id] > 5)) {
        throw new Error(`Rater ${expected.raterId}: score every criterion from 1 to 5 for ${template.itemId}.`);
      }
      return { id: expected.raterId, scores: Object.fromEntries(ids.map(id => [id, review.scores[id]])),
        severeFailure: review.severeFailure };
    });
  });
  const merged = structuredClone(manifest);
  merged.runs = merged.runs.map((run, index) => ({ ...run, raters: [completed[0][index], completed[1][index]] }));
  const report = evaluateQualityManifest(merged, datasetRoot);
  if (report.status === 'invalid') throw new Error(`Merged manifest is invalid:\n${report.errors.join('\n')}`);
  return { manifest: merged, report };
}

function writeNewJson(filePath, value) {
  fs.writeFileSync(path.resolve(filePath), `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
}

if (require.main === module) {
  const [command, manifestFile, arg1, arg2, arg3] = process.argv.slice(2);
  try {
    if (command === 'export' && manifestFile && arg1 && arg2 && !arg3) {
      const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
      const sheet = reviewSheet(manifest, arg1, path.dirname(path.resolve(manifestFile)));
      writeNewJson(arg2, sheet);
      process.stdout.write(`Created blank review sheet for ${sheet.raterId}: ${sheet.reviews.length} runs.\n`);
    } else if (command === 'merge' && manifestFile && arg1 && arg2 && arg3) {
      const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
      const a = JSON.parse(fs.readFileSync(arg1, 'utf8'));
      const b = JSON.parse(fs.readFileSync(arg2, 'utf8'));
      const { manifest: completed, report } = mergeReviewSheets(manifest, a, b, path.dirname(path.resolve(manifestFile)));
      writeNewJson(arg3, completed);
      process.stdout.write(`Merged independent reviews: ${report.status}. Run quality-eval.cjs on ${arg3}.\n`);
    } else {
      process.stderr.write('Usage:\n  node scripts/quality-review.cjs export <manifest.json> <rater-id> <new-sheet.json>\n  node scripts/quality-review.cjs merge <manifest.json> <sheet-a.json> <sheet-b.json> <new-scored-manifest.json>\n');
      process.exitCode = 2;
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

module.exports = { runKey, reviewSheet, mergeReviewSheets };
