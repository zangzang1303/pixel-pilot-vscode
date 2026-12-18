// Edit tab tools other than regions: background, upscale, style, analysis. Results go through preview → Áp dụng.
import { $, state, api, toast, guarded, showPreview, money, seconds } from './core.js';

const LABELS = {
  removeBackground: 'Tách nền', upscale: 'Phóng to', enhance: 'Tăng nét', style: 'Đổi phong cách', replaceBackground: 'Thay nền',
  caption: 'Mô tả ảnh', edges: 'Dò biên', depth: 'Bản đồ độ sâu', vectorize: 'Chuyển SVG', extend: 'Vẽ tiếp khung'
};

async function runTool(tool, options = {}) {
  if (!state.image) { toast('Mở ảnh trước.'); return; }
  const label = LABELS[tool] + (tool === 'upscale' ? ` ×${options.factor}` : '');
  await guarded(tool === 'extend' ? 'FLUX.3 đang vẽ tiếp khung… khoảng 15–40 giây, tự thử lại nếu chưa đạt' : `${label}…`, async () => {
    const data = await api('/api/tool', { tool, image: state.image, options });
    const meta = `${data.model || ''} · ${seconds(data.latencyMs)} · ${money(data.costUsd)}`;
    $('toolText').hidden = true;
    $('svgDownload').hidden = true;
    if (data.text && !data.image) {
      $('toolText').hidden = false;
      $('toolText').textContent = `${label}: ${data.text}`;
      toast(`${label} xong (${money(data.costUsd)}).`, true);
      return;
    }
    if (data.svg) {
      const blob = new Blob([data.svg], { type: 'image/svg+xml' });
      const link = $('svgDownload');
      if (link.href.startsWith('blob:')) URL.revokeObjectURL(link.href);
      link.href = URL.createObjectURL(blob);
      link.hidden = false;
      showPreview({ before: data.source, after: link.href, title: label, meta, label });
      toast('Đã tạo SVG. Tải file ở mục Phân tích & chuyển đổi.', true);
      return;
    }
    if (!data.image) { toast(`${label} không trả về ảnh.`); return; }
    showPreview({ before: data.source, after: data.image, ai: data.ai, title: label, meta, detail: data.warning || '', label });
    if (data.warning) toast(data.warning);
  });
}

export function initEdit() {
  document.querySelectorAll('[data-tool]').forEach(button => button.addEventListener('click', () => {
    const tool = button.dataset.tool;
    if (tool === 'upscale') runTool(tool, { factor: Number(button.dataset.factor) });
    else if (tool === 'style') runTool(tool, { style: $('styleName').value });
    else if (tool === 'extend') runTool(tool, { direction: $('extendTarget').value });
    else if (tool === 'replaceBackground') {
      const prompt = $('bgPrompt').value.trim();
      if (!prompt) { toast('Hãy mô tả nền mới.'); $('bgPrompt').focus(); return; }
      runTool(tool, { prompt });
    } else runTool(tool);
  }));
}
