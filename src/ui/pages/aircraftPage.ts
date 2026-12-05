// 机型管理页：旋翼直径/重量录入 + 诱导速度与盘载荷即时计算

import { h, clear, labeledField, numInput, textInput, toast } from '../dom';
import { uid } from '../../core/db';
import { store } from '../../core/store';
import { inducedVelocityOGE } from '../../physics/downwash';
import { GRAVITY } from '../../physics/constants';
import type { Aircraft } from '../../core/types';

export function renderAircraftPage(root: HTMLElement): void {
  clear(root);
  const s = store.state;

  const list = h('div', { class: 'sidebar' });
  const editor = h('div', { class: 'sidebar wide scroll-y' });

  function drawList(): void {
    clear(list);
    list.append(h('div', { class: 'section-title' }, `机型库（${s.aircraft.length}）`));
    for (const ac of s.aircraft) {
      const vi = inducedVelocityOGE(ac.mtow, ac.rotorDiameter);
      const diskLoad = ac.mtow / (Math.PI * (ac.rotorDiameter / 2) ** 2);
      const active = ac.id === s.config.aircraftId;
      list.append(
        h('div', { class: 'card', style: active ? 'border-color:var(--accent)' : '' },
          h('div', { class: 'card-head' },
            h('strong', {}, ac.name),
            active ? h('span', { class: 'badge-pill green' }, '当前选用') : null,
          ),
          h('div', { class: 'muted', style: 'font-size:12px' },
            `旋翼 D=${ac.rotorDiameter}m · MTOW=${ac.mtow}kg · 盘载荷 ${diskLoad.toFixed(1)} kg/m²`),
          h('div', { style: 'margin-top:6px;font-size:12px' },
            `悬停诱导速度 vi = `, h('b', { class: 'ok-text' }, `${vi.toFixed(2)} m/s`)),
          h('div', { class: 'btn-row', style: 'margin-bottom:0' },
            h('button', {
              class: 'btn small secondary', onClick: () => drawEditor(ac),
            }, '编辑'),
            h('button', {
              class: 'btn small ' + (active ? 'ok' : ''),
              onClick: () => { store.updateConfig({ aircraftId: ac.id }); toast(`已选用 ${ac.name}`, 'ok'); },
            }, active ? '✓ 已选用' : '选用'),
            h('button', {
              class: 'btn small danger',
              onClick: async () => {
                if (!confirm(`删除机型 ${ac.name}？`)) return;
                await store.remove('aircraft', ac.id, 'aircraft');
                drawList();
                toast('已删除');
              },
            }, '删除'),
          ),
        ),
      );
    }
    list.append(h('button', {
      class: 'btn', style: 'width:100%',
      onClick: () => drawEditor(null),
    }, '+ 新增机型'));
  }

  function drawEditor(editing: Aircraft | null): void {
    clear(editor);
    const draft: Aircraft = editing ? { ...editing } : {
      id: uid('ac'),
      name: '',
      rotorDiameter: 14,
      mtow: 5000,
      rotorRpm: 350,
      note: '',
      createdAt: Date.now(),
    };
    editor.append(
      h('div', { class: 'section-title' }, editing ? '编辑机型' : '新增机型'),
      labeledField('机型名称', textInput(draft.name, (v) => { draft.name = v; })),
      labeledField('旋翼直径 D (m)', numInput(draft.rotorDiameter, 0.1, 2, 40, (v) => { draft.rotorDiameter = v; refresh(); }),
        '主旋翼旋转直径'),
      labeledField('最大起飞重量 MTOW (kg)', numInput(draft.mtow, 10, 200, 60000, (v) => { draft.mtow = v; refresh(); }),
        '决定旋翼拉力 T≈MTOW×g'),
      labeledField('旋翼转速 (rpm，可选)', numInput(draft.rotorRpm ?? 350, 1, 50, 800, (v) => { draft.rotorRpm = v; })),
      labeledField('备注', h('textarea', { rows: 2, onInput(e: Event) { draft.note = (e.target as HTMLTextAreaElement).value; } },
        draft.note ?? '')),
    );

    const derived = h('div', { class: 'card' });
    function refresh(): void {
      const R = draft.rotorDiameter / 2;
      const area = Math.PI * R * R;
      const vi = inducedVelocityOGE(draft.mtow, draft.rotorDiameter);
      const dl = draft.mtow / area;
      const thrust = draft.mtow * GRAVITY;
      clear(derived);
      derived.append(
        h('div', { class: 'section-title' }, '动量理论派生量（实时）'),
        h('div', { class: 'stat-grid' },
          h('div', { class: 'stat' }, h('div', { class: 'k' }, '旋翼半径 R'), h('div', { class: 'v' }, `${R.toFixed(2)} `, h('span', { class: 'unit' }, 'm'))),
          h('div', { class: 'stat' }, h('div', { class: 'k' }, '桨盘面积 A'), h('div', { class: 'v' }, `${area.toFixed(1)} `, h('span', { class: 'unit' }, 'm²'))),
          h('div', { class: 'stat' }, h('div', { class: 'k' }, '悬停诱导速度 vi'), h('div', { class: 'v ok' }, `${vi.toFixed(2)} `, h('span', { class: 'unit' }, 'm/s'))),
          h('div', { class: 'stat' }, h('div', { class: 'k' }, '盘载荷'), h('div', { class: 'v' }, `${dl.toFixed(1)} `, h('span', { class: 'unit' }, 'kg/m²'))),
          h('div', { class: 'stat' }, h('div', { class: 'k' }, '旋翼拉力 T'), h('div', { class: 'v' }, `${(thrust / 1000).toFixed(1)} `, h('span', { class: 'unit' }, 'kN'))),
          h('div', { class: 'stat' }, h('div', { class: 'k' }, '远场尾迹速度 2vi'), h('div', { class: 'v warn' }, `${(2 * vi).toFixed(2)} `, h('span', { class: 'unit' }, 'm/s'))),
        ),
      );
    }
    refresh();
    editor.append(derived);

    editor.append(h('div', { class: 'btn-row' },
      h('button', {
        class: 'btn ok',
        onClick: async () => {
          if (!draft.name.trim()) { toast('请填写机型名称', 'error'); return; }
          await store.save('aircraft', draft, 'aircraft');
          drawList();
          drawEditor(draft);
          toast('已保存到 IndexedDB', 'ok');
        },
      }, '保存'),
      h('button', { class: 'btn secondary', onClick: () => drawEditor(null) }, '清空新建'),
    ));
  }

  drawList();
  drawEditor(s.aircraft[0] ?? null);
  root.append(list, editor);
}
