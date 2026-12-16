const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { intentFromStep, forExtension, proposalFromRegions, dialogStateFromMessages, contextView } = require('../out/services/copilot/dialogHost');
const { respond } = require('../out/services/copilot/dialog');
const { parseRunRequest } = require('../out/shared/protocol');
const { ImageProcessor } = require('../out/services/image/ImageProcessor');

test('dialog steps map onto the extension operations', () => {
  assert.deepEqual(intentFromStep({ tool: 'style', args: { style: '3d_pixar' } }).style, 'pixar');
  assert.equal(intentFromStep({ tool: 'upscale', args: { factor: 4 } }).factor, 4);
  assert.equal(intentFromStep({ tool: 'replaceBackground', args: { prompt: 'bãi biển' } }).operation, 'replace_bg');
  assert.equal(intentFromStep({ tool: 'enhance', args: { strength: 'strong' } }, 'tăng nét').enhanceType, 'clarity');
  assert.equal(intentFromStep({ tool: 'enhance', args: {} }, 'ảnh tối quá').enhanceType, 'hdr');
  assert.equal(intentFromStep({ tool: 'recolor', args: { target: 'hair', color: 'đỏ' } }).targetColor, 'red');
});

test('a colour the local recolor model does not know becomes a FLUX region edit', () => {
  const plan = color => ({ type: 'plan', steps: [{ tool: 'recolor', args: { target: 'clothes', color } }], summary: '' });
  assert.equal(forExtension(plan('đỏ')).type, 'plan');
  const result = forExtension(plan('be nhạt'));
  assert.equal(result.type, 'objectEdit');
  assert.match(result.request.instruction, /trang phục sang màu be nhạt/);
});

test('"@vùng 2" reuses the box the user drew', async () => {
  const regions = [
    { id: 'r1', description: 'đèn', mode: 'edit', sourceBox: [0, 0, 100, 100], targetBox: null },
    { id: 'r2', description: 'cái cốc', mode: 'edit', sourceBox: [200, 200, 400, 400], targetBox: null }
  ];
  const state = { ...dialogStateFromMessages([]), regions: regions.map(r => ({ id: r.id, label: r.description })) };
  const { result } = await respond(state, 'xoá @vùng 2', { hasImage: true });
  assert.equal(result.type, 'objectEdit');
  const proposal = proposalFromRegions(result.request, regions);
  assert.equal(proposal.length, 1);
  assert.deepEqual([proposal[0].id, proposal[0].mode, proposal[0].sourceBox], ['r2', 'remove', [200, 200, 400, 400]]);
  assert.equal(proposalFromRegions({ ...result.request, regionIds: ['r4'] }, regions), undefined);
});

test('saved chat messages restore the recent turns and the context view stays small', () => {
  const state = dialogStateFromMessages([{ sender: 'system', text: 'x' }, ...Array.from({ length: 20 }, (_, i) => ({ sender: i % 2 ? 'assistant' : 'user', text: `t${i}` }))]);
  assert.equal(state.turns.length, 12);
  assert.equal(state.turns[11].text, 't19');
  assert.deepEqual(contextView(state), { focusObject: '', lastAction: '', waiting: false });
});

test('chat requests carry bounded region context', () => {
  const base = { version: 2, requestId: 'r', command: 'chat', text: 'xoá vùng 1' };
  assert.equal('regions' in parseRunRequest(base).value, false);
  const { value } = parseRunRequest({ ...base, regions: [
    { id: 'r1', description: 'đèn', mode: 'evil', sourceBox: [0, 0, 100.4, 100], targetBox: [5, 5, 1, 1] },
    { id: 'r1', sourceBox: null }, { id: '__proto__' }, { id: 'r2', sourceBox: [0, 0, 9999, 5] }
  ] });
  assert.equal(value.regions.length, 2);
  assert.deepEqual(value.regions[0], { id: 'r1', description: 'đèn', mode: 'edit', sourceBox: [0, 0, 100, 100], targetBox: null });
  assert.equal(value.regions[1].sourceBox, null);
});

test('enhance strength: light changes less than normal, strong changes more', async () => {
  const input = await sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 170, g: 120, b: 90 } } }).png().toBuffer();
  const distance = async strength => {
    const { data, info } = await sharp(await ImageProcessor.getInstance().enhance(input, 'clarity', strength)).raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height], [16, 16]);
    return Math.abs(data[0] - 170) + Math.abs(data[1] - 120) + Math.abs(data[2] - 90);
  };
  const [light, normal, strong] = [await distance('light'), await distance('normal'), await distance('strong')];
  assert.ok(light > 0 && light < normal && normal < strong, `${light} ${normal} ${strong}`);
});
