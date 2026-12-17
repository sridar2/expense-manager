// Device lock: decides when the app is locked, checks the PIN or fingerprint, and runs the background timeout.
//
// Fail closed: if the lock was on and its data cannot be read, the app stays locked and offers only an explicit erase.
// A cold start always locks when the lock is on, whatever the timeout, because nothing about the session survives a restart.
import { getSecret, setSecret, removeSecret, clearSecrets } from './secure-store.js';
import { makePinRecord, parsePinRecord, checkPin } from './pin.js';
import { biometricPrompt } from './biometric.js';
import { prepareKey } from './api-key.js';

// Seconds in the background before the app locks. -1 means never (a cold start still locks). 0 means at once.
export const TIMEOUT_OPTIONS = [
  { value: 0, label: 'Immediately' },
  { value: 60, label: 'After 1 minute' },
  { value: 300, label: 'After 5 minutes' },
  { value: 900, label: 'After 15 minutes' },
  { value: -1, label: 'Never (still asks when the app starts)' },
];
const DEFAULT_TIMEOUT = 300;

// Non-secret marker in localStorage, read before the first paint. It says a lock was on when last saved,
// so the lock screen can cover the app at once. The secure store is the real record and wins on conflict.
const HINT_KEY = 'expenses.security.hint.v1';

// Wrong PINs: the first four get no delay. Then the wait grows: 30 s, 1 min, 5 min, then 15 min for each further miss.
const LOCKOUT_AFTER = 5;
const LOCKOUT_SECONDS = [30, 60, 300, 900];

const state = {
  booted: false,
  status: 'off',       // 'off' | 'on' | 'damaged'. The persisted lock state.
  settings: null,      // { enabled, biometric, timeoutSeconds }
  pin: null,           // parsed PIN record while the lock is on
  attempts: zeroAttempts(),
  unlocked: false,     // true for this session once the user has passed the lock
  hiddenAt: null,      // when the app went to the background
  busy: false,         // a biometric prompt is open; ignore lifecycle events until it closes
  waiters: [],         // callbacks waiting for unlock
  released: false,     // true once the lock is passed AND the API key is loaded into the page
};

function zeroAttempts() {
  return { failures: 0, lockedUntil: 0 };
}

// ---- Hint ----

function readHint() {
  try { return localStorage.getItem(HINT_KEY) === '1'; } catch (_) { return false; }
}

function writeHint(on) {
  try {
    if (on) localStorage.setItem(HINT_KEY, '1');
    else localStorage.removeItem(HINT_KEY);
  } catch (_) { /* the secure store still decides on the next start */ }
}

function setPending(on) {
  document.documentElement.setAttribute('data-lock-pending', on ? '1' : '0');
}

// ---- Persisted configuration ----

function normalizeSettings(s) {
  return {
    enabled: s.enabled === true,
    biometric: s.biometric === true,
    timeoutSeconds: TIMEOUT_OPTIONS.some((o) => o.value === s.timeoutSeconds) ? s.timeoutSeconds : DEFAULT_TIMEOUT,
  };
}

// Returns { status: 'missing' } when no settings were ever stored, { status: 'off' }, or { status: 'on', settings, pin }.
// Throws when something is stored but cannot be read or parsed.
async function readConfig() {
  const rawSettings = await getSecret('settings');
  if (rawSettings === null) return { status: 'missing' };
  const parsed = JSON.parse(rawSettings);
  if (!parsed || typeof parsed !== 'object') throw new Error('Lock settings are damaged');
  const settings = normalizeSettings(parsed);
  if (!settings.enabled) return { status: 'off', settings };
  const rawPin = await getSecret('pin');
  if (rawPin === null) throw new Error('PIN is missing');
  return { status: 'on', settings, pin: parsePinRecord(rawPin) };
}

async function readAttempts() {
  try {
    const raw = await getSecret('attempts');
    if (raw === null) return zeroAttempts();
    const a = JSON.parse(raw);
    return {
      failures: Number.isInteger(a.failures) && a.failures > 0 ? a.failures : 0,
      lockedUntil: Number.isFinite(a.lockedUntil) && a.lockedUntil > 0 ? a.lockedUntil : 0,
    };
  } catch (_) {
    return zeroAttempts();
  }
}

async function persistAttempts() {
  try {
    await setSecret('attempts', JSON.stringify(state.attempts));
  } catch (_) { /* kept in memory for this session; a restart may not keep it */ }
}

