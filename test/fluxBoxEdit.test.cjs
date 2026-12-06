const test = require('node:test');
const assert = require('node:assert/strict');
const { RunwareAdapter } = require('../out/services/ai/RunwareAdapter');

test('FLUX.3 Klein edit sends a reference box and records the returned cost', async () => {
  const adapter = new RunwareAdapter('test-key');
  const source = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+M2Q0XwAAAABJRU5ErkJggg==';
  let task;
  adapter.dispatchTasks = async tasks => {
    [task] = tasks;
    return { data: [{ taskUUID: task.taskUUID, imageDataURI: source, cost: 0.008 }], latencyMs: 42 };
  };
  const box = [100, 200, 600, 700];
  const result = await adapter.editBoundingBox(source, box, 'red chair', 'Change the chair to blue');
  assert.equal(result.success, true);
  assert.equal(result.metrics.costUsd, 0.008);
  assert.equal(result.metrics.costStatus, 'actual');
  assert.equal(task.model, 'bfl:flux@3-image-klein');
  assert.deepEqual(task.inputs.referenceImages, [source]);
  assert.deepEqual(task.settings.boundingBoxes[0].sourceBox, box);
  assert.deepEqual(task.settings.boundingBoxes[0].targetBox, box);
  assert.match(task.positivePrompt, /<selected_1>/);
});

test('FLUX.3 Klein rejects an invalid box without sending a request', async () => {
  const adapter = new RunwareAdapter('test-key');
  adapter.dispatchTasks = async () => { throw new Error('Should not send'); };
  const result = await adapter.editBoundingBox('image', [500, 100, 100, 900], 'chair', 'blue');
  assert.equal(result.success, false);
  assert.match(result.error, /Bounding box/);
});

test('FLUX box edit forwards caller cancellation to the provider request', async () => {
  const adapter = new RunwareAdapter('test-key');
  const source = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+M2Q0XwAAAABJRU5ErkJggg==';
  const controller = new AbortController();
  let receivedSignal;
  adapter.dispatchTasks = async (_tasks, signal) => {
    receivedSignal = signal;
    controller.abort();
    return { data: [{ imageDataURI: source }], latencyMs: 1 };
  };
  const result = await adapter.editBoundingBox(source, [100, 200, 600, 700], 'red chair', 'Make it blue', controller.signal);
  assert.equal(receivedSignal, controller.signal);
  assert.equal(result.success, false);
  assert.match(result.error, /cancelled/i);
});

test('FLUX box edit marks missing provider cost as unknown instead of zero USD', async () => {
  const adapter = new RunwareAdapter('test-key');
  const source = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+M2Q0XwAAAABJRU5ErkJggg==';
  adapter.dispatchTasks = async () => ({ data: [{ imageDataURI: source }], latencyMs: 5 });
  const result = await adapter.editBoundingBox(source, [100, 200, 600, 700], 'chair', 'Change color');
  assert.equal(result.success, true);
  assert.equal(result.metrics.costUsd, undefined);
  assert.equal(result.metrics.costStatus, 'unknown');
});

test('FLUX.3 Klein maps edit, move and remove regions to Klein bounding boxes', async () => {
  const sharp = require('sharp');
  const adapter = new RunwareAdapter('test-key');
  const png = await sharp({ create: { width: 1000, height: 600, channels: 3, background: '#808080' } }).png().toBuffer();
  const source = `data:image/png;base64,${png.toString('base64')}`;
  let task;
  adapter.dispatchTasks = async tasks => {
    [task] = tasks;
    return { data: [{ taskUUID: task.taskUUID, imageDataURI: source, cost: 0.0048 }], latencyMs: 10 };
  };
  const result = await adapter.editRegions(source, [
    { id: 'shirt', mode: 'edit', description: 'red shirt', sourceBox: [100, 100, 500, 400] },
    { id: 'cup', mode: 'move', description: 'coffee cup', sourceBox: [600, 600, 800, 700], targetBox: [600, 100, 800, 200] },
    { id: 'logo', mode: 'remove', description: 'watermark', sourceBox: [900, 900, 980, 990] }
  ], 'Make the shirt navy blue');
  assert.equal(result.success, true, result.error);
  const [shirt, cup, logo] = task.settings.boundingBoxes;
  assert.deepEqual(shirt, { id: 'shirt', description: 'red shirt', referenceIndex: 0, sourceBox: [100, 100, 500, 400], targetBox: [100, 100, 500, 400] });
  assert.deepEqual(cup.targetBox, [600, 100, 800, 200]);
  assert.deepEqual(cup.sourceBox, [600, 600, 800, 700]);
  assert.equal(logo.targetBox, null);
  assert.equal(logo.referenceIndex, 0);
  for (const id of ['shirt', 'cup', 'logo']) assert.match(task.positivePrompt, new RegExp(`<${id}>`));
  assert.match(task.positivePrompt, /^The same photo as the reference. Make the shirt navy blue/);
  assert.equal(task.width, 1008);
  assert.equal(task.height, 608);
});

