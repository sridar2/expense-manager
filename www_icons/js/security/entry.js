// Bundle entry (built to www/js/security.bundle.js). Loaded before the app script so the lock is in place before the app starts.
import { initAuth } from './auth.js';
import { initSecuritySettings } from '../settings/security-settings.js';
import { saveConnection } from './api-key.js';

function start() {
  // The app script waits on window.expenseLock.whenUnlocked(), so startExpenseApp() does not run until the lock is passed.
  window.expenseLock = initAuth();
  // Used by the connection form: stores the API key securely and the URL in localStorage.
  window.expenseSaveConnection = saveConnection;
  initSecuritySettings();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start);
} else {
  start();
}
