/**
 * Hash y verificación segura de contraseñas usando `crypto.scrypt` nativo de Node.js.
 * Cero dependencias externas pesadas; resistente a ataques de temporización.
 */
const crypto = require('crypto');

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;
const SALT_BYTES = 16;

const MIN_PASSWORD_LEN = 8;
const MAX_PASSWORD_LEN = 128;

function validatePassword(plain) {
  if (typeof plain !== 'string') {
    return 'La contraseña es obligatoria.';
  }
  if (plain.length < MIN_PASSWORD_LEN) {
    return `La contraseña debe tener al menos ${MIN_PASSWORD_LEN} caracteres.`;
  }
  if (plain.length > MAX_PASSWORD_LEN) {
    return `La contraseña no puede superar los ${MAX_PASSWORD_LEN} caracteres.`;
  }
  return null;
}

function scryptAsync(password, salt, keylen, options) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(derivedKey);
    });
  });
}

async function hashPassword(plain) {
  const err = validatePassword(plain);
  if (err) throw new Error(err);

  const saltHex = crypto.randomBytes(SALT_BYTES).toString('hex');
  const derived = await scryptAsync(plain, saltHex, KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${saltHex}$${derived.toString('hex')}`;
}

async function verifyPassword(plain, stored) {
  if (typeof plain !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4];
  const expectedHex = parts[5];

  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  if (!saltHex || !expectedHex || expectedHex.length % 2 !== 0) return false;

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  let derived;
  try {
    derived = await scryptAsync(plain, saltHex, expectedBuf.length, { N, r, p });
  } catch {
    return false;
  }

  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

module.exports = {
  hashPassword,
  verifyPassword,
  validatePassword,
  MIN_PASSWORD_LEN,
  MAX_PASSWORD_LEN
};
