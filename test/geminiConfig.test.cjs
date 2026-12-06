const test = require('node:test');
const assert = require('node:assert/strict');
const { postGemini, geminiText, GEMINI_DEFAULT_MODEL } = require('../out/services/ai/geminiConfig');

const response = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('Gemini calls send the key in a header and fall back past retired or overloaded models', async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, key: init.headers['x-goog-api-key'] });
    if (calls.length === 1) return response(404, { error: { status: 'NOT_FOUND', message: 'retired' } });
    if (calls.length === 2) return response(503, { error: { status: 'UNAVAILABLE', message: 'busy' } });
    return response(200, { candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
  };
  const { json, model } = await postGemini('AIzaTEST', { contents: [] }, { label: 'Gemini', model: 'old-model', fetcher });
  assert.equal(geminiText(json), 'ok');
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => !call.url.includes('key=') && call.key === 'AIzaTEST'));
  assert.match(calls[0].url, /models\/old-model:generateContent$/);
  assert.match(calls[1].url, new RegExp(`models/${GEMINI_DEFAULT_MODEL}:`));
  assert.equal(model, calls[2].url.match(/models\/([^:]+):/)[1]);
});

test('Gemini quota and auth errors stop immediately with the HTTP status kept', async () => {
  let count = 0;
  const fetcher = async () => { count++; return response(429, { error: { status: 'RESOURCE_EXHAUSTED', message: 'quota' } }); };
  await assert.rejects(postGemini('k', {}, { label: 'Gemini OCR', fetcher }), /Gemini OCR HTTP 429: RESOURCE_EXHAUSTED: quota/);
  assert.equal(count, 1);
});
