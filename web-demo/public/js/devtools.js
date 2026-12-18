// Dev Tools tab: compress, icon bundle, Image→Code, OCR and batch compression.
import { $, state, api, toast, guarded, readFile } from './core.js';

const need = () => { if (!state.full) { toast('Mở ảnh trước.'); return false; } return true; };
const compressOptions = () => ({
  format: $('cmpFormat').value,
  quality: Number($('cmpQuality').value),
  maxWidth: $('cmpWidth').value ? Number($('cmpWidth').value) : undefined
});

async function compress() {
  if (!need()) return;
  await guarded('Đang nén ảnh…', async () => {
    const data = await api('/api/compress', { image: state.full, ...compressOptions() });
    $('cmpResult').hidden = false;
    $('cmpSummary').textContent = `${data.summary} · ${data.width}×${data.height}`;
    $('cmpDownload').href = data.file;
    $('cmpDownload').download = data.fileName;
  });
}

async function icons() {
  if (!need()) return;
  await guarded('Đang xuất bộ icon…', async () => {
    const data = await api('/api/icons', { image: state.full, platform: $('iconPlatform').value });
    $('iconResult').hidden = false;
    $('iconSummary').textContent = `${data.files.length} file: ${data.files.slice(0, 6).join(', ')}${data.files.length > 6 ? ', …' : ''}`;
    $('iconDownload').href = data.zip;
    $('iconDownload').download = data.fileName;
    $('iconSnippetWrap').hidden = !data.htmlSnippet;
    $('iconSnippet').textContent = data.htmlSnippet;
  });
}

let previewUrl = '';
async function imageToCode() {
  if (!need()) return;
  const framework = $('codeFramework').value;
  await guarded('Gemini đang đọc giao diện và viết mã… (có thể mất 20–60 giây)', async () => {
    const data = await api('/api/code', { image: state.full, framework });
    showCode(data.code, `${data.framework} · ${data.suggestedFileName}`, data.suggestedFileName, framework.startsWith('html'));
  });
}
async function ocr() {
  if (!need()) return;
  await guarded('Gemini đang đọc chữ trong ảnh…', async () => {
    const data = await api('/api/ocr', { image: state.full });
    if (!data.text) { toast('Không thấy chữ trong ảnh.'); return; }
    showCode(data.text, `OCR · ${data.lines} dòng`, 'ocr.txt', false);
  });
}
function showCode(text, meta, fileName, canPreview) {
  $('codeResult').hidden = false;
  $('codeMeta').textContent = meta;
  $('codeOut').textContent = text;
  const link = $('codeDownload');
  if (link.href.startsWith('blob:')) URL.revokeObjectURL(link.href);
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  link.download = fileName;
  $('codePreviewBtn').hidden = !canPreview;
  $('codePreview').hidden = true;
}
function previewHtml() {
  // Sandboxed with no permissions: scripts (and Tailwind's CDN script) do not run, plain CSS does.
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(new Blob([$('codeOut').textContent], { type: 'text/html' }));
  $('codePreview').src = previewUrl;
  $('codePreview').hidden = false;
  if ($('codeFramework').value === 'html-tailwind') toast('Bản xem trước không chạy script nên lớp Tailwind có thể không hiện; HTML + CSS thuần hiển thị đúng hơn.');
}

let batch = [];
async function pickBatch() {
  const files = [...$('batchFiles').files].slice(0, 10);
  batch = [];
  for (const file of files) {
    try { batch.push({ name: file.name, image: await readFile(file), size: file.size }); } catch (error) { toast(`${file.name}: ${error.message}`); }
  }
  const total = batch.reduce((sum, file) => sum + file.size, 0);
  $('batchPicked').textContent = batch.length ? `Đã chọn ${batch.length} ảnh (${(total / 1048576).toFixed(1)} MB)${$('batchFiles').files.length > 10 ? ', chỉ lấy 10 ảnh đầu' : ''}.` : '';
  $('batchRun').disabled = !batch.length || total > 30 * 1048576;
  if (total > 30 * 1048576) toast('Tổng dung lượng tối đa 30 MB mỗi lần.');
}
async function runBatch() {
  if (!batch.length) return;
  await guarded(`Đang nén ${batch.length} ảnh…`, async () => {
    const data = await api('/api/batch', { files: batch.map(({ name, image }) => ({ name, image })), ...compressOptions() });
    const rows = $('batchRows');
    rows.innerHTML = '';
    for (const item of data.manifest) {
      const tr = document.createElement('tr');
      const name = document.createElement('td');
      name.textContent = item.input;
      const status = document.createElement('td');
      status.textContent = item.status === 'ok'
        ? `${(item.beforeBytes / 1024).toFixed(0)} KB → ${(item.afterBytes / 1024).toFixed(0)} KB${item.keptOriginal ? ' (giữ tệp gốc)' : ''}`
        : `Lỗi: ${item.error}`;
      tr.append(name, status);
      rows.appendChild(tr);
    }
    $('batchResult').hidden = false;
    $('batchDownload').href = data.zip;
    $('batchDownload').download = data.fileName;
  });
}

export function initDevTools() {
  $('cmpQuality').addEventListener('input', () => { $('cmpQualityOut').textContent = $('cmpQuality').value; });
  $('cmpRun').addEventListener('click', compress);
  $('iconRun').addEventListener('click', icons);
  $('codeRun').addEventListener('click', imageToCode);
  $('ocrRun').addEventListener('click', ocr);
  $('codePreviewBtn').addEventListener('click', previewHtml);
  $('batchFiles').addEventListener('change', pickBatch);
  $('batchRun').addEventListener('click', runBatch);
}
