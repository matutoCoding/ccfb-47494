// 浏览器运行时冒烟测试(CDP 直连系统 Chrome,有窗口模式 —— headless 下 WebGPU 被禁用)
// 验证:无 JS 错误 / WebGPU 设备 / 20 万粒子 / 六页面 / IndexedDB / 评估报告
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const BASE = 'http://localhost:5180';
const PORT = 9335;
const profile = 'C:\\Users\\Administrator\\AppData\\Local\\Temp\\chrome-wgpu-smoke';
mkdirSync(profile, { recursive: true });

const errors: string[] = [];
const child = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--enable-unsafe-webgpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--window-size=1600,1000',
  'about:blank',
], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 3000));

const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const context = browser.contexts()[0];
const page = await context.newPage();
await page.setViewportSize({ width: 1600, height: 1000 });
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console.error: ${msg.text().slice(0, 300)} @ ${msg.location().url}`);
});
page.on('response', (resp) => {
  if (resp.status() >= 400) errors.push(`HTTP ${resp.status()}: ${resp.url()}`);
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message.slice(0, 300)}`));

async function clickNav(label: string) {
  await page.locator('.nav-item', { hasText: label }).first().click();
  await page.waitForTimeout(500);
}

try {
  // 1. 首页 + WebGPU
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1800);
  const status = await page.locator('#gpu-status').textContent();
  console.log('GPU 状态:', status);
  if (!status?.includes('已就绪')) errors.push(`WebGPU 未就绪: ${status}`);

  // 2. 仿真页 20 万粒子
  await clickNav('下洗仿真');
  await page.waitForTimeout(4000);
  const stats = await page.locator('.stats-bar').innerText();
  console.log('\n仿真统计:\n' + stats);
  const fps = parseInt((await page.locator('.stat strong').first().textContent()) ?? '0', 10);
  const particleText = await page.locator('.stat').nth(1).locator('strong').textContent();
  if (!particleText?.includes('200,000')) errors.push(`粒子数异常: ${particleText}`);
  if (fps < 5) errors.push(`帧率过低: ${fps} fps`);
  console.log(`\nFPS=${fps} 粒子=${particleText}`);

  const canvasInfo = await page.evaluate(() => {
    const c = document.querySelector('.sim-canvas') as HTMLCanvasElement;
    return { w: c?.width, h: c?.height };
  });
  if (!canvasInfo.w || canvasInfo.w < 100) errors.push('画布未初始化');
  console.log('画布:', canvasInfo);

  // 3. 六页面遍历
  for (const p of ['机型', '停机坪', '周边环境', '下洗仿真', '危险区', '报告']) {
    await clickNav(p);
    const count = await page.locator('.card, .list-item, .two-col, .sim-layout, .env-wrap').count();
    console.log(`页面「${p}」元素数=${count}`);
    if (count === 0) errors.push(`页面 ${p} 空白`);
  }

  // 4. 危险区生成评估
  await clickNav('危险区');
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /生成完整评估/ }).click();
  await page.waitForTimeout(800);

  // 5. 报告持久化
  await clickNav('报告');
  await page.waitForTimeout(600);
  const reportCount = await page.locator('.report-card').count();
  console.log('\n已保存报告:', reportCount);
  if (reportCount < 1) errors.push('报告未保存');

  // 6. IndexedDB
  const dbOk = await page.evaluate(async () =>
    (await indexedDB.databases()).some((d) => d.name === 'downwash-safety-db'));
  if (!dbOk) errors.push('IndexedDB 未创建');
  console.log('IndexedDB:', dbOk);

  // 7. 机型 vi
  await clickNav('机型');
  const viText = await page.locator('.vi-value').first().textContent();
  console.log('诱导速度:', viText);
  if (!viText?.includes('m/s')) errors.push('vi 未显示');

} finally {
  await browser.close();
  child.kill();
}

console.log('\n========== 冒烟测试结果 ==========');
if (errors.length === 0) {
  console.log('全部运行时检查通过 ✔  (20 万粒子 WebGPU + 六页面 + IndexedDB)');
  process.exit(0);
} else {
  console.error(`发现 ${errors.length} 个问题:`);
  errors.forEach((e) => console.error('  - ' + e));
  process.exit(1);
}
