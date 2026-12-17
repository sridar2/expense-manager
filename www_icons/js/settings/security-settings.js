// "Security and privacy" under the gear menu: turn the PIN lock on or off, biometrics, timeout, and PIN changes.
// Turning the lock off, or changing the PIN, first asks the user to confirm with PIN or fingerprint.
import {
  getLockState, verifyIdentity, enableLock, changePin, disableLock,
  setBiometric, setTimeoutSeconds, TIMEOUT_OPTIONS,
} from '../security/auth.js';
import { biometricAvailable } from '../security/biometric.js';
import { isNativeStore } from '../security/secure-store.js';
import { isValidPin, PIN_LENGTHS } from '../security/pin.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['expenseApp', 'securitySheet', 'pinSheet'];

function show(id) {
  SCREENS.forEach((s) => { $(s).hidden = s !== id; });
}

function setStatus(text, isError) {
  const p = $('secStatus');
  p.textContent = text;
  p.className = isError ? 'error' : 'success';
}

async function refresh() {
  const s = getLockState();
  const on = s.status === 'on';
  const settings = s.settings || { biometric: false, timeoutSeconds: 300 };

  $('secIntro').textContent = isNativeStore()
    ? 'Ask for your PIN, or your fingerprint or face, when Expenses opens or returns from the background.'
    : 'Browser copy: the PIN is kept in this browser\'s storage, which the device does not protect. Use the Android app for device-protected storage.';

  $('secEnable').checked = on;

  const bio = await biometricAvailable();
  $('secBio').disabled = !on || !bio.available;
  $('secBio').checked = on && settings.biometric && bio.available;
  $('secBioNote').textContent = bio.available
    ? 'Android may offer another strong biometric you have enrolled, depending on the device.'
    : 'Not available: no strong fingerprint or face unlock is set up on this device.';

  const timeout = $('secTimeout');
  timeout.disabled = !on;
  timeout.value = String(settings.timeoutSeconds);

  $('secChangePin').hidden = !on;
  $('secPinInfo').textContent = on
    ? 'Your PIN is ' + s.pinLength + ' digits. It is never stored as typed.'
    : 'The lock is off. Turn it on to set a PIN.';
}

async function openSecurity() {
  show('securitySheet');
  await refresh();
}

// Shows the PIN sheet. When the user saves, `action({ pin, length })` runs while the sheet stays open with
// "Saving…" shown, so the sheet only closes once the new PIN is really stored.
// Resolves true when saved, false when cancelled. If the action throws, the sheet stays open with the error.
function askNewPin({ title, intro, defaultLength }, action) {
  return new Promise((resolve) => {
    $('pinTitle').textContent = title;
    $('pinIntro').textContent = intro;
    $('pinNew').value = '';
    $('pinConfirm').value = '';
    $('pinStatus').textContent = '';
    $('pinSave').disabled = false;
    $('pinCancel').disabled = false;
    const radio = document.querySelector('input[name="pinLen"][value="' + defaultLength + '"]');
    if (radio) radio.checked = true;
    const len = selectedLength();
    $('pinNew').maxLength = len;
    $('pinConfirm').maxLength = len;
    show('pinSheet');

    const finish = (saved) => {
      $('pinSave').removeEventListener('click', onSave);
      $('pinCancel').removeEventListener('click', onCancel);
      show('securitySheet');
      resolve(saved);
    };
    const onCancel = () => finish(false);
    const onSave = async () => {
      const length = selectedLength();
      const a = $('pinNew').value;
      const b = $('pinConfirm').value;
      if (!isValidPin(a, length)) {
        $('pinStatus').className = 'error';
        $('pinStatus').textContent = 'Enter exactly ' + length + ' digits.';
        return;
      }
      if (a !== b) {
        $('pinStatus').className = 'error';
        $('pinStatus').textContent = 'The two PINs do not match.';
        return;
      }
      $('pinSave').disabled = true;
      $('pinCancel').disabled = true;
      $('pinStatus').className = '';
      $('pinStatus').textContent = 'Saving…';
      try {
        await action({ pin: a, length });
        finish(true);
      } catch (err) {
        $('pinSave').disabled = false;
        $('pinCancel').disabled = false;
        $('pinStatus').className = 'error';
        $('pinStatus').textContent = 'Could not save the PIN. ' + ((err && err.message) || '');
      }
    };
    $('pinSave').addEventListener('click', onSave);
    $('pinCancel').addEventListener('click', onCancel);
    $('pinNew').focus();
  });
}