async function resetAttempts() {
  state.attempts = zeroAttempts();
  try { await removeSecret('attempts'); } catch (_) { /* nothing stored to remove */ }
}

// ---- Boot ----

async function boot() {
  const hint = readHint();
  let cfg;
  try {
    cfg = await readConfig();
  } catch (_) {
    cfg = { status: 'unreadable' };
  }
  // Nothing readable: fail closed only if a lock was known to be on. Otherwise there is no lock to enforce.
  if (cfg.status === 'missing' || cfg.status === 'unreadable') {
    cfg = { status: hint ? 'damaged' : 'off' };
  }

  if (cfg.status === 'off') {
    state.status = 'off';
    state.settings = cfg.settings || normalizeSettings({});
    if (hint) writeHint(false);
    setPending(false);
    state.unlocked = true;
    releaseApp();
    return;
  }

  if (cfg.status === 'on') {
    state.status = 'on';
    state.settings = cfg.settings;
    state.pin = cfg.pin;
    state.attempts = await readAttempts();
    if (!hint) writeHint(true);
    setPending(true);
    openUnlockGate();
    return;
  }

  // Damaged: stay locked. Only an explicit erase gets past this.
  state.status = 'damaged';
  state.settings = null;
  writeHint(true);
  setPending(true);
  showGate({
    mode: 'damaged',
    title: 'Expenses is locked',
    message: 'The lock data on this device could not be read, so the app stays locked. This can happen after restoring the app to another phone. Erase this device\'s app data to start again. Your Google Sheet is not changed.',
  });
}

// ---- Gating ----

// Runs fn once the app is unlocked. Runs it at once when the lock is off or already passed.
function whenUnlocked(fn) {
  if (state.released) fn();
  else state.waiters.push(fn);
}

function openWaiters() {
  const waiting = state.waiters;
  state.waiters = [];
  waiting.forEach((fn) => {
    try { fn(); } catch (e) { console.error(e); }
  });
}

// Loads the API key from secure storage, then lets the app start. If the key cannot be found, the page reloads
// to the connection form instead of starting without a key.
async function releaseApp() {
  let ready = true;
  try {
    ready = await prepareKey((k) => {
      if (typeof window.expenseSetApiKey === 'function') window.expenseSetApiKey(k);
    });
  } catch (e) {
    console.error(e);
  }
  if (!ready) {
    window.location.reload();
    return;
  }
  state.released = true;
  openWaiters();
}

function onUnlocked() {
  state.unlocked = true;
  state.hiddenAt = null;
  setPending(false);
  releaseApp();
}

function openUnlockGate() {
  showGate({ mode: 'unlock', title: 'Expenses is locked', message: 'Enter your PIN to continue.' })
    .then((ok) => { if (ok) onUnlocked(); });
}

function lockNow() {
  state.unlocked = false;
  setPending(true);
  openUnlockGate();
}

// ---- Lock screen (also used to confirm identity before a change) ----

const el = {};
let gate = null;          // { mode, resolve }
let lockoutTimer = null;
let erasePending = false;

function bindElements() {
  const ids = {
    root: 'authLock', title: 'lockTitle', message: 'lockMessage', pinRow: 'lockPinRow', pin: 'lockPin',
    error: 'lockError', bio: 'lockBioBtn', cancel: 'lockCancelBtn', forgot: 'lockForgotBtn',
    eraseBox: 'lockEraseBox', erase: 'lockEraseBtn',
  };
  Object.keys(ids).forEach((k) => { el[k] = document.getElementById(ids[k]); });
}

// Shows the lock screen. Resolves true when the user passes it, false when a verify request is cancelled or replaced.
// The 'damaged' mode never resolves, because it is only ended by erasing.
function showGate({ mode, title, message }) {
  if (gate) {
    const previous = gate;
    gate = null;
    previous.resolve(false);
  }
  return new Promise((resolve) => {
    gate = { mode, resolve };
    const len = state.pin ? state.pin.length : 6;
    el.title.textContent = title;
    el.message.textContent = message;
    el.error.textContent = '';
    el.pin.value = '';
    el.pin.maxLength = len;
    el.pin.disabled = false;
    el.pinRow.hidden = mode === 'damaged';
    el.cancel.hidden = mode !== 'verify';
    el.forgot.hidden = mode !== 'unlock';
    el.eraseBox.hidden = mode !== 'damaged';
    el.erase.textContent = 'Erase this device\'s app data';
    erasePending = false;
    const bioOn = mode !== 'damaged' && state.settings && state.settings.biometric;
    el.bio.hidden = !bioOn;
    el.root.classList.add('open');
    paintLockout();
    if (mode !== 'damaged') {
      if (bioOn && !state.busy) tryBiometric(false);
      if (!el.pin.disabled) el.pin.focus();
    }
  });
}

