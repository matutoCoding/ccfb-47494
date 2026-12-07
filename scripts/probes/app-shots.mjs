import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { resolve } from 'node:path';

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', '5178', '--strictPort'], { stdio: 'pipe' });
server.stdout.on('data', d => process.stdout.write('[vite] ' + d));
await sleep(2500);
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1480, height: 920 } });
const errors = [];
page.on('pageerror', e => errors.push('PAGE: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
await page.goto('http://127.0.0.1:5178/', { waitUntil: 'load', timeout: 20000 });
await sleep(2600);
const tabs = ['simulation', 'zones', 'report', 'aircraft', 'pad', 'environment'];
for (const t of tabs) {
  await page.evaluate((label) => {
    const btns = [...document.querySelectorAll('.nav-item')];
    const idx = { simulation: 3, zones: 4, report: 5, aircraft: 0, pad: 1, environment: 2 }[label];
    btns[idx]?.click();
  }, t);
  await sleep(1400);
  await page.screenshot({ path: resolve('.tmp-probe', `shot-${t}.png`) });
}
const state = await page.evaluate(() => {
  const el = document.createElement('span');
  return { fps: window.__fps ?? null, hasCanvas: !!document.querySelector('.viewport') };
});
console.log('ERRORS', JSON.stringify(errors.slice(0, 12), null, 1));
console.log('STATE', JSON.stringify(state));
await browser.close();
server.kill();
