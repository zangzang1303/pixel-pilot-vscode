const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDetectedRegions, detectRegions, buildDetectionPrompt } = require('../out/services/ai/RegionDetector');
const { validateFluxBoxEditInput } = require('../out/shared/tool-contracts');

test('Gemini box_2d replies become Klein-ready regions', () => {
  const reply = '```json\n[{"box_2d":[150,780,900,940],"label":"brass floor lamp"},{"box_2d":[152,782,898,941],"label":"duplicate"},'
    + '{"box_2d":[80,380,330,680]},{"box_2d":[500,500,503,900],"label":"sliver"},{"box_2d":[-20,10,1200,400.6],"label":"clamped"},{"label":"no box"}]\n```';
  const regions = parseDetectedRegions(reply, 'painting');
  assert.deepEqual(regions, [
    { label: 'brass floor lamp', box: [150, 780, 900, 940] },
    { label: 'painting', box: [80, 380, 330, 680] },
    { label: 'clamped', box: [0, 10, 1000, 401] }
  ]);
  // Every detected box passes the same validator the Host uses before calling Runware.
  const input = validateFluxBoxEditInput({
    imageId: 'img', instruction: 'Make it black.',
    regions: regions.map((region, i) => ({ id: `r${i + 1}`, description: region.label, mode: 'edit', sourceBox: region.box }))
  });
  assert.equal(input.regions.length, 3);
});

test('detection parsing tolerates prose, single objects, garbage and the region limit', () => {
  assert.deepEqual(parseDetectedRegions('Here you go: [{"box_2d":[1,2,300,400],"label":"cup"}] hope it helps'), [{ label: 'cup', box: [1, 2, 300, 400] }]);
  assert.deepEqual(parseDetectedRegions('{"box_2d":[10,20,500,600],"label":"chair"}'), [{ label: 'chair', box: [10, 20, 500, 600] }]);
  assert.deepEqual(parseDetectedRegions('no objects found'), []);
  assert.deepEqual(parseDetectedRegions('[]'), []);
  const many = JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ box_2d: [i * 100, 0, i * 100 + 90, 500], label: `item ${i}` })));
  assert.equal(parseDetectedRegions(many).length, 5);
  assert.match(buildDetectionPrompt('the lamp'), /"the lamp"/);
});

test('detectRegions sends the image to Gemini as JSON mode and returns the used model', async () => {
  let sent;
  const fetcher = async (url, init) => {
    sent = { url, body: JSON.parse(init.body), headers: init.headers };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '[{"box_2d":[100,200,600,700],"label":"red armchair"}]' }] } }] }), { status: 200 });
  };
  const result = await detectRegions('test-key', Buffer.from('png-bytes'), 'image/png', '  the chair  ', { fetcher });
  assert.deepEqual(result.regions, [{ label: 'red armchair', box: [100, 200, 600, 700] }]);
  assert.equal(result.model, 'gemini-flash-lite-latest');
  assert.equal(sent.body.generationConfig.responseMimeType, 'application/json');
  assert.equal(sent.body.contents[0].parts[1].inlineData.data, Buffer.from('png-bytes').toString('base64'));
  assert.match(sent.body.contents[0].parts[0].text, /"the chair"/);
  assert.equal(sent.headers['x-goog-api-key'], 'test-key');
  assert.ok(!sent.url.includes('test-key'), 'key must not be in the URL');
  await assert.rejects(detectRegions('k', Buffer.from('x'), 'image/png', '   ', { fetcher }), /nhập đối tượng/);
});
