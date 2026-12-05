// 周边环境页：周边建筑 / 行人区 / 松散物体 摆放（相对当前坪心坐标）

import { h, clear, labeledField, numInput, textInput, selectInput, toast } from '../dom';
import { uid } from '../../core/db';
import { store } from '../../core/store';
import { LOOSE_OBJECT_CATALOG, criticalLiftWind } from '../../physics/looseObject';
import type { Building, LooseObject, PedestrianZone } from '../../core/types';

type Tab = 'building' | 'zone' | 'object';

export function renderEnvironmentPage(root: HTMLElement): void {
  clear(root);
  const s = store.state;
  const padMaybe = s.currentHelipad;
  const list = h('div', { class: 'sidebar scroll-y' });
  const editor = h('div', { class: 'sidebar wide scroll-y' });

  if (!padMaybe) {
    root.append(h('div', { class: 'empty-hint' }, '请先在停机坪页选用一个停机坪'));
    return;
  }
  const pad = padMaybe;

  const tabBar = h('div', { class: 'btn-row' },
    ...(['building', 'zone', 'object'] as Tab[]).map((t) =>
      h('button', {
        class: 'btn small secondary', 'data-tab': t,
        onClick: () => { setTab(t); },
      }, t === 'building' ? '周边建筑' : t === 'zone' ? '行人区' : '松散物体'),
    ),
  );

  function setTab(tab: Tab): void {
    tabBar.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('active', (b as HTMLElement).dataset.tab === tab);
    });
    drawList(tab);
  }

  function drawList(tab: Tab): void {
    clear(list);
    list.append(h('div', { class: 'muted', style: 'font-size:12px;margin-bottom:8px' },
      `坐标相对坪心 (0,0)，当前坪标高 z=${pad.z}m`));
    list.append(tabBar);

    if (tab === 'building') {
      list.append(h('div', { class: 'section-title' }, `建筑（${s.buildings.length}）`));
      for (const b of s.buildings) {
        list.append(h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('strong', {}, b.name),
            h('button', {
              class: 'btn small danger',
              onClick: async () => { await store.remove('buildings', b.id, 'buildings'); drawList(tab); },
            }, '删除')),
          h('div', { class: 'muted', style: 'font-size:12px' },
            `位置 (${b.x}, ${b.y}) · ${b.halfX * 2}×${b.halfY * 2}m · 顶高 ${b.z + b.height}m`),
        ));
      }
      list.append(h('button', { class: 'btn', style: 'width:100%', onClick: () => buildingEditor() }, '+ 添加建筑'));
    } else if (tab === 'zone') {
      list.append(h('div', { class: 'section-title' }, `行人区（${s.pedestrianZones.length}）`));
      for (const z of s.pedestrianZones) {
        list.append(h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('strong', {}, z.name),
            h('button', {
              class: 'btn small danger',
              onClick: async () => { await store.remove('pedestrianZones', z.id, 'pedestrianZones'); drawList(tab); },
            }, '删除')),
          h('div', { class: 'muted', style: 'font-size:12px' },
            `圆心 (${z.x}, ${z.y}) · 半径 ${z.radius}m · 标高 ${z.z}m`),
        ));
      }
      list.append(h('button', { class: 'btn', style: 'width:100%', onClick: () => zoneEditor() }, '+ 添加行人区'));
    } else {
      list.append(h('div', { class: 'section-title' }, `松散物体（${s.looseObjects.length}）`));
      for (const o of s.looseObjects) {
        const cat = LOOSE_OBJECT_CATALOG.find((c) => c.type === o.catalogType);
        list.append(h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('strong', {}, cat?.label ?? o.catalogType),
            h('button', {
              class: 'btn small danger',
              onClick: async () => { await store.remove('looseObjects', o.id, 'looseObjects'); drawList(tab); },
            }, '删除')),
          h('div', { class: 'muted', style: 'font-size:12px' },
            `位置 (${o.x}, ${o.y}, z=${o.z}) · 临界吹起风速 ${cat ? criticalLiftWind(cat).toFixed(1) : '-'} m/s`),
        ));
      }
      list.append(h('button', { class: 'btn', style: 'width:100%', onClick: () => objectEditor() }, '+ 添加松散物体'));
    }
  }

  function buildingEditor(existing?: Building): void {
    const d: Building = existing ? { ...existing } : {
      id: uid('b'), name: '新建建筑', x: -25, y: 0, z: 0, halfX: 8, halfY: 8, height: 20,
    };
    clear(editor);
    editor.append(
      h('div', { class: 'section-title' }, existing ? '编辑建筑' : '新增建筑'),
      labeledField('名称', textInput(d.name, (v) => { d.name = v; })),
      labeledField('中心 X (m，东+)', numInput(d.x, 1, -150, 150, (v) => { d.x = v; })),
      labeledField('中心 Y (m，北+)', numInput(d.y, 1, -150, 150, (v) => { d.y = v; })),
      labeledField('基底标高 z (m)', numInput(d.z, 1, 0, 200, (v) => { d.z = v; }),
        '相邻地面建筑填 0；屋面设备房填屋面标高'),
      labeledField('半边长 X (m)', numInput(d.halfX, 0.5, 1, 40, (v) => { d.halfX = v; })),
      labeledField('半边长 Y (m)', numInput(d.halfY, 0.5, 1, 40, (v) => { d.halfY = v; })),
      labeledField('建筑高度 (m)', numInput(d.height, 1, 1, 200, (v) => { d.height = v; })),
      h('button', {
        class: 'btn ok', onClick: async () => {
          await store.save('buildings', d, 'buildings');
          buildingEditor(d); drawList('building'); toast('已保存', 'ok');
        },
      }, '保存建筑'),
    );
  }

  function zoneEditor(existing?: PedestrianZone): void {
    const d: PedestrianZone = existing ? { ...existing } : {
      id: uid('pz'), name: '新建行人区', x: 15, y: 10, radius: 4, z: pad.z,
    };
    clear(editor);
    editor.append(
      h('div', { class: 'section-title' }, existing ? '编辑行人区' : '新增行人区'),
      labeledField('名称', textInput(d.name, (v) => { d.name = v; })),
      labeledField('圆心 X (m)', numInput(d.x, 1, -150, 150, (v) => { d.x = v; })),
      labeledField('圆心 Y (m)', numInput(d.y, 1, -150, 150, (v) => { d.y = v; })),
      labeledField('半径 (m)', numInput(d.radius, 0.5, 1, 30, (v) => { d.radius = v; })),
      labeledField('所在标高 z (m)', numInput(d.z, 1, 0, 200, (v) => { d.z = v; }),
        '屋面行人区填屋面标高，地面广场填 0'),
      h('div', { class: 'card' },
        h('div', { style: 'font-size:12px' },
          '评估时在行人高度 1.7m 处多点采样，最大风速超过阈值 ',
          h('b', { class: 'danger-text' }, `${store.state.pedestrianLimit} m/s`),
          ' 即标红。')),
      h('button', {
        class: 'btn ok', onClick: async () => {
          await store.save('pedestrianZones', d, 'pedestrianZones');
          zoneEditor(d); drawList('zone'); toast('已保存', 'ok');
        },
      }, '保存行人区'),
    );
  }

  function objectEditor(existing?: LooseObject): void {
    const d: LooseObject = existing ? { ...existing } : {
      id: uid('lo'), catalogType: LOOSE_OBJECT_CATALOG[0].type, x: 8, y: -6, z: pad.z,
    };
    const cat = () => LOOSE_OBJECT_CATALOG.find((c) => c.type === d.catalogType)!;
    const critBox = h('div', { class: 'card' });
    function refreshCrit(): void {
      clear(critBox);
      const c = cat();
      critBox.append(
        h('div', { class: 'section-title' }, '物体气动参数'),
        h('div', { style: 'font-size:12.5px' },
          h('div', {}, `质量 ${c.mass} kg · 迎风面积 ${c.area} m² · 特征尺寸 ${c.size} m`),
          h('div', {}, `阻力系数 Cd=${c.cd} · 升力系数 Cl=${c.cl}`),
          h('div', { style: 'margin-top:6px' }, '临界吹起风速：',
            h('b', { class: 'danger-text' }, `${criticalLiftWind(c).toFixed(1)} m/s`)),
        ),
      );
    }
    clear(editor);
    editor.append(
      h('div', { class: 'section-title' }, existing ? '编辑松散物体' : '新增松散物体（题述空调外机罩等）'),
      labeledField('物体类型', selectInput(
        LOOSE_OBJECT_CATALOG.map((c) => ({ value: c.type, label: `${c.label}（${c.mass}kg）` })),
        d.catalogType,
        (v) => { d.catalogType = v; refreshCrit(); },
      )),
      labeledField('位置 X (m)', numInput(d.x, 0.5, -150, 150, (v) => { d.x = v; })),
      labeledField('位置 Y (m)', numInput(d.y, 0.5, -150, 150, (v) => { d.y = v; })),
      labeledField('所在标高 z (m)', numInput(d.z, 1, 0, 200, (v) => { d.z = v; })),
      critBox,
      h('button', {
        class: 'btn ok', onClick: async () => {
          await store.save('looseObjects', d, 'looseObjects');
          objectEditor(d); drawList('object'); toast('已保存', 'ok');
        },
      }, '保存物体'),
    );
    refreshCrit();
  }

  setTab('building');
  root.append(list, editor);
}
