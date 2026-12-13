// End-to-end check of the built extension (dist/) without touching BookMyShow:
//  1. serves a local mock of a seat page rebuilt from a fixture snapshot (canvas pixels,
//     legend swatches, page texts) over HTTPS, mapped to in.bookmyshow.com inside the test
//     browser only (--host-resolver-rules), so the real content script runs on it;
//  2. opens the side panel page in a second tab and activates the mock tab, so the panel
//     connects to the content script, parses, ranks in the worker and renders;
//  3. asks the panel to highlight its best seat and screenshots both tabs.
//   node tools/e2e-mock.mjs <fixture.json> <outDir>
// CLIP=<px> puts the map in a narrower scrolling box (like BookMyShow beside a wide panel).
// Needs openssl (self-signed certificate for the local server).
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createServer } from 'node:https';
import { join, resolve } from 'node:path';

const [fixturePath, outDir] = process.argv.slice(2);
const snap = JSON.parse(readFileSync(fixturePath, 'utf8'));
const dist = resolve(import.meta.dirname, '..', 'dist');
const tmp = mkdtempSync(join(outDir, 'e2e-'));
// Snap Chromium can't write to /tmp or hidden home folders; its own snap folder works (and
// a plain Chromium simply creates it).
const profileRoot = join(homedir(), 'snap', 'chromium', 'common');
mkdirSync(profileRoot, { recursive: true });
const profile = mkdtempSync(join(profileRoot, 'seatview-e2e-'));
setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, 90_000).unref();
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=in.bookmyshow.com', '-days', '1', '-keyout', join(tmp, 'k.pem'), '-out', join(tmp, 'c.pem')], { stdio: 'ignore' });

// ---- mock page -------------------------------------------------------------------------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const abs = (b) => `position:absolute;left:${b.x}px;top:${b.y}px;`;
const parts = [];
for (const t of snap.pageTexts) {
  const tag = /^(a|h1|h2|h3|span|div|p|button|li)$/.test(t.parentTag) ? t.parentTag : 'span';
  parts.push(`<${tag} style="${abs(t.box)}font-size:${t.fontSize};font-weight:${t.fontWeight};color:${t.color};white-space:nowrap;margin:0">${esc(t.text)}</${tag}>`);
}
for (const l of snap.legend) {
  if (!l.swatch) continue;
  const s = l.swatch.style;
  parts.push(`<div style="${abs(l.swatch.box)}width:${l.swatch.box.w}px;height:${l.swatch.box.h}px;box-sizing:border-box;background-color:${s.backgroundColor};border:${s.borderWidth} ${s.borderStyle} ${s.borderColor};border-radius:${s.borderRadius}"></div>`);
}
const stack = snap.canvasStacks.find((k) => k.pixels?.status === 'ok');
const px = stack.pixels;
const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(snap.page.title)}</title></head>
<body style="margin:0;position:relative;min-height:${Math.max(snap.page.viewport.h, stack.box.y + stack.box.h + 60)}px;font-family:sans-serif">
${parts.join('\n')}
<div style="${abs(stack.box)}${process.env.CLIP ? `width:${process.env.CLIP}px;overflow:auto;` : `width:${stack.box.w}px;`}height:${stack.box.h + (process.env.CLIP ? 16 : 0)}px"><canvas id="c" width="${px.width}" height="${px.height}" style="width:${stack.box.w}px;height:${stack.box.h}px;display:block"></canvas></div>
<script>const i=new Image();i.onload=()=>document.getElementById('c').getContext('2d').drawImage(i,0,0);i.src=${JSON.stringify(px.pngDataUrl)};</script>
</body></html>`;
const server = createServer({ key: readFileSync(join(tmp, 'k.pem')), cert: readFileSync(join(tmp, 'c.pem')) }, (req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

// ---- browser ---------------------------------------------------------------------------
const dbg = 9300 + Math.floor(Math.random() * 500);
const W = snap.page.viewport.w;
const H = snap.page.viewport.h;
const chrome = spawn(process.env.CHROME ?? 'chromium', [
  '--headless=new', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${dbg}`, `--window-size=${W},${H}`, `--user-data-dir=${profile}`, '--disable-features=DisableLoadExtensionCommandLineSwitch',
  `--load-extension=${dist}`, `--disable-extensions-except=${dist}`,
  `--host-resolver-rules=MAP in.bookmyshow.com 127.0.0.1:${port}`, '--ignore-certificate-errors', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browserWs;
