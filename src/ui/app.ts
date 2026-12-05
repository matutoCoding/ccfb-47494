// 应用外壳：顶栏导航 + 页面挂载 + WebGPU 能力检测

import { h, clear } from './dom';
import { currentRoute, onRouteChange, navigate, ROUTE_TITLES, type RouteName } from '../core/router';
import { store } from '../core/store';
import { ensureSeedData } from '../core/seedData';
import { GpuSimulation } from '../gpu/GpuSimulation';
import { renderAircraftPage } from './pages/aircraftPage';
import { renderHelipadPage } from './pages/helipadPage';
import { renderEnvironmentPage } from './pages/environmentPage';
import { renderSimPage } from './pages/simPage';
import { renderDangerPage } from './pages/dangerPage';
import { renderReportPage } from './pages/reportPage';
import type { SimViewController } from './SimViewController';
import '../styles.css';

const NAV_ORDER: RouteName[] = ['aircraft', 'helipad', 'environment', 'sim', 'danger', 'report'];

export async function bootstrap(root: HTMLElement): Promise<void> {
  const seeded = await ensureSeedData();
  await store.load();
  if (seeded) console.info('[系统] 已写入内置测试场景：3 个停机坪 / 3 种机型');

  const gpuOk = await GpuSimulation.isSupported();
  const gpuStatus = h('div', { class: 'gpu-status' },
    h('span', {}, h('span', { class: 'dot' + (gpuOk ? '' : ' bad') }),
      gpuOk ? 'WebGPU 就绪' : 'WebGPU 不可用（仅表单/报告可用）'),
    h('span', { id: 'fps-global' }, ''),
  );

  const nav = h('nav', { class: 'nav' });
  const main = h('main', {});
  const header = h('header', { class: 'app-header' },
    h('h1', {}, '直升机下洗流与停机坪安全评估系统', h('span', { class: 'badge' }, 'WebGPU')),
    nav,
    gpuStatus,
  );
  root.append(header, main);

  let controller: SimViewController | null = null;

  function mount(route: RouteName): void {
    // 离开仿真类页面时停掉 GPU 循环
    if (controller && route !== 'sim' && route !== 'danger') {
      controller.destroy();
      controller = null;
    }
    clear(main);
    nav.querySelectorAll('button').forEach((b) =>
      b.classList.toggle('active', (b as HTMLElement).dataset.route === route));

    switch (route) {
      case 'aircraft': renderAircraftPage(main); break;
      case 'helipad': renderHelipadPage(main); break;
      case 'environment': renderEnvironmentPage(main); break;
      case 'sim':
        if (!gpuOk) { main.append(unsupported()); break; }
        controller = renderSimPage(main, controller);
        break;
      case 'danger':
        if (!gpuOk) { main.append(unsupported()); break; }
        controller = renderDangerPage(main, controller);
        break;
      case 'report': renderReportPage(main); break;
    }
    document.title = `${ROUTE_TITLES[route]} - 直升机下洗流评估`;
  }

  for (const name of NAV_ORDER) {
    nav.append(h('button', {
      'data-route': name,
      onClick: () => navigate(name),
    }, ROUTE_TITLES[name]));
  }

  onRouteChange(mount);
  mount(currentRoute());
}

function unsupported(): HTMLElement {
  return h('div', {
    style: 'margin:auto;text-align:center;color:#ff9b94;padding:40px;max-width:520px',
  },
    h('h2', {}, '当前浏览器不支持 WebGPU'),
    h('p', {}, '粒子仿真与危险区可视化需要 Chrome/Edge 113 以上版本并启用硬件加速。机型、停机坪、环境与报告等数据管理功能仍可通过其他页面使用。'),
  );
}