function selectedLength() {
  const radio = document.querySelector('input[name="pinLen"]:checked');
  const value = radio ? Number(radio.value) : 4;
  return PIN_LENGTHS.indexOf(value) >= 0 ? value : 4;
}

async function onToggleLock(e) {
  const wantOn = e.target.checked;
  try {
    if (wantOn) {
      const saved = await askNewPin({
        title: 'Set a PIN',
        intro: 'Choose a PIN to open Expenses. Keep it somewhere safe: if you forget it and fingerprint or face unlock cannot open the app, there is no server-side reset.',
        defaultLength: 4,
      }, (next) => enableLock(next.pin, next.length));
      if (!saved) {
        e.target.checked = false;
        return;
      }
      setStatus('PIN lock is on.', false);
    } else {
      const ok = await verifyIdentity('Confirm it\'s you to turn off the PIN lock.');
      if (!ok) {
        e.target.checked = true;
        return;
      }
      await disableLock();
      setStatus('PIN lock is off.', false);
    }
  } catch (err) {
    e.target.checked = !wantOn;
    setStatus('Could not save that change. ' + ((err && err.message) || ''), true);
  }
  await refresh();
}

async function onToggleBiometric(e) {
  const want = e.target.checked;
  try {
    await setBiometric(want);
    setStatus(want ? 'Fingerprint or face unlock is on.' : 'Fingerprint or face unlock is off.', false);
  } catch (err) {
    e.target.checked = !want;
    setStatus('Could not save that change. ' + ((err && err.message) || ''), true);
  }
}

async function onChangeTimeout(e) {
  try {
    await setTimeoutSeconds(Number(e.target.value));
    setStatus('Lock timing saved.', false);
  } catch (err) {
    setStatus('Could not save that change. ' + ((err && err.message) || ''), true);
  }
}

async function onChangePin() {
  const ok = await verifyIdentity('Confirm it\'s you to change your PIN.');
  if (!ok) return;
  const s = getLockState();
  const saved = await askNewPin({
    title: 'Change your PIN',
    intro: 'Enter the new PIN twice. Your old PIN stops working as soon as this is saved.',
    defaultLength: s.pinLength || 4,
  }, (next) => changePin(next.pin, next.length));
  if (saved) setStatus('PIN changed.', false);
  await refresh();
}

export function initSecuritySettings() {
  const timeout = $('secTimeout');
  TIMEOUT_OPTIONS.forEach((o) => {
    const opt = document.createElement('option');
    opt.value = String(o.value);
    opt.textContent = o.label;
    timeout.appendChild(opt);
  });

  $('gearSecurity').addEventListener('click', () => {
    $('gearMenu').hidden = true;
    $('gearBtn').setAttribute('aria-expanded', 'false');
    openSecurity();
  });
  document.querySelectorAll('input[name="pinLen"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      const len = selectedLength();
      $('pinNew').value = '';
      $('pinConfirm').value = '';
      $('pinNew').maxLength = len;
      $('pinConfirm').maxLength = len;
    });
  });
  $('secEnable').addEventListener('change', onToggleLock);
  $('secBio').addEventListener('change', onToggleBiometric);
  $('secTimeout').addEventListener('change', onChangeTimeout);
  $('secChangePin').addEventListener('click', onChangePin);
  $('secClose').addEventListener('click', () => show('expenseApp'));
}
