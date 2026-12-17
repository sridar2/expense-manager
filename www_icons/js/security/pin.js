// PIN verification: PBKDF2-SHA256 with a random salt. The PIN itself is never stored.
// The record stores the iteration count and PIN length, so both can change later without breaking old records.

export const PIN_LENGTHS = [4, 6];
export const DEFAULT_ITERATIONS = 310000;
const MIN_ITERATIONS = 100000;
const SALT_BYTES = 16;
const HASH_BYTES = 32;

const enc = new TextEncoder();

function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function fromB64(text) {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function isValidPin(pin, length) {
  return typeof pin === 'string' && new RegExp('^[0-9]{' + length + '}$').test(pin);
}

async function derive(pin, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    HASH_BYTES * 8
  );
  return new Uint8Array(bits);
}

// Returns the text to store for a new PIN.
export async function makePinRecord(pin, length) {
  if (!PIN_LENGTHS.includes(length) || !isValidPin(pin, length)) throw new Error('PIN must be ' + length + ' digits');
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await derive(pin, salt, DEFAULT_ITERATIONS);
  return JSON.stringify({
    v: 1,
    alg: 'PBKDF2-SHA256',
    iterations: DEFAULT_ITERATIONS,
    length,
    salt: toB64(salt),
    hash: toB64(hash),
  });
}

// Parses a stored record. Throws if it is missing fields or was altered, so the caller can fail closed.
export function parsePinRecord(text) {
  const r = JSON.parse(text);
  if (!r || r.v !== 1 || r.alg !== 'PBKDF2-SHA256') throw new Error('PIN record has an unknown format');
  if (!Number.isInteger(r.iterations) || r.iterations < MIN_ITERATIONS) throw new Error('PIN record is damaged');
  if (!PIN_LENGTHS.includes(r.length)) throw new Error('PIN record is damaged');
  if (typeof r.salt !== 'string' || typeof r.hash !== 'string') throw new Error('PIN record is damaged');
  const salt = fromB64(r.salt);
  const hash = fromB64(r.hash);
  if (salt.length !== SALT_BYTES || hash.length !== HASH_BYTES) throw new Error('PIN record is damaged');
  return { length: r.length, iterations: r.iterations, salt, hash };
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function checkPin(pin, record) {
  if (!isValidPin(pin, record.length)) return false;
  const hash = await derive(pin, record.salt, record.iterations);
  return sameBytes(hash, record.hash);
}
