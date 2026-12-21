import { formModal } from './dom.js';
import { hasOwnerPassword, setOwnerPassword, verifyOwnerPassword } from '../services/auth.js';

/**
 * Sesiones abiertas en la tablet (varias personas pueden cobrar a la vez).
 * `profile` es la activa; `open` todas las abiertas; `routes` recuerda en qué pantalla iba cada una.
 * Solo en memoria: al recargar la página se vuelve a pedir perfil.
 */
export const session = { profile: null, open: [], routes: new Map() };
export const isAdmin = () => session.profile?.kind === 'owner_admin';

/**
 * Pide la contraseña de la dueña. Si aún no existe, la hace crear.
 * Resuelve true/false.
 */
export function askOwnerPassword(title = 'Contraseña de la dueña') {
  return new Promise(async (resolve) => {
    let ok = false;
    const onClose = () => resolve(ok);
    if (!(await hasOwnerPassword())) {
      const m = formModal({
        title: 'Crea la contraseña de la dueña',
        submit: 'Guardar contraseña',
        fields: [
          { name: 'a', label: 'Nueva contraseña (mín. 4 caracteres)', type: 'password', required: true },
          { name: 'b', label: 'Repite la contraseña', type: 'password', required: true },
        ],
        onSubmit: async ({ a, b }) => {
          if (a !== b) throw new Error('Las contraseñas no coinciden');
          await setOwnerPassword(a);
          ok = true;
        },
      });
      watchClose(m, onClose);
      return;
    }
    const m = formModal({
      title,
      submit: 'Entrar',
      fields: [{ name: 'pw', label: 'Contraseña', type: 'password', required: true }],
      onSubmit: async ({ pw }) => {
        if (!(await verifyOwnerPassword(pw))) throw new Error('Contraseña incorrecta');
        ok = true;
      },
    });
    watchClose(m, onClose);
  });
}

// modal() no expone un evento de cierre en formModal; observamos que salga del documento.
function watchClose(m, cb) {
  const obs = new MutationObserver(() => {
    if (!document.body.contains(m.el)) { obs.disconnect(); cb(); }
  });
  obs.observe(document.body, { childList: true, subtree: true });
}
