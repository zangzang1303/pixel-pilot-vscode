const test = require('node:test');
const assert = require('node:assert/strict');
const { CanvasGenerationExecutor } = require('../out/services/copilot/CanvasGenerationExecutor');

const image = 'data:image/png;base64,AA==';
const comfyResult = { success: true, outputImageUri: image, metrics: { model: 'ComfyUI/checkpoint', latencyMs: 1, costUsd: 0 } };

test('shared Generate executor selects InvokeAI for both surfaces when a model is available', async () => {
  const calls = [];
  const invoke = {
    ping: async () => true,
    getModels: async () => [{ key: 'model-a', name: 'Model A' }],
    generateTextToImage: async (prompt, model, options, progress) => {
      calls.push({ prompt, model, options });
      progress('running', 50);
      return { dataUrl: image, imageName: 'invoke.png' };
    }
  };
  const progress = [];
  const executor = new CanvasGenerationExecutor(invoke, () => { throw new Error('ComfyUI must not run'); });
  const generated = await executor.execute('a kite', undefined, { width: 512 }, (status, percentage) => progress.push([status, percentage]));
  assert.equal(generated.imageName, 'invoke.png');
  assert.equal(generated.result.metrics.model, 'InvokeAI/model-a');
  assert.ok(Number.isFinite(generated.result.metrics.latencyMs) && generated.result.metrics.latencyMs >= 0);
  assert.equal(generated.result.metrics.costStatus, 'unknown');
  assert.equal(generated.result.metrics.costUsd, undefined);
  assert.deepEqual(calls, [{ prompt: 'a kite', model: { key: 'model-a', name: 'Model A' }, options: { width: 512 } }]);
  assert.deepEqual(progress, [['running', 50]]);
});

test('shared Generate executor selects ComfyUI when InvokeAI is offline or has no model', async () => {
  for (const online of [false, true]) {
    let invokeCalls = 0;
    let comfyCalls = 0;
    const invoke = {
      ping: async () => online,
      getModels: async () => [],
      generateTextToImage: async () => { invokeCalls++; throw new Error('unexpected InvokeAI call'); }
    };
    const executor = new CanvasGenerationExecutor(invoke, () => ({
      generateImage: async (prompt, negative, width, height) => {
        comfyCalls++;
        assert.deepEqual([prompt, negative, width, height], ['a kite', 'blur', 512, 512]);
        return comfyResult;
      }
    }));
    const generated = await executor.execute('a kite', undefined, { negativePrompt: 'blur', width: 512, height: 512 });
    assert.equal(generated.result.metrics.model, 'ComfyUI/checkpoint');
    assert.equal(invokeCalls, 0);
    assert.equal(comfyCalls, 1);
  }
});

test('invalid prompt or empty provider output cannot become a generated success', async () => {
  let providerCalls = 0;
  const invoke = {
    ping: async () => { providerCalls++; return true; },
    getModels: async () => [{ key: 'model-a', name: 'Model A' }],
    generateTextToImage: async () => ({ dataUrl: '', imageName: 'missing.png' })
  };
  const executor = new CanvasGenerationExecutor(invoke, () => { throw new Error('unexpected ComfyUI call'); });
  await assert.rejects(() => executor.execute(''), /prompt/i);
  await assert.rejects(() => executor.execute('x'.repeat(4097)), /prompt/i);
  assert.equal(providerCalls, 0);
  await assert.rejects(() => executor.execute('a kite'), /did not return an image/i);
});

test('a cancelled Generate does not start a provider or accept a late InvokeAI image', async () => {
  const before = new AbortController();
  before.abort();
  let providerCalls = 0;
  const invoke = {
    ping: async () => { providerCalls++; return true; },
    getModels: async () => [{ key: 'model-a', name: 'Model A' }],
    generateTextToImage: async () => ({ dataUrl: image, imageName: 'late.png' })
  };
  const executor = new CanvasGenerationExecutor(invoke);
  await assert.rejects(() => executor.execute('a kite', undefined, {}, undefined, before.signal), /cancelled/i);
  assert.equal(providerCalls, 0);

  let complete;
  const pendingImage = new Promise(resolve => { complete = resolve; });
  const running = new CanvasGenerationExecutor({
    ping: async () => true,
    getModels: async () => [{ key: 'model-a', name: 'Model A' }],
    generateTextToImage: async () => pendingImage
  });
  const during = new AbortController();
  const result = running.execute('a kite', undefined, {}, undefined, during.signal);
  await new Promise(resolve => setImmediate(resolve));
  during.abort();
  await assert.rejects(result, /cancelled/i);
  complete({ dataUrl: image, imageName: 'late.png' });
});

