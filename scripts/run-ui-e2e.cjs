const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { downloadAndUnzipVSCode } = require('@vscode/test-electron');
const sharp = require('sharp');

const root = path.resolve(__dirname, '..');
const profile = path.join(root, '.vscode-test', 'ui-profile');
const candidates = [
  process.env.VSCODE_EXECUTABLE_PATH,
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
  'C:\\Program Files\\Microsoft VS Code\\Code.exe'
].filter(Boolean);
const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
// A desktop install with a staged update (new_Code.exe / updating_version next to Code.exe)
// hands new launches to the user's running VS Code and opens stray Welcome windows there
// instead of starting an isolated instance with CDP. Skip it and use the test build.
const hasPendingUpdate = candidate => ['new_Code.exe', 'updating_version']
  .some(name => fs.existsSync(path.join(path.dirname(candidate), name)));
const localExecutable = candidates.find(candidate => {
  if (!fs.existsSync(candidate)) return false;
  if (candidate !== process.env.VSCODE_EXECUTABLE_PATH && hasPendingUpdate(candidate)) {
    console.log(`Skipping ${candidate}: a VS Code update is pending; restart VS Code to use it.`);
    return false;
  }
  // Isolated profile and a timeout: a bare `--version` can start a full instance on the user's
  // profile and never exit.
  const probe = spawnSync(candidate, ['--version', `--user-data-dir=${path.join(profile, 'probe-data')}`], {
    env: environment, encoding: 'utf8', timeout: 20_000, windowsHide: true
  });
  return probe.status === 0 && !/^v\d+\./.test((probe.stdout || '').trim());
});

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

class CDP {
  constructor(socket) {
    this.socket = socket;
    this.id = 0;
    this.pending = new Map();
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      clearTimeout(pending.timeout);
      message.error ? pending.reject(new Error(JSON.stringify(message.error))) : pending.resolve(message.result);
    });
    socket.addEventListener('close', () => {
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timeout);
        pending.reject(new Error('VS Code DevTools connection closed.'));
      }
      this.pending.clear();
    });
  }
  call(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`DevTools ${method} timed out.`));
      }, 10000);
      this.pending.set(id, { resolve, reject, timeout });
      this.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  async evaluate(expression, sessionId) {
    const result = await this.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  return new CDP(socket);
}

