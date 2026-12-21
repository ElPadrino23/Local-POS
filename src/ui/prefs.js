// Preferencias de pantalla (tamaño de texto y alto contraste). Se guardan en este dispositivo.
import { h, modal } from './dom.js';

const KEY = 'lapale.prefs';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };
export const prefs = { text: 'md', contrast: false, ...read() };

export function applyPrefs() {
  const d = document.documentElement;
  d.dataset.text = prefs.text;
  d.dataset.contrast = prefs.contrast ? 'high' : 'normal';
}
const save = () => { localStorage.setItem(KEY, JSON.stringify(prefs)); applyPrefs(); };

export function openPrefs() {
  const m = modal({ title: 'Pantalla y accesibilidad' });
  const sizes = [['md', 'Normal'], ['lg', 'Grande'], ['xl', 'Muy grande']];
  m.body.append(
    h('fieldset', { class: 'fieldset' },
      h('legend', {}, 'Tamaño del texto'),
      sizes.map(([v, l]) => h('label', { class: 'check' },
        h('input', { type: 'radio', name: 'text', value: v, checked: prefs.text === v, onChange: () => { prefs.text = v; save(); } }), l))),
    h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: prefs.contrast, onChange: (e) => { prefs.contrast = e.target.checked; save(); } }),
      'Alto contraste (colores más oscuros y bordes marcados)'),
    h('p', { class: 'muted' }, 'Los cambios se aplican al momento y se recuerdan en este dispositivo. La app respeta también la opción "reducir movimiento" del sistema.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onClick: () => m.close() }, 'Listo')));
}
