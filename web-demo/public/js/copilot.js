// Copilot dock: multi-turn chat beside the canvas. The server keeps the conversation and the approved
// plans; this file renders questions, plans and region proposals, and never runs anything unasked.
import { $, state, api, toast, setBusy, showPreview, hidePreview, switchTab, on, money, seconds, undoImage } from './core.js';
import { regions, addRegion, clearRegions, render, MODES, MAX_REGIONS, runRegions, problems } from './stage.js';

const SUGGEST_NO_IMAGE = ['tạo ảnh con mèo phi hành gia', 'tạo ảnh logo quán cà phê tối giản'];
const SUGGEST_IMAGE = ['làm đẹp ảnh', 'đổi phong cách', 'tách nền rồi phóng to 2x', 'mô tả ảnh'];
const SUGGEST_FOLLOW = ['đậm hơn', 'nhẹ hơn', 'làm lại', 'hoàn tác'];
const SOURCES = { gemini: 'Gemini', rules: 'Luật', context: 'Ngữ cảnh', fallback: 'Chế độ cơ bản' };
const WIDE = matchMedia('(min-width: 1360px)');

const store = {
  get(key) { try { return sessionStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { sessionStorage.setItem(key, value); } catch { /* storage may be blocked */ } }
};
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
let sessionId = store.get('pp-chat-session') || newId();
store.set('pp-chat-session', sessionId);
let transcript = [];
let proposed = ''; // '' | 'copilot' | 'user': who drew the boxes of a proposal that has not been run yet
let memory = { turns: 0, lastAction: '', focusObject: '', waiting: false };

// ---------- messages ----------
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function remember(role, text) {
  transcript = [...transcript, { role, text }].slice(-30);
  store.set('pp-chat-log', JSON.stringify(transcript));
}
function scrollDown() { $('chatLog').scrollTop = $('chatLog').scrollHeight; }

/** Buttons of older messages act on an old picture or question, so only the newest stay active. */
function retireActions() {
  $('chatLog').querySelectorAll('button').forEach(button => { button.disabled = true; });
}

function message(role, text, { actions = [], options = [], source, note, steps, save = true } = {}) {
  const item = el('div', `msg ${role}`);
  if (text) item.appendChild(el('p', '', text));
  if (steps) item.appendChild(steps);
  if (options.length) {
    const row = el('div', 'options');
    for (const option of options) {
      const chip = el('button', 'chip', option.label);
      chip.type = 'button';
      chip.addEventListener('click', () => choose(option.value, option.label));
      row.appendChild(chip);
    }
    item.appendChild(row);
  }
  if (actions.length) {
    const row = el('div', 'row');
    for (const action of actions) {
      const button = el('button', action.primary ? 'btn' : 'btn ghost', action.label);
      button.type = 'button';
      button.addEventListener('click', () => {
        if (state.busy) return;
        if (action.run() !== false) row.querySelectorAll('button').forEach(b => { b.disabled = true; });
      });
      row.appendChild(button);
    }
    item.appendChild(row);
  }
  if (source || note) item.appendChild(el('span', 'src', [SOURCES[source], note].filter(Boolean).join(' · ')));
  $('chatLog').appendChild(item);
  scrollDown();
  if (save && text) remember(role, text);
  return item;
}

/** A suggestion ending in a space ("xoá ") is a sentence to finish; anything else is sent as is. */
function choose(value, label) {
  if (/\s$/.test(value)) { $('chatText').value = value; $('chatText').focus(); return; }
  send(value, label);
}

// ---------- context bar and suggestions ----------
function renderContext() {
  const bar = $('ctxBar');
  bar.innerHTML = '';
  const add = (text, className = '') => bar.appendChild(el('span', `ctx ${className}`, text));
  if (state.image) {
    const photo = $('photo');
    add(photo.naturalWidth ? `Ảnh ${photo.naturalWidth}×${photo.naturalHeight}` : 'Đã có ảnh');
  } else add('Chưa có ảnh');
  if (regions.list.length) add(`${regions.list.length} vùng`);
  if (memory.focusObject) add(`Đang nói về: ${memory.focusObject}`);
  if (memory.lastAction) add(`Gần nhất: ${memory.lastAction}`);
  if (memory.waiting) add('Đang chờ bạn trả lời', 'wait');
  $('chatForget').hidden = !memory.turns && !transcript.length;
}
function renderSuggestions() {
  const box = $('chatChips');
  box.innerHTML = '';
  if (memory.waiting) return;
  const list = !state.image ? SUGGEST_NO_IMAGE : memory.lastAction ? SUGGEST_FOLLOW : SUGGEST_IMAGE;
  for (const text of list) {
    const chip = el('button', 'chip', text);
    chip.type = 'button';
    chip.addEventListener('click', () => choose(text, text));
    box.appendChild(chip);
  }
}
function refresh() { renderContext(); renderSuggestions(); scrollDown(); }

// ---------- conversation ----------
async function send(text, shown = text) {
  if (state.busy) { toast('Đợi thao tác đang chạy xong đã nhé.'); return; }
  closeMentions();
  retireActions();
  message('user', shown);
  const typing = el('div', 'msg bot typing', 'Đang suy nghĩ…');
  $('chatLog').appendChild(typing);
  scrollDown();
  setBusy('Copilot đang đọc yêu cầu…');
  const hadMemory = memory.turns > 0;
  try {
    const data = await api('/api/copilot', {
      sessionId, text, image: state.image || undefined,
      regions: regions.list.map(({ id, description, mode }) => ({ id, label: description.trim(), mode }))
    });
    typing.remove();
    memory = data.context;
    if (hadMemory && data.context.turns <= 2) message('bot', 'Server vừa khởi động lại nên mình đã quên các lượt trước.', { save: false });
    show(data);
  } catch (error) {
    typing.remove();
    message('bot', error.message, { save: false, actions: [{ label: 'Thử lại', run: () => { send(text, shown); } }] });
  } finally {
    setBusy('');
    refresh();
  }
}

function show(data) {
  const meta = { source: data.source, note: data.note };
  if (data.type === 'regions') return showProposal(data, meta);
  if (data.type === 'plan') return showPlan(data, meta);
  if (data.type === 'undo') return undo(meta);
  return message('bot', data.message, { ...meta, options: data.options || [] });
}

async function undo(meta) {
  if (state.pending) { hidePreview(); message('bot', 'Đã bỏ kết quả đang xem trước. Ảnh hiện tại vẫn giữ nguyên.', meta); return; }
  if (proposed && regions.list.length) {
    if (proposed === 'copilot') clearRegions();
    message('bot', proposed === 'copilot' ? 'Đã bỏ khung vừa đề xuất. Ảnh chưa thay đổi gì.' : 'Đã bỏ đề xuất, khung của bạn vẫn còn. Ảnh chưa thay đổi gì.', meta);
    proposed = '';
    return;
  }
  const label = await undoImage();
  message('bot', label ? `Đã hoàn tác, quay về: ${label}.` : 'Đây là ảnh đầu tiên, không còn bước nào để hoàn tác.', meta);
}

const numberOf = id => id.slice(1);

function showProposal(data, meta) {
  const { mode, object } = data.intent;
  let ids;
  if (data.regionIds) {
    ids = data.regionIds.filter(id => regions.list.some(region => region.id === id));
    for (const region of regions.list.filter(item => ids.includes(item.id))) {
      region.mode = mode;
      region.targetBox = null;
      if (!region.description.trim()) region.description = 'vật trong khung';
    }
  } else {
    if (!data.regions.length) {
      message('bot', `Mình không thấy "${object}" trong ảnh. Thử gọi tên khác, hoặc khoanh vật đó ở tab Chỉnh sửa rồi nhắn "@vùng 1 …".`, meta);
      return;
    }
    regions.list = [];
    for (const found of data.regions.slice(0, MAX_REGIONS)) addRegion({ sourceBox: found.box, mode, description: found.label || object });
    ids = regions.list.map(region => region.id);
  }
  if (!data.regionIds) proposed = 'copilot';
  else if (!proposed) proposed = 'user';
  regions.placingTarget = mode === 'move' ? ids[0] : null;
  $('instruction').value = data.instruction || '';
  render();

  const names = ids.map(id => `vùng ${numberOf(id)}`).join(', ');
  const what = data.regionIds ? `${MODES[mode]} ${names}` : `Đã khoanh ${names} cho "${object}" (${MODES[mode]})`;
  const text = `${what}.${data.instruction ? `\nYêu cầu: ${data.instruction}` : ''}\n${mode === 'move' ? 'Kéo chuột trên ảnh để đặt vị trí mới, rồi bấm Chạy.' : 'Kiểm tra khung trên ảnh rồi bấm Chạy.'} Khoảng $0.004.`;
  message('bot', text, { ...meta, actions: [
    { label: 'Chạy FLUX.3', primary: true, run: () => {
      const issue = problems('flux', ids);
      if (issue) { toast(issue); return false; }
      runProposal(ids);
      return true;
    } },
    { label: 'Chỉnh khung', run: () => { switchTab('edit'); closeOnSmall(); return false; } }
  ] });
  if (mode === 'move') closeOnSmall();
}

async function runProposal(ids) {
  closeOnSmall();
  proposed = '';
  const result = await runRegions('flux', ids);
  if (!result) { message('bot', 'Chưa chạy được. Bạn có thể nhắn "làm lại" để thử lần nữa.'); refresh(); return; }
  offerApply(`✓ FLUX.3 xong trong ${seconds(result.latencyMs)}, ${money(result.costUsd)}.`);
}

function offerApply(text, steps) {
  message('bot', `${text}\nKết quả đang ở khung xem trước.`, { steps, actions: [
    { label: 'Áp dụng', primary: true, run: () => { if (state.pending) $('applyResult').click(); } },
    { label: 'Bỏ qua', run: () => hidePreview() }
  ] });
  refresh();
}

function stepList(steps) {
  const list = el('ol', 'steps');
  for (const step of steps) {
    const item = el('li', step.status || '');
    item.appendChild(el('span', 'name', step.label));
    item.appendChild(el('span', 'cost', step.cost));
    list.appendChild(item);
  }
  return list;
}

function showPlan(data, meta) {
  const steps = stepList(data.steps.map(step => ({ label: step.label, cost: step.estimateUsd ? `≈ ${money(step.estimateUsd)}` : 'miễn phí' })));
  const total = data.totalEstimateUsd ? `Ước tính tối đa ${money(data.totalEstimateUsd)}.` : 'Không tốn phí.';
  message('bot', `${data.steps.length > 1 ? `Kế hoạch ${data.steps.length} bước.` : 'Mình sẽ chạy:'} ${total}`, { ...meta, steps, actions: [
    { label: 'Chạy', primary: true, run: () => { runPlan(data.planId, steps); } },
    { label: 'Huỷ', run: () => { message('bot', 'Đã huỷ, không chạy gì.'); } }
  ] });
}

async function runPlan(planId, steps) {
  const items = [...steps.children];
  items.forEach(item => { item.className = 'run'; });
  setBusy('Đang chạy kế hoạch…');
  const started = Date.now();
  try {
    const data = await api('/api/copilot/run', { sessionId, planId, image: state.image || undefined });
    memory = data.context;
    items.forEach((item, index) => {
      item.className = index < data.steps.length ? 'ok' : data.failed && index === data.steps.length ? 'bad' : 'skip';
      if (data.steps[index]) item.querySelector('.cost').textContent = money(data.steps[index].costUsd);
    });
    const lines = [data.failed
      ? `Dừng ở bước "${data.failed.label}": ${data.failed.error} Các bước trước đó vẫn được giữ.`
      : `✓ Xong trong ${seconds(Date.now() - started)}, ${money(data.costUsd)}.`];
    if (data.caption) lines.push(`Mô tả: ${data.caption}`);
    if (data.image) {
      showPreview({ before: data.source, after: data.image, ai: data.ai, title: 'Kết quả Copilot', meta: money(data.costUsd), label: memory.lastAction || 'Copilot' });
      closeOnSmall();
      offerApply(lines.join('\n'));
    } else message('bot', lines.join('\n'));
    if (data.svg) {
      const link = el('a', 'btn ghost', 'Tải SVG');
      link.download = 'pixel-pilot.svg';
      link.href = URL.createObjectURL(new Blob([data.svg], { type: 'image/svg+xml' }));
      $('chatLog').lastElementChild.appendChild(link);
      scrollDown();
    }
  } catch (error) {
    items.forEach(item => { item.className = 'bad'; });
    message('bot', error.message, { actions: [{ label: 'Thử lại', run: () => { send('làm lại'); } }] });
  } finally {
    setBusy('');
    refresh();
  }
}

// ---------- @vùng ----------
function closeMentions() { $('mentions').hidden = true; }
function updateMentions() {
  const box = $('mentions');
  const match = /@[^\s@]*$/.exec($('chatText').value);
  box.hidden = !match;
  if (!match) return;
  box.innerHTML = '';
  if (!regions.list.length) { box.appendChild(el('span', 'muted small', 'Chưa có vùng nào. Khoanh vật trên ảnh ở tab Chỉnh sửa trước.')); return; }
  for (const region of regions.list) {
    const button = el('button', 'chip', `Vùng ${numberOf(region.id)}${region.description ? `: ${region.description}` : ''}`);
    button.type = 'button';
    button.addEventListener('click', () => {
      $('chatText').value = $('chatText').value.replace(/@[^\s@]*$/, `@vùng ${numberOf(region.id)} `);
      closeMentions();
      $('chatText').focus();
    });
    box.appendChild(button);
  }
}

// ---------- dock ----------
function setDock(open, focus = false) {
  document.body.classList.toggle('dock-open', open);
  $('dockToggle').setAttribute('aria-expanded', String(open));
  if (open) { scrollDown(); if (focus) $('chatText').focus(); }
}
function closeOnSmall() { if (!WIDE.matches) setDock(false); }

export function initCopilot() {
  try { transcript = JSON.parse(store.get('pp-chat-log') || '[]').filter(item => item && typeof item.text === 'string'); } catch { transcript = []; }
  for (const item of transcript) message(item.role === 'user' ? 'user' : 'bot', item.text, { save: false });
  const greet = () => message('bot', 'Chào bạn! Nói điều bạn muốn làm với ảnh, bằng tiếng Việt thường ngày. Thiếu thông tin thì mình sẽ hỏi lại; chạy xong bạn có thể nhắn "đậm hơn", "làm lại" hay "hoàn tác". Mình luôn cho xem trước khi chạy.', { save: false });
  if (!transcript.length) greet();

  $('chatForm').addEventListener('submit', event => {
    event.preventDefault();
    const text = $('chatText').value.trim();
    if (!text || state.busy) return;
    $('chatText').value = '';
    send(text);
  });
  $('chatText').addEventListener('keydown', event => {
    if ((event.isComposing || event.keyCode === 229) && event.key === 'Enter') event.preventDefault(); // IME guard
    if (event.key === 'Escape') closeMentions();
  });
  $('chatText').addEventListener('input', updateMentions);
  $('chatForget').addEventListener('click', async () => {
    if (state.busy) return;
    try { await api('/api/copilot/reset', { sessionId }); } catch { /* a new session id forgets it anyway */ }
    sessionId = newId();
    store.set('pp-chat-session', sessionId);
    transcript = [];
    store.set('pp-chat-log', '[]');
    memory = { turns: 0, lastAction: '', focusObject: '', waiting: false };
    $('chatLog').innerHTML = '';
    greet();
    refresh();
  });

  $('dockToggle').addEventListener('click', () => setDock(!document.body.classList.contains('dock-open'), true));
  $('dockClose').addEventListener('click', () => { setDock(false); $('dockToggle').focus(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !WIDE.matches) setDock(false); });
  WIDE.addEventListener('change', () => setDock(WIDE.matches));
  setDock(WIDE.matches);

  $('photo').addEventListener('load', renderContext);
  on('image', refresh);
  on('regions', renderContext);
  refresh();
}
