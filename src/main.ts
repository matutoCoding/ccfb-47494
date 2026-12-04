// 应用入口:路由、WebGPU 初始化、全局样式挂载
import './styles.css';
import { store, type PageId } from './state/store';
import { h, clear } from './ui/dom';
import { renderHelicopters } from './ui/pages/helicopters';
import { renderHelipads } from './ui/pages/helipads';
import { renderEnvironment } from './ui/pages/environment';
import { renderSimulation } from './ui/pages/simulation';
import { renderHazards } from './ui/pages/hazards';
import { renderReports } from './ui/pages/reports';

const NAV: { id: PageId; label: string; icon: string; desc: string }[] = [
  { id: 'helicopters', label: '机型', icon: '🚁', desc: '旋翼直径与重量' },
  { id: 'helipads', label: '停机坪', icon: '🛬', desc: '楼顶/地面坪' },
  { id: 'environment', label: '周边环境', icon: '🏢', desc: '建筑/行人/松散物' },
  { id: 'simulation', label: '下洗仿真', icon: '🌀', desc: '20 万粒子实时流场' },
  { id: 'hazards', label: '危险区', icon: '⚠️', desc: '风速标红与对比' },
  { id: 'reports', label: '报告', icon: '📄', desc: '安全距离导出' },
];

let gpuDevice: GPUDevice | null = null;

async function initGpu() {
  const el = document.getElementById('gpu-status')!;
  if (!navigator.gpu) {
    el.className = 'gpu-status gpu-bad';
    el.textContent = 'WebGPU 不可用';
    store.update({ webgpuAvailable: false });
    return;
  }
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('no adapter');
    gpuDevice = await adapter.requestDevice();
    gpuDevice.lost.then((info) => {
      console.warn('GPU device lost:', info.message);
    });
    el.className = 'gpu-status gpu-ok';
    el.textContent = `WebGPU 已就绪 · ${adapter.info?.description ?? 'GPU'}`;
    store.update({ webgpuAvailable: true });
  } catch (e) {
    el.className = 'gpu-status gpu-bad';
    el.textContent = 'WebGPU 初始化失败';
    console.error(e);
  }
}

function renderNav() {
  const nav = document.getElementById('nav')!;
  clear(nav);
  for (const item of NAV) {
    nav.append(h('button', {
      class: `nav-item ${store.state.page === item.id ? 'active' : ''}`,
      onClick: () => navigate(item.id),
    },
      h('span', { class: 'nav-icon' }, item.icon),
      h('span', { class: 'nav-text' },
        h('strong', {}, item.label),
        h('small', {}, item.desc),
      ),
    ));
  }
}

let currentPage: PageId | null = null;
function navigate(page: PageId) {
  if (page === currentPage) return;
  currentPage = page;
  store.update({ page });
  renderNav();
  const root = document.getElementById('page')!;
  clear(root);
  switch (page) {
    case 'helicopters': renderHelicopters(root); break;
    case 'helipads': renderHelipads(root); break;
    case 'environment': renderEnvironment(root); break;
    case 'simulation': renderSimulation(root, gpuDevice); break;
    case 'hazards': renderHazards(root); break;
    case 'reports': renderReports(root); break;
  }
}

async function main() {
  await store.init();
  await initGpu();
  renderNav();
  navigate('simulation');
}

main();
