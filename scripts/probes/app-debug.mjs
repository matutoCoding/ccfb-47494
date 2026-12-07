import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { resolve } from 'node:path';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', '5179', '--strictPort'], { stdio: 'ignore' });
await sleep(2500);
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1480, height: 920 } });
page.on('pageerror', e => console.log('PAGE', e.message));
await page.goto('http://127.0.0.1:5179/', { waitUntil: 'load' });
await sleep(2500);
// pause animation and orbit camera via exposed store? use keyboard on canvas
const info = await page.evaluate(async () => {
  const canvas = document.querySelector('canvas.viewport');
  return { canvas: !!canvas, w: canvas?.width, h: canvas?.height };
});
console.log(JSON.stringify(info));
await page.screenshot({ path: resolve('.tmp-probe', 'debug-shot.png') });
await browser.close();
server.kill();
