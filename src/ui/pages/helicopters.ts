// 页面 1:机型管理(旋翼直径、重量等)
import type { HelicopterType } from '../../types';
import { store } from '../../state/store';
import { badge, btn, clear, field, h, numInput, toast, uid } from '../dom';
import { inducedVelocityOGE } from '../../physics/downwash';

export function renderHelicopters(root: HTMLElement) {
  const s = store.state;
  clear(root);
  root.append(h('div', { class: 'page-head' },
    h('h2', {}, '机型库'),
    h('p', {}, '录入主旋翼直径与重量,系统按动量理论自动计算悬停诱导速度(下洗强度基准)'),
  ));

  const wrap = h('div', { class: 'two-col' });
  const list = h('div', { class: 'card-list' });
  const editor = h('div', { class: 'card editor-card' });

  function renderList(activeId?: string) {
    clear(list);
    for (const heli of store.state.helicopters) {
      const R = heli.rotorDiameter / 2;
      const vi = inducedVelocityOGE(R, heli.hoverWeight);
      list.append(h('div', {
        class: `list-item ${heli.id === (activeId ?? s.selectedHeliId) ? 'active' : ''}`,
        onClick: () => openEditor(heli.id),
      },
        h('div', { class: 'list-item-main' },
          h('strong', {}, heli.name),
          h('small', {}, `${heli.manufacturer} · ${heli.bladeCount} 叶 · ${heli.rotorRpm} rpm`),
        ),
        h('div', { class: 'list-item-meta' },
          h('span', {}, `Ø${heli.rotorDiameter}m`),
          h('span', {}, `${heli.mtow}kg`),
          badge(`vi=${vi.toFixed(1)}m/s`, 'neutral'),
        ),
      ));
    }
  }

  function openEditor(id?: string) {
    const cur = store.state.helicopters.find((x) => x.id === id);
    const draft: HelicopterType = cur
      ? structuredClone(cur)
      : {
          id: uid('heli'), name: '', manufacturer: '', rotorDiameter: 12, mtow: 4000,
          hoverWeight: 3600, bladeCount: 4, rotorRpm: 350, fuselageLength: 14,
          fuselageWidth: 2.4, fuselageHeight: 4, tailRotorDiameter: 1.8, notes: '',
        };
    clear(editor);
    const viPreview = h('div', { class: 'vi-preview' });
    function refreshVi() {
      const vi = inducedVelocityOGE(draft.rotorDiameter / 2, draft.hoverWeight);
      viPreview.replaceChildren(
        h('span', { class: 'field-label' }, '悬停诱导速度 vi(OGE)'),
        h('strong', { class: 'vi-value' }, `${vi.toFixed(2)} m/s`),
        h('small', { class: 'field-hint' }, `远尾流 2vi = ${(2 * vi).toFixed(2)} m/s · 桨盘面积 ${(Math.PI * (draft.rotorDiameter / 2) ** 2).toFixed(1)} m²`),
      );
    }
    const row = (label: string, key: keyof HelicopterType, min: number, max: number, step = 1) =>
      field(label, numInput(draft[key] as number, (v) => {
        (draft[key] as number) = v;
        refreshVi();
      }, { min, max, step }));

    editor.append(
      h('h3', {}, cur ? '编辑机型' : '新增机型'),
      field('名称', (() => {
        const i = h('input', { value: draft.name, onInput: () => (draft.name = i.value) }) as HTMLInputElement;
        return i;
      })()),
      field('制造商', (() => {
        const i = h('input', { value: draft.manufacturer, onInput: () => (draft.manufacturer = i.value) }) as HTMLInputElement;
        return i;
      })()),
      h('div', { class: 'form-grid' },
        row('旋翼直径 m', 'rotorDiameter', 4, 32, 0.1),
        row('最大起飞重量 kg', 'mtow', 500, 20000, 10),
        row('悬停重量 kg', 'hoverWeight', 500, 20000, 10),
        row('桨叶片数', 'bladeCount', 2, 8, 1),
        row('旋翼转速 rpm', 'rotorRpm', 150, 600, 1),
        row('机身长度 m', 'fuselageLength', 5, 30, 0.1),
        row('机身宽度 m', 'fuselageWidth', 1, 6, 0.1),
        row('机身高度 m', 'fuselageHeight', 2, 8, 0.1),
        row('尾桨直径 m', 'tailRotorDiameter', 0.5, 4, 0.1),
      ),
      viPreview,
      field('备注', (() => {
        const i = h('textarea', { rows: 2, onInput: () => (draft.notes = i.value) }) as HTMLTextAreaElement;
        i.value = draft.notes;
        return i;
      })()),
      h('div', { class: 'editor-actions' },
        btn('保存机型', async () => {
          if (!draft.name.trim()) return toast('请填写机型名称');
          await store.saveHelicopter(draft);
          toast(`已保存 ${draft.name}`);
          renderList(draft.id);
          openEditor(draft.id);
        }, 'primary'),
        cur && !cur.builtin ? btn('删除', async () => {
          await store.deleteHelicopter(cur.id);
          toast('已删除');
          clear(editor);
          renderList();
        }, 'danger') : null,
        cur?.builtin ? h('small', { class: 'field-hint' }, '内置机型可另存修改,不可直接删除') : null,
      ),
    );
    refreshVi();
  }

  wrap.append(list, editor);
  root.append(
    h('div', { class: 'toolbar' },
      btn('+ 新增机型', () => openEditor(), 'primary'),
    ),
    wrap,
  );
  renderList();
  openEditor(s.helicopters[0]?.id);
}
