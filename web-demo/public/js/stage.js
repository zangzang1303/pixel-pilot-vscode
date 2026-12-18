// Region drawing on the stage ([top, left, bottom, right] on a 0–1000 grid) and the FLUX.3 / Inpaint runs.
import { $, state, api, toast, guarded, showPreview, on, emit, money, seconds } from './core.js';
import { checkResult, onRerun } from './check.js';

const COLORS = ['#a78bfa', '#22d3ee', '#fbbf24', '#f472b6', '#4ade80'];
export const MODES = { edit: 'Sửa', move: 'Di chuyển', remove: 'Xoá' };
export const MAX_REGIONS = 5;

export const regions = { list: [], selected: null, placingTarget: null };

const clamp = value => Math.max(0, Math.min(1000, Math.round(value)));
const toBox = (a, b) => [Math.min(a.y, b.y), Math.min(a.x, b.x), Math.max(a.y, b.y), Math.max(a.x, b.x)];
const bigEnough = box => box[2] - box[0] >= 15 && box[3] - box[1] >= 15;
let drag = null;

function pointFromEvent(event) {
  const rect = $('photo').getBoundingClientRect();
  return { x: clamp((event.clientX - rect.left) / rect.width * 1000), y: clamp((event.clientY - rect.top) / rect.height * 1000) };
}

export function addRegion({ sourceBox, mode = 'edit', description = '', targetBox = null }) {
  const used = new Set(regions.list.map(region => region.id));
  let n = 1;
  while (used.has(`r${n}`)) n += 1;
  const color = COLORS.find(c => !regions.list.some(region => region.color === c)) || COLORS[n % COLORS.length];
  regions.list.push({ id: `r${n}`, sourceBox, mode, description, targetBox, color });
  regions.selected = `r${n}`;
}
export function clearRegions() {
  regions.list = [];
  regions.placingTarget = null;
  render();
}

// The server's CSP forbids inline style attributes, so position boxes through the CSSOM.
function place(div, box) {
  div.style.top = `${box[0] / 10}%`;
  div.style.left = `${box[1] / 10}%`;
  div.style.height = `${(box[2] - box[0]) / 10}%`;
  div.style.width = `${(box[3] - box[1]) / 10}%`;
}
function renderBoxes() {
  const overlay = $('overlay');
  overlay.innerHTML = '';
  let arrows = '';
  const add = (box, className, color, label) => {
    const div = document.createElement('div');
    div.className = `box ${className}`;
    place(div, box);
    div.style.setProperty('--c', color);
    if (label) { const lab = document.createElement('span'); lab.className = 'lab'; lab.textContent = label; div.appendChild(lab); }
    overlay.appendChild(div);
  };
  for (const region of regions.list) {
    const cls = [region.mode === 'remove' ? 'remove' : '', region.id === regions.selected ? 'selected' : ''].join(' ');
    add(region.sourceBox, cls, region.color, `Vùng ${region.id.slice(1)} · ${MODES[region.mode].toLowerCase()}${region.mode === 'move' ? ' (gốc)' : ''}`);
    if (region.mode === 'move' && region.targetBox) {
      add(region.targetBox, 'target', region.color, `Vùng ${region.id.slice(1)} · đích`);
      const s = region.sourceBox;
      const t = region.targetBox;
      arrows += `<line x1="${(s[1] + s[3]) / 2}" y1="${(s[0] + s[2]) / 2}" x2="${(t[1] + t[3]) / 2}" y2="${(t[0] + t[2]) / 2}" stroke="${region.color}" stroke-width="4" stroke-dasharray="14 10" vector-effect="non-scaling-stroke"/>`;
    }
  }
  if (drag && drag.box) add(drag.box, 'draft', '#fff', regions.placingTarget ? 'vị trí mới' : '');
  $('arrows').innerHTML = arrows;
}

