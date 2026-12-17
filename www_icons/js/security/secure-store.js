// Storage for the device lock: settings, PIN verifier, and the failed-attempt counter.
//
// On Android this uses capacitor-secure-storage-plugin, which encrypts every value with an RSA key held in
// the Android Keystore. The encrypted values cannot be read on another device or after the Keystore key is lost.
//
// In a browser there is no Keystore. The fallback below uses plain localStorage. It is for development and
// for the GitHub Pages copy only, and Settings says so.
import { Capacitor } from '@capacitor/core';
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';

const PREFIX = 'expenses.security.';
const DEV_PREFIX = 'expenses.dev-security.';

export const isNativeStore = () => Capacitor.isNativePlatform();

async function nativeKeys() {
  const res = await SecureStoragePlugin.keys();
  return Array.isArray(res && res.value) ? res.value : [];
}

// Returns the stored text, or null if nothing was ever stored under this name.
// Throws if something is stored but cannot be read (for example after a restore to another device).
export async function getSecret(name) {
  if (!isNativeStore()) {
    const raw = localStorage.getItem(DEV_PREFIX + name);
    return raw === null ? null : raw;
  }
  const key = PREFIX + name;
  // get() rejects both for a missing key and for an unreadable one, so check existence first.
  if (!(await nativeKeys()).includes(key)) return null;
  const res = await SecureStoragePlugin.get({ key });
  if (!res || typeof res.value !== 'string') throw new Error('Stored value unreadable');
  return res.value;
}

export async function setSecret(name, text) {
  if (!isNativeStore()) {
    localStorage.setItem(DEV_PREFIX + name, text);
    return;
  }
  const res = await SecureStoragePlugin.set({ key: PREFIX + name, value: text });
  if (!res || res.value !== true) throw new Error('Could not save to secure storage');
}

export async function removeSecret(name) {
  if (!isNativeStore()) {
    localStorage.removeItem(DEV_PREFIX + name);
    return;
  }
  const key = PREFIX + name;
  if (!(await nativeKeys()).includes(key)) return;
  await SecureStoragePlugin.remove({ key });
}

// Removes every lock value. Used by the explicit "erase this device" action only.
export async function clearSecrets() {
  if (!isNativeStore()) {
    Object.keys(localStorage)
      .filter((k) => k.indexOf(DEV_PREFIX) === 0)
      .forEach((k) => localStorage.removeItem(k));
    return;
  }
  const keys = (await nativeKeys()).filter((k) => k.indexOf(PREFIX) === 0);
  for (const key of keys) {
    await SecureStoragePlugin.remove({ key });
  }
}
