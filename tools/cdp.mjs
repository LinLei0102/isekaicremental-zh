// Minimal Chrome DevTools Protocol client using Node 22 built-in WebSocket (no deps).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

export async function launch({ port = 9223, userDataDir } = {}) {
  const dir = userDataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'isekai-edge-'));
  const proc = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--allow-file-access-from-files', '--disable-extensions',
    `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, 'about:blank',
  ], { stdio: 'ignore' });

  let ver;
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) { ver = await r.json(); break; }
    } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  if (!ver) { proc.kill(); throw new Error('Edge CDP not ready'); }

  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id != null) {
      const p = pending.get(msg.id);
      if (p) { pending.delete(msg.id); msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result); }
    } else events.push(msg);
  };
  function send(method, params = {}, sessionId) {
    return new Promise((res, rej) => {
      const id = ++seq;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const cmd = (method, params = {}) => send(method, params, sessionId);
  await cmd('Page.enable');
  await cmd('Runtime.enable');
  await cmd('Log.enable');

  async function evaluate(expression, awaitPromise = true) {
    const r = await cmd('Runtime.evaluate', {
      expression, awaitPromise, returnByValue: true, allowUnsafeEvalBlockedByCSP: true,
    });
    if (r.exceptionDetails) throw new Error('JS error: ' + JSON.stringify(r.exceptionDetails).slice(0, 800));
    return r.result.value;
  }
  async function navigate(url) {
    await cmd('Page.navigate', { url });
    await new Promise(r => setTimeout(r, 400));
    await evaluate('typeof gameReady !== "undefined" ? gameReady : (document.readyState === "complete" ? true : new Promise(r => addEventListener("load", () => r(true), { once: true })))', true);
  }
  async function screenshot(file) {
    const r = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  }
  async function close() {
    try { ws.close(); } catch {}
    try { proc.kill(); } catch {}
  }
  return { cmd, evaluate, navigate, screenshot, close, events, proc, dir };
}