function closeGate(result) {
  const g = gate;
  gate = null;
  stopLockoutTimer();
  el.root.classList.remove('open');
  el.pin.value = '';
  if (g) g.resolve(result);
}

function lockoutRemaining() {
  const left = state.attempts.lockedUntil - Date.now();
  return left > 0 ? left : 0;
}

function stopLockoutTimer() {
  if (lockoutTimer) clearInterval(lockoutTimer);
  lockoutTimer = null;
}

// Keeps the countdown on screen during a lockout, then re-enables the PIN field.
function paintLockout() {
  if (!gate || gate.mode === 'damaged') return;
  const left = lockoutRemaining();
  if (left > 0) {
    el.pin.disabled = true;
    el.error.textContent = 'Too many wrong attempts. Try again in ' + Math.ceil(left / 1000) + ' seconds.';
    if (!lockoutTimer) lockoutTimer = setInterval(paintLockout, 1000);
  } else {
    stopLockoutTimer();
    if (el.pin.disabled) {
      el.pin.disabled = false;
      el.error.textContent = '';
      el.pin.focus();
    }
  }
}

async function submitPin() {
  const g = gate;
  if (!g || !state.pin || el.pin.value.length !== state.pin.length) return;
  if (lockoutRemaining() > 0) { paintLockout(); return; }
  const value = el.pin.value;
  el.pin.disabled = true;
  let ok = false;
  try { ok = await checkPin(value, state.pin); } catch (_) { ok = false; }
  if (gate !== g) return;
  if (ok) {
    await resetAttempts();
    closeGate(true);
    return;
  }
  state.attempts.failures += 1;
  if (state.attempts.failures >= LOCKOUT_AFTER) {
    const step = Math.min(state.attempts.failures - LOCKOUT_AFTER, LOCKOUT_SECONDS.length - 1);
    state.attempts.lockedUntil = Date.now() + LOCKOUT_SECONDS[step] * 1000;
  }
  await persistAttempts();
  el.pin.value = '';
  el.pin.disabled = false;
  if (lockoutRemaining() > 0) {
    paintLockout();
  } else {
    const left = LOCKOUT_AFTER - state.attempts.failures;
    el.error.textContent = 'Wrong PIN. ' + left + (left === 1 ? ' try' : ' tries') + ' left before a short wait.';
    el.pin.focus();
  }
}

// explicit: the user tapped the fingerprint button, so a failure is worth a message. The automatic prompt on
// opening the lock stays quiet when cancelled.
async function tryBiometric(explicit) {
  if (!gate || !state.settings || !state.settings.biometric || state.busy) return;
  state.busy = true;
  try {
    const g = gate;
    const ok = await biometricPrompt('Unlock Expenses');
    if (gate !== g) return;
    if (ok) {
      await resetAttempts();
      closeGate(true);
    } else if (explicit) {
      el.error.textContent = 'Fingerprint or face unlock did not work. Enter your PIN.';
    }
  } finally {
    state.busy = false;
  }
}

let eraseInProgress = false;

// Erases everything this app stored on the device: connection, cache, unsent changes, and the lock. Server data is untouched.
async function eraseEverything() {
  if (eraseInProgress) return;
  eraseInProgress = true;
  try {
    await clearSecrets();
    Object.keys(localStorage)
      .filter((k) => k.indexOf('expenses.') === 0)
      .forEach((k) => localStorage.removeItem(k));
    window.location.reload();
  } catch (e) {
    el.error.textContent = 'Could not erase this device\'s app data. Try clearing the app\'s storage in Android settings.';
    eraseInProgress = false;
  }
}

// ---- Background timeout ----

function onVisibilityChange() {
  if (!state.booted || state.status !== 'on') return;
  if (document.visibilityState === 'hidden') {
    if (state.unlocked && !state.busy) state.hiddenAt = Date.now();
    return;
  }
  if (document.visibilityState !== 'visible') return;
  const since = state.hiddenAt;
  state.hiddenAt = null;
  if (!state.unlocked || state.busy || since === null) return;
  const timeout = state.settings.timeoutSeconds;
  if (timeout < 0) return;
  if (Date.now() - since >= timeout * 1000) lockNow();
}

