// Contraseña de la dueña (perfil Admin). Se guarda como hash PBKDF2, nunca en texto plano.
// Ojo: es una barrera de uso en el mostrador, no seguridad bancaria; los datos viven en el dispositivo.
import { get, put } from '../db.js';

const ID = 'owner_password';
const ITER = 100_000;
const enc = new TextEncoder();

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));

async function derive(password, saltBytes, iter) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: iter }, key, 256));
}

export async function hasOwnerPassword() {
  return !!(await get('settings', ID));
}

export async function setOwnerPassword(password) {
  if (String(password ?? '').length < 4) throw new Error('La contraseña debe tener al menos 4 caracteres');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, ITER);
  await put('settings', { id: ID, value: { salt: toHex(salt), hash, iter: ITER } });
}

export async function verifyOwnerPassword(password) {
  const row = await get('settings', ID);
  if (!row) return false;
  const { salt, hash, iter } = row.value;
  return (await derive(String(password ?? ''), fromHex(salt), iter)) === hash;
}
