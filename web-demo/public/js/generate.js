// Sinh ảnh tab: Runware FLUX.1 schnell, style presets, seed, 1–4 images, recent prompts.
import { $, state, api, toast, guarded, setImage, switchTab, money } from './core.js';

const RECENT_KEY = 'pp-demo-recent';
let style = '';
let recent = [];
try { recent = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter(item => item && typeof item.prompt === 'string').slice(0, 10); } catch { recent = []; }

function renderStyles() {
  document.querySelectorAll('[data-style]').forEach(chip => chip.classList.toggle('on', chip.dataset.style === style));
}
function renderRecent() {
  const box = $('genRecent');
  box.innerHTML = '';
  for (const item of recent) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = `${item.styleLabel ? `${item.styleLabel} · ` : ''}${item.prompt}`.slice(0, 48);
    chip.title = item.prompt;
    chip.addEventListener('click', () => { $('genPrompt').value = item.prompt; style = item.style || ''; renderStyles(); });
    box.appendChild(chip);
  }
  $('genRecentWrap').hidden = recent.length === 0;
}
function remember(prompt) {
  const styleLabel = document.querySelector(`[data-style="${style}"]`)?.textContent || '';
  recent = [{ prompt, style, styleLabel: style ? styleLabel : '' }, ...recent.filter(item => item.prompt !== prompt || item.style !== style)].slice(0, 10);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch { /* ignore */ }
  renderRecent();
}

async function generate() {
  const prompt = $('genPrompt').value.trim();
  if (!prompt) { toast('Hãy nhập mô tả ảnh.'); $('genPrompt').focus(); return; }
  const [width, height] = $('genSize').value.split('x').map(Number);
  const count = Number($('genCount').value);
  const seedText = $('genSeed').value.trim();
  const seed = /^\d+$/.test(seedText) ? Number(seedText) : undefined;
  remember(prompt);
  await guarded(`Đang sinh ${count} ảnh bằng FLUX.1 schnell…`, async () => {
    const data = await api('/api/generate', { prompt, style, width, height, count, seed });
    const gallery = $('genGallery');
    gallery.innerHTML = '';
    for (const item of data.images) {
      const button = document.createElement('button');
      button.type = 'button';
      const img = document.createElement('img');
      img.src = item.image;
      img.alt = `Ảnh sinh với seed ${item.seed}`;
      const cap = document.createElement('span');
      cap.textContent = `seed ${item.seed} · ${money(item.costUsd)}`;
      button.append(img, cap);
      button.addEventListener('click', async () => {
        await setImage(item.image, { label: `Sinh ảnh · seed ${item.seed}`, ai: 'generated' });
        switchTab('edit');
        toast('Đã đưa ảnh lên khung. Có thể chỉnh sửa ngay.', true);
      });
      gallery.appendChild(button);
    }
    $('genGalleryCard').hidden = false;
    if (!$('genKeepSeed').checked) $('genSeed').value = '';
    else if (data.images[0]) $('genSeed').value = String(data.images[0].seed);
    if (data.images[0] && !state.image) await setImage(data.images[0].image, { label: `Sinh ảnh · seed ${data.images[0].seed}`, ai: 'generated' });
    const total = data.images.reduce((sum, item) => sum + (item.costUsd || 0), 0);
    toast(`Đã sinh ${data.images.length} ảnh, tổng ${money(total)}.${data.images.length < count ? ' Một số ảnh không sinh được.' : ''}`, true);
  });
}

export function initGenerate() {
  document.querySelectorAll('[data-style]').forEach(chip => chip.addEventListener('click', () => { style = chip.dataset.style; renderStyles(); }));
  $('genRun').addEventListener('click', generate);
  $('genPrompt').addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return; // Vietnamese IME composing
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); generate(); }
  });
  renderStyles();
  renderRecent();
}