// ---- Public: used by the settings screen and the entry script ----

export function getLockState() {
  return {
    status: state.status,
    settings: state.settings,
    pinLength: state.pin ? state.pin.length : null,
    unlocked: state.unlocked,
  };
}

export function isBooted() {
  return state.booted;
}

// Asks the user to confirm with PIN or fingerprint. Resolves true when confirmed.
export function verifyIdentity(message) {
  if (state.status !== 'on') return Promise.resolve(true);
  return showGate({ mode: 'verify', title: 'Confirm it\'s you', message });
}

// Turns the lock on with a new PIN. The user is already in the app, so the session stays unlocked.
export async function enableLock(pin, length) {
  if (state.status !== 'off') throw new Error('The lock is already on');
  const record = await makePinRecord(pin, length);
  const settings = { enabled: true, biometric: false, timeoutSeconds: DEFAULT_TIMEOUT };
  await setSecret('pin', record);
  await setSecret('settings', JSON.stringify(settings));
  await removeSecret('attempts');
  writeHint(true);
  state.settings = settings;
  state.pin = parsePinRecord(record);
  state.attempts = zeroAttempts();
  state.status = 'on';
  state.unlocked = true;
}

// Replaces the PIN and its length. The caller must have confirmed identity first.
export async function changePin(pin, length) {
  if (state.status !== 'on') throw new Error('The lock is off');
  const record = await makePinRecord(pin, length);
  await setSecret('pin', record);
  await removeSecret('attempts');
  state.pin = parsePinRecord(record);
  state.attempts = zeroAttempts();
}

// Turns the lock off and removes its PIN. The caller must have confirmed identity first.
export async function disableLock() {
  if (state.status !== 'on') throw new Error('The lock is already off');
  const settings = { enabled: false, biometric: false, timeoutSeconds: state.settings.timeoutSeconds };
  await setSecret('settings', JSON.stringify(settings));
  try { await removeSecret('pin'); } catch (_) { /* disabled already; a stale PIN is harmless */ }
  try { await removeSecret('attempts'); } catch (_) { /* as above */ }
  writeHint(false);
  state.settings = settings;
  state.pin = null;
  state.attempts = zeroAttempts();
  state.status = 'off';
}

export async function setBiometric(on) {
  if (state.status !== 'on') throw new Error('The lock is off');
  const settings = { ...state.settings, biometric: on === true };
  await setSecret('settings', JSON.stringify(settings));
  state.settings = settings;
}

export async function setTimeoutSeconds(seconds) {
  if (!state.settings) throw new Error('Lock settings are not loaded');
  const settings = { ...state.settings, timeoutSeconds: seconds };
  await setSecret('settings', JSON.stringify(settings));
  state.settings = settings;
}

// Explicit erase and "Forgot your PIN?", both on the lock screen only.
function bindEraseButtons() {
  el.forgot.addEventListener('click', () => {
    el.eraseBox.hidden = false;
    el.forgot.hidden = true;
  });
  el.erase.addEventListener('click', () => {
    if (!erasePending) {
      erasePending = true;
      el.erase.textContent = 'Tap again to erase everything on this device';
      return;
    }
    eraseEverything();
  });
}

export function initAuth() {
  bindElements();
  el.pin.addEventListener('input', () => {
    el.pin.value = el.pin.value.replace(/[^0-9]/g, '');
    if (gate && gate.mode !== 'damaged' && state.pin && el.pin.value.length === state.pin.length) submitPin();
  });
  el.bio.addEventListener('click', () => tryBiometric(true));
  el.cancel.addEventListener('click', () => closeGate(false));
  bindEraseButtons();
  document.addEventListener('visibilitychange', onVisibilityChange);
  state.booted = false;
  boot().catch((e) => {
    console.error(e);
    // Unexpected failure: keep the lock if one was on, otherwise let the app run.
    if (readHint()) {
      state.status = 'damaged';
      setPending(true);
      showGate({ mode: 'damaged', title: 'Expenses is locked', message: 'The lock could not start. Erase this device\'s app data to start again. Your Google Sheet is not changed.' });
    } else {
      state.status = 'off';
      state.unlocked = true;
      setPending(false);
      releaseApp();
    }
  }).finally(() => { state.booted = true; });
  return { whenUnlocked };
}