async function main() {
  // The Windows CI runner has no system installation. Reuse the same cached
  // VS Code test build as run-vscode-e2e.cjs when no desktop binary is present.
  const executable = localExecutable || await downloadAndUnzipVSCode({ version: '1.85.2' });
  fs.mkdirSync(profile, { recursive: true });
  const port = 10000 + Math.floor(Math.random() * 20000);
  const child = spawn(executable, [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${path.join(profile, 'user-data')}`,
    `--extensions-dir=${path.join(profile, 'extensions')}`,
    // PIXEL_PILOT_E2E_EXTENSION_ROOT runs the same UI checks against an installed VSIX.
    `--extensionDevelopmentPath=${process.env.PIXEL_PILOT_E2E_EXTENSION_ROOT ? path.resolve(process.env.PIXEL_PILOT_E2E_EXTENSION_ROOT) : root}`,
    '--disable-workspace-trust', '--disable-updates', '--skip-welcome', '--skip-release-notes',
    root
  ], { env: environment, windowsHide: true, stdio: 'ignore' });
  let cdp;
  try {
    let page;
    for (let attempt = 0; attempt < 80; attempt++) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json`);
        if (response.ok) page = (await response.json()).find(target => target.type === 'page');
      } catch { /* VS Code is starting. */ }
      if (page) break;
      await delay(250);
    }
    assert.ok(page, 'VS Code CDP page did not start.');
    cdp = await connect(page.webSocketDebuggerUrl);
    let sessionId;
    for (let attempt = 0; attempt < 80; attempt++) {
      const targets = await cdp.call('Target.getTargets');
      const frame = targets.targetInfos.find(target => target.type === 'iframe' && target.url.includes('pixel-pilot'));
      if (frame) {
        sessionId = (await cdp.call('Target.attachToTarget', { targetId: frame.targetId, flatten: true })).sessionId;
        break;
      }
      await delay(250);
    }
    assert.ok(sessionId, 'Pixel Pilot Studio webview did not render.');
    await cdp.call('Runtime.enable', {}, sessionId);
    const expression = script => `(() => { const doc = document.getElementById('active-frame')?.contentDocument || document; ${script} })()`;
    let buttons;
    for (let attempt = 0; attempt < 40; attempt++) {
      buttons = await cdp.evaluate(expression("return [...doc.querySelectorAll('button')].map(button => button.innerText.trim());"), sessionId);
      if (buttons.some(label => label === 'Sinh ảnh')) break;
      await delay(250);
    }
    const emptyCanvasGuard = await cdp.evaluate(expression("const region = doc.querySelector('[aria-label=\"Khung vẽ chỉnh sửa ảnh\"]'); return Boolean(region?.querySelector('button[title=\"Brush Tool (Draw inpaint mask)\"]:disabled') && region?.querySelector('button[title=\"Eraser Tool\"]:disabled'));"), sessionId);
    assert.equal(emptyCanvasGuard, true, 'Mask tools must be disabled before an image is loaded.');
    const shotDir = process.env.PIXEL_PILOT_E2E_SHOTS;
    const shot = async name => {
      if (!shotDir) return;
      fs.mkdirSync(shotDir, { recursive: true });
      const { data } = await cdp.call('Page.captureScreenshot', { format: 'png' }); // top-level VS Code page
      fs.writeFileSync(path.join(shotDir, `${name}.png`), Buffer.from(data, 'base64'));
    };
    const tabs = [
      ['Sinh ảnh', 'Sinh ảnh mới từ văn bản', 'border-indigo-500'],
      ['Chỉnh sửa', 'Bộ công cụ chỉnh sửa ảnh AI (Tách nền, Inpaint, Upscale...)', 'border-purple-500'],
      ['Dev Tools', 'Tiện ích Code, OCR, Nén ảnh', 'border-cyan-500'],
      ['Copilot', 'Trò chuyện và điều khiển AI bằng câu lệnh tự nhiên', 'border-emerald-500']
    ];
    for (const [label, title, activeClass] of tabs.slice(0, 3)) {
      assert.ok(buttons.includes(label), `Studio is missing ${label} tab.`);
      const clicked = await cdp.evaluate(expression(`const button = [...doc.querySelectorAll('button')].find(item => item.title === ${JSON.stringify(title)}); if (!button) return false; button.click(); return true;`), sessionId);
      assert.equal(clicked, true, `${label} tab should accept a click.`);
      await delay(100);
      const actualClass = await cdp.evaluate(expression(`const button = [...doc.querySelectorAll('button')].find(item => item.title === ${JSON.stringify(title)}); return button?.className || '';`), sessionId);
      assert.ok(actualClass.split(/\s+/).includes(activeClass), `${label} tab should become active after clicking; classes: ${actualClass}`);
    }
    await cdp.evaluate(expression(`doc.querySelector('button[title=${JSON.stringify(tabs[0][1])}]').click(); return true;`), sessionId);
    await delay(50);
    await cdp.evaluate(expression("const select = doc.querySelector('#generation-image-count'); Object.getOwnPropertyDescriptor(doc.defaultView.HTMLSelectElement.prototype, 'value').set.call(select, '3'); select.dispatchEvent(new Event('change', { bubbles: true })); return true;"), sessionId);
    await delay(50);
    const batchCountVisible = await cdp.evaluate(expression("return doc.querySelector('#generation-image-count')?.value === '3' && doc.body.textContent.includes('Seed tăng 1 cho mỗi ảnh');"), sessionId);
    assert.equal(batchCountVisible, true, 'Generate tab should allow choosing 1–4 candidates and explain seed progression.');
    await cdp.evaluate(expression("const select = doc.querySelector('#generation-image-count'); Object.getOwnPropertyDescriptor(doc.defaultView.HTMLSelectElement.prototype, 'value').set.call(select, '1'); select.dispatchEvent(new Event('change', { bubbles: true })); return true;"), sessionId);
    // G5: a submitted prompt (with its style) lands in the history and one click restores it.
    // The Local engine has no ComfyUI/InvokeAI here and never falls back to Runware, so this costs nothing.
    const engineIsLocal = await cdp.evaluate(expression("const local = [...doc.querySelectorAll('[role=radio]')].find(item => item.textContent.includes('Local')); if (local && local.getAttribute('aria-checked') !== 'true') local.click(); return Boolean(local);"), sessionId);
    assert.equal(engineIsLocal, true, 'Generate tab should offer the Local engine.');
    const promptBox = "doc.querySelector('textarea[placeholder^=\"Describe the image\"]')";
    await cdp.evaluate(expression(`const box = ${promptBox}; Object.getOwnPropertyDescriptor(doc.defaultView.HTMLTextAreaElement.prototype, 'value').set.call(box, 'e2e lighthouse at dusk'); box.dispatchEvent(new Event('input', { bubbles: true })); return true;`), sessionId);
    await delay(50);
    await cdp.evaluate(expression("[...doc.querySelectorAll('button')].find(item => item.textContent.trim() === 'Pixel Art').click(); return true;"), sessionId);
    await delay(50);
    await cdp.evaluate(expression(`const box = ${promptBox}; box.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })); return true;`), sessionId);
    let historyChip = '';
    for (let attempt = 0; attempt < 40; attempt++) {
      historyChip = await cdp.evaluate(expression("const chip = [...doc.querySelectorAll('[aria-label=\"Lịch sử prompt\"] button')].find(item => item.title.startsWith('e2e lighthouse at dusk')); return chip ? chip.textContent : '';"), sessionId);
      if (historyChip) break;
      await delay(100);
    }
    assert.ok(historyChip.startsWith('Pixel Art · e2e lighthouse at dusk'), `Prompt history should keep the prompt with its style; got "${historyChip}"`);
    let generationSettled = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      generationSettled = await cdp.evaluate(expression(`return !doc.body.textContent.includes('Đang bắt đầu tạo ảnh') && Boolean(${promptBox});`), sessionId);
      if (generationSettled) break;
      await delay(150);
    }
    assert.equal(generationSettled, true, 'A failed local generation must end the run instead of hanging.');
    await cdp.evaluate(expression(`const box = ${promptBox}; Object.getOwnPropertyDescriptor(doc.defaultView.HTMLTextAreaElement.prototype, 'value').set.call(box, ''); box.dispatchEvent(new Event('input', { bubbles: true })); return true;`), sessionId);
    await delay(50);
    await cdp.evaluate(expression("[...doc.querySelectorAll('[aria-label=\"Lịch sử prompt\"] button')].find(item => item.title.startsWith('e2e lighthouse at dusk')).click(); return true;"), sessionId);
    await delay(50);
    const restoredPrompt = await cdp.evaluate(expression(`return ${promptBox}.value;`), sessionId);
    assert.ok(restoredPrompt.startsWith('e2e lighthouse at dusk') && restoredPrompt.length > 'e2e lighthouse at dusk'.length, `Clicking a history chip should restore the full styled prompt; got "${restoredPrompt}"`);
    await cdp.evaluate(expression(`const box = ${promptBox}; Object.getOwnPropertyDescriptor(doc.defaultView.HTMLTextAreaElement.prototype, 'value').set.call(box, ''); box.dispatchEvent(new Event('input', { bubbles: true })); return true;`), sessionId);
    await shot('studio-generate-history');
    // Supply a deterministic image through the same message consumed by the
    // React webview, then exercise its image-dependent controls in Electron.
    const image = await sharp({ create: { width: 128, height: 128, channels: 4, background: '#4477aa' } }).png().toBuffer();
    const imageUrl = `data:image/png;base64,${image.toString('base64')}`;
    await cdp.evaluate(expression(`doc.defaultView.postMessage({ command: 'setImage', dataUrl: ${JSON.stringify(imageUrl)} }, '*'); return true;`), sessionId);
    const editTitle = tabs.find(([label]) => label === 'Chỉnh sửa')[1];
    await cdp.evaluate(expression(`doc.querySelector('button[title=${JSON.stringify(editTitle)}]').click(); return true;`), sessionId);
    let imageReady = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      imageReady = await cdp.evaluate(expression("const brush = doc.querySelector('button[title=\"Brush Tool (Draw inpaint mask)\"]'); return Boolean(brush && !brush.disabled && brush.closest('[role=region]')?.querySelector('canvas')?.width === 128);"), sessionId);
      if (imageReady) break;
      await delay(250);
    }
    assert.equal(imageReady, true, 'Loaded image should enable the mask tools and initialize the canvas.');
    await cdp.evaluate(expression("doc.querySelector('button[title=\"Brush Tool (Draw inpaint mask)\"]').click(); return true;"), sessionId);
    const brushSelected = await cdp.evaluate(expression("return doc.querySelector('button[title=\"Brush Tool (Draw inpaint mask)\"]').getAttribute('aria-pressed');"), sessionId);
    assert.equal(brushSelected, 'true', 'Brush should become active after selecting it.');
    const maskBounds = await cdp.evaluate(expression("const rect = doc.querySelector('button[title=\"Brush Tool (Draw inpaint mask)\"]').closest('[role=region]').querySelector('canvas.absolute').getBoundingClientRect(); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };"), sessionId);
    await cdp.call('Input.dispatchMouseEvent', { type: 'mousePressed', x: maskBounds.x, y: maskBounds.y, button: 'left', clickCount: 1 }, sessionId);
    await cdp.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: maskBounds.x, y: maskBounds.y, button: 'left', clickCount: 1 }, sessionId);
    const maskDrawn = await cdp.evaluate(expression("return Boolean(doc.querySelector('button[title=\"Clear Mask\"]'));"), sessionId);
    if (!maskDrawn) {
      const hit = await cdp.evaluate(expression(`const el = doc.elementFromPoint(${maskBounds.x}, ${maskBounds.y}); const canvas = doc.querySelector('button[title=\"Brush Tool (Draw inpaint mask)\"]').closest('[role=region]').querySelector('canvas.absolute'); const r = canvas.getBoundingClientRect(); return (el ? el.tagName + '.' + String(el.className).slice(0, 80) : 'none') + ' at ' + ${JSON.stringify(JSON.stringify(maskBounds))} + ' canvas=' + [r.left, r.top, r.width, r.height].map(Math.round).join(',') + ' view=' + doc.defaultView.innerWidth + 'x' + doc.defaultView.innerHeight + ' scrollH=' + doc.documentElement.scrollHeight + ' | ' + (() => { const out = []; const walk = (node, depth) => { if (depth > 3) return; for (const child of node.children) { const b = child.getBoundingClientRect(); if (b.width > doc.defaultView.innerWidth * 0.9 || depth < 2) out.push(depth + ':' + child.tagName + '[' + String(child.className).slice(0, 50) + ']=' + Math.round(b.left) + '+' + Math.round(b.width)); walk(child, depth + 1); } }; walk(doc.getElementById('root') || doc.body, 0); return out.slice(0, 25).join(' ; '); })();`), sessionId);
      console.error(`Mask click landed on: ${hit}`);
    }
    assert.equal(maskDrawn, true, 'Drawing on the mask canvas should reveal Clear Mask.');
    await cdp.evaluate(expression("doc.querySelector('button[title=\"Clear Mask\"]').click(); return true;"), sessionId);
    const maskCleared = await cdp.evaluate(expression("return !doc.querySelector('button[title=\"Clear Mask\"]');"), sessionId);
    assert.equal(maskCleared, true, 'Clear Mask should remove the drawn mask.');
    await cdp.evaluate(expression("doc.querySelector('button[title=\"Eraser Tool\"]').click(); return true;"), sessionId);
    const modes = await cdp.evaluate(expression("return ['Brush Tool (Draw inpaint mask)', 'Eraser Tool'].map(title => doc.querySelector(`button[title=\"${title}\"]`).getAttribute('aria-pressed'));"), sessionId);
    assert.deepEqual(modes, ['false', 'true'], 'Eraser should replace Brush mode.');
    await cdp.evaluate(expression("doc.querySelector('button[title^=\"Khoanh vùng đối tượng\"]').click(); return true;"), sessionId);
    const boxGuard = await cdp.evaluate(expression("const region = doc.querySelector('button[title^=\"Khoanh vùng đối tượng\"]').closest('[role=region]'); return Boolean(region.querySelector('button[title^=\"Khoanh vùng đối tượng\"]').getAttribute('aria-pressed') === 'true' && region.querySelector('input[aria-label=\"Mô tả đối tượng\"]') && [...region.querySelectorAll('button')].find(button => button.textContent.includes('Chỉnh bằng Runware'))?.disabled === true);"), sessionId);
    assert.equal(boxGuard, true, 'Box edit must require a selected region and text before submission.');
    const boxBounds = await cdp.evaluate(expression("const rect = doc.querySelector('div.absolute.inset-0.cursor-crosshair.touch-none').getBoundingClientRect(); return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };"), sessionId);
    const start = { x: boxBounds.left + boxBounds.width * 0.2, y: boxBounds.top + boxBounds.height * 0.2 };
    const end = { x: boxBounds.left + boxBounds.width * 0.7, y: boxBounds.top + boxBounds.height * 0.7 };
    await cdp.call('Input.dispatchMouseEvent', { type: 'mousePressed', ...start, button: 'left', clickCount: 1 }, sessionId);
    await cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...end, button: 'left', buttons: 1 }, sessionId);
    await cdp.call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...end, button: 'left', clickCount: 1 }, sessionId);
    const boxDrawn = await cdp.evaluate(expression("return Boolean(doc.querySelector('div.border-violet-400'));"), sessionId);
    assert.equal(boxDrawn, true, 'Dragging on the image should create a visible edit box.');
    for (const [label, value] of [['Mô tả đối tượng', 'chiếc áo'], ['Yêu cầu chỉnh sửa', 'đổi sang màu xanh']]) {
      await cdp.evaluate(expression(`doc.querySelector('input[aria-label=${JSON.stringify(label)}]').focus(); return true;`), sessionId);
      await cdp.call('Input.insertText', { text: value }, sessionId);
    }
    const boxReady = await cdp.evaluate(expression("const button = [...doc.querySelectorAll('button')].find(item => item.textContent.includes('Chỉnh bằng Runware')); return Boolean(button && !button.disabled);"), sessionId);
    assert.equal(boxReady, true, 'A valid box and both text fields should enable submission.');
    // Multi-region: add a second region in remove mode; submission must wait for its box and description.
    await cdp.evaluate(expression("[...doc.querySelectorAll('button')].find(item => item.textContent.includes('Thêm vùng')).click(); return true;"), sessionId);
    await delay(50);
    await cdp.evaluate(expression("const select = doc.querySelector('select[aria-label=\"Chế độ vùng r2\"]'); const setter = Object.getOwnPropertyDescriptor(doc.defaultView.HTMLSelectElement.prototype, 'value').set; setter.call(select, 'remove'); select.dispatchEvent(new Event('change', { bubbles: true })); return true;"), sessionId);
    await delay(50);
    const secondBlocked = await cdp.evaluate(expression("const button = [...doc.querySelectorAll('button')].find(item => item.textContent.includes('Chỉnh bằng Runware')); return Boolean(button && button.disabled);"), sessionId);
    assert.equal(secondBlocked, true, 'A new region without a box must block submission.');
    const second = { start: { x: boxBounds.left + boxBounds.width * 0.75, y: boxBounds.top + boxBounds.height * 0.75 }, end: { x: boxBounds.left + boxBounds.width * 0.9, y: boxBounds.top + boxBounds.height * 0.9 } };
    await cdp.call('Input.dispatchMouseEvent', { type: 'mousePressed', ...second.start, button: 'left', clickCount: 1 }, sessionId);
    await cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...second.end, button: 'left', buttons: 1 }, sessionId);
    await cdp.call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...second.end, button: 'left', clickCount: 1 }, sessionId);
    const secondDrawn = await cdp.evaluate(expression("return Boolean(doc.querySelector('div.border-cyan-400.bg-rose-500\\\\/25') && doc.querySelector('div.border-violet-400'));"), sessionId);
    assert.equal(secondDrawn, true, 'The second region should be drawn in its own color and marked for removal, keeping the first.');
    await cdp.evaluate(expression("doc.querySelectorAll('input[aria-label=\"Mô tả đối tượng\"]')[1].focus(); return true;"), sessionId);
    await cdp.call('Input.insertText', { text: 'logo' }, sessionId);
    const multiReady = await cdp.evaluate(expression("const button = [...doc.querySelectorAll('button')].find(item => item.textContent.includes('Chỉnh bằng Runware')); return Boolean(button && !button.disabled);"), sessionId);
    assert.equal(multiReady, true, 'Two complete regions should enable submission.');
    const inpaintReady = await cdp.evaluate(expression("const button = [...doc.querySelectorAll('button')].find(item => item.textContent.trim() === 'Inpaint'); return Boolean(button && !button.disabled);"), sessionId);
    assert.equal(inpaintReady, true, 'Edit and remove regions should also enable the Inpaint fallback.');
    await cdp.evaluate(expression("const select = doc.querySelector('select[aria-label=\"Chế độ vùng r2\"]'); Object.getOwnPropertyDescriptor(doc.defaultView.HTMLSelectElement.prototype, 'value').set.call(select, 'move'); select.dispatchEvent(new Event('change', { bubbles: true })); return true;"), sessionId);
    await delay(50);
    const inpaintBlockedByMove = await cdp.evaluate(expression("const button = [...doc.querySelectorAll('button')].find(item => item.textContent.trim() === 'Inpaint'); return Boolean(button && button.disabled);"), sessionId);
    assert.equal(inpaintBlockedByMove, true, 'Inpaint cannot relocate objects, so a move region must disable it.');
    await cdp.evaluate(expression("const select = doc.querySelector('select[aria-label=\"Chế độ vùng r2\"]'); Object.getOwnPropertyDescriptor(doc.defaultView.HTMLSelectElement.prototype, 'value').set.call(select, 'remove'); select.dispatchEvent(new Event('change', { bubbles: true })); return true;"), sessionId);
    await delay(50);
    const smartSelect = await cdp.evaluate(expression("return Boolean(doc.querySelector('input[aria-label=\"Tìm vùng bằng Gemini\"]'));"), sessionId);
    assert.equal(smartSelect, true, 'The FLUX toolbar should offer Gemini smart select inside VS Code.');
    await shot('studio-flux-regions');
    if (shotDir) {
      const devTitle = tabs.find(([label]) => label === 'Dev Tools')[1];
      await cdp.evaluate(expression(`doc.querySelector('button[title=${JSON.stringify(devTitle)}]').click(); return true;`), sessionId);
      await delay(200);
      await shot('studio-dev-tools');
      await cdp.evaluate(expression(`doc.querySelector('button[title=${JSON.stringify(editTitle)}]').click(); return true;`), sessionId);
      await delay(200);
      await shot('studio-edit-tools');
    }
    // Render and dismiss a staged preview without contacting a provider.
    await cdp.evaluate(expression(`doc.defaultView.postMessage({ command: 'plan.preview_ready', planId: 'e2e-preview', previewUrl: ${JSON.stringify(imageUrl)}, originalUrl: ${JSON.stringify(imageUrl)}, operationLabel: 'E2E preview' }, '*'); return true;`), sessionId);
    let previewVisible = false;
    for (let attempt = 0; attempt < 20; attempt++) {
      previewVisible = await cdp.evaluate(expression("return Boolean(doc.querySelector('input[aria-label=\"Thanh trượt so sánh trước sau\"]') && [...doc.querySelectorAll('button')].some(button => button.textContent.includes('Áp dụng vào Canvas')));"), sessionId);
      if (previewVisible) break;
      await delay(100);
    }
    assert.equal(previewVisible, true, 'Preview should show compare controls and require explicit apply.');
    await cdp.evaluate(expression("doc.querySelector('button[title=\"Chuyển đổi ảnh gốc / kết quả\"]').click(); return true;"), sessionId);
    const toggleVisible = await cdp.evaluate(expression("return Boolean(doc.querySelector('img[alt=\"Bản xem trước\"]') && !doc.querySelector('input[aria-label=\"Thanh trượt so sánh trước sau\"]'));"), sessionId);
    assert.equal(toggleVisible, true, 'Preview toggle mode should replace the slider.');
    await cdp.evaluate(expression("[...doc.querySelectorAll('button')].find(button => button.textContent.includes('Hủy bỏ')).click(); return true;"), sessionId);
    const canvasRestored = await cdp.evaluate(expression("return Boolean(doc.querySelector('button[title=\"Brush Tool (Draw inpaint mask)\"]'));"), sessionId);
    assert.equal(canvasRestored, true, 'Discarding preview should restore the Canvas.');
    const copilotTitle = tabs.find(([label]) => label === 'Copilot')[1];
    const copilotClicked = await cdp.evaluate(expression(`const button = [...doc.querySelectorAll('button')].find(item => item.title === ${JSON.stringify(copilotTitle)}); if (!button) return false; button.click(); return true;`), sessionId);
    assert.equal(copilotClicked, true, 'Copilot tab should accept a click.');
    await delay(100);
    const agentVisible = await cdp.evaluate(expression("return Boolean(doc.querySelector('section[aria-label=\"Pixel Pilot image editing agent\"] textarea'));"), sessionId);
    assert.equal(agentVisible, true, 'Copilot tab should show the agent composer.');
    const emptySendDisabled = await cdp.evaluate(expression("return Boolean(doc.querySelector('section[aria-label=\"Pixel Pilot image editing agent\"] button[aria-label=\"Gửi yêu cầu\"]:disabled'));"), sessionId);
    assert.equal(emptySendDisabled, true, 'Empty Copilot request must not be sent.');
    // C3: a template chip fills the composer instead of sending a half-written request.
    const chipFilled = await cdp.evaluate(expression("const chip = [...doc.querySelectorAll('section[aria-label=\"Pixel Pilot image editing agent\"] button')].find(item => ['Xoá một vật thể…', 'Xoá…'].includes(item.textContent.trim())); if (!chip) return 'missing:' + [...doc.querySelectorAll('section[aria-label=\"Pixel Pilot image editing agent\"] button')].map(b => b.textContent.trim()).filter(Boolean).slice(0, 12).join('|'); chip.click(); return 'clicked';"), sessionId);
    assert.equal(chipFilled, 'clicked', 'Copilot should offer the object-removal template chip when an image is open.');
    await delay(100);
    const chipDraft = await cdp.evaluate(expression("return doc.querySelector('section[aria-label=\"Pixel Pilot image editing agent\"] textarea').value;"), sessionId);
    assert.equal(chipDraft, 'Xoá ', 'Template chips must only prefill the composer.');
    await cdp.evaluate(expression("const textarea = doc.querySelector('section[aria-label=\"Pixel Pilot image editing agent\"] textarea'); Object.getOwnPropertyDescriptor(doc.defaultView.HTMLTextAreaElement.prototype, 'value').set.call(textarea, ''); textarea.dispatchEvent(new Event('input', { bubbles: true })); return true;"), sessionId);
    // C2: a Copilot proposal (Gemini regions) opens the Canvas with the regions ready to review.
    await cdp.evaluate(expression("doc.defaultView.postMessage({ command: 'fluxProposal', query: 'cái đèn', instruction: '', latencyMs: 2700, regions: [{ id: 'r1', description: 'brass floor lamp', mode: 'remove', sourceBox: [150, 780, 900, 940], targetBox: null }] }, '*'); return true;"), sessionId);
    let proposalLoaded = false;
    for (let attempt = 0; attempt < 20; attempt++) {
      proposalLoaded = await cdp.evaluate(expression("const input = doc.querySelector('input[aria-label=\"Mô tả đối tượng\"]'); const select = doc.querySelector('select[aria-label=\"Chế độ vùng r1\"]'); return Boolean(input && input.value === 'brass floor lamp' && select && select.value === 'remove' && !doc.querySelector('select[aria-label=\"Chế độ vùng r2\"]') && [...doc.querySelectorAll('[role=status]')].some(item => item.textContent.includes('Copilot đã khoanh 1 vùng')));"), sessionId);
      if (proposalLoaded) break;
      await delay(100);
    }
    assert.equal(proposalLoaded, true, 'A Copilot proposal should replace the regions on the Canvas for review.');
    const proposalReady = await cdp.evaluate(expression("const button = [...doc.querySelectorAll('button')].find(item => item.textContent.includes('Chỉnh bằng Runware')); return Boolean(button && !button.disabled);"), sessionId);
    assert.equal(proposalReady, true, 'A remove proposal needs no instruction and should be ready to run.');
    await delay(400);
    const proposalStable = await cdp.evaluate(expression("const input = doc.querySelector('input[aria-label=\"Mô tả đối tượng\"]'); return Boolean(input && input.value === 'brass floor lamp');"), sessionId);
    assert.equal(proposalStable, true, 'The proposed regions must stay on the Canvas after it re-renders.');
    await cdp.evaluate(expression("doc.defaultView.postMessage({ command: 'fluxProposal', query: 'chiếc ghế', instruction: 'move the chair to the right', regions: [{ id: 'r1', description: 'chair', mode: 'move', sourceBox: [200, 200, 600, 600], targetBox: null }] }, '*'); return true;"), sessionId);
    let moveNeedsDestination = false;
    for (let attempt = 0; attempt < 20; attempt++) {
      moveNeedsDestination = await cdp.evaluate(expression("const select = doc.querySelector('select[aria-label=\"Chế độ vùng r1\"]'); const destination = doc.querySelector('button[title=\"Vị trí mới — kéo khung đích\"]'); const run = [...doc.querySelectorAll('button')].find(button => button.textContent.includes('Chỉnh bằng Runware')); return Boolean(select?.value === 'move' && destination?.getAttribute('aria-pressed') === 'true' && run?.disabled);"), sessionId);
      if (moveNeedsDestination) break;
      await delay(100);
    }
    assert.equal(moveNeedsDestination, true, 'A move proposal must select the destination box and wait for the user to draw it.');
    await shot('studio-copilot-proposal');
    await cdp.evaluate(expression(`const button = [...doc.querySelectorAll('button')].find(item => item.title === ${JSON.stringify(copilotTitle)}); button.click(); return true;`), sessionId);
    await delay(150);
    const imeGuard = await cdp.evaluate(expression("const textarea = doc.querySelector('section[aria-label=\"Pixel Pilot image editing agent\"] textarea'); const setValue = Object.getOwnPropertyDescriptor(doc.defaultView.HTMLTextAreaElement.prototype, 'value').set; setValue.call(textarea, 'đổi nền'); textarea.dispatchEvent(new Event('input', { bubbles: true })); const send = doc.querySelector('button[aria-label=\"Gửi yêu cầu\"]'); if (send.disabled) return false; textarea.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })); return textarea.value === 'đổi nền' && !send.disabled;"), sessionId);
    assert.equal(imeGuard, true, 'IME composition Enter must leave the Copilot draft ready to send.');
    await delay(100);
    const composingDidNotSend = await cdp.evaluate(expression("const section = doc.querySelector('section[aria-label=\"Pixel Pilot image editing agent\"]'); return section.querySelector('textarea').value === 'đổi nền' && !section.querySelector('button[aria-label=\"Gửi yêu cầu\"]').disabled;"), sessionId);
    assert.equal(composingDidNotSend, true, 'IME composition must not clear the draft or start a Copilot run.');
    await cdp.evaluate(expression("const textarea = doc.querySelector('section[aria-label=\"Pixel Pilot image editing agent\"] textarea'); Object.getOwnPropertyDescriptor(doc.defaultView.HTMLTextAreaElement.prototype, 'value').set.call(textarea, ''); textarea.dispatchEvent(new Event('input', { bubbles: true })); return true;"), sessionId);
    // Multi-turn chat through the real Host, offline: a question, a chip answer, then cancel.
    const agent = 'section[aria-label="Pixel Pilot image editing agent"]';
    const sayToCopilot = text => cdp.evaluate(expression(`const textarea = doc.querySelector('${agent} textarea'); Object.getOwnPropertyDescriptor(doc.defaultView.HTMLTextAreaElement.prototype, 'value').set.call(textarea, ${JSON.stringify(text)}); textarea.dispatchEvent(new Event('input', { bubbles: true })); return true;`), sessionId)
      .then(() => delay(80))
      .then(() => cdp.evaluate(expression(`doc.querySelector('${agent} button[aria-label="Gửi yêu cầu"]').click(); return true;`), sessionId));
    const waitForChat = async (test, label) => {
      for (let attempt = 0; attempt < 80; attempt++) {
        if (await cdp.evaluate(expression(`const articles = [...doc.querySelectorAll('${agent} article')]; const last = articles[articles.length - 1]; return Boolean(last && (${test}));`), sessionId)) return;
        await delay(100);
      }
      const seen = await cdp.evaluate(expression(`return [...doc.querySelectorAll('${agent} article')].map(item => item.innerText).slice(-3).join(' || ');`), sessionId);
      assert.fail(`${label} Last messages: ${seen}`);
    };
    await sayToCopilot('đổi màu cái ghế');
    await waitForChat(`last.innerText.includes('Đổi cái ghế sang màu gì?') && [...last.querySelectorAll('button')].some(item => item.textContent === 'Xanh navy' && !item.disabled)`, 'Copilot must ask for the missing colour with answer chips.');
    const waitingShown = await cdp.evaluate(expression(`return doc.querySelector('${agent} [aria-label="Copilot đang nhớ"]')?.textContent.includes('Đang chờ bạn trả lời') === true;`), sessionId);
    assert.equal(waitingShown, true, 'The context bar must say Copilot is waiting for an answer.');
    await shot('studio-copilot-clarify');
    await cdp.evaluate(expression(`const chips = [...doc.querySelectorAll('${agent} [aria-label="Lựa chọn trả lời"] button')].filter(item => !item.disabled && item.textContent === 'Xanh navy'); chips.at(-1).click(); return true;`), sessionId);
    // The E2E image lives only in the webview, so the Host keeps the request and asks for a picture.
    await waitForChat(`last.innerText.includes('cần một ảnh') && [...last.querySelectorAll('button')].some(item => item.textContent === 'Tiếp tục')`, 'Picking a chip must answer the question.');
    const oldChipsRetired = await cdp.evaluate(expression(`return [...doc.querySelectorAll('${agent} [aria-label="Lựa chọn trả lời"] button')].filter(item => item.textContent === 'Xanh navy').every(item => item.disabled);`), sessionId);
    assert.equal(oldChipsRetired, true, 'Chips of an answered question must be disabled.');
    await sayToCopilot('thôi');
    await waitForChat(`last.innerText.includes('mình huỷ yêu cầu đó')`, 'A pending question must be cancellable.');
    await shot('studio-copilot-dialog');
    const sessionSelect = "section[aria-label=\"Pixel Pilot image editing agent\"] select";
    const initialSessions = await cdp.evaluate(expression(`return [...doc.querySelectorAll('${sessionSelect} option')].map(option => option.value).filter(Boolean);`), sessionId);
    await cdp.evaluate(expression("doc.querySelector('button[title=\"Tạo phiên mới\"]').click(); return true;"), sessionId);
    let firstSession;
    for (let attempt = 0; attempt < 40; attempt++) {
      firstSession = await cdp.evaluate(expression(`const select = doc.querySelector('${sessionSelect}'); return select?.options.length > ${initialSessions.length} ? select.value : '';`), sessionId);
      if (firstSession && !initialSessions.includes(firstSession)) break;
      await delay(100);
    }
    assert.ok(firstSession && !initialSessions.includes(firstSession), 'New Session must reach the Host and update the picker.');
    await cdp.evaluate(expression("doc.querySelector('button[title=\"Tạo phiên mới\"]').click(); return true;"), sessionId);
    let secondSession;
    for (let attempt = 0; attempt < 40; attempt++) {
      secondSession = await cdp.evaluate(expression(`const select = doc.querySelector('${sessionSelect}'); return select?.options.length > ${initialSessions.length + 1} ? select.value : '';`), sessionId);
      if (secondSession && secondSession !== firstSession) break;
      await delay(100);
    }
    assert.ok(secondSession && secondSession !== firstSession, 'Second session must become active.');
    await cdp.evaluate(expression("doc.defaultView.__e2eSessionAcks = []; doc.defaultView.addEventListener('message', event => { if (event.data?.type === 'sessionUpdated') doc.defaultView.__e2eSessionAcks.push(event.data.session?.sessionId); }); return true;"), sessionId);
    await cdp.evaluate(expression(`const select = doc.querySelector('${sessionSelect}'); Object.getOwnPropertyDescriptor(doc.defaultView.HTMLSelectElement.prototype, 'value').set.call(select, ${JSON.stringify(firstSession)}); select.dispatchEvent(new Event('change', { bubbles: true })); return true;`), sessionId);
    let switchAcknowledged = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      switchAcknowledged = await cdp.evaluate(expression(`return doc.defaultView.__e2eSessionAcks.includes(${JSON.stringify(firstSession)}) && doc.querySelector('${sessionSelect}')?.value === ${JSON.stringify(firstSession)};`), sessionId);
      if (switchAcknowledged) break;
      await delay(100);
    }
    assert.equal(switchAcknowledged, true, 'Host must acknowledge the session switch and update the picker.');
    console.log('Studio UI E2E passed: mask, box, prompt history, preview discard, IME guard, multi-turn Copilot, and Host session switching.');
  } finally {
    cdp?.socket.close();
    // On Windows child.kill() stops only the launcher; end the whole Electron tree.
    if (process.platform === 'win32' && child.pid) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
