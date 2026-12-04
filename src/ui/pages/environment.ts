// 页面 3:周边环境编辑(顶视图 2D 画布,摆建筑/行人区/松散物)
import type { BuildingBlock, LooseObject, PedestrianZone } from '../../types';
import { store } from '../../state/store';
import { badge, btn, clear, field, h, numInput, select, toast, uid } from '../dom';

type Tab = 'buildings' | 'zones' | 'objects';

export function renderEnvironment(root: HTMLElement) {
  clear(root);
  const s = store.state;
  let pad = structuredClone(store.selectedPad());
  let tab: Tab = 'buildings';
  let selectedId: string | null = pad.buildings[0]?.id ?? null;

  root.append(h('div', { class: 'page-head' },
    h('h2', {}, '周边环境布置'),
    h('p', {}, `当前停机坪:${pad.name} · 顶视图中 +y 为北(0° 方位),拖动右侧表单修改位置与尺寸`),
  ));

  const padSel = select(
    s.helipads.map((p) => ({ value: p.id, label: p.name })),
    pad.id,
    (id) => {
      pad = structuredClone(store.state.helipads.find((p) => p.id === id)!);
      store.update({ selectedPadId: id });
      selectedId = null;
      rerender();
    },
  );

  const canvas = h('canvas', { class: 'env-canvas', width: 560, height: 560 }) as HTMLCanvasElement;
  const side = h('div', { class: 'card env-side' });

  function scale() {
    const maxDim = pad.radius * 3.2;
    return (canvas.width - 60) / (maxDim * 2);
  }
  function toScreen(x: number, y: number) {
    const sc = scale();
    return { sx: canvas.width / 2 + x * sc, sy: canvas.height / 2 - y * sc };
  }
  function toWorld(sx: number, sy: number) {
    const sc = scale();
    return { x: (sx - canvas.width / 2) / sc, y: -(sy - canvas.height / 2) / sc };
  }

  function draw() {
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#0d1219';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const sc = scale();

    // 网格
    ctx.strokeStyle = '#1c2531';
    ctx.lineWidth = 1;
    for (let g = -100; g <= 100; g += 10) {
      const a = toScreen(g, -100), b = toScreen(g, 100);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      const c = toScreen(-100, g), d = toScreen(100, g);
      ctx.beginPath(); ctx.moveTo(c.sx, c.sy); ctx.lineTo(d.sx, d.sy); ctx.stroke();
    }
    // 坪圆
    const c = toScreen(0, 0);
    ctx.strokeStyle = '#d8e2f0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c.sx, c.sy, pad.radius * sc, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#d8e2f0';
    ctx.font = '12px system-ui';
    ctx.fillText('H', c.sx - 4, c.sy + 4);
    // 北向
    const n = toScreen(0, pad.radius * 2.6);
    ctx.fillStyle = '#7fd1ff';
    ctx.fillText('N ↑', n.sx - 8, n.sy);

    // 行人区
    for (const z of pad.pedestrianZones) {
      const p0 = toScreen(z.x - z.halfX, z.y - z.halfY);
      ctx.fillStyle = selectedId === z.id ? 'rgba(255,196,60,.45)' : 'rgba(255,196,60,.22)';
      ctx.strokeStyle = '#ffc43c';
      ctx.fillRect(p0.sx, p0.sy, z.halfX * 2 * sc, z.halfY * 2 * sc);
      ctx.strokeRect(p0.sx, p0.sy, z.halfX * 2 * sc, z.halfY * 2 * sc);
      ctx.fillStyle = '#ffc43c';
      ctx.fillText(z.name, p0.sx + 4, p0.sy + 14);
    }
    // 建筑
    for (const b of pad.buildings) {
      const p0 = toScreen(b.x - b.halfX, b.y - b.halfY);
      ctx.fillStyle = selectedId === b.id ? 'rgba(140,170,220,.85)' : 'rgba(110,135,180,.65)';
      ctx.strokeStyle = '#9fc0ee';
      ctx.fillRect(p0.sx, p0.sy, b.halfX * 2 * sc, b.halfY * 2 * sc);
      ctx.strokeRect(p0.sx, p0.sy, b.halfX * 2 * sc, b.halfY * 2 * sc);
      ctx.fillStyle = '#eef4ff';
      ctx.fillText(b.name, p0.sx + 4, p0.sy + 14);
      ctx.fillStyle = '#9fc0ee';
      ctx.fillText(`h=${Math.abs(b.height)}m`, p0.sx + 4, p0.sy + 28);
    }
    // 松散物
    for (const o of pad.looseObjects) {
      const p = toScreen(o.x, o.y);
      ctx.fillStyle = selectedId === o.id ? '#ff9d5c' : '#ff7a33';
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffb27a';
      ctx.fillText(o.name, p.sx + 8, p.sy + 3);
    }
  }

  function currentCollection(): { id: string; name: string }[] {
    if (tab === 'buildings') return pad.buildings;
    if (tab === 'zones') return pad.pedestrianZones;
    return pad.looseObjects;
  }

  function renderSide() {
    clear(side);
    const tabs = h('div', { class: 'tabs' },
      ...([['buildings', '周边建筑'], ['zones', '行人区'], ['objects', '松散物']] as [Tab, string][]).map(([k, label]) =>
        h('button', {
          class: `tab ${tab === k ? 'active' : ''}`,
          onClick: () => { tab = k; selectedId = currentCollection()[0]?.id ?? null; renderSide(); draw(); },
        }, label),
      ),
    );
    side.append(tabs);

    const items = currentCollection();
    const itemList = h('div', { class: 'mini-list' });
    for (const it of items) {
      itemList.append(h('div', {
        class: `mini-item ${selectedId === it.id ? 'active' : ''}`,
        onClick: () => { selectedId = it.id; renderSide(); draw(); },
      }, it.name));
    }
    side.append(itemList);

    const form = h('div', { class: 'env-form' });
    const sel = tab === 'buildings'
      ? pad.buildings.find((b) => b.id === selectedId)
      : tab === 'zones'
        ? pad.pedestrianZones.find((z) => z.id === selectedId)
        : pad.looseObjects.find((o) => o.id === selectedId);

    if (sel) {
      const num = (label: string, get: () => number, set: (v: number) => void, min: number, max: number, step = 0.5) =>
        field(label, numInput(get(), (v) => { set(v); persist(); draw(); }, { min, max, step }));
      const nameF = field('名称', (() => {
        const i = h('input', { value: sel.name }) as HTMLInputElement;
        i.addEventListener('input', () => { sel.name = i.value; persist(); draw(); });
        return i;
      })());
      form.append(nameF);

      if (tab === 'buildings') {
        const b = sel as BuildingBlock;
        form.append(
          h('div', { class: 'form-grid' },
            num('中心 X m', () => b.x, (v) => (b.x = v), -80, 80),
            num('中心 Y m', () => b.y, (v) => (b.y = v), -80, 80),
            num('半宽 X m', () => b.halfX, (v) => (b.halfX = v), 0.5, 30),
            num('半宽 Y m', () => b.halfY, (v) => (b.halfY = v), 0.5, 30),
            num('高度 m(相对坪面,负值=低于坪面的相邻楼)', () => b.height, (v) => (b.height = v), -100, 120),
          ),
        );
      } else if (tab === 'zones') {
        const z = sel as PedestrianZone;
        form.append(
          h('div', { class: 'form-grid' },
            num('中心 X m', () => z.x, (v) => (z.x = v), -80, 80),
            num('中心 Y m', () => z.y, (v) => (z.y = v), -80, 80),
            num('半宽 X m', () => z.halfX, (v) => (z.halfX = v), 0.5, 30),
            num('半宽 Y m', () => z.halfY, (v) => (z.halfY = v), 0.5, 30),
            num('容纳人数', () => z.capacity, (v) => (z.capacity = v), 1, 500, 1),
          ),
        );
      } else {
        const o = sel as LooseObject;
        form.append(
          h('div', { class: 'form-grid' },
            num('位置 X m', () => o.x, (v) => (o.x = v), -80, 80),
            num('位置 Y m', () => o.y, (v) => (o.y = v), -80, 80),
            num('质量 kg', () => o.mass, (v) => (o.mass = v), 0.1, 200, 0.1),
            num('迎风面积 m²', () => o.area, (v) => (o.area = v), 0.01, 10, 0.01),
            num('阻力系数 Cd', () => o.cd, (v) => (o.cd = v), 0.4, 2, 0.05),
            num('起吹临界风速 m/s', () => o.liftThreshold, (v) => (o.liftThreshold = v), 3, 30, 0.5),
          ),
        );
      }
      form.append(btn('删除该项', () => {
        if (tab === 'buildings') pad.buildings = pad.buildings.filter((x) => x.id !== selectedId);
        else if (tab === 'zones') pad.pedestrianZones = pad.pedestrianZones.filter((x) => x.id !== selectedId);
        else pad.looseObjects = pad.looseObjects.filter((x) => x.id !== selectedId);
        selectedId = null;
        persist();
        renderSide();
        draw();
      }, 'danger'));
    }

    const addBtn = h('div', { class: 'editor-actions' },
      btn('+ 添加', () => {
        if (tab === 'buildings') {
          const nb: BuildingBlock = { id: uid('b'), name: `建筑 ${pad.buildings.length + 1}`, x: 20, y: 20, height: 6, halfX: 4, halfY: 4 };
          pad.buildings.push(nb);
          selectedId = nb.id;
        } else if (tab === 'zones') {
          const nz: PedestrianZone = { id: uid('z'), name: `行人区 ${pad.pedestrianZones.length + 1}`, x: -18, y: -18, halfX: 4, halfY: 3, capacity: 10 };
          pad.pedestrianZones.push(nz);
          selectedId = nz.id;
        } else {
          const no: LooseObject = { id: uid('o'), name: `松散物 ${pad.looseObjects.length + 1}`, x: 10, y: -10, mass: 3, area: 0.5, cd: 1.1, liftThreshold: 12 };
          pad.looseObjects.push(no);
          selectedId = no.id;
        }
        persist();
        renderSide();
        draw();
      }, 'primary'),
    );
    side.append(form, addBtn,
      h('div', { class: 'env-legend' },
        h('h4', {}, '图例'),
        h('div', {}, badge('建筑', 'neutral'), ' 蓝色矩形'),
        h('div', {}, badge('行人区', 'caution'), ' 黄色矩形'),
        h('div', {}, badge('松散物', 'danger'), ' 橙色圆点'),
      ),
    );
  }

  let saveTimer = 0;
  function persist() {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      store.saveHelipad(pad);
    }, 400);
  }

  // 画布点击选中
  canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const sy = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const w = toWorld(sx, sy);
    const hit = (() => {
      if (tab === 'buildings') return pad.buildings.find((b) => Math.abs(w.x - b.x) <= b.halfX && Math.abs(w.y - b.y) <= b.halfY);
      if (tab === 'zones') return pad.pedestrianZones.find((z) => Math.abs(w.x - z.x) <= z.halfX && Math.abs(w.y - z.y) <= z.halfY);
      return pad.looseObjects.find((o) => Math.hypot(w.x - o.x, w.y - o.y) < 2.5);
    })();
    if (hit) {
      selectedId = hit.id;
      renderSide();
      draw();
    }
  });

  function rerender() {
    renderEnvironment(root);
  }

  root.append(
    h('div', { class: 'toolbar' },
      field('编辑停机坪', padSel),
      btn('保存全部修改', async () => {
        await store.saveHelipad(pad);
        toast('环境布置已保存到 IndexedDB');
      }, 'primary'),
    ),
    h('div', { class: 'env-wrap' }, canvas, side),
  );
  renderSide();
  draw();
}
