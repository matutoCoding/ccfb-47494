// 页面 2:停机坪管理(楼顶/地面、几何参数)
import type { Helipad, PadSurface } from '../../types';
import { store } from '../../state/store';
import { badge, btn, clear, field, h, numInput, select, toast, uid } from '../dom';

export function renderHelipads(root: HTMLElement) {
  const s = store.state;
  clear(root);
  root.append(h('div', { class: 'page-head' },
    h('h2', {}, '停机坪库'),
    h('p', {}, '区分楼顶坪与地面坪:楼顶坪需填写主楼高度与女儿墙,周边建筑/行人区/松散物在「周边环境」页布置'),
  ));

  const wrap = h('div', { class: 'two-col' });
  const list = h('div', { class: 'card-list' });
  const editor = h('div', { class: 'card editor-card' });

  function renderList(activeId?: string) {
    clear(list);
    for (const pad of store.state.helipads) {
      list.append(h('div', {
        class: `list-item ${pad.id === (activeId ?? s.selectedPadId) ? 'active' : ''}`,
        onClick: () => openEditor(pad.id),
      },
        h('div', { class: 'list-item-main' },
          h('strong', {}, pad.name),
          h('small', {}, pad.notes),
        ),
        h('div', { class: 'list-item-meta' },
          badge(pad.surface === 'rooftop' ? '楼顶坪' : '地面坪', pad.surface === 'rooftop' ? 'caution' : 'safe'),
          h('span', {}, `R=${pad.radius}m`),
          pad.surface === 'rooftop' ? h('span', {}, `楼高${pad.buildingHeight}m`) : null,
        ),
      ));
    }
  }

  function openEditor(id?: string) {
    const cur = store.state.helipads.find((x) => x.id === id);
    const draft: Helipad = cur
      ? structuredClone(cur)
      : {
          id: uid('pad'), name: '', surface: 'rooftop', radius: 14, buildingHeight: 40,
          parapetHeight: 1.1, elevation: 0, buildings: [], pedestrianZones: [],
          looseObjects: [], notes: '',
        };
    clear(editor);

    const num = (label: string, key: keyof Helipad, min: number, max: number, step = 1) =>
      field(label, numInput(draft[key] as number, (v) => ((draft[key] as number) = v), { min, max, step }));

    const nameInput = h('input', { value: draft.name, onInput: () => (draft.name = nameInput.value) }) as HTMLInputElement;
    const notesInput = h('textarea', { rows: 2 }) as HTMLTextAreaElement;
    notesInput.value = draft.notes;
    notesInput.addEventListener('input', () => (draft.notes = notesInput.value));

    const rooftopFields = h('div', { class: 'form-grid' },
      num('主楼高度 m(地面到楼顶)', 'buildingHeight', 0, 300, 0.5),
      num('女儿墙高度 m', 'parapetHeight', 0, 3, 0.1),
    );

    const surfaceSel = select(
      [{ value: 'rooftop', label: '楼顶停机坪' }, { value: 'ground', label: '地面停机坪' }],
      draft.surface,
      (v) => {
        draft.surface = v as PadSurface;
        rooftopFields.style.display = v === 'rooftop' ? '' : 'none';
      },
    );

    editor.append(
      h('h3', {}, cur ? '编辑停机坪' : '新建停机坪'),
      field('名称', nameInput),
      field('类型', surfaceSel),
      h('div', { class: 'form-grid' },
        num('坪面半径 m', 'radius', 5, 40, 0.5),
        num('场地标高 m(海拔,记录用)', 'elevation', -50, 4000, 1),
      ),
      rooftopFields,
      field('备注', notesInput),
      h('div', { class: 'editor-actions' },
        btn('保存停机坪', async () => {
          if (!draft.name.trim()) return toast('请填写停机坪名称');
          if (draft.surface === 'ground') draft.buildingHeight = 0;
          await store.saveHelipad(draft);
          toast(`已保存 ${draft.name}`);
          renderList(draft.id);
        }, 'primary'),
        cur && !cur.builtin ? btn('删除', async () => {
          await store.deleteHelipad(cur.id);
          toast('已删除');
          clear(editor);
          renderList();
        }, 'danger') : null,
        cur?.builtin ? h('small', { class: 'field-hint' }, '内置场景可另存修改') : null,
      ),
      h('div', { class: 'env-summary' },
        h('h4', {}, '当前布置概览'),
        h('ul', {},
          h('li', {}, `周边建筑:${draft.buildings.length} 个`),
          h('li', {}, `行人区:${draft.pedestrianZones.length} 个`),
          h('li', {}, `松散物:${draft.looseObjects.length} 个`),
        ),
        h('small', { class: 'field-hint' }, '前往「周边环境」页编辑具体布置'),
      ),
    );
    rooftopFields.style.display = draft.surface === 'rooftop' ? '' : 'none';
  }

  wrap.append(list, editor);
  root.append(
    h('div', { class: 'toolbar' },
      btn('+ 新建停机坪', () => openEditor(), 'primary'),
    ),
    wrap,
  );
  renderList();
  openEditor(s.helipads[0]?.id);
}
