// Launch headless Chrome (WebGPU available), serve a probe bundle over HTTP.
import http from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const probe = process.argv[2];
const outdir = resolve('.tmp-probe');
mkdirSync(outdir, { recursive: true });
await build({ entryPoints: [probe], bundle: true, outfile: resolve(outdir, 'probe.js'), platform: 'browser', format: 'esm', target: 'es2022', logLevel: 'error' });
const html = `<!doctype html><html><body style="margin:0;background:#111"><script type="module" src="/probe.js"></script></body></html>`;
writeFileSync(resolve(outdir, 'index.html'), html);
const server = http.createServer((req, res) => {
  const p = req.url === '/' ? '/index.html' : req.url;
  try { const data = readFileSync(resolve(outdir, p.slice(1))); res.writeHead(200, {'Content-Type': p.endsWith('.js') ? 'text/javascript' : 'text/html'}); res.end(data); }
  catch { res.writeHead(404); res.end('nf'); }
}).listen(5199);
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
page.on('console', m => console.log('[page]', m.type(), m.text()));
page.on('pageerror', e => console.log('[page-error]', e.message));
await page.goto('http://localhost:5199/');
await page.waitForFunction(() => window.__probe !== undefined, { timeout: 30000 }).catch(() => console.log('probe timeout'));
const result = await page.evaluate(() => window.__probe);
console.log('RESULT', JSON.stringify(result));
await page.screenshot({ path: resolve(outdir, 'probe.png') });
await browser.close();
server.close();
