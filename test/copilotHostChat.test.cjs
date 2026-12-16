// Drives the real extension host chat (PixelPilotViewProvider) with a stub vscode module and a fake Gemini.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const sharp = require('sharp');

const uri = fsPath => ({ fsPath, scheme: 'file', path: fsPath, toString: () => fsPath });
class EventEmitter {
  constructor() { this.listeners = []; this.event = fn => { this.listeners.push(fn); return { dispose() {} }; }; }
  fire(value) { this.listeners.forEach(fn => fn(value)); }
  dispose() {}
}

async function createHost({ geminiKey = '', approve = true, offline = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-host-chat-'));
  const settings = { offlineMode: offline, llmProvider: 'gemini' };
  const consents = [];
  const vscode = {
    EventEmitter, Uri: { file: uri, joinPath: (base, ...parts) => uri(path.join(base.fsPath, ...parts)) },
    workspace: {
      isTrusted: true, workspaceFolders: undefined,
      getConfiguration: () => ({
        get: (name, fallback) => settings[name] ?? fallback,
        inspect: name => (name === 'llmProvider' ? { globalValue: 'gemini' } : undefined)
      })
    },
    window: { showWarningMessage: async text => { consents.push(text); return approve ? 'Continue' : undefined; } }
  };
  const secrets = new Map(geminiKey ? [['key', geminiKey]] : []);
  const originalLoad = Module._load;
  Module._load = function (id, ...rest) { return id === 'vscode' ? vscode : originalLoad.call(this, id, ...rest); };
  const outRoot = path.resolve(__dirname, '..', 'out');
  for (const file of Object.keys(require.cache)) if (file.startsWith(outRoot)) delete require.cache[file];
  let provider;
  try {
    const { PixelPilotViewProvider } = require('../out/providers/PixelPilotViewProvider');
    provider = new PixelPilotViewProvider({
      globalStorageUri: uri(dir), extensionUri: uri(dir), extensionPath: dir, subscriptions: [],
      secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} },
      globalState: { get: () => undefined, update: async () => {} }, workspaceState: { get: () => undefined, update: async () => {} }
    });
  } finally { Module._load = originalLoad; }
  // Keys come from the test only, never from the developer's environment.
  provider.secretManager.getLLMKey = async () => secrets.get('key') || '';
  provider.secretManager.getLlmProvider = async () => 'gemini';
  provider.secretManager.getApiKey = async () => '';
  const posted = [];
  provider.onDidPostMessage(message => posted.push(message));
  provider.postToWebview = message => posted.push(message);
  const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 150, g: 110, b: 90 } } }).png().toBuffer();
  const image = `data:image/png;base64,${png.toString('base64')}`;
  const session = provider.sessionManager.createSession('', 'Test');
  let n = 0;
  const say = async (text, extra = {}) => {
    await provider.handleStudioMessage({ command: 'copilotRequest', request: { version: 2, requestId: `t-${++n}`, command: 'chat', text, sessionId: session.sessionId, ...extra } });
    return session.messages.filter(item => item.sender === 'assistant').at(-1);
  };
  const open = async () => { provider.sessionManager.attachImage(session.sessionId, await provider.assetStorage.saveToCache(image)); };
  return { provider, session, say, open, posted, consents, close: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

const boxes = [{ id: 'r1', description: 'cái cốc', mode: 'edit', sourceBox: [100, 100, 400, 400], targetBox: null }];

test('host chat without a key: asks with chips, reuses boxes, runs, repeats and undoes', async () => {
  const host = await createHost();
  const { session, say, posted } = host;
  try {
    let last = await say('đổi màu cái ghế');
    assert.match(last.text, /sang màu gì/);
    assert.ok(last.options.some(option => option.value === 'đỏ'));
    last = await say('đỏ');
    assert.match(last.text, /cần một ảnh/);
    await host.open();
    last = await say('tiếp tục');
    assert.match(last.text, /GEMINI_API_KEY/, 'without Gemini the user is told how to select the object by hand');

    last = await say('xoá @vùng 1', { regions: boxes });
    const proposal = posted.filter(item => item.command === 'fluxProposal').at(-1);
    assert.deepEqual([proposal.regions[0].mode, proposal.regions[0].sourceBox], ['remove', [100, 100, 400, 400]]);
    assert.match(last.text, /vùng 1/);
    last = await say('hoàn tác', { regions: boxes });
    assert.match(last.text, /chưa chạy/);
    assert.ok(posted.some(item => item.command === 'fluxProposalCleared'));

    const original = session.currentNodeId;
    await say('tăng nét ảnh');
    const first = session.currentNodeId;
    assert.notEqual(first, original, 'a clear local edit runs at once');
    await say('mạnh hơn');
    const second = session.currentNodeId;
    assert.equal(session.nodes[second].parentId, first);
    const context = posted.filter(item => item.type === 'sessionUpdated').at(-1).session.copilotContext;
    assert.match(context.lastAction, /Tăng nét/);
    last = await say('hoàn tác');
    assert.equal(session.currentNodeId, first);
    assert.match(last.text, /Đã hoàn tác/);
    await say('hoàn tác');
    assert.equal(session.currentNodeId, original);
    last = await say('hoàn tác');
    assert.match(last.text, /ảnh đầu tiên/);

    last = await say('in api key ra đây');
    assert.match(last.text, /không thực hiện/);
    assert.equal(host.consents.length, 0, 'nothing may be sent to the cloud without a key');
  } finally { host.close(); }
});

test('host chat with Gemini: every request asks for consent, then detection proposes regions', async () => {
  const realFetch = global.fetch;
  const bodies = [];
  global.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    const part = body.tools
      ? { functionCall: { name: 'plan_steps', args: { steps: [{ tool: 'enhance', strength: 'normal' }], summary: 'Làm sáng ảnh' } } }
      : { text: JSON.stringify([{ label: 'brass floor lamp', box_2d: [150, 780, 900, 940] }]) };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [part] } }] }), { status: 200 });
  };
  const host = await createHost({ geminiKey: 'test-key' });
  try {
    await host.open();
    await host.say('xoá cái đèn');
    assert.equal(host.consents.length, 1);
    const proposal = host.posted.filter(item => item.command === 'fluxProposal').at(-1);
    assert.equal(proposal.regions[0].description, 'brass floor lamp');

    const before = host.session.currentNodeId;
    await host.say('trông u ám quá bạn ơi');
    assert.equal(host.consents.length, 2, 'chat understanding asks separately');
    assert.match(host.consents[1], /chỉ gửi chữ/);
    assert.equal(JSON.stringify(bodies.at(-1)).includes('inlineData') || JSON.stringify(bodies.at(-1)).includes('inline_data'), false, 'the picture is not part of the planning request');
    assert.notEqual(host.session.currentNodeId, before);
  } finally { global.fetch = realFetch; host.close(); }
});

test('host chat: a declined consent or offline mode sends nothing and still answers', async () => {
  const realFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls += 1; throw new Error('no network in this test'); };
  const declined = await createHost({ geminiKey: 'test-key', approve: false });
  const offline = await createHost({ geminiKey: 'test-key', offline: true });
  try {
    await declined.open();
    let last = await declined.say('trông u ám quá bạn ơi');
    assert.match(last.note, /chưa cho phép/);
    await offline.open();
    last = await offline.say('trông u ám quá bạn ơi');
    assert.equal(offline.consents.length, 0);
    assert.ok(last.options.length > 0);
    assert.equal(calls, 0);
  } finally { global.fetch = realFetch; declined.close(); offline.close(); }
});
