// Utilidades mínimas de interfaz (sin framework).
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

export function toast(msg, kind = 'ok') {
  const t = h('div', { class: `toast ${kind}`, role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 5000 : 2800);
}

/** Ventana emergente. Devuelve { el, body, close }. */
export function modal({ title, wide = false, onClose } = {}) {
  const body = h('div', { class: 'modal-body' });
  const box = h('div', { class: `modal ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'modal-head' }, h('h2', {}, title ?? ''), h('button', { class: 'icon', 'aria-label': 'Cerrar', onClick: () => close() }, '✕')),
    body);
  const overlay = h('div', { class: 'overlay', onMousedown: (e) => { if (e.target === overlay) close(); } }, box);
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    onClose?.();
  }
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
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
