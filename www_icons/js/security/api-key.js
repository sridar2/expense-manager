// The Apps Script API key is kept in the Keystore-backed secure store. The web app URL stays in localStorage, since it is not a secret.
import { getSecret, setSecret } from './secure-store.js';

const CONFIG_KEY = 'expenses.connection.v1';
const KEY_NAME = 'connection.apiKey';

function readConfig() {
  try { return JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null'); } catch (_) { return null; }
}

function writeConfig(cfg) {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
}

// Called by the connection form. The key is stored first, so the config never says a key is stored when it is not.
export async function saveConnection(url, key) {
  await setSecret(KEY_NAME, key);
  writeConfig({ url, keyStored: true });
}

// Called before the app starts. Returns false when the stored key is missing or unreadable, so the caller
// can send the user back to the connection form. Moves a key left in plain localStorage by an earlier version
// into the secure store.
export async function prepareKey(setKeyInPage) {
  const cfg = readConfig();
  if (!cfg || typeof cfg.url !== 'string' || !cfg.url) return true; // not configured yet: the setup form handles it

  if (typeof cfg.key === 'string' && cfg.key) {
    try {
      await setSecret(KEY_NAME, cfg.key);
      writeConfig({ url: cfg.url, keyStored: true });
    } catch (_) {
      // Could not move it. Keep the plain copy for now and use it, so the app still works until a later start.
    }
    setKeyInPage(cfg.key);
    return true;
  }

  if (cfg.keyStored !== true) return true; // URL without a key: the setup form handles it

  let key = null;
  try { key = await getSecret(KEY_NAME); } catch (_) { key = null; }
  if (!key) {
    // The config says a key is stored, but it cannot be read (for example after a restore to another phone).
    // Forget the flag, so the connection form comes back with the URL filled in.
    writeConfig({ url: cfg.url });
    return false;
  }
  setKeyInPage(key);
  return true;
}
