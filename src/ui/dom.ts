// 极简 DOM 构建工具(无框架依赖)
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | boolean | EventListener | undefined> = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    } else if (k === 'value' && (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) {
      el.value = String(v);
    } else {
      el.setAttribute(k, String(v));
    }
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

export function clear(el: HTMLElement) {
  el.replaceChildren();
}

export function field(label: string, input: HTMLElement, hint?: string) {
  return h('label', { class: 'field' },
    h('span', { class: 'field-label' }, label),
    input,
    hint ? h('small', { class: 'field-hint' }, hint) : null,
  );
}

export function numInput(value: number, onInput: (v: number) => void, opts: { min?: number; max?: number; step?: number } = {}) {
  const input = h('input', {
    type: 'number',
    value,
    ...(opts.min !== undefined ? { min: opts.min } : {}),
    ...(opts.max !== undefined ? { max: opts.max } : {}),
    ...(opts.step !== undefined ? { step: opts.step } : {}),
    onInput: () => {
      const v = parseFloat(input.value);
      if (!Number.isNaN(v)) onInput(v);
    },
  }) as HTMLInputElement;
  return input;
}

export function slider(value: number, min: number, max: number, step: number, onInput: (v: number) => void) {
  const wrap = h('div', { class: 'slider-row' });
  const input = h('input', { type: 'range', min, max, step, value }) as HTMLInputElement;
  const val = h('span', { class: 'slider-value' }, String(value));
  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    val.textContent = String(v);
    onInput(v);
  });
  wrap.append(input, val);
  return wrap;
}

export function select(options: { value: string; label: string }[], value: string, onChange: (v: string) => void) {
  const sel = h('select', {
    onChange: () => onChange(sel.value),
  }) as HTMLSelectElement;
  for (const o of options) {
    sel.append(h('option', { value: o.value, ...(o.value === value ? { selected: true } : {}) }, o.label));
  }
  return sel;
}

export function btn(label: string, onClick: EventListener, kind: 'primary' | 'ghost' | 'danger' = 'ghost') {
  return h('button', { class: `btn btn-${kind}`, onClick }, label);
}

export function badge(text: string, level: 'safe' | 'caution' | 'danger' | 'neutral') {
  return h('span', { class: `badge badge-${level}` }, text);
}

let toastTimer = 0;
export function toast(msg: string) {
  let t = document.querySelector('.toast') as HTMLElement | null;
  if (!t) {
    t = h('div', { class: 'toast' });
    document.body.append(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t?.classList.remove('show'), 2600);
}

export function uid(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}
