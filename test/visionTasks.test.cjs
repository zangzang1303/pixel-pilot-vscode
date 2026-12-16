const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCodeGenPrompt, stripMarkdownCodeBlocks, codeGenFileName, isCodeGenFramework, geminiOcr, geminiImageToCode } = require('../out/services/ai/visionTasks');
const { createZip, crc32 } = require('../web-demo/lib/zip.cjs');

const reply = text => async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });

test('vision task prompts and helpers are shared by the extension and the web demo', () => {
  assert.match(buildCodeGenPrompt('vue-tailwind'), /using vue-tailwind/);
  assert.equal(stripMarkdownCodeBlocks('```tsx\nconst a = 1;\n```'), 'const a = 1;');
  assert.equal(codeGenFileName('react-tailwind'), 'GeneratedComponent.tsx');
  assert.equal(codeGenFileName('vue-tailwind'), 'GeneratedComponent.vue');
  assert.equal(codeGenFileName('html-css'), 'generated_mockup.html');
  assert.equal(isCodeGenFramework('html-css'), true);
  assert.equal(isCodeGenFramework('angular'), false);
});

test('Gemini OCR and image-to-code parse the model reply without network access', async () => {
  const ocr = await geminiOcr('k', Buffer.from('x'), 'image/png', { fetcher: reply('Dòng 1\n\nDòng 2\n') });
  assert.deepEqual(ocr, { fullText: 'Dòng 1\n\nDòng 2', lines: ['Dòng 1', 'Dòng 2'] });
  const code = await geminiImageToCode('k', Buffer.from('x'), 'image/png', 'html-css', { fetcher: reply('```html\n<p>hi</p>\n```') });
  assert.equal(code.code, '<p>hi</p>');
  await assert.rejects(geminiImageToCode('k', Buffer.from('x'), 'image/png', 'html-css', { fetcher: reply('  ') }), /no code/);
});

test('web demo zip writer produces a readable stored archive', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  const zip = createZip([{ path: 'a.txt', buffer: Buffer.from('xin chào') }, { path: 'thư mục/b.bin', buffer: Buffer.from([1, 2, 3]) }]);
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  assert.equal(zip.readUInt16LE(end + 10), 2);
  assert.ok(zip.includes(Buffer.from('thư mục/b.bin', 'utf8')));
});

test('plain HTML + CSS code generation never asks for Tailwind', () => {
  assert.doesNotMatch(buildCodeGenPrompt('html-css'), /use modern tailwind/i);
  assert.match(buildCodeGenPrompt('html-css'), /plain CSS/);
  assert.match(buildCodeGenPrompt('react-tailwind'), /use modern tailwind/i);
});
