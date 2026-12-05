// 极简 hash 路由：#/aircraft | #/helipad | #/environment | #/sim | #/danger | #/report

export type RouteName = 'aircraft' | 'helipad' | 'environment' | 'sim' | 'danger' | 'report';

const TITLES: Record<RouteName, string> = {
  aircraft: '机型管理',
  helipad: '停机坪',
  environment: '周边环境',
  sim: '下洗仿真',
  danger: '危险区分析',
  report: '评估报告',
};

export function currentRoute(): RouteName {
  const hash = location.hash.replace(/^#\/?/, '') as RouteName;
  return TITLES[hash] ? hash : 'sim';
}

export function navigate(route: RouteName): void {
  location.hash = `#/${route}`;
}

export function onRouteChange(fn: (route: RouteName) => void): () => void {
  const handler = (): void => fn(currentRoute());
  window.addEventListener('hashchange', handler);
  return () => window.removeEventListener('hashchange', handler);
}

export const ROUTE_TITLES = TITLES;
