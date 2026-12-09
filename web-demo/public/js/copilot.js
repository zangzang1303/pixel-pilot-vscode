// Copilot tab: Vietnamese chat → object proposal on the stage, a multi-step plan to confirm, or a reply.
import { $, state, api, toast, guarded, showPreview, switchTab, on, money, seconds } from './core.js';
import { regions, addRegion, render, MODES, MAX_REGIONS, runRegions, problems } from './stage.js';

const CHIPS_NO_IMAGE = ['tạo ảnh con mèo phi hành gia', 'tạo ảnh logo quán cà phê tối giản'];
const CHIPS_IMAGE = ['xoá cái đèn', 'đổi chiếc ghế sang màu vàng', 'di chuyển cái cốc sang phải', 'tách nền rồi phóng to 2x', 'mô tả ảnh này'];

function message(role, text, actions = []) {
  const item = document.createElement('div');
  item.className = `msg ${role}`;
  const body = document.createElement('p');
  body.textContent = text;
  item.appendChild(body);
  if (actions.length) {
    const row = document.createElement('div');
    row.className = 'row';
    for (const action of actions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = action.primary ? 'btn' : 'btn ghost';
      button.textContent = action.label;
      button.addEventListener('click', () => { row.querySelectorAll('button').forEach(b => { b.disabled = true; }); action.run(); });
      row.appendChild(button);
    }
    item.appendChild(row);
  }
  $('chatLog').appendChild(item);
  $('chatLog').scrollTop = $('chatLog').scrollHeight;
  return item;
}

function renderChips() {
  const box = $('chatChips');
  box.innerHTML = '';
  for (const text of state.image ? CHIPS_IMAGE : CHIPS_NO_IMAGE) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = text;
    // Chips only fill the box, like the extension: the user still decides to send.
    chip.addEventListener('click', () => { $('chatText').value = text; $('chatText').focus(); });
    box.appendChild(chip);
  }
}

async function send(text) {
  message('user', text);
  await guarded('Copilot đang xử lý…', async () => {
    const data = await api('/api/copilot', { text, image: state.image || undefined });
    if (data.type === 'regions') return showProposal(data);
    if (data.type === 'plan') return showPlan(text, data);
    message('bot', data.message);
  });
}

function showProposal(data) {
  if (!data.regions.length) { message('bot', `Mình không thấy "${data.intent.object}" trong ảnh.`); return; }
  regions.list = [];
  regions.placingTarget = null;
  for (const found of data.regions.slice(0, MAX_REGIONS)) addRegion({ sourceBox: found.box, mode: data.intent.mode, description: found.label || data.intent.object });
  if (data.intent.mode === 'move') regions.placingTarget = regions.list[0].id;
  $('instruction').value = data.instruction || '';
  render();
  const what = `Đã khoanh ${regions.list.length} vùng cho "${data.intent.object}" (${MODES[data.intent.mode]}) trên ảnh${data.note ? `. ${data.note}` : ''}.`;
  if (data.intent.mode === 'move') {
    message('bot', `${what} Kéo vị trí mới trên ảnh, rồi bấm Chạy FLUX.3 Klein ở tab Chỉnh sửa.`, [{ label: 'Mở tab Chỉnh sửa', primary: true, run: () => switchTab('edit') }]);
    return;
  }
  message('bot', `${what} Kiểm tra khung rồi chạy (khoảng $0.004).`, [
    { label: 'Chạy FLUX.3 Klein', primary: true, run: () => { const issue = problems('flux'); if (issue) { toast(issue); switchTab('edit'); } else runRegions('flux'); } },
    { label: 'Sửa vùng ở tab Chỉnh sửa', run: () => switchTab('edit') }
  ]);
}

function showPlan(text, data) {
  const lines = data.steps.map((step, index) => `${index + 1}. ${step.label} (≈ ${money(step.estimateUsd)})`).join('\n');
  message('bot', `${data.summary}\n${lines}\nTổng ước tính ≈ ${money(data.totalEstimateUsd)}.`, [
    { label: 'Chạy kế hoạch', primary: true, run: () => runPlan(text) },
    { label: 'Huỷ', run: () => message('bot', 'Đã huỷ, không chạy gì.') }
  ]);
}

async function runPlan(text) {
  await guarded('Đang chạy kế hoạch…', async () => {
    const started = Date.now();
    const data = await api('/api/copilot/run', { text, image: state.image || undefined });
    const done = data.steps.map(step => `✓ ${step.label} (${money(step.costUsd)})`).join('\n');
    message('bot', `${done}\nXong trong ${seconds(Date.now() - started)}, tổng ${money(data.costUsd)}.${data.caption ? `\nMô tả: ${data.caption}` : ''}${data.image ? '\nKết quả đang ở khung xem trước: bấm Áp dụng để giữ.' : ''}`);
    if (data.image) showPreview({ before: data.source, after: data.image, title: 'Kết quả Copilot', meta: money(data.costUsd), label: 'Copilot' });
  });
}

export function initCopilot() {
  message('bot', 'Chào bạn! Gõ yêu cầu bằng tiếng Việt: sinh ảnh, tách nền, phóng to, mô tả ảnh, hoặc sửa/xoá/di chuyển một đối tượng trong ảnh. Mình sẽ cho bạn xem kế hoạch hoặc khung vùng trước khi chạy.');
  $('chatForm').addEventListener('submit', event => {
    event.preventDefault();
    const text = $('chatText').value.trim();
    if (!text || state.busy) return;
    $('chatText').value = '';
    send(text);
  });
  $('chatText').addEventListener('keydown', event => {
    if ((event.isComposing || event.keyCode === 229) && event.key === 'Enter') event.preventDefault(); // IME guard
  });
  on('image', renderChips);
  renderChips();
}
