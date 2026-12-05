// 停机坪页：楼顶/地面两种类型，尺寸、标高、进近方位录入

import { h, clear, labeledField, numInput, textInput, selectInput, toast } from '../dom';
import { uid } from '../../core/db';
import { store } from '../../core/store';
import type { Helipad } from '../../core/types';

export function renderHelipadPage(root: HTMLElement): void {
  clear(root);
  const s = store.state;
  const list = h('div', { class: 'sidebar scroll-y' });
  const editor = h('div', { class: 'sidebar wide scroll-y' });

  function drawList(): void {
    clear(list);
    list.append(h('div', { class: 'section-title' }, `停机坪（${s.helipads.length}）`));
    for (const pad of s.helipads) {
      const active = pad.id === s.config.helipadId;
      list.append(
        h('div', { class: 'card', style: active ? 'border-color:var(--accent)' : '' },
          h('div', { class: 'card-head' },
            h('strong', {}, pad.name),
            h('span', { class: 'badge-pill ' + (pad.type === 'rooftop' ? 'amber' : 'green') },
              pad.type === 'rooftop' ? '楼顶坪' : '地面坪'),
          ),
          h('div', { class: 'muted', style: 'font-size:12px' },
            `标高 z=${pad.z}m · TLOF R=${pad.radius}m`,
            pad.type === 'rooftop' ? ` · 屋面 ${pad.roofHalfX * 2}×${pad.roofHalfY * 2}m` : ' · 无限地面'),
          h('div', { style: 'font-size:12px;margin-top:4px' }, `主进近方位 ${pad.approachBearing}°`),
          h('div', { class: 'btn-row', style: 'margin-bottom:0' },
            h('button', { class: 'btn small secondary', onClick: () => drawEditor(pad) }, '编辑'),
            h('button', {
              class: 'btn small ' + (active ? 'ok' : ''),
              onClick: () => { store.updateConfig({ helipadId: pad.id }); toast(`已选用 ${pad.name}`, 'ok'); drawList(); },
            }, active ? '✓ 当前坪' : '选用'),
            h('button', {
              class: 'btn small danger',
              onClick: async () => {
                if (!confirm(`删除停机坪 ${pad.name}？`)) return;
                await store.remove('helipads', pad.id, 'helipads');
                drawList();
              },
            }, '删除'),
          ),
        ),
      );
    }
    list.append(h('button', { class: 'btn', style: 'width:100%', onClick: () => drawEditor(null) }, '+ 新增停机坪'));
  }

  function drawEditor(editing: Helipad | null): void {
    clear(editor);
    const draft: Helipad = editing ? { ...editing } : {
      id: uid('pad'),
      name: '',
      type: 'rooftop',
      x: 0, y: 0, z: 30,
      radius: 10,
      roofHalfX: 18,
      roofHalfY: 14,
      approachBearing: 180,
      note: '',
      createdAt: Date.now(),
    };

    const roofFields = h('div', {});
    function drawRoofFields(): void {
      clear(roofFields);
      if (draft.type !== 'rooftop') return;
      roofFields.append(
        labeledField('屋面标高 z (m)', numInput(draft.z, 1, 0, 300, (v) => { draft.z = v; }),
          '楼顶坪即屋面高度；地面坪为 0'),
        labeledField('屋面半长 X (m)', numInput(draft.roofHalfX, 0.5, 4, 60, (v) => { draft.roofHalfX = v; }),
          '控制下洗溢出屋面的边界'),
        labeledField('屋面半宽 Y (m)', numInput(draft.roofHalfY, 0.5, 4, 60, (v) => { draft.roofHalfY = v; })),
      );
    }

    editor.append(
      h('div', { class: 'section-title' }, editing ? '编辑停机坪' : '新增停机坪'),
      labeledField('停机坪名称', textInput(draft.name, (v) => { draft.name = v; })),
      labeledField('停机坪类型', selectInput(
        [{ value: 'rooftop', label: '楼顶停机坪（屋面有限，下洗会溢出至地面）' },
         { value: 'ground', label: '地面停机坪（无限地面，全径向壁面射流）' }],
        draft.type,
        (v) => { draft.type = v as Helipad['type']; drawRoofFields(); },
      )),
      roofFields,
      labeledField('TLOF 半径 (m)', numInput(draft.radius, 0.5, 3, 30, (v) => { draft.radius = v; }),
        '接地/离地区圆形半径'),
      labeledField('主进近方位 (°)', numInput(draft.approachBearing, 5, 0, 355, (v) => { draft.approachBearing = v; }),
        '正北=0°，顺时针；通常指向无障碍扇形区'),
      labeledField('备注', h('textarea', { rows: 2, onInput(e: Event) { draft.note = (e.target as HTMLTextAreaElement).value; } },
        draft.note ?? '')),
      h('div', { class: 'card' },
        h('div', { class: 'section-title' }, '建模说明'),
        h('div', { class: 'muted', style: 'font-size:12px' },
          '楼顶坪：旋翼尾迹击中屋面后形成壁面射流，超出屋面边缘的气流按 50% 动量保留溢出至地面并指数衰减；',
          '地面坪：射流沿地面全径向扩散。坪心世界坐标默认 (0,0,z)，场景对象相对坪心布置。'),
      ),
      h('div', { class: 'btn-row' },
        h('button', {
          class: 'btn ok',
          onClick: async () => {
            if (!draft.name.trim()) { toast('请填写停机坪名称', 'error'); return; }
            if (draft.type === 'ground') { draft.z = 0; draft.roofHalfX = 0; draft.roofHalfY = 0; }
            await store.save('helipads', draft, 'helipads');
            drawList();
            toast('已保存', 'ok');
          },
        }, '保存'),
        h('button', { class: 'btn secondary', onClick: () => drawEditor(null) }, '清空新建'),
      ),
    );
    drawRoofFields();
  }

  drawList();
  drawEditor(s.helipads[0] ?? null);
  root.append(list, editor);
}
