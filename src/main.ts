import { bootstrap } from './ui/app';

const root = document.getElementById('app')!;
bootstrap(root).catch((err) => {
  root.innerHTML = `<div style="padding:40px;color:#ff7b73;font-family:system-ui">
    <h2>系统启动失败</h2><pre style="white-space:pre-wrap">${String(err?.stack ?? err)}</pre></div>`;
  console.error(err);
});
