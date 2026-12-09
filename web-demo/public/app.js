{
  const $ = id => document.getElementById(id);
  const COLORS = ['#a78bfa', '#22d3ee', '#fbbf24', '#f472b6', '#4ade80'];
  const MODES = { edit: 'Sửa', move: 'Di chuyển', remove: 'Xoá' };
  const MAX_REGIONS = 5;

  const state = {
    code: '', usage: null, providers: {},
    image: null,          // data URI currently on the stage
    regions: [],          // { id, description, mode, sourceBox, targetBox, color }
    selected: null,
    placingTarget: null,  // region id waiting for its move target
    busy: false,
    history: []           // { before, after, costUsd }
  };
  try { state.code = sessionStorage.getItem('pp-demo-code') || ''; } catch { /* storage may be blocked */ }

  // ---------- server calls ----------
  async function api(path, body) {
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

  function setUsage(usage) {
    state.usage = usage;
    $('quota').hidden = false;
    $('qBudget').textContent = `Ngân sách hôm nay còn $${usage.remainingUsd.toFixed(3)} / $${usage.budgetUsd}`;
    $('qEdits').textContent = `Bạn còn ${usage.editsLeft} lượt FLUX`;
    updateRunState();
  }

  // ---------- access gate ----------
  function showGate(message) {
    $('gate').hidden = false;
    $('gateErr').hidden = !message;
    $('gateErr').textContent = message || '';
    $('gateCode').focus();
  }
  $('gateForm').addEventListener('submit', async event => {
    event.preventDefault();
    state.code = $('gateCode').value.trim();
    try {
      const data = await api('/api/session');
      state.providers = data.providers;
      try { sessionStorage.setItem('pp-demo-code', state.code); } catch { /* ignore */ }
      $('gate').hidden = true;
      if (!data.providers.runware) toast('Server chưa cấu hình Runware key: chưa chạy được FLUX.');
      else if (!data.providers.gemini) toast('Server chưa cấu hình Gemini key: chưa dùng được Tìm vùng và Copilot.');
    } catch (error) {
      $('gateErr').hidden = false;
      $('gateErr').textContent = error.message;
    }
  });

  // ---------- feedback ----------
  let toastTimer;
  function toast(message, ok = false) {
    const el = $('toast');
    el.textContent = message;
    el.className = ok ? 'toast ok' : 'toast';
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ok ? 3500 : 7000);
  }
  function setBusy(text) {
    state.busy = Boolean(text);
    $('busy').hidden = !text;
    $('busyText').textContent = text || '';
    updateRunState();
  }

  // ---------- loading images ----------
  /** Scale down in the browser so uploads stay small; the server re-checks and scales again. */
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const maxSide = state.usage ? state.usage.maxSide : 1024;
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('Không đọc được ảnh này.'));
      img.src = src;
    });
  }
  async function setImage(src, keepResult = false) {
    try {
      state.image = await loadImage(src);
    } catch (error) { toast(error.message); return; }
    $('photo').src = state.image;
    $('empty').hidden = true;
    $('frame').hidden = false;
    state.regions = [];
    state.placingTarget = null;
    if (!keepResult) $('result').hidden = true;
    render();
  }
  const readFile = file => new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { reject(new Error('Chỉ nhận ảnh PNG, JPEG hoặc WebP.')); return; }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Không đọc được tệp.'));
    reader.readAsDataURL(file);
  });
  $('file').addEventListener('change', async () => {
    const file = $('file').files[0];
    if (!file) return;
    try { await setImage(await readFile(file)); } catch (error) { toast(error.message); }
    $('file').value = '';
  });
  document.querySelectorAll('[data-sample]').forEach(button => button.addEventListener('click', () => setImage(button.dataset.sample)));
  const stage = $('stage');
  stage.addEventListener('dragover', event => { event.preventDefault(); stage.classList.add('drop'); });
  stage.addEventListener('dragleave', () => stage.classList.remove('drop'));
  stage.addEventListener('drop', async event => {
    event.preventDefault();
    stage.classList.remove('drop');
    const file = event.dataTransfer.files[0];
    if (file) { try { await setImage(await readFile(file)); } catch (error) { toast(error.message); } }
  });

  // ---------- drawing boxes ([top, left, bottom, right] on a 0–1000 grid) ----------
  const frame = $('frame');
  let drag = null;
  const clamp = value => Math.max(0, Math.min(1000, Math.round(value)));
  function pointFromEvent(event) {
    const rect = $('photo').getBoundingClientRect();
    return { x: clamp((event.clientX - rect.left) / rect.width * 1000), y: clamp((event.clientY - rect.top) / rect.height * 1000) };
  }
  const toBox = (a, b) => [Math.min(a.y, b.y), Math.min(a.x, b.x), Math.max(a.y, b.y), Math.max(a.x, b.x)];
  const bigEnough = box => box[2] - box[0] >= 15 && box[3] - box[1] >= 15;

  frame.addEventListener('pointerdown', event => {
    if (state.busy || event.button !== 0) return;
    if (!state.placingTarget && state.regions.length >= MAX_REGIONS) { toast(`Tối đa ${MAX_REGIONS} vùng mỗi lần chạy.`); return; }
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
    if (state.placingTarget) {
      const region = state.regions.find(item => item.id === state.placingTarget);
      if (region) region.targetBox = box;
      state.placingTarget = null;
    } else {
      addRegion({ sourceBox: box, mode: 'edit', description: '' });
      setTimeout(() => { const input = document.querySelector(`[data-desc="${state.selected}"]`); if (input) input.focus(); }, 0);
    }
    render();
  });

  function addRegion({ sourceBox, mode, description, targetBox }) {
    const used = new Set(state.regions.map(region => region.id));
    let n = 1;
    while (used.has(`r${n}`)) n += 1;
    const color = COLORS.find(c => !state.regions.some(region => region.color === c)) || COLORS[n % COLORS.length];
    state.regions.push({ id: `r${n}`, sourceBox, mode, description, targetBox: targetBox || null, color });
    state.selected = `r${n}`;
  }

  // ---------- rendering ----------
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
    for (const region of state.regions) {
      const cls = [region.mode === 'remove' ? 'remove' : '', region.id === state.selected ? 'selected' : ''].join(' ');
      add(region.sourceBox, cls, region.color, `${region.id} · ${MODES[region.mode].toLowerCase()}${region.mode === 'move' ? ' (gốc)' : ''}`);
      if (region.mode === 'move' && region.targetBox) {
        add(region.targetBox, 'target', region.color, `${region.id} · đích`);
        const s = region.sourceBox, t = region.targetBox;
        arrows += `<line x1="${(s[1] + s[3]) / 2}" y1="${(s[0] + s[2]) / 2}" x2="${(t[1] + t[3]) / 2}" y2="${(t[0] + t[2]) / 2}" stroke="${region.color}" stroke-width="4" stroke-dasharray="14 10" vector-effect="non-scaling-stroke"/>`;
      }
    }
    if (drag && drag.box) add(drag.box, 'draft', '#fff', state.placingTarget ? 'vị trí mới' : '');
    $('arrows').innerHTML = arrows;
  }

  function renderRegions() {
    const list = $('regions');
    list.innerHTML = '';
    for (const region of state.regions) {
      const li = document.createElement('li');
      li.className = 'region';
      li.style.setProperty('--c', region.color);
      li.innerHTML = `<span class="sw"></span>
        <select aria-label="Chế độ của ${region.id}">${Object.entries(MODES).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select>
        <input data-desc="${region.id}" maxlength="120" placeholder="${region.id}: đối tượng, vd. chiếc ghế">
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
      moveButton.classList.toggle('on', state.placingTarget === region.id);
      select.addEventListener('change', () => {
        region.mode = select.value;
        if (region.mode === 'move' && !region.targetBox) state.placingTarget = region.id;
        if (region.mode !== 'move' && state.placingTarget === region.id) state.placingTarget = null;
        render();
      });
      input.addEventListener('input', () => { region.description = input.value; updateRunState(); });
      input.addEventListener('focus', () => { state.selected = region.id; renderBoxes(); });
      moveButton.addEventListener('click', () => { state.placingTarget = state.placingTarget === region.id ? null : region.id; render(); });
      li.querySelector('.del').addEventListener('click', () => {
        state.regions = state.regions.filter(item => item !== region);
        if (state.placingTarget === region.id) state.placingTarget = null;
        render();
      });
      if (region.mode === 'move' && !region.targetBox) {
        const note = document.createElement('p');
        note.className = 'note';
        note.textContent = state.placingTarget === region.id ? 'Kéo chuột trên ảnh để đặt vị trí mới.' : 'Bấm ➜ rồi kéo vị trí mới trên ảnh.';
        li.appendChild(note);
      }
      list.appendChild(li);
    }
    $('regionsEmpty').hidden = state.regions.length > 0;
    $('clearRegions').disabled = state.regions.length === 0;
  }

  function problems() {
    if (!state.image) return 'Chọn ảnh trước.';
    if (!state.regions.length) return 'Khoanh ít nhất một vùng.';
    const unnamed = state.regions.find(region => !region.description.trim());
    if (unnamed) return `Vùng ${unnamed.id} cần mô tả đối tượng.`;
    const noTarget = state.regions.find(region => region.mode === 'move' && !region.targetBox);
    if (noTarget) return `Vùng ${noTarget.id} cần vị trí mới.`;
    if (state.regions.some(region => region.mode === 'edit') && !$('instruction').value.trim()) return 'Vùng Sửa cần yêu cầu chung (muốn đổi thành gì).';
    if (state.usage && state.usage.editsLeft <= 0) return 'Bạn đã hết lượt FLUX hôm nay.';
    return '';
  }
  function updateRunState() {
    const issue = problems();
    $('run').disabled = Boolean(issue) || state.busy;
    const estimate = state.usage ? `Ước tính khoảng $${state.usage.estimateUsd} một lần chạy, mất khoảng 10–15 giây.` : '';
    $('estimate').textContent = issue ? `${issue} ${estimate}` : estimate;
  }
  function render() {
    renderBoxes();
    renderRegions();
    updateRunState();
    $('hint').textContent = state.placingTarget
      ? `Kéo chuột trên ảnh để đặt vị trí mới cho ${state.placingTarget}.`
      : 'Mẹo: kéo chuột trên ảnh để khoanh vùng. Mỗi lần chạy sửa được tối đa 5 vùng, trộn cả ba chế độ.';
  }
  $('instruction').addEventListener('input', updateRunState);
  $('clearRegions').addEventListener('click', () => { state.regions = []; state.placingTarget = null; render(); });

  // ---------- Gemini smart select ----------
  $('detectForm').addEventListener('submit', async event => {
    event.preventDefault();
    const query = $('detectText').value.trim();
    if (!state.image) { toast('Chọn ảnh trước.'); return; }
    if (!query) return;
    setBusy('Gemini đang tìm vùng…');
    try {
      const data = await api('/api/detect', { image: state.image, query });
      if (!data.regions.length) { toast(`Không tìm thấy "${query}" trong ảnh.`); return; }
      let added = 0;
      for (const found of data.regions) {
        if (state.regions.length >= MAX_REGIONS) break;
        addRegion({ sourceBox: found.box, mode: 'edit', description: found.label || query });
        added += 1;
      }
      render();
      toast(`Gemini khoanh ${added} vùng trong ${(data.latencyMs / 1000).toFixed(1)} giây. Kiểm tra khung rồi chọn chế độ.`, true);
    } catch (error) { toast(error.message); } finally { setBusy(''); }
  });

  // ---------- Copilot ----------
  async function askCopilot(text) {
    if (!state.image) { toast('Chọn ảnh trước, ví dụ ảnh mẫu Phòng khách.'); return; }
    const reply = $('copilotReply');
    setBusy('Copilot đang hiểu yêu cầu và tìm vùng…');
    try {
      const data = await api('/api/copilot', { image: state.image, text });
      reply.hidden = false;
      if (!data.understood) { reply.textContent = data.message; return; }
      if (!data.regions.length) { reply.textContent = `Mình không thấy "${data.intent.object}" trong ảnh.`; return; }
      state.regions = [];
      state.placingTarget = null;
      for (const found of data.regions.slice(0, MAX_REGIONS)) {
        addRegion({ sourceBox: found.box, mode: data.intent.mode, description: found.label || data.intent.object });
      }
      if (data.intent.mode === 'move') state.placingTarget = state.regions[0].id;
      $('instruction').value = data.instruction || '';
      render();
      const next = data.intent.mode === 'move' ? 'Kéo vị trí mới trên ảnh rồi bấm Chạy.' : 'Kiểm tra khung rồi bấm Chạy FLUX.3 Klein.';
      reply.textContent = `Đã khoanh ${state.regions.length} vùng cho "${data.intent.object}" (${MODES[data.intent.mode]}). ${next}`;
    } catch (error) { toast(error.message); } finally { setBusy(''); }
  }
  $('copilotForm').addEventListener('submit', event => {
    event.preventDefault();
    const text = $('copilotText').value.trim();
    if (text) askCopilot(text);
  });
  document.querySelectorAll('[data-say]').forEach(chip => chip.addEventListener('click', () => { $('copilotText').value = chip.dataset.say; askCopilot(chip.dataset.say); }));

  // ---------- FLUX.3 Klein ----------
  $('run').addEventListener('click', async () => {
    const issue = problems();
    if (issue) { toast(issue); return; }
    setBusy('FLUX.3 Klein đang vẽ lại ảnh… khoảng 10–15 giây');
    try {
      const data = await api('/api/edit', {
        image: state.image,
        instruction: $('instruction').value.trim(),
        regions: state.regions.map(({ id, description, mode, sourceBox, targetBox }) => ({ id, description: description.trim(), mode, sourceBox, ...(mode === 'move' ? { targetBox } : {}) }))
      });
      showResult(data.source, data.image, data);
      state.history.unshift({ before: data.source, after: data.image, costUsd: data.costUsd });
      renderHistory();
      toast(`Xong trong ${((data.latencyMs || 0) / 1000).toFixed(1)} giây, chi phí $${data.costUsd}.`, true);
    } catch (error) { toast(error.message); } finally { setBusy(''); }
  });

  function showResult(before, after, data) {
    // Keep the whole comparison on screen: cap its width so its height stays under ~70% of the viewport.
    $('afterImg').onload = () => {
      const img = $('afterImg');
      const ratio = img.naturalWidth / img.naturalHeight;
      $('compare').style.maxWidth = `${Math.round(window.innerHeight * 0.7 * ratio)}px`;
    };
    $('beforeImg').src = before;
    $('afterImg').src = after;
    $('download').href = after;
    $('result').hidden = false;
    $('slider').value = 50;
    $('compare').style.setProperty('--pos', '50%');
    $('resultMeta').textContent = data ? `${((data.latencyMs || 0) / 1000).toFixed(1)} giây · $${data.costUsd}` : '';
    $('resultPrompt').textContent = data && data.regions
      ? `Gửi tới Klein: ${data.regions.map(region => `${region.id} (${MODES[region.mode]}): ${region.description}`).join('; ')}${data.instruction ? ` · yêu cầu: ${data.instruction}` : ''}`
      : '';
    $('result').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }
  $('slider').addEventListener('input', () => $('compare').style.setProperty('--pos', `${$('slider').value}%`));
  $('continueEdit').addEventListener('click', () => { setImage($('afterImg').src, true); toast('Đã chuyển ảnh kết quả lên khung sửa.', true); });

  function renderHistory() {
    const box = $('history');
    box.innerHTML = '';
    state.history.slice(0, 12).forEach(item => {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = `Xem lại · $${item.costUsd}`;
      const img = document.createElement('img');
      img.src = item.after;
      img.alt = 'Kết quả trước đó';
      button.appendChild(img);
      button.addEventListener('click', () => showResult(item.before, item.after, null));
      box.appendChild(button);
    });
    $('historyCard').hidden = state.history.length === 0;
  }

  // ---------- start ----------
  if (state.code) {
    api('/api/session').then(data => { state.providers = data.providers; $('gate').hidden = true; }).catch(() => showGate(''));
  } else showGate('');
  render();
}
