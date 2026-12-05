// 极简 DOM 构建工具（无框架依赖）

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | boolean | undefined | EventListener> = {},
  ...children: Array<Node | string | null | undefined | false>
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false || v === null) continue;
    if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    } else if (k === 'class') {
      el.className = String(v);
    } else if (k === 'dataset') {
      Object.assign(el.dataset, v);
    } else {
      el.setAttribute(k, String(v));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function clear(el: HTMLElement): void {
  el.replaceChildren();
}

export function labeledField(
  label: string,
  input: HTMLElement,
  hint?: string,
): HTMLDivElement {
  return h('div', { class: 'field' },
    h('label', {}, label),
    input,
    hint ? h('small', { class: 'hint' }, hint) : null,
  );
}

export function numInput(value: number, step: number, min: number, max: number,
  fn: (v: number) => void): HTMLInputElement {
  const input = h('input', { type: 'number', step, min, max, value }) as HTMLInputElement;
  input.addEventListener('change', () => fn(Number(input.value)));
  return input;
}

export function textInput(value: string, fn: (v: string) => void): HTMLInputElement {
  const input = h('input', { type: 'text', value }) as HTMLInputElement;
  input.addEventListener('change', () => fn(input.value));
  return input;
}

export function selectInput<T extends string>(
  options: Array<{ value: T; label: string }>,
  value: T,
  fn: (v: T) => void,
): HTMLSelectElement {
  const sel = h('select', {}) as HTMLSelectElement;
  for (const o of options) {
    sel.append(h('option', { value: o.value, selected: o.value === value }, o.label));
  }
  sel.addEventListener('change', () => fn(sel.value as T));
  return sel;
}

export function toast(msg: string, kind: 'info' | 'error' | 'ok' = 'info'): void {
  const t = h('div', { class: `toast toast-${kind}` }, msg);
  document.body.append(t);
  setTimeout(() => {
    t.classList.add('toast-out');
    setTimeout(() => t.remove(), 400);
  }, 2600);
}
