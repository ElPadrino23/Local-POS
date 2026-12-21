// Utilidades mínimas de interfaz (sin framework).

// `el.append(cond && h(...))` imprimiría "false"/"null" como texto. Esta versión ignora valores vacíos
// y aplana listas, igual que h().
const nativeAppend = Element.prototype.append;
Element.prototype.append = function append(...kids) {
  return nativeAppend.apply(this, kids.flat(Infinity).filter((k) => k != null && k !== false));
};
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (['value', 'checked', 'disabled', 'selected', 'textContent'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const clear = (el) => { el.replaceChildren(); return el; };

let toastBox;
export function toast(msg, kind = 'ok') {
  if (!toastBox) {
    toastBox = h('div', { class: 'toasts', 'aria-live': 'polite', 'aria-atomic': 'false' });
    document.body.append(toastBox);
  }
  const t = h('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, msg);
  toastBox.append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 6000 : 3200);
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
let modalSeq = 0;

/** Ventana emergente. Devuelve { el, body, close }. Atrapa el foco y lo devuelve al cerrar. */
export function modal({ title, wide = false, onClose } = {}) {
  const opener = document.activeElement;
  const titleId = `modal-title-${++modalSeq}`;
  const body = h('div', { class: 'modal-body' });
  const box = h('div', { class: `modal ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    h('div', { class: 'modal-head' }, h('h2', { id: titleId }, title ?? ''), h('button', { class: 'icon', 'aria-label': 'Cerrar ventana', onClick: () => close() }, '✕')),
    body);
  const overlay = h('div', { class: 'overlay', onMousedown: (e) => { if (e.target === overlay) close(); } }, box);
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    const items = [...box.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  function close() {
    document.removeEventListener('keydown', onKey, true);
    overlay.remove();
    if (opener?.isConnected) opener.focus?.();
    onClose?.();
  }
  document.addEventListener('keydown', onKey, true);
  document.body.append(overlay);
  // Foco inicial: el primer campo; si no hay, el primer botón de acción.
  queueMicrotask(() => (body.querySelector('input,select,textarea') ?? body.querySelector('.actions .btn.primary') ?? box.querySelector('.icon'))?.focus());
  return { el: box, body, close };
}

/**
 * Formulario en ventana. fields: { name, label, type, value, options, step, min, required, hint, placeholder }
 * onSubmit(values) puede lanzar Error: se muestra dentro de la ventana y no se cierra.
 */
export function formModal({ title, fields, submit = 'Guardar', onSubmit, extra }) {
  const m = modal({ title });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const inputs = {};
  const rows = fields.map((f) => {
    let input;
    if (f.type === 'select') {
      input = h('select', {}, f.options.map(([v, l]) => h('option', { value: v, selected: v === f.value }, l)));
    } else if (f.type === 'textarea') {
      input = h('textarea', { rows: 2, value: f.value ?? '', placeholder: f.placeholder });
    } else if (f.type === 'checkbox') {
      input = h('input', { type: 'checkbox', checked: !!f.value });
    } else {
      input = h('input', {
        type: f.type ?? 'text', value: f.value ?? '', step: f.step, min: f.min, placeholder: f.placeholder,
        inputmode: f.type === 'number' ? 'decimal' : undefined, autocomplete: 'off', required: f.required,
      });
    }
    inputs[f.name] = input;
    return f.type === 'checkbox'
      ? h('label', { class: 'check' }, input, f.label)
      : h('label', { class: 'field' }, h('span', {}, f.label), input, f.hint && h('small', {}, f.hint));
  });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, submit);
  const form = h('form', { onSubmit: async (e) => {
    e.preventDefault();
    err.textContent = '';
    btn.disabled = true;
    try {
      const values = {};
      for (const f of fields) {
        const i = inputs[f.name];
        values[f.name] = f.type === 'checkbox' ? i.checked : f.type === 'number' ? (i.value === '' ? '' : Number(i.value)) : i.value;
      }
      await onSubmit(values, m);
      m.close();
    } catch (ex) {
      err.textContent = ex.message;
      btn.disabled = false;
    }
  } }, rows, extra, err, h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onClick: () => m.close() }, 'Cancelar'), btn));
  m.body.append(form);
  (Object.values(inputs)[0])?.focus();
  return m;
}

export function confirmModal(message, label = 'Aceptar', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const m = modal({ title: 'Confirmar', onClose: () => finish(false) });
    m.body.append(
      h('p', {}, message),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onClick: () => m.close() }, 'Cancelar'),
        h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onClick: () => { finish(true); m.close(); } }, label)),
    );
  });
}
