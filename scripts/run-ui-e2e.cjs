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
const localExecutable = candidates.find(candidate => {
  if (!fs.existsSync(candidate)) return false;
  const probe = spawnSync(candidate, ['--version'], { env: environment, encoding: 'utf8' });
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
    `--extensionDevelopmentPath=${root}`,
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
    assert.equal(maskDrawn, true, 'Drawing on the mask canvas should reveal Clear Mask.');
    await cdp.evaluate(expression("doc.querySelector('button[title=\"Clear Mask\"]').click(); return true;"), sessionId);
    const maskCleared = await cdp.evaluate(expression("return !doc.querySelector('button[title=\"Clear Mask\"]');"), sessionId);
    assert.equal(maskCleared, true, 'Clear Mask should remove the drawn mask.');
    await cdp.evaluate(expression("doc.querySelector('button[title=\"Eraser Tool\"]').click(); return true;"), sessionId);
    const modes = await cdp.evaluate(expression("return ['Brush Tool (Draw inpaint mask)', 'Eraser Tool'].map(title => doc.querySelector(`button[title=\"${title}\"]`).getAttribute('aria-pressed'));"), sessionId);
    assert.deepEqual(modes, ['false', 'true'], 'Eraser should replace Brush mode.');
    await cdp.evaluate(expression("doc.querySelector('button[title^=\"Khoanh vùng đối tượng\"]').click(); return true;"), sessionId);
    const boxGuard = await cdp.evaluate(expression("const region = doc.querySelector('button[title^=\"Khoanh vùng đối tượng\"]').closest('[role=region]'); return Boolean(region.querySelector('button[title^=\"Khoanh vùng đối tượng\"]').getAttribute('aria-pressed') === 'true' && region.querySelector('input[aria-label=\"Mô tả đối tượng\"]') && region.querySelector('button:disabled')?.textContent.includes('Chỉnh bằng Runware'));"), sessionId);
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
    const imeGuard = await cdp.evaluate(expression("const textarea = doc.querySelector('section[aria-label=\"Pixel Pilot image editing agent\"] textarea'); const setValue = Object.getOwnPropertyDescriptor(doc.defaultView.HTMLTextAreaElement.prototype, 'value').set; setValue.call(textarea, 'đổi nền'); textarea.dispatchEvent(new Event('input', { bubbles: true })); const send = doc.querySelector('button[aria-label=\"Gửi yêu cầu\"]'); if (send.disabled) return false; textarea.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })); return textarea.value === 'đổi nền' && !send.disabled;"), sessionId);
    assert.equal(imeGuard, true, 'IME composition Enter must leave the Copilot draft ready to send.');
    await delay(100);
    const composingDidNotSend = await cdp.evaluate(expression("const section = doc.querySelector('section[aria-label=\"Pixel Pilot image editing agent\"]'); return section.querySelector('textarea').value === 'đổi nền' && !section.querySelector('button[aria-label=\"Gửi yêu cầu\"]').disabled;"), sessionId);
    assert.equal(composingDidNotSend, true, 'IME composition must not clear the draft or start a Copilot run.');
    await cdp.evaluate(expression("const textarea = doc.querySelector('section[aria-label=\"Pixel Pilot image editing agent\"] textarea'); Object.getOwnPropertyDescriptor(doc.defaultView.HTMLTextAreaElement.prototype, 'value').set.call(textarea, ''); textarea.dispatchEvent(new Event('input', { bubbles: true })); return true;"), sessionId);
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
    console.log('Studio UI E2E passed: mask, box, preview discard, IME guard, and Host session switching.');
  } finally {
    cdp?.socket.close();
    child.kill();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
