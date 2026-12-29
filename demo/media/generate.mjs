// Renders the demo photos (demo/media/generate.html) to WebP in headless Chrome:
//   node demo/media/generate.mjs [chrome-debug-port]
// Writes demo/media/{cafeId}/{name}.webp. All pictures are drawn procedurally (no third-party images).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DIR = dirname(fileURLToPath(import.meta.url));
const PORT = +(process.argv[2] || 9519);
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profile = mkdtempSync(join(tmpdir(), 'boabe-media-'));
const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--no-first-run', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  let page;
  for (let i = 0; i < 60 && !page; i++) { try { page = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(t => t.type === 'page'); } catch (_) {} if (!page) await sleep(200); }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let id = 0; const pending = new Map();
  ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval error'); return r.result.result.value; };
  await send('Page.enable');
  await send('Page.navigate', { url: pathToFileURL(join(DIR, 'generate.html')).href });
  for (let i = 0; i < 50; i++) { try { if (await evaluate('Array.isArray(window.SCENES)')) break; } catch (_) {} await sleep(100); }
  const names = await evaluate('window.SCENES');
  let total = 0;
  for (const name of names) {
    const url = await evaluate('window.render(' + JSON.stringify(name) + ')');
    const buf = Buffer.from(url.split(',')[1], 'base64');
    const cafe = name.startsWith('ceasca-') ? 'cafeCeasca01' : 'cafeDemo01';
    mkdirSync(join(DIR, cafe), { recursive: true });
    writeFileSync(join(DIR, cafe, name + '.webp'), buf);
    total += buf.length;
    console.log(name.padEnd(26) + Math.round(buf.length / 1024) + ' KB');
  }
  console.log(names.length + ' pictures, ' + Math.round(total / 1024) + ' KB');
  ws.close();
} finally {
  proc.kill('SIGTERM');
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
