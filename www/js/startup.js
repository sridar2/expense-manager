// First-launch setup. The current backend's auth_() must be enabled before this
// reachability test can be treated as proof that the supplied key is valid.
(() => {
  const setup = document.getElementById("connectionSetup");
  const app = document.getElementById("expenseApp");
  const urlInput = document.getElementById("apiUrlInput");
  const keyInput = document.getElementById("apiKeyInput");
  const testBtn = document.getElementById("testConnectionBtn");
  const saveBtn = document.getElementById("saveConnectionBtn");
  const cancelBtn = document.getElementById("cancelConnectionBtn");
  const status = document.getElementById("connectionStatus");
  let tested = false;
  let editing = false;

  const showSetup = (allowCancel) => {
    editing = allowCancel;
    tested = false;
    saveBtn.disabled = true;
    cancelBtn.hidden = !allowCancel;
    urlInput.value = API_URL || "";
    keyInput.value = API_KEY || "";
    status.textContent = "";
    status.className = "";
    setup.hidden = false;
    app.hidden = true;
    urlInput.focus();
  };
  const hideSetup = () => {
    setup.hidden = true;
    app.hidden = false;
  };
  const validUrl = (value) => {
    try {
      const u = new URL(value);
      return u.protocol === "https:" && u.hostname === "script.google.com" &&
        /^\/macros\/s\/[^/]+\/exec$/.test(u.pathname);
    } catch (_) { return false; }
  };

  if (isAppsScriptHost()) {
    setup.hidden = true;
    app.hidden = false;
  } else if (window.expensesConfigReady) {
    setup.hidden = true;
    app.hidden = false;
  } else {
    showSetup(false);
  }

  const invalidateTest = () => {
    tested = false;
    saveBtn.disabled = true;
    if (status.textContent) {
      status.className = "";
      status.textContent = "Settings changed. Test the connection again before saving.";
    }
  };
  urlInput.addEventListener("input", invalidateTest);
  keyInput.addEventListener("input", invalidateTest);

  testBtn.addEventListener("click", async () => {
    const url = urlInput.value.trim();
    const key = keyInput.value.trim();
    tested = false;
    saveBtn.disabled = true;
    status.className = "error";
    if (!validUrl(url)) {
      status.textContent = "Enter a valid Google Apps Script Web App URL ending in /exec.";
      return;
    }
    if (!key) {
      status.textContent = "Enter your API key.";
      return;
    }

    testBtn.disabled = true;
    testBtn.textContent = "Testing…";
    status.className = "";
    status.textContent = "Contacting your Google Sheet…";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      // Read-only call: confirms the endpoint responds. Server-side auth_()
      // must be implemented to ensure the key is actually being validated.
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ key, fn: "api_ping", args: [] }),
        signal: controller.signal
      });
      const result = await response.json();
      if (!response.ok || !result || result.ok !== true) {
        throw new Error((result && result.error) || "The server did not accept the request.");
      }
      tested = true;
      saveBtn.disabled = false;
      status.className = "success";
      status.textContent = "The Apps Script endpoint responded. You can save this connection. (API-key validation must be enabled in Code.gs.)";
    } catch (error) {
      status.className = "error";
      status.textContent = error && error.name === "AbortError"
        ? "Connection timed out. Check your internet connection and deployment URL."
        : (error && error.message) || "Could not connect. Check the URL and try again.";
    } finally {
      clearTimeout(timer);
      testBtn.disabled = false;
      testBtn.textContent = "Test connection";
    }
  });

  saveBtn.addEventListener("click", async () => {
    if (!tested) return;
    const url = urlInput.value.trim();
    const key = keyInput.value.trim();
    try {
      // Stores the key in the secure store first, then the URL. Falls back to an error if the device cannot store it.
      if (typeof window.expenseSaveConnection !== "function") throw new Error("secure storage is not available");
      await window.expenseSaveConnection(url, key);
    } catch (_) {
      status.className = "error";
      status.textContent = "This device could not store the API key securely. Connection not saved.";
      return;
    }
    API_URL = url;
    API_KEY = key;
    window.expensesConfigReady = true;
    window.location.reload();
  });

  cancelBtn.addEventListener("click", hideSetup);
  window.openExpenseConnectionSettings = () => showSetup(true);
})();
