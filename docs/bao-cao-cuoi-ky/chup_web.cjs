/** Công cụ chụp bản web cho báo cáo. Nối vào một Edge headless mở sẵn cổng gỡ lỗi 9333. */
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname, 'hinh', 'web'), wait = ms => new Promise(r => setTimeout(r, ms));
async function open(port = 9333) {
  const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.includes('127.0.0.1'));
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((a, b) => { ws.onopen = a; ws.onerror = b; });
  let id = 0; const m = new Map(); ws.onmessage = e => { const d = JSON.parse(e.data); if (m.has(d.id)) { m.get(d.id)(d); m.delete(d.id); } };
  const call = (method, params = {}) => new Promise((ok, no) => { m.set(++id, d => d.error ? no(new Error(JSON.stringify(d.error))) : ok(d.result)); ws.send(JSON.stringify({ id, method, params })); });
  await call('Emulation.setScrollbarsHidden', { hidden: true });
  const js = async e => { const r = await call('Runtime.evaluate', { expression: `(async()=>{const $=i=>document.getElementById(i);${e}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  const idle = async (max = 120) => { await wait(300); for (let i = 0; i < max * 4; i++) { if (await js(`return $('busy').hidden`)) { await wait(700); return; } await wait(250); } throw new Error('quá lâu'); };
  const type = (el, v) => js(`const e=$('${el}');e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))`);
  const toast = () => js(`const t=$('toast');return t.hidden?'':t.textContent`);
  const shot = async (name, sel, pad = 0) => {
    await js(`$('toast').hidden=true;await document.fonts.ready;await Promise.all([...document.images].filter(i=>!i.complete).map(i=>new Promise(r=>i.onload=i.onerror=r)))`); await wait(250);
    if (sel) { const h = await js(`return Math.ceil(document.documentElement.scrollHeight)`); await size(W, Math.max(H, h + 40)); await js(`document.documentElement.style.scrollBehavior='auto';scrollTo(0,0)`); await wait(500); }
    const clip = sel && await js(`const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return{x:Math.max(0,r.x-${pad}),y:Math.max(0,r.y-${pad}),width:r.width+${2 * pad},height:r.height+${2 * pad},scale:1}`);
    const { data } = await call('Page.captureScreenshot', { format: 'jpeg', quality: 88, ...(clip ? { clip } : {}) });
    if (sel) await size(W, H);
    fs.writeFileSync(path.join(OUT, name + '.jpg'), Buffer.from(data, 'base64')); console.log('chụp', name);
  };
  const save = async name => { const s = await js(`return $('afterImg').src`); if (s.startsWith('data:')) fs.writeFileSync(path.join(OUT, '..', 'kq', name + '.png'), Buffer.from(s.split(',')[1], 'base64')); };
  const tab = t => js(`document.querySelector('[data-tab="${t}"]').click();scrollTo(0,0)`);
  let W = 1440, H = 900; const size = (w, h, d = 2, mobile = false) => call('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: d, mobile });
  const draw = async (box, mode, desc, target) => { // vẽ bằng chuột thật trên ảnh
    const drag = async b => { const r = await js(`const r=$('photo').getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}`), pt = (y, x) => ({ x: r.x + x * r.w / 1000, y: r.y + y * r.h / 1000 }), ev = (type, p) => call('Input.dispatchMouseEvent', { type, ...p, button: 'left', buttons: 1, clickCount: 1 }); await ev('mousePressed', pt(b[0], b[1])); await ev('mouseMoved', pt(b[2], b[3])); await ev('mouseReleased', pt(b[2], b[3])); await wait(200); };
    await drag(box);
    await js(`const l=[...document.querySelectorAll('#regions li')].at(-1);const i=l.querySelector('input');i.value=${JSON.stringify(desc)};i.dispatchEvent(new Event('input',{bubbles:true}));const s=l.querySelector('select');s.value='${mode}';s.dispatchEvent(new Event('change',{bubbles:true}))`);
    if (target) await drag(target);
  };
  const log = (k, v) => { const f = path.join(OUT, 'lan_chay.json'); const o = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : {}; o[k] = v; fs.writeFileSync(f, JSON.stringify(o, null, 1)); console.log(k, JSON.stringify(v).slice(0, 300)); };
  const meta = () => js(`return $('resultTitle').textContent+' | '+$('resultMeta').textContent+' | '+$('resultPrompt').textContent`);
  const chat = async t => { await type('chatText', t); await js(`$('chatForm').requestSubmit()`); await idle(); };
  const upload = async (sel, files) => { const { root } = await call('DOM.getDocument'); const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: sel }); await call('DOM.setFileInputFiles', { nodeId, files }); await wait(1800); };
  const retry = async (fn, good, n = 5) => { for (let i = 0; i < n; i++) { await fn(); if (await good()) return true; console.log('thử lại:', (await toast()).slice(0, 90)); await wait(6000); } return false; };
  const frame = (w, h) => { W = w; H = h; return size(w, h); };
  return { frame, upload, retry, call, js, idle, type, toast, shot, save, tab, size, draw, log, meta, chat, wait, close: () => ws.close() };
}
module.exports = { open };
