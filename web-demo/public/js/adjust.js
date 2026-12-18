// Free quick edits done in the browser at full resolution: light, colour, rotate, flip, crop. Nothing is sent to the server.
import { $, state, toast, showPreview, guarded, on } from './core.js';
import { regions } from './stage.js';

const SLIDERS = { adjBright: 'Sáng', adjContrast: 'Tương phản', adjSat: 'Bão hoà', adjWarm: 'Ấm' };
const values = () => Object.fromEntries(Object.keys(SLIDERS).map(id => [id, Number($(id).value)]));
const touched = () => Object.values(values()).some(value => value !== 0);

/** One lookup table per channel for brightness, contrast and warmth; saturation needs all three channels. */
export function adjustPixels(data, { bright = 0, contrast = 0, sat = 0, warm = 0 }) {
  const gain = 1 + bright / 100;
  const slope = 1 + contrast / 100;
  const table = [warm * 0.35, 0, -warm * 0.35].map(offset => Float32Array.from({ length: 256 }, (_, v) => (v * gain - 127.5) * slope + 127.5 + offset));
  const s = 1 + sat / 100;
  for (let i = 0; i < data.length; i += 4) {
    const r = table[0][data[i]];
    const g = table[1][data[i + 1]];
    const b = table[2][data[i + 2]];
    const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    data[i] = grey + (r - grey) * s;
    data[i + 1] = grey + (g - grey) * s;
    data[i + 2] = grey + (b - grey) * s;
  }
  return data;
}

async function canvasOf(src, maxSide = 4096) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}
function applySliders(canvas) {
  const context = canvas.getContext('2d');
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const v = values();
  adjustPixels(pixels.data, { bright: v.adjBright, contrast: v.adjContrast, sat: v.adjSat, warm: v.adjWarm });
  context.putImageData(pixels, 0, 0);
}

// Live preview: a small copy redrawn at most once per frame, shown on the stage itself.
let small = null;
let queued = false;
async function livePreview() {
  if (queued || !state.image) return;
  queued = true;
  const image = state.image;
  if (!small || small.image !== image) small = { image, canvas: await canvasOf(image, 640) };
  requestAnimationFrame(() => {
    queued = false;
    if (state.image !== image) return;
    if (!touched()) { $('photo').src = state.image; return; }
    const copy = document.createElement('canvas');
    copy.width = small.canvas.width;
    copy.height = small.canvas.height;
    copy.getContext('2d', { willReadFrequently: true }).drawImage(small.canvas, 0, 0);
    applySliders(copy);
    $('photo').src = copy.toDataURL('image/png');
  });
}
function resetSliders() {
  for (const id of Object.keys(SLIDERS)) { $(id).value = 0; $(`${id}Out`).textContent = '0'; }
  $('adjApply').disabled = true;
  $('adjReset').disabled = true;
}

async function finish(label, build) {
  if (!state.full) { toast('Mở ảnh trước.'); return; }
  await guarded(`${label}…`, async () => {
    const before = await canvasOf(state.full);
    const after = await build(before);
    const sameShape = after.width === before.width && after.height === before.height;
    showPreview({ before: sameShape ? state.image : '', after: after.toDataURL('image/png'), title: label, meta: `${after.width}×${after.height} · miễn phí, chạy ngay trong trình duyệt`, label });
  });
}
function draw(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  paint(canvas.getContext('2d'), canvas);
  return canvas;
}
const crop = (src, x, y, w, h) => draw(w, h, context => context.drawImage(src, Math.round(x), Math.round(y), Math.round(w), Math.round(h), 0, 0, Math.round(w), Math.round(h)));

const ACTIONS = {
  rotate: ['Xoay 90°', src => draw(src.height, src.width, (c, canvas) => { c.translate(canvas.width, 0); c.rotate(Math.PI / 2); c.drawImage(src, 0, 0); })],
  flip: ['Lật ngang', src => draw(src.width, src.height, (c, canvas) => { c.translate(canvas.width, 0); c.scale(-1, 1); c.drawImage(src, 0, 0); })],
  crop: ['Cắt ảnh', src => {
    const choice = $('cropRatio').value;
    if (choice === 'region') {
      const region = regions.list.find(item => item.id === regions.selected) || regions.list[0];
      if (!region) throw new Error('Hãy khoanh một vùng trên ảnh trước rồi cắt theo vùng đó.');
      const [top, left, bottom, right] = region.sourceBox.map(value => value / 1000);
      return crop(src, left * src.width, top * src.height, (right - left) * src.width, (bottom - top) * src.height);
    }
    const [a, b] = choice.split(':').map(Number);
    const ratio = a / b;
    const w = Math.min(src.width, src.height * ratio);
    const h = w / ratio;
    return crop(src, (src.width - w) / 2, (src.height - h) / 2, w, h);
  }]
};

export function initAdjust() {
  for (const id of Object.keys(SLIDERS)) $(id).addEventListener('input', () => {
    $(`${id}Out`).textContent = $(id).value;
    $('adjApply').disabled = !touched() || !state.image;
    $('adjReset').disabled = !touched();
    livePreview();
  });
  $('adjReset').addEventListener('click', () => { resetSliders(); if (state.image) $('photo').src = state.image; });
  $('adjApply').addEventListener('click', () => finish('Chỉnh màu', src => { applySliders(src); return src; }));
  document.querySelectorAll('[data-quick]').forEach(button => button.addEventListener('click', () => finish(...ACTIONS[button.dataset.quick])));
  let last = null;
  on('image', () => { if (state.image !== last) { last = state.image; small = null; resetSliders(); } });
  resetSliders();
}