function renderList() {
  const list = $('regions');
  list.innerHTML = '';
  for (const region of regions.list) {
    const li = document.createElement('li');
    li.className = 'region';
    li.style.setProperty('--c', region.color);
    li.innerHTML = `<span class="sw"></span>
      <select aria-label="Chế độ của ${region.id}">${Object.entries(MODES).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select>
      <input data-desc="${region.id}" maxlength="120" placeholder="Vùng ${region.id.slice(1)}: đối tượng, vd. chiếc ghế">
      <span class="acts">
        <button type="button" class="icon move-target" title="Kéo vị trí mới trên ảnh" aria-label="Đặt vị trí mới cho ${region.id}" hidden>➜</button>
        <button type="button" class="icon del" title="Bỏ vùng này" aria-label="Bỏ ${region.id}">✕</button>
      </span>`;
    const select = li.querySelector('select');
    const input = li.querySelector('input');
    const moveButton = li.querySelector('.move-target');
    select.value = region.mode;
    input.value = region.description;
    moveButton.hidden = region.mode !== 'move';
    moveButton.classList.toggle('on', regions.placingTarget === region.id);
    select.addEventListener('change', () => {
      region.mode = select.value;
      if (region.mode === 'move' && !region.targetBox) regions.placingTarget = region.id;
      if (region.mode !== 'move' && regions.placingTarget === region.id) regions.placingTarget = null;
      render();
    });
    input.addEventListener('input', () => { region.description = input.value; updateRunState(); emit('regions'); });
    input.addEventListener('focus', () => { regions.selected = region.id; renderBoxes(); });
    moveButton.addEventListener('click', () => { regions.placingTarget = regions.placingTarget === region.id ? null : region.id; render(); });
    li.querySelector('.del').addEventListener('click', () => {
      regions.list = regions.list.filter(item => item !== region);
      if (regions.placingTarget === region.id) regions.placingTarget = null;
      render();
    });
    if (region.mode === 'move' && !region.targetBox) {
      const note = document.createElement('p');
      note.className = 'note';
      note.textContent = regions.placingTarget === region.id ? 'Kéo chuột trên ảnh để đặt vị trí mới.' : 'Bấm ➜ rồi kéo vị trí mới trên ảnh.';
      li.appendChild(note);
    }
    list.appendChild(li);
  }
  $('regionsEmpty').hidden = regions.list.length > 0;
  $('clearRegions').disabled = regions.list.length === 0;
}

/** ids: check only these regions (a Copilot proposal) instead of everything drawn. */
export function problems(engine = 'flux', ids = null) {
  if (!state.image) return 'Mở ảnh trước.';
  const list = ids ? regions.list.filter(region => ids.includes(region.id)) : regions.list;
  if (!list.length) return 'Khoanh ít nhất một vùng.';
  const unnamed = list.find(region => !region.description.trim());
  if (unnamed) return `Vùng ${unnamed.id.slice(1)} cần mô tả đối tượng.`;
  if (engine === 'flux') {
    const noTarget = list.find(region => region.mode === 'move' && !region.targetBox);
    if (noTarget) return `Vùng ${noTarget.id.slice(1)} cần vị trí mới.`;
  } else if (list.some(region => region.mode === 'move')) return 'Inpaint không di chuyển được đối tượng.';
  if (list.some(region => region.mode === 'edit') && !$('instruction').value.trim()) return 'Vùng Sửa cần yêu cầu chung (muốn đổi thành gì).';
  if (state.usage && state.usage.runsLeft <= 0) return 'Bạn đã hết lượt Runware hôm nay.';
  return '';
}
export function updateRunState() {
  const issue = problems('flux');
  $('runFlux').disabled = Boolean(issue) || state.busy;
  $('runInpaint').disabled = Boolean(problems('inpaint')) || state.busy;
  $('estimate').textContent = issue ? issue : 'FLUX.3 Klein: khoảng $0.004 và 10–15 giây mỗi lần chạy.';
}
export function render() {
  renderBoxes();
  renderList();
  updateRunState();
  emit('regions');
  const tab = document.body.dataset.tab;
  $('hint').textContent = !state.image ? ''
    : regions.placingTarget ? `Kéo chuột trên ảnh để đặt vị trí mới cho vùng ${regions.placingTarget.slice(1)}.`
      : tab === 'edit' ? 'Kéo chuột trên ảnh để khoanh vùng. Mỗi lần chạy tối đa 5 vùng, trộn Sửa / Di chuyển / Xoá.'
        : '';
}

const payload = ids => regions.list.filter(region => !ids || ids.includes(region.id)).map(({ id, description, mode, sourceBox, targetBox }) =>
  ({ id, description: description.trim(), mode, sourceBox, ...(mode === 'move' ? { targetBox } : {}) }));

