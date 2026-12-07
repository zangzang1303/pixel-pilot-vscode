const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { reviewSheet, mergeReviewSheets } = require('../scripts/quality-review.cjs');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-review-'));
  const hash = content => crypto.createHash('sha256').update(content).digest('hex');
  const source = Buffer.from('licensed fixture source');
  const output = Buffer.from('local fixture output');
  fs.writeFileSync(path.join(root, 'source.png'), source);
  fs.writeFileSync(path.join(root, 'output.png'), output);
  const manifest = {
    schemaVersion: 1,
    dataset: { id: 'test-dataset', revision: 'v1', rightsConfirmed: true, rightsSource: 'generated test fixture',
      items: [
        { id: 'development', sourcePath: 'source.png', sourceSha256: hash(source), split: 'development', contentGroup: 'test' },
        { id: 'holdout', sourcePath: 'output.png', sourceSha256: hash(output), split: 'holdout', contentGroup: 'test' }
      ] },
    rubric: { version: 'v1', criteria: { shape: 'Preserves shape' }, criteriaByTask: { upscale: ['shape'] } },
    thresholds: { development: 1, holdout: 1, minPairsPerGroup: 1, minPassingPairs: 1 },
    thresholdDecision: 'One-pair synthetic fixture only',
    requiredGroups: [{ task: 'upscale', provider: 'sharp', model: 'local' }],
    runs: [{ itemId: 'holdout', task: 'upscale', provider: 'sharp', model: 'local', configSha256: 'a'.repeat(64),
      outputPath: 'output.png', outputSha256: hash(output) }]
  };
  return { root, manifest };
}

test('quality review sheets start blank and merge two independent complete ratings', () => {
  const { root, manifest } = fixture();
  try {
    const a = reviewSheet(manifest, 'rater-a');
    const b = reviewSheet(manifest, 'rater-b');
    assert.equal(a.reviews[0].scores.shape, null);
    assert.equal(a.reviews[0].severeFailure, null);
    assert.throws(() => mergeReviewSheets(manifest, a, b, root), /severe failure/);
    for (const sheet of [a, b]) {
      sheet.reviews[0].scores.shape = 4;
      sheet.reviews[0].severeFailure = false;
    }
    const { manifest: completed, report } = mergeReviewSheets(manifest, a, b, root);
    assert.equal(report.status, 'pass');
    assert.deepEqual(completed.runs[0].raters.map(rater => rater.id), ['rater-a', 'rater-b']);
    assert.equal(manifest.runs[0].raters, undefined, 'the unscored source manifest stays unchanged');
    assert.throws(() => mergeReviewSheets(manifest, a, { ...b, raterId: 'rater-a' }, root), /different raters/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('quality review merge rejects stale keys, missing scores, and rater disagreement without adjudication', () => {
  const { root, manifest } = fixture();
  try {
    const a = reviewSheet(manifest, 'a');
    const b = reviewSheet(manifest, 'b');
    for (const sheet of [a, b]) {
      sheet.reviews[0].scores.shape = 4;
      sheet.reviews[0].severeFailure = false;
    }
    b.reviews[0].runKey = '0'.repeat(64);
    assert.throws(() => mergeReviewSheets(manifest, a, b, root), /stale or unknown run key/);
    b.reviews[0].runKey = a.reviews[0].runKey;
    b.reviews[0].scores.shape = null;
    assert.throws(() => mergeReviewSheets(manifest, a, b, root), /score every criterion/);
    b.reviews[0].scores.shape = 2;
    assert.throws(() => mergeReviewSheets(manifest, a, b, root), /adjudication/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('review sheets reject missing rights and changed source or output files', () => {
  const { root, manifest } = fixture();
  try {
    manifest.dataset.rightsConfirmed = false;
    assert.throws(() => reviewSheet(manifest, 'a', root), /rights/);
    manifest.dataset.rightsConfirmed = true;
    fs.writeFileSync(path.join(root, 'output.png'), 'different output');
    assert.throws(() => reviewSheet(manifest, 'a', root), /hash mismatch/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('review sheets become stale when the rubric or source revision changes', () => {
  const { root, manifest } = fixture();
  try {
    const a = reviewSheet(manifest, 'a');
    const b = reviewSheet(manifest, 'b');
    for (const sheet of [a, b]) {
      sheet.reviews[0].scores.shape = 5;
      sheet.reviews[0].severeFailure = false;
    }
    manifest.rubric.criteria.shape = 'Preserves shape and text';
    assert.throws(() => mergeReviewSheets(manifest, a, b, root), /stale or unknown run key/);
    manifest.rubric.criteria.shape = 'Preserves shape';
    manifest.dataset.items[1].sourceSha256 = 'f'.repeat(64);
    assert.throws(() => mergeReviewSheets(manifest, a, b), /stale or unknown run key/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('review sheets require the release group list before ratings begin', () => {
  const { root, manifest } = fixture();
  try {
    manifest.requiredGroups = [];
    assert.throws(() => reviewSheet(manifest, 'a', root), /required task/);
    manifest.requiredGroups = [{ task: 'upscale', provider: 'cloud', model: 'other' }];
    assert.throws(() => reviewSheet(manifest, 'a', root), /needs output runs/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
