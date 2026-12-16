/** Small CDP driver used to record the demo video: real clicks, a visible cursor and screencast capture. */
const fs = require('node:fs');
const path = require('node:path');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

class CDP {
  constructor(socket) {
    this.socket = socket; this.id = 0; this.pending = new Map(); this.handlers = [];
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.method) { for (const handler of this.handlers) handler(message); return; }
      const item = this.pending.get(message.id);
      if (!item) return;
      this.pending.delete(message.id); clearTimeout(item.timer);
      message.error ? item.reject(new Error(JSON.stringify(message.error))) : item.resolve(message.result);
    });
  }
  call(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method} timed out`)); }, 20000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  async eval(expression, sessionId) {
    const out = await this.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description || JSON.stringify(out.exceptionDetails));
    return out.result.value;
  }
}

async function connect(port, match = t => t.type === 'page') {
  for (let i = 0; i < 120; i++) {
    try {
      const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(match);
      if (page) {
        const socket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok, no) => { socket.addEventListener('open', ok, { once: true }); socket.addEventListener('error', no, { once: true }); });
        return new CDP(socket);
      }
    } catch { /* starting */ }
    await delay(250);
  }
  throw new Error('No page to attach to');
}

/** Arrow cursor plus click ripple, drawn in the top page so it also shows over webviews. */
const CURSOR = `(() => {
  if (document.getElementById('ppc')) return;
  const ns = 'http://www.w3.org/2000/svg', c = document.createElement('div');
  c.id = 'ppc'; c.style.cssText = 'position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;transition:transform .55s cubic-bezier(.3,.1,.2,1);transform:translate(800px,450px)';
  const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '28'); s.setAttribute('height', '28');
  const p = document.createElementNS(ns, 'path'); p.setAttribute('d', 'M4 2 L4 19 L8.6 14.9 L11.6 21.4 L14.6 20 L11.7 13.7 L18 13.4 Z'); p.setAttribute('fill', '#fff'); p.setAttribute('stroke', '#111'); p.setAttribute('stroke-width', '1.4');
  s.appendChild(p); c.appendChild(s);
  const r = document.createElement('div'); r.id = 'ppr'; r.style.cssText = 'position:fixed;width:44px;height:44px;border-radius:50%;border:3px solid #ffb020;z-index:2147483646;pointer-events:none;opacity:0';
  document.body.append(r, c);
})()`;

class Stage {
  constructor(cdp) { this.cdp = cdp; this.frame = null; this.pos = { x: 800, y: 450 }; this.marks = []; }
  async cursor() { await this.cdp.eval(CURSOR); }
  /** Attach to a VS Code webview iframe whose URL contains the extension id. */
  async attachWebview(needle = 'pixel-pilot') {
    for (let i = 0; i < 80; i++) {
      const { targetInfos } = await this.cdp.call('Target.getTargets');
      for (const target of targetInfos.filter(t => t.type === 'iframe' && t.url.includes(needle))) {
        const { sessionId } = await this.cdp.call('Target.attachToTarget', { targetId: target.targetId, flatten: true });
        this.frame = sessionId; this.frameTarget = target.targetId;
        return;
      }
      await delay(250);
    }
    throw new Error('webview not found');
  }
  inner(script) { return `(() => { const doc = document.getElementById('active-frame')?.contentDocument || document; const win = doc.defaultView; ${script} })()`; }
  web(script) { return this.cdp.eval(this.inner(script), this.frame || undefined); }
  top(script) { return this.cdp.eval(`(() => { const doc = document; ${script} })()`); }
  /** Offset of the webview iframe inside the workbench page. */
  async offset() {
    if (!this.frame) return { x: 0, y: 0 };
    return this.cdp.eval(`(() => { const f = [...document.querySelectorAll('iframe.webview')].map(e => e.getBoundingClientRect()).filter(r => r.width > 300).sort((a,b) => b.width*b.height - a.width*a.height)[0]; return f ? { x: f.left, y: f.top } : { x: 0, y: 0 }; })()`);
  }
  async glide(x, y, ms = 600) {
    this.pos = { x, y };
    await this.cdp.eval(`(() => { const c = document.getElementById('ppc'); if (c) { c.style.transitionDuration='${ms}ms'; c.style.transform='translate(${x - 4}px,${y - 2}px)'; } })()`);
    await delay(ms + 60);
  }
  async ripple() {
    await this.cdp.eval(`(() => { const r = document.getElementById('ppr'); if (!r) return; r.style.left='${this.pos.x - 22}px'; r.style.top='${this.pos.y - 22}px'; r.animate([{opacity:.95,transform:'scale(.35)'},{opacity:0,transform:'scale(1.25)'}],{duration:480}); })()`);
  }
  async mouse(type, x, y, extra = {}) { // x,y in top-page coordinates
    const o = await this.offset();
    await this.cdp.call('Input.dispatchMouseEvent', { type, x: x - (this._top ? 0 : o.x), y: y - (this._top ? 0 : o.y), button: 'left', clickCount: 1, ...extra }, this._top ? undefined : this.frame || undefined);
  }
  async clickAt(x, y, extra) {
    await this.glide(x, y);
    await this.mouse('mouseMoved', x, y, { button: 'none' });
    await this.ripple();
    await this.mouse('mousePressed', x, y, extra); await this.mouse('mouseReleased', x, y, extra);
    await delay(250);
  }
  /** find: JS expression over \`doc\` returning an element. */
  async box(find) {
    const rect = await (this._top ? this.top.bind(this) : this.web.bind(this))(`const el = ${find}; if (!el) return null; el.scrollIntoView?.({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height };`);
    if (!rect) return null;
    const o = this._top ? { x: 0, y: 0 } : await this.offset();
    return { x: rect.x + o.x, y: rect.y + o.y, w: rect.w, h: rect.h };
  }
  async waitFor(find, ms = 20000, label = find) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const b = await this.box(find).catch(() => null); if (b && b.w) return b; await delay(150); }
    throw new Error(`Timed out waiting for ${label}`);
  }
  async click(find, options = {}) {
    const b = await this.waitFor(find, options.timeout);
    await this.clickAt(b.x + b.w * (options.fx ?? .5), b.y + b.h * (options.fy ?? .5), options.extra);
  }
  async clickTop(find, options) { this._top = true; try { await this.click(find, options); } finally { this._top = false; } }
  async drag(x1, y1, x2, y2, ms = 900) {
    await this.glide(x1, y1); await this.mouse('mousePressed', x1, y1);
    await this.cdp.eval(`document.getElementById('ppc').style.transitionDuration='40ms'`);
    const steps = Math.round(ms / 40);
    for (let i = 1; i <= steps; i++) {
      const x = x1 + (x2 - x1) * i / steps, y = y1 + (y2 - y1) * i / steps;
      await this.cdp.eval(`document.getElementById('ppc').style.transform='translate(${x - 4}px,${y - 2}px)'`);
      await this.mouse('mouseMoved', x, y, { buttons: 1 }); await delay(25);
    }
    this.pos = { x: x2, y: y2 };
    await this.mouse('mouseReleased', x2, y2); await delay(250);
  }
  async type(text, { top = false, speed = 45 } = {}) {
    for (const ch of text) { await this.cdp.call('Input.insertText', { text: ch }, top ? undefined : this.frame || undefined); await delay(speed); }
  }
  async key(key, code, vk, { top = false, modifiers = 0 } = {}) {
    for (const type of ['keyDown', 'keyUp']) await this.cdp.call('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, modifiers, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }, top ? undefined : this.frame || undefined);
  }
  async shot(file) {
    const { data } = await this.cdp.call('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(data, 'base64'));
  }
  async record(dir) {
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    this.frames = []; this.recDir = dir; this.t0 = Date.now();
    this.cdp.handlers.push(m => {
      if (m.method !== 'Page.screencastFrame') return;
      this.cdp.call('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => {});
      const name = `f${String(this.frames.length).padStart(6, '0')}.jpg`;
      fs.writeFileSync(path.join(dir, name), Buffer.from(m.params.data, 'base64'));
      this.frames.push({ name, t: m.params.metadata.timestamp * 1000 - this.t0 });
    });
    await this.cdp.call('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  }
  /** Scene boundaries and fast-forward spans, read later by the editor script. */
  mark(id, extra = {}) { this.marks.push({ id, t: Date.now() - this.t0, ...extra }); console.log('mark', id, Date.now() - this.t0); }
  async stop() {
    await this.cdp.call('Page.stopScreencast'); await delay(300);
    fs.writeFileSync(path.join(this.recDir, 'record.json'), JSON.stringify({ end: Date.now() - this.t0, frames: this.frames, marks: this.marks }));
    console.log('frames', this.frames.length);
  }
}
module.exports = { delay, connect, Stage };
