// Tiny Chrome DevTools Protocol driver for headless checks (no dependencies; Node ≥ 22).
//   node tools/cdp.mjs <url> <out.png> [waitExpr] [evalExpr] [--pov]
// Launches headless Chromium with software WebGL, waits until waitExpr is truthy, prints
// console output and evalExpr's JSON result, and saves a screenshot.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [url, out, waitExpr = 'document.body.dataset.ready === "1"', evalExpr = 'JSON.stringify(document.body.dataset)'] = process.argv.slice(2);
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(process.env.CHROME ?? 'chromium', [
  '--headless', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${port}`, '--window-size=1280,800', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = list.find((t) => t.type === 'page');
  } catch {}
}
if (!target) { chrome.kill(); throw new Error('no devtools target'); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled') console.log('[console]', m.params.type, m.params.args.map((a) => a.value ?? a.description).join(' '));
  if (m.method === 'Runtime.exceptionThrown') console.log('[exception]', m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
let ok = false;
for (let i = 0; i < 150 && !ok; i++) { await sleep(200); ok = !!(await evaluate(waitExpr)); }
await sleep(800);
console.log(ok ? 'ready' : 'TIMEOUT waiting for: ' + waitExpr);
console.log('eval:', await evaluate(evalExpr));
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log('screenshot:', out);
ws.close();
chrome.kill();