export async function runRegions(engine, ids = null) {
  const issue = problems(engine, ids);
  if (issue) { toast(issue); return undefined; }
  const label = engine === 'flux' ? 'FLUX.3 Klein' : 'Inpaint FLUX.1';
  const sent = payload(ids);
  const instruction = $('instruction').value.trim();
  const outcome = await guarded(`${label} đang vẽ lại ảnh… khoảng 10–15 giây`, async () => {
    const data = await api('/api/tool', {
      tool: engine === 'flux' ? 'fluxEdit' : 'inpaint',
      image: state.image,
      options: { regions: sent, instruction }
    });
    const kept = data.rawImage ? ` · Model đã đổi ${String(data.changedPct).replace('.', ',')}% điểm ảnh ngoài vùng, ảnh gốc đã được dán lại${data.changedPct > 10 ? '. Model vẽ lệch nhiều: xem kỹ mép vùng, hoặc bỏ chọn ô giữ nguyên để xem bản thô' : ''}` : '';
    showPreview({ before: data.source, after: data.image, rawAfter: data.rawImage, ai: data.ai, title: label, meta: `${seconds(data.latencyMs)} · ${money(data.costUsd)}${kept}`, detail: `Gửi tới model: ${data.sent || ''}`, label,
      regionEdit: { engine, before: data.source, regions: sent, instruction } });
    toast(`Xong trong ${seconds(data.latencyMs)}, chi phí ${money(data.costUsd)}. Bấm Áp dụng để giữ kết quả.`, true);
    return data;
  });
  // Not awaited: the visitor can already compare or apply while Gemini looks at the result.
  if (outcome && $('autoCheck').checked) checkResult();
  return outcome;
}

export function initStage() {
  const frame = $('frame');
  frame.addEventListener('pointerdown', event => {
    if (state.busy || event.button !== 0) return;
    // Other tabs only accept the new position Copilot asked for.
    if (document.body.dataset.tab !== 'edit' && !regions.placingTarget) return;
    if (!regions.placingTarget && regions.list.length >= MAX_REGIONS) { toast(`Tối đa ${MAX_REGIONS} vùng mỗi lần chạy.`); return; }
    frame.setPointerCapture(event.pointerId);
    drag = { start: pointFromEvent(event), box: null };
  });
  frame.addEventListener('pointermove', event => {
    if (!drag) return;
    drag.box = toBox(drag.start, pointFromEvent(event));
    renderBoxes();
  });
  frame.addEventListener('pointerup', () => {
    if (!drag) return;
    const box = drag.box;
    drag = null;
    if (!box || !bigEnough(box)) { renderBoxes(); return; }
    if (regions.placingTarget) {
      const region = regions.list.find(item => item.id === regions.placingTarget);
      if (region) region.targetBox = box;
      regions.placingTarget = null;
    } else {
      addRegion({ sourceBox: box });
      setTimeout(() => { const input = document.querySelector(`[data-desc="${regions.selected}"]`); if (input) input.focus(); }, 0);
    }
    render();
  });
  $('instruction').addEventListener('input', updateRunState);
  $('clearRegions').addEventListener('click', clearRegions);
  $('runFlux').addEventListener('click', () => runRegions('flux'));
  onRerun(ids => {
    if (ids.some(id => !regions.list.some(region => region.id === id))) { toast('Vùng đã bị xoá, hãy khoanh lại.'); return; }
    runRegions('flux', ids);
  });
  $('runInpaint').addEventListener('click', () => runRegions('inpaint'));

  $('detectForm').addEventListener('submit', async event => {
    event.preventDefault();
    const query = $('detectText').value.trim();
    if (!state.image) { toast('Mở ảnh trước.'); return; }
    if (!query) return;
    await guarded('Gemini đang tìm vùng…', async () => {
      const data = await api('/api/detect', { image: state.image, query });
      if (!data.regions.length) { toast(`Không tìm thấy "${query}" trong ảnh.`); return; }
      let added = 0;
      for (const found of data.regions) {
        if (regions.list.length >= MAX_REGIONS) break;
        addRegion({ sourceBox: found.box, description: found.label || query });
        added += 1;
      }
      render();
      toast(`Gemini khoanh ${added} vùng trong ${seconds(data.latencyMs)}. Kiểm tra khung rồi chọn chế độ.`, true);
    });
  });

  // A new picture invalidates the boxes drawn on the previous one.
  let lastImage = null;
  on('image', () => {
    if (state.image !== lastImage) { lastImage = state.image; regions.list = []; regions.placingTarget = null; }
    render();
  });
  on('usage', updateRunState);
  render();
}