for (let i = 0; i < 50 && !browserWs; i++) {
  await sleep(200);
  try { browserWs = (await (await fetch(`http://127.0.0.1:${dbg}/json/version`)).json()).webSocketDebuggerUrl; } catch {}
}
const ws = new WebSocket(browserWs);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  const who = labels.get(m.sessionId) ?? '?';
  if (m.method === 'Runtime.consoleAPICalled') console.log(`[console.${m.params.type} ${who}]`, m.params.args.map((a) => a.value ?? a.description).join(' '));
  if (m.method === 'Runtime.exceptionThrown') console.log(`[exception ${who}]`, m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === 'Runtime.executionContextCreated' && m.params.context.auxData?.type === 'isolated') isolated.set(m.sessionId, m.params.context.id);
  if (m.method === 'Log.entryAdded' && /error|warning/.test(m.params.entry.level)) console.log(`[log.${m.params.entry.level} ${who}]`, m.params.entry.text, m.params.entry.url ?? '');
});
const send = (method, params = {}, sessionId) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })); });
const evaluate = async (sessionId, expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.result?.value;
const labels = new Map();
/** Content-script (isolated world) context per session, to prove its errors are reported. */
const isolated = new Map();
const attach = async (targetId, label = targetId.slice(0, 6), page = true) => {
  const s = (await send('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
  labels.set(s, label);
  await send('Runtime.enable', {}, s);
  await send('Log.enable', {}, s);
  if (page) await send('Page.enable', {}, s);
  return s;
};

// Extension id from its service worker.
let extId;
for (let i = 0; i < 50 && !extId; i++) {
  await sleep(200);
  const { targetInfos } = (await send('Target.getTargets')).result;
  extId = targetInfos.find((t) => t.type === 'service_worker' && t.url.endsWith('/service-worker-loader.js'))?.url.split('/')[2];
}
if (!extId) { console.log('extension did not load'); process.exit(1); }
console.log('extension', extId);

const { targetInfos } = (await send('Target.getTargets')).result;
const swTarget = targetInfos.find((t) => t.type === 'service_worker' && t.url.includes(extId));
const sw = await attach(swTarget.targetId, 'worker', false);
const mockTarget = targetInfos.find((t) => t.type === 'page').targetId;
const mock = await attach(mockTarget, 'page');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false }, mock);
await send('Page.navigate', { url: 'https://in.bookmyshow.com/movies/hyd/seat-layout/mock' }, mock);
await sleep(2500);

const panelTarget = (await send('Target.createTarget', { url: `chrome-extension://${extId}/src/extension/sidepanel/index.html`, newWindow: false })).result.targetId;
const panel = await attach(panelTarget, 'panel');
await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 900, deviceScaleFactor: 1, mobile: false }, panel);
await sleep(1500);
await send('Target.activateTarget', { targetId: mockTarget }); // panel follows the active tab
let state = '';
for (let i = 0; i < 60; i++) {
  await sleep(250);
  state = await evaluate(panel, `document.querySelector('.svp-body')?.hidden === false && document.querySelector('.svp-item') ? 'ready' : (document.querySelector('.svp-state h2, .svp-state p')?.textContent ?? '')`);
  if (state === 'ready') break;
}
console.log('panel state:', state);
const summary = await evaluate(panel, `JSON.stringify({ venue: document.querySelector('.svp-venue')?.textContent, meta: document.querySelector('.svp-meta')?.textContent, first: [...document.querySelectorAll('.svp-item')].slice(0,3).map(b => b.innerText.replace(/\\s+/g,' ')), rankMs: document.querySelector('.svp')?.dataset.rankMs })`);
console.log('panel:', summary);
await evaluate(panel, `document.querySelector('.svp-item')?.click()`);
await sleep(1500);
const shot = async (s, file) => writeFileSync(join(outDir, file), Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, s)).result.data, 'base64'));
await shot(mock, 'e2e-page.png');
await shot(panel, 'e2e-panel.png');
const shared = await evaluate(panel, `new Promise(r => { document.querySelector('.svp-share').click(); setTimeout(() => r(JSON.stringify({ button: document.querySelector('.svp-share').textContent, link: document.querySelector('.svp-note-link input')?.value?.slice(0, 120) ?? null })), 800); })`);
console.log('share:', shared);
const link = await evaluate(panel, `document.querySelector('.svp-note-link input')?.value ?? ''`);
if (link) {
  const viewerTarget = (await send('Target.createTarget', { url: link })).result.targetId;
  const viewer = await attach(viewerTarget);
  let banner = '';
  for (let i = 0; i < 40 && !banner; i++) {
    await sleep(250);
    banner = await evaluate(viewer, `document.body.dataset.ready === '1' ? (document.querySelector('.svp-banner')?.textContent ?? 'no banner') : ''`);
  }
  console.log('viewer:', banner);
  await shot(viewer, 'e2e-viewer.png');
} // stays a background tab: activating it would switch the panel away
console.log('screenshots in', outDir);
// Reload the extension (as after a rebuild) with the old content script still in the page,
// then click the old "View in 3D" button: the old script must clean up without errors.
if (process.env.RELOAD) {
  await send('Target.activateTarget', { targetId: mockTarget });
  // Prove that an uncaught error in the content script's world would show up in this log.
  const ctx = isolated.get(mock);
  if (ctx) await send('Runtime.evaluate', { expression: "setTimeout(() => { throw new Error('probe: content-script errors are captured') })", contextId: ctx }, mock);
  await sleep(300);
  console.log('--- reloading the extension');
  await send('Runtime.evaluate', { expression: 'chrome.runtime.reload()' }, sw);
  await sleep(3000);
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: W - 80, y: H - 40, button: 'left', clickCount: 1 }, mock);
  await sleep(2500);
  const left = await evaluate(mock, `!!document.getElementById('seatview-root')`);
  console.log('old button still in page:', left);
}
console.log('--- done');
ws.close();
chrome.kill();
server.close();
setTimeout(() => rmSync(profile, { recursive: true, force: true }), 500);
