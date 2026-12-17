// Shared state, server calls, image loading, preview/apply and history for every tab.
import { markPng, readProvenance } from './provenance.js';

export const $ = id => document.getElementById(id);

export const state = {
  code: '',
  usage: null,
  providers: {},
  image: null,      // working image sent to models (scaled to usage.maxSide)
  full: null,       // same picture at full resolution, for Dev Tools
  ai: '',           // '' | 'generated' | 'edited': written into every exported file
  busy: false,
  history: [],      // { image, full, label, ai }
  pending: null     // preview waiting for Áp dụng / Bỏ qua
};
try { state.code = sessionStorage.getItem('pp-demo-code') || ''; } catch { /* storage may be blocked */ }

const listeners = { image: [], usage: [], regions: [] };
export const on = (event, fn) => listeners[event].push(fn);
export const emit = event => listeners[event].forEach(fn => fn());

// ---------- server ----------
export async function api(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-access-code': state.code },
    body: JSON.stringify(body || {})
  });
  let data = {};
  try { data = await res.json(); } catch { /* non-JSON error page */ }
  if (res.status === 401) { showGate('Mã truy cập không đúng hoặc đã đổi.'); throw new Error(data.error || 'Cần mã truy cập.'); }
  if (!res.ok) throw new Error(data.error || `Lỗi ${res.status}`);
  if (data.usage) setUsage(data.usage);
  return data;
}

export function setUsage(usage) {
  state.usage = usage;
  $('quota').hidden = false;
  $('qBudget').textContent = `Ngân sách hôm nay còn $${usage.remainingUsd.toFixed(3)} / $${usage.budgetUsd}`;
  $('qRuns').textContent = `Bạn còn ${usage.runsLeft} lượt Runware · ${usage.geminiLeft} lượt Gemini`;
  emit('usage');
}

export function showGate(message) {
  $('gate').hidden = false;
  $('gateErr').hidden = !message;
  $('gateErr').textContent = message || '';
  $('gateCode').focus();
}

// ---------- feedback ----------
let toastTimer;
export function toast(message, ok = false) {
  const el = $('toast');
  el.textContent = message;
  el.className = ok ? 'toast ok' : 'toast';
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ok ? 3500 : 7000);
}
export function setBusy(text) {
  state.busy = Boolean(text);
  $('busy').hidden = !text;
  $('busyText').textContent = text || '';
  document.querySelectorAll('[data-busy-lock]').forEach(el => { el.disabled = state.busy || el.dataset.disabledReason === '1'; });
  emit('usage');
}
/** Run an async action with the busy overlay and error toast. */
export async function guarded(text, fn) {
  if (state.busy) return undefined;
  setBusy(text);
  try { return await fn(); } catch (error) { toast(error.message); return undefined; } finally { setBusy(''); }
}
export const money = value => (Number(value) > 0 ? `$${Number(value).toFixed(4).replace(/0+$/, '')}` : 'miễn phí');
export const seconds = ms => `${((ms || 0) / 1000).toFixed(1)} giây`;

// ---------- images ----------
/** Load any image source and return { image (≤ maxSide), full (≤ 4096) } as PNG data URIs. */
export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const encode = maxSide => {
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/png');
      };
      resolve({ image: encode(state.usage ? state.usage.maxSide : 1024), full: encode(4096) });
    };
    img.onerror = () => reject(new Error('Không đọc được ảnh này.'));
    img.src = src;
  });
}

export function readFile(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { reject(new Error('Chỉ nhận ảnh PNG, JPEG hoặc WebP.')); return; }
    if (file.size > 20 * 1024 * 1024) { reject(new Error('Ảnh quá lớn (tối đa 20 MB).')); return; }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Không đọc được tệp.'));
    reader.readAsDataURL(file);
  });
}

/** Put a picture on the stage. original: the untouched upload, kept for Dev Tools byte counts. */
export async function setImage(src, { label = 'Ảnh gốc', original = null, record = true, ai = original ? readProvenance(original) : '' } = {}) {
  const loaded = await loadImage(src);
  state.ai = ai;
  state.image = loaded.image;
  state.full = original || markPng(loaded.full, ai);
  $('photo').src = state.image;
  $('empty').hidden = true;
  $('frame').hidden = false;
  $('downloadCurrent').hidden = false;
  showCurrentFile();
  if (record) pushHistory(label);
  hidePreview();
  emit('image');
}

/** Download link of the current picture, and whether it carries the AI note. */
function showCurrentFile() {
  $('downloadCurrent').href = state.full;
  $('aiNote').hidden = !state.ai;
  $('aiNote').textContent = state.ai === 'generated' ? 'Ảnh do AI tạo' : 'Có phần do AI sửa';
}

function pushHistory(label) {
  state.history.unshift({ image: state.image, full: state.full, label, ai: state.ai });
  state.history = state.history.slice(0, 16);
  renderHistory();
}
/** Step back to the picture before the current one. Returns its label, or '' when there is none. */
export async function undoImage() {
  const index = state.history.findIndex(item => item.image === state.image);
  const previous = state.history[index + 1];
  if (index < 0 || !previous) return '';
  state.history.splice(index, 1);
  state.image = previous.image;
  state.full = previous.full;
  state.ai = previous.ai;
  $('photo').src = previous.image;
  showCurrentFile();
  hidePreview();
  renderHistory();
  emit('image');
  return previous.label;
}
function renderHistory() {
  const box = $('history');
  box.innerHTML = '';
  for (const item of state.history) {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = item.label;
    const img = document.createElement('img');
    img.src = item.image;
    img.alt = item.label;
    button.appendChild(img);
    button.addEventListener('click', async () => {
      state.image = item.image;
      state.full = item.full;
      state.ai = item.ai;
      $('photo').src = item.image;
      showCurrentFile();
      hidePreview();
      emit('image');
      toast(`Đã quay lại: ${item.label}`, true);
    });
    box.appendChild(button);
  }
  $('historyCard').hidden = state.history.length === 0;
}

