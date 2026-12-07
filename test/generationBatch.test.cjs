const test = require('node:test');
const assert = require('node:assert/strict');
const { appendGenerationCandidate } = require('../out/shared/generationBatch');

test('batch generation assigns distinct seeds and stops after the requested number of candidates', () => {
  let state = { candidates: [], nextSeed: 41 };
  for (let index = 0; index < 4; index++) {
    assert.equal(state.nextSeed, 41 + index);
    state = appendGenerationCandidate(4, 41, state.candidates, { id: index, seed: state.nextSeed });
  }
  assert.deepEqual(state.candidates.map(candidate => candidate.seed), [41, 42, 43, 44]);
  assert.equal(state.nextSeed, undefined);
  assert.throws(() => appendGenerationCandidate(4, 41, state.candidates, { id: 5 }), /complete/);
});

test('batch generation rejects invalid count or seed before dispatch', () => {
  assert.throws(() => appendGenerationCandidate(5, 4, [], 'image'), /Batch size/);
  assert.throws(() => appendGenerationCandidate(2, -1, [], 'image'), /seed/);
});