test('Generate passes cancellation signal into the ComfyUI route', async () => {
  const controller = new AbortController();
  let forwarded;
  const executor = new CanvasGenerationExecutor({
    ping: async () => false,
    getModels: async () => [],
    generateTextToImage: async () => { throw new Error('unexpected'); }
  }, () => ({
    generateImage: async (_prompt, _negative, _width, _height, signal) => {
      forwarded = signal;
      return comfyResult;
    }
  }));
  await executor.execute('a kite', undefined, {}, undefined, controller.signal);
  assert.equal(forwarded, controller.signal);
});

test('cancelling during InvokeAI availability check never starts model lookup or generation', async () => {
  const controller = new AbortController();
  let completePing;
  let downstreamCalls = 0;
  const executor = new CanvasGenerationExecutor({
    ping: () => new Promise(resolve => { completePing = resolve; }),
    getModels: async () => { downstreamCalls++; return [{ key: 'model-a' }]; },
    generateTextToImage: async () => { downstreamCalls++; return { dataUrl: image }; }
  });
  const result = executor.execute('a kite', undefined, {}, undefined, controller.signal);
  controller.abort();
  await assert.rejects(result, /cancelled/i);
  completePing(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(downstreamCalls, 0);
});

test('cloud engine skips local servers and forwards size, steps and seed to the cloud generator', async () => {
  const { CanvasGenerationExecutor } = require('../out/services/copilot/CanvasGenerationExecutor');
  let localTouched = false;
  let received;
  const invoke = { ping: async () => { localTouched = true; return true; }, getModels: async () => [], generateTextToImage: async () => ({}) };
  const cloud = { generateImage: async (prompt, options) => { received = { prompt, options }; return { success: true, outputImageUri: 'data:image/png;base64,AA==', seed: 7, metrics: { model: 'Runware runware:100@1', latencyMs: 5, costUsd: 0.001, costStatus: 'actual' } }; } };
  const executor = new CanvasGenerationExecutor(invoke, () => { throw new Error('ComfyUI must not run'); }, () => cloud);
  const { result, imageName } = await executor.execute('a red apple', undefined, { engine: 'cloud', width: 768, height: 512, steps: 4, seed: 7 });
  assert.equal(localTouched, false);
  assert.deepEqual(received, { prompt: 'a red apple', options: { width: 768, height: 512, steps: 4, seed: 7 } });
  assert.equal(result.seed, 7);
  assert.equal(imageName, 'PixelPilot_Runware.png');
});

test('Runware text-to-image snaps size to multiples of 64, caps steps, and keeps the seed', async () => {
  const { RunwareAdapter } = require('../out/services/ai/RunwareAdapter');
  const adapter = new RunwareAdapter('test-key');
  let task;
  adapter.dispatchTasks = async tasks => { [task] = tasks; return { data: [{ taskUUID: task.taskUUID, imageDataURI: 'data:image/png;base64,AA==', seed: task.seed, cost: 0.001 }], latencyMs: 9 }; };
  const result = await adapter.generateImage('a cat', { width: 1000, height: 562, steps: 25, seed: 42 });
  assert.equal(result.success, true, result.error);
  assert.equal(task.model, 'runware:100@1');
  assert.equal(task.width % 64, 0);
  assert.equal(task.height % 64, 0);
  assert.equal(task.steps, 4, 'local-style step counts fall back to the fast default');
  assert.equal(task.seed, 42);
  assert.equal(result.seed, 42);
  assert.equal(result.metrics.costUsd, 0.001);
});