test('FLUX.3 Klein downsizes large inputs to multiples of 16 and resizes the result back', async () => {
  const sharp = require('sharp');
  const { fluxKleinRequestSize } = require('../out/services/ai/RunwareAdapter');
  assert.deepEqual(fluxKleinRequestSize(3840, 2160), { width: 2048, height: 1152 });
  assert.deepEqual(fluxKleinRequestSize(50, 50), { width: 128, height: 128 });
  const adapter = new RunwareAdapter('test-key');
  const input = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#336699' } }).png().toBuffer();
  const providerOutput = await sharp({ create: { width: 2048, height: 1360, channels: 3, background: '#996633' } }).jpeg().toBuffer();
  let task;
  adapter.dispatchTasks = async tasks => {
    [task] = tasks;
    return { data: [{ taskUUID: task.taskUUID, imageDataURI: `data:image/jpeg;base64,${providerOutput.toString('base64')}` }], latencyMs: 10 };
  };
  const result = await adapter.editRegions(`data:image/png;base64,${input.toString('base64')}`,
    [{ id: 'sky', mode: 'remove', description: 'bird', sourceBox: [10, 10, 100, 100] }], '');
  assert.equal(result.success, true, result.error);
  assert.equal(task.width % 16, 0);
  assert.equal(task.height % 16, 0);
  assert.ok(Math.max(task.width, task.height) <= 2048);
  const out = await sharp(Buffer.from(result.outputImageUri.split(',')[1], 'base64')).metadata();
  assert.equal(out.width, 3000);
  assert.equal(out.height, 2000);
  assert.equal(out.format, 'png');
});

test('FLUX region validation rejects duplicate ids, move without target, and empty boxes before sending', async () => {
  const { validateFluxBoxEditInput, validatePriorityToolInput } = require('../out/shared/tool-contracts');
  const box = [100, 100, 300, 300];
  assert.throws(() => validateFluxBoxEditInput({ imageId: 'i', instruction: 'x', regions: [
    { id: 'a', description: 'one', sourceBox: box }, { id: 'a', description: 'two', sourceBox: box }] }), /more than once/);
  assert.throws(() => validateFluxBoxEditInput({ imageId: 'i', regions: [
    { id: 'a', mode: 'move', description: 'cup', sourceBox: box }] }), /targetBox/);
  assert.throws(() => validateFluxBoxEditInput({ imageId: 'i', regions: [
    { id: 'a', mode: 'move', description: 'cup', sourceBox: box, targetBox: box }] }), /equals the source/);
  assert.throws(() => validateFluxBoxEditInput({ imageId: 'i', instruction: 'x', regions: [
    { id: 'a', description: 'cup', sourceBox: [300, 100, 300, 400] }] }), /non-empty/);
  assert.throws(() => validateFluxBoxEditInput({ imageId: 'i', regions: [
    { id: 'a', mode: 'edit', description: 'cup', sourceBox: box }] }), /instruction/);
  assert.throws(() => validateFluxBoxEditInput({ imageId: 'i', instruction: 'x', regions: [
    { id: 'Bad Id', description: 'cup', sourceBox: box }] }), /id must match/);
  // Move/remove alone need no shared instruction.
  const removeOnly = validateFluxBoxEditInput({ imageId: 'i', regions: [{ id: 'a', mode: 'remove', description: 'cup', sourceBox: box }] });
  assert.equal(removeOnly.instruction, '');
  // Legacy single-box input maps to one edit region (top, left, bottom, right order preserved).
  const legacy = validatePriorityToolInput('image.flux_box_edit', { imageId: 'i', box: [100, 200, 600, 700], description: 'chair', instruction: 'blue' });
  assert.deepEqual(legacy.regions, [{ id: 'selected_1', description: 'chair', mode: 'edit', sourceBox: [100, 200, 600, 700] }]);

  const adapter = new RunwareAdapter('test-key');
  adapter.dispatchTasks = async () => { throw new Error('Should not send'); };
  const result = await adapter.editRegions('image', [{ id: 'a', mode: 'move', description: 'cup', sourceBox: box }], '');
  assert.equal(result.success, false);
  assert.match(result.error, /targetBox/);
});