// ---------- preview / apply ----------
export function showPreview({ before, after, title = 'Xem trước', meta = '', detail = '', label = 'Kết quả', ai = '', rawAfter = '', regionEdit = null }) {
  // A picture stays "AI" after any later edit, so the note survives rotating or sharpening it.
  const origin = state.ai === 'generated' || ai === 'generated' ? 'generated' : ai || state.ai;
  const marked = markPng(after, origin);
  state.pending = { after: marked, label, ai: origin, kept: marked, raw: rawAfter && markPng(rawAfter, origin), regionEdit };
  $('keepWrap').hidden = !rawAfter;
  $('keepOutside').checked = true;
  $('check').hidden = true;
  $('afterImg').onload = () => {
    const img = $('afterImg');
    const ratio = img.naturalWidth / img.naturalHeight;
    $('compare').style.maxWidth = `${Math.round(window.innerHeight * 0.7 * ratio)}px`;
  };
  $('beforeImg').src = before || after;
  $('afterImg').src = after;
  $('beforeImg').hidden = !before;
  $('downloadResult').href = marked;
  $('resultTitle').textContent = title;
  $('resultMeta').textContent = meta;
  $('resultPrompt').textContent = detail;
  $('slider').value = 50;
  $('compare').style.setProperty('--pos', '50%');
  $('result').hidden = false;
  $('result').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}
export function hidePreview() {
  state.pending = null;
  $('result').hidden = true;
}

export function initCore() {
  $('slider').addEventListener('input', () => $('compare').style.setProperty('--pos', `${$('slider').value}%`));
  $('applyResult').addEventListener('click', async () => {
    if (!state.pending) return;
    const { after, label, ai } = state.pending;
    await setImage(after, { label, ai });
    toast('Đã áp dụng. Có thể tiếp tục chỉnh sửa trên ảnh này.', true);
  });
  $('discardResult').addEventListener('click', hidePreview);
  $('keepOutside').addEventListener('change', () => {
    if (!state.pending || !state.pending.raw) return;
    state.pending.after = $('keepOutside').checked ? state.pending.kept : state.pending.raw;
    $('afterImg').src = state.pending.after;
    $('downloadResult').href = state.pending.after;
  });

  $('file').addEventListener('change', async () => {
    const file = $('file').files[0];
    if (!file) return;
    try { const data = await readFile(file); await setImage(data, { label: file.name, original: data }); } catch (error) { toast(error.message); }
    $('file').value = '';
  });
  document.querySelectorAll('[data-sample]').forEach(button => button.addEventListener('click', () =>
    setImage(button.dataset.sample, { label: button.textContent }).catch(error => toast(error.message))));
  const stage = $('stage');
  stage.addEventListener('dragover', event => { event.preventDefault(); stage.classList.add('drop'); });
  stage.addEventListener('dragleave', () => stage.classList.remove('drop'));
  stage.addEventListener('drop', async event => {
    event.preventDefault();
    stage.classList.remove('drop');
    const file = event.dataTransfer.files[0];
    if (!file) return;
    try { const data = await readFile(file); await setImage(data, { label: file.name, original: data }); } catch (error) { toast(error.message); }
  });

  document.querySelectorAll('[data-copy]').forEach(button => button.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($(button.dataset.copy).textContent); toast('Đã sao chép.', true); } catch { toast('Trình duyệt chặn sao chép; hãy bôi đen và sao chép thủ công.'); }
  }));

  $('gateForm').addEventListener('submit', async event => {
    event.preventDefault();
    state.code = $('gateCode').value.trim();
    try {
      const data = await api('/api/session');
      state.providers = data.providers;
      try { sessionStorage.setItem('pp-demo-code', state.code); } catch { /* ignore */ }
      $('gate').hidden = true;
      if (!data.providers.runware) toast('Server chưa cấu hình Runware key: chưa chạy được các công cụ Cloud.');
      else if (!data.providers.gemini) toast('Server chưa cấu hình Gemini key: chưa dùng được Tìm vùng, OCR, Image→Code.');
    } catch (error) {
      $('gateErr').hidden = false;
      $('gateErr').textContent = error.message;
    }
  });
  if (state.code) {
    api('/api/session').then(data => { state.providers = data.providers; $('gate').hidden = true; }).catch(() => showGate(''));
  } else showGate('');
}

// ---------- tabs ----------
export function switchTab(name) {
  document.querySelectorAll('[data-tab]').forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.tab === name)));
  document.querySelectorAll('[data-panel]').forEach(panel => { panel.hidden = panel.dataset.panel !== name; });
  document.body.dataset.tab = name;
  try { sessionStorage.setItem('pp-demo-tab', name); } catch { /* ignore */ }
  emit('image');
}
export function initTabs() {
  document.querySelectorAll('[data-tab]').forEach(tab => tab.addEventListener('click', () => switchTab(tab.dataset.tab)));
  let saved = 'edit';
  try { saved = sessionStorage.getItem('pp-demo-tab') || 'edit'; } catch { /* ignore */ }
  switchTab(['generate', 'edit', 'dev'].includes(saved) ? saved : 'edit');
}
