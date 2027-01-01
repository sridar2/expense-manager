// Runtime connection settings. Packaged APKs start with no URL or key.
let API_URL = "";
let API_KEY = "";
const CONFIG_STORE = "expenses.connection.v1";
const isAppsScriptHost = () => typeof google !== "undefined" && !!google.script && !!google.script.run;
// The API key is kept in the device's secure store (see js/security). The security bundle loads it into API_KEY
// through expenseSetApiKey before the app starts. An older plain-text key in this config is still read here once,
// and the security bundle moves it out.
window.expenseSetApiKey = (k) => { API_KEY = k; };

// Who made an entry: a name typed once on this phone, plus the phone model. Saved with each new entry as "by".
const WHO_KEY = "expenses.who.v1";
window.readWho = () => { try { return JSON.parse(localStorage.getItem(WHO_KEY) || "null"); } catch (e) { return null; } };
window.phoneModel = () => {
  // The Android app asks the system. The user agent is only a fallback for a plain browser.
  try { if (window.PhoneInfo) return window.PhoneInfo.model(); } catch (e) { /* use the fallback */ }
  const m = /Android [\d.]+; ([^;)]+?)(?: Build|\))/.exec(navigator.userAgent || "");
  return m ? m[1].trim() : "Phone";
};
window.saveWho = (name) => {
  const who = { name: name.trim(), model: window.phoneModel() };
  try { localStorage.setItem(WHO_KEY, JSON.stringify(who)); } catch (e) { /* kept for this session only */ }
  return who;
};
window.myTag = () => {
  const w = window.readWho();
  // The model is read fresh, so a name saved by an older version does not keep showing "Phone".
  return w && w.name ? `${w.name} · ${window.phoneModel()}` : "";
};
function loadConnectionConfig() {
  if (isAppsScriptHost()) return true;
  try {
    const saved = JSON.parse(localStorage.getItem(CONFIG_STORE) || "null");
    if (saved && typeof saved.url === "string") {
      API_URL = saved.url.trim();
      if (typeof saved.key === "string" && saved.key) API_KEY = saved.key;
      return !!(API_URL && (API_KEY || saved.keyStored === true));
    }
  } catch (_) {}
  return false;
}
window.expensesConfigReady = isAppsScriptHost() || loadConnectionConfig();
// Stands in for the artifact database. Reads and writes go to the Apps Script backend (Code.gs).
// Each collection is kept in memory and refreshed after writes and every 20 seconds.
function makeDb(report) {
  // Inside Apps Script, calls go through google.script.run. On GitHub Pages (API_URL set), they go over HTTP to the web app.
  const useHttp = !!API_URL;
  if (!useHttp && (typeof google === "undefined" || !google.script || !google.script.run)) return null;
  // Keep local cache and queued writes separate for each spreadsheet deployment.
  const endpointTag = API_URL ? encodeURIComponent(API_URL) : "apps-script";
  const CACHE_KEY = "expenses.cache.v1." + endpointTag;
  const OUTBOX_KEY = "expenses.outbox.v1." + endpointTag;
  const SYNC_MS = 60000;
  const cache = {};
  const listeners = {};
  let loaded = false;
  let lastError = "";
  let lastSync = 0;
  let flushing = false;
  let changes = 0; // counts changes made on this phone, to spot a download that started before one
  let reported = false;

  // Storage can be blocked in some browser views. Then the page still works, but nothing is kept after a reload.
  let storageOk = true;
  const readStore = (key) => {
    try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { storageOk = false; return null; }
  };
  const writeStore = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { storageOk = false; }
  };

  // The last copy of the data and the changes not yet sent are kept on this device.
  const saved = readStore(CACHE_KEY);
  if (saved && typeof saved === "object") {
    Object.keys(saved).forEach((k) => { cache[k] = saved[k]; });
    loaded = Object.keys(saved).length > 0;
  }
  let outbox = readStore(OUTBOX_KEY);
  if (!Array.isArray(outbox)) outbox = [];
  if (!storageOk) loaded = false;

  // Written straight away, so closing the page at once cannot lose a change.
  const saveCache = () => writeStore(CACHE_KEY, cache);
  const saveOutbox = () => writeStore(OUTBOX_KEY, outbox);
  const online = () => navigator.onLine !== false;

  const say = () => {
    if (!report) return;
    if (!storageOk) {
      report("This browser view does not keep a saved copy, so the list loads from the sheet each time.", true);
      reported = true;
      return;
    }
    const n = outbox.length;
    if (n && !online()) {
      report(`Offline. ${n} change${n === 1 ? "" : "s"} saved on this device, and will be sent when you are back online.`, true);
      reported = true;
    } else if (n) {
            report(`Sending ${n} change${n === 1 ? "" : "s"}…${lastError ? " Last error: " + lastError : ""}`);
      reported = true;
    } else if (reported) {
      report("");
      reported = false;
    }
  };

  // Calls to the sheet fail after 25 seconds, so a poor connection cannot leave the page waiting forever.
  // The PDF report is slow to build on the server, so it gets a longer wait than other calls.
  const waitFor = (fn) => (fn === "api_buildReportPdf" ? 150000 : 25000);
  const callScript = (fn, ...args) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("No answer from the sheet")), waitFor(fn));
    google.script.run
      .withSuccessHandler((v) => { clearTimeout(timer); resolve(v); })
      .withFailureHandler((e) => { clearTimeout(timer); reject(new Error((e && e.message) || "Server error")); })[fn](...args);
  });
  // The key is loaded from the device's connection configuration.
  const accessKey = () => API_KEY;
  const forgetKey = () => {
    try { localStorage.removeItem(CONFIG_STORE); } catch (e) { /* nothing to remove */ }
    API_URL = "";
    API_KEY = "";
    window.location.reload();
  };
  const callHttp = async (fn, ...args) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), waitFor(fn));
    let res;
    try {
      // Plain text body, so the browser sends no preflight check. The web app answers with JSON.
      res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ key: accessKey(), fn, args }),
        signal: ctrl.signal,
      });
    } catch (e) {
      // Shows the browser's reason (for example "Failed to fetch" or an aborted request), so it can be traced.
      throw new Error("No answer from the sheet (" + (e && e.name === "AbortError" ? "timed out" : (e && e.message) || "network error") + ")");
    } finally {
      clearTimeout(timer);
    }
    let body;
    try { body = await res.json(); } catch (e) { throw new Error("Server error"); }
    if (!body.ok) {
      if (body.error === "bad key") forgetKey();
      throw new Error(body.error === "bad key" ? "Access key not accepted. Reload and enter it again." : body.error || "Server error");
    }
    return body.value;
  };
  // Inside Apps Script the key is passed as the first argument; over HTTP it travels in the body.
  // The key is restored from secure storage a moment after start. A call made before then would reach the sheet without it.
  const call = (fn, ...args) => {
    if (!isAppsScriptHost() && !accessKey()) return Promise.reject(new Error("Still starting. The key is loading."));
    return useHttp ? callHttp(fn, ...args) : callScript(fn, accessKey(), ...args);
  };
  window.callApi = (fn, ...args) => call(fn, ...args);

  const strip = (d) => { const o = { ...d }; delete o.id; return o; };
  const docsOf = (name) => (cache[name] || []).map((d) => ({ id: d.id, exists: true, data: () => strip(d) }));
  const emit = (name) => (listeners[name] || []).forEach((cb) => cb({ docs: docsOf(name) }));
  const emitAll = () => Object.keys(listeners).forEach(emit);
  const putLocal = (name, id, data) => {
    cache[name] = [...(cache[name] || []).filter((d) => d.id !== id), { id, ...data }];
    emit(name);
    saveCache();
  };
  const dropLocal = (name, id) => {
    cache[name] = (cache[name] || []).filter((d) => d.id !== id);
    emit(name);
    saveCache();
  };

    const FAILED_KEY = "expenses.failed.v1." + endpointTag;
  // A dropped connection keeps the item in the queue. A refusal from the sheet moves it aside.
  const isNetworkError = (e) => /No answer|Failed to fetch|timed out|network/i.test((e && e.message) || "");
    // Sends queued changes in groups, one request per group, so a delete does not wait for each earlier change.
  const BATCH = 1;
      const flush = async () => {
    if (flushing) return;
    flushing = true;
    try {
      while (outbox.length && online()) {
        const op = outbox[0];
        try {
          await call(op.fn, ...op.args);
          lastError = "";
        } catch (e) {
          if (isNetworkError(e)) {
            lastError = (e && e.message) || "Network error";
            setTimeout(flush, 5000); // try again in 5 seconds
            break;
          }
          const failed = readStore(FAILED_KEY) || [];
          failed.push({ fn: op.fn, error: (e && e.message) || "Server error", at: Date.now() });
          writeStore(FAILED_KEY, failed);
          lastError = (e && e.message) || "Server error";
        }
        outbox.shift();
        saveOutbox();
        say();
      }
    } finally {
      flushing = false;
      say();
    }
  };


  // Reads the whole list from the sheet. Skipped while changes are still waiting, so they are not overwritten.
  let keyWaits = 0;
  const refresh = async () => {
    if (!isAppsScriptHost() && !accessKey() && keyWaits < 30) { keyWaits += 1; setTimeout(refresh, 1000); return; }
    if (outbox.length) await flush();
    if (outbox.length || !online()) return;
    try {
      // Only Gmail alerts changed since the last copy are downloaded; the rest of the copy is kept.
      // One full copy after the sheet cleanup (so deleted alerts leave the phone), then only changes, as before.
      const FULL_KEY = "expenses.gmailFullCopy.v1";
      let fullDone = false;
      try { fullDone = localStorage.getItem(FULL_KEY) === "1"; } catch (e) { fullDone = true; }
      const since = fullDone ? (cache.gmailSyncAt || 0) : 0;
      const before = changes;
      const all = await call("api_getAll", since || undefined);
      if (outbox.length) return;
      // A change was made and sent while this copy was downloading, so the copy may not have it. Read again.
      if (changes !== before) { setTimeout(refresh, 1000); return; }
      if (since && Array.isArray(all.gmailAlerts)) {
        const byId = new Map((cache.gmailAlerts || []).map((a) => [String(a.id), a]));
        all.gmailAlerts.forEach((a) => byId.set(String(a.id), a));
        all.gmailAlerts = [...byId.values()];
      }
      Object.keys(all).forEach((name) => { cache[name] = all[name]; });
      if (!fullDone) { try { localStorage.setItem("expenses.gmailFullCopy.v1", "1"); } catch (e) { /* the full copy repeats next time */ } }
      loaded = true;
      lastError = "";
      lastSync = Date.now();
      emitAll();
      if (window.__redrawAlerts) window.__redrawAlerts();
      saveCache();
      // Refresh also looks for new bank SMS, not only the sheet.
      if (window.__smsAutoCheck) window.__smsAutoCheck();
    } catch (e) {
      lastError = (e && e.message) || "Server error";
    }
    say();
  };

  const enqueue = (fn, args) => {
    changes += 1;
    outbox.push({ fn, args });
    saveOutbox();
    say();
    flush();
  };

  // Ids are made on the device, so a change made offline can be sent later without creating a duplicate.
  const newId = (name, data) => {
    const rand = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
    if (name !== "expenses") return rand;
    const m = data.month || String(data.date || "").slice(0, 7);
    const now = new Date();
    const month = /^\d{4}-\d{2}$/.test(m) ? m : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    return `${month}_${rand}`;
  };

  // Shows the copy on the device at once, then sends the change.
  const docRef = (name, id) => ({
    id,
    get: async () => {
      if (!online() || loaded) {
        const hit = (cache[name] || []).find((d) => d.id === id);
        return { exists: !!hit, id, data: () => (hit ? strip(hit) : null) };
      }
      const data = await call("api_get", name, id);
      return { exists: data !== null, id, data: () => data };
    },
    set: async (data) => {
      putLocal(name, id, data);
      enqueue("api_set", [name, id, data]);
      return { id };
    },
    // Creates the record only if it is not already in the sheet. Used for recurring bills so a paid bill is never reset to due.
    create: async (data) => {
      if ((!online() || loaded) && (cache[name] || []).some((d) => d.id === id)) return false;
      putLocal(name, id, data);
      enqueue("api_create", [name, id, data]);
      return true;
    },
    update: async (patch) => {
      const current = (cache[name] || []).find((d) => d.id === id) || { id };
      putLocal(name, id, { ...strip(current), ...patch });
      enqueue("api_update", [name, id, patch]);
      return { id };
    },
    delete: async () => {
      dropLocal(name, id);
      enqueue("api_delete", [name, id]);
      return true;
    },
  });

  const colRef = (name) => ({
    doc: (id) => docRef(name, id),
    add: async (data) => {
      const id = newId(name, data);
      putLocal(name, id, data);
      enqueue("api_set", [name, id, data]);
      return { id };
    },
    onSnapshot: (cb) => {
      (listeners[name] = listeners[name] || []).push(cb);
      if (loaded) cb({ docs: docsOf(name) });
      return () => {};
    },
  });

  // Ready from the saved copy at once. The sheet refresh runs in the background.
  refresh();
  setInterval(refresh, SYNC_MS);
  window.addEventListener("online", () => refresh());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastSync > 30000) refresh();
  });

  return {
    seedMany: async (items) => {
      items.forEach((item) => putLocal(item[0], item[1], item[2]));
      enqueue("api_setMany", [items]);
      return true;
    },
    get lastError() { return lastError; },
    get lastSync() { return lastSync; },
    get pending() { return outbox.length; },
    // Reads the whole list from the sheet now (the refresh button).
    sync() { return refresh(); },
    // Reads every Gmail alert from the sheet again, not only the changes (the sync alerts button).
    forceGmailSync() {
      try { localStorage.removeItem("expenses.gmailFullCopy.v1"); } catch (e) { /* the next refresh still reads all */ }
      cache.gmailSyncAt = 0;
      return refresh();
    },
    // Saves a bank alert's status ('saved' or 'discarded') in the sheet, so every phone shares it.
    setAlertStatus(id, status) {
      // A saved or discarded alert leaves this phone's copy at once; the sheet deletes its row.
      if (status === "saved" || status === "discarded") {
        cache.gmailAlerts = (cache.gmailAlerts || []).filter((a) => String(a.id) !== String(id));
        emitAll();
      }
      enqueue("api_setAlertStatus", [id, status]);
    },
    // Rules: scan Gmail for unread money messages, and save a rule to the sheet (both wait for the server).
    scanGmail() { return call("api_gmailUnknown"); },
    saveRule(row) { return call("api_addParserRule", row); },
    // Bank emails queued in the sheet by Gmail.gs (the gmail_alerts tab), as last read.
    gmailAlerts() { return cache.gmailAlerts || []; },
    parserRules() { return cache.parserRules || []; },
    // The saved entries as last read from the sheet, for matching alerts against.
    savedEntries() { return cache.expenses || []; },
    // The entry-source choice lives in the settings tab (id as given), so every phone and Gmail.gs share it.
    setting(id) { return (cache.settings || []).find((d) => d.id === id) || null; },
    owed() { return (cache.settings || []).filter((d) => String(d.id).startsWith("owed-")).map((d) => ({ ...d, id: String(d.id).slice(5) })); },
    setOwed(id, data) { this.setSetting("owed-" + id, data); },
    setSetting(id, data) {
      cache.settings = (cache.settings || []).filter((d) => d.id !== id).concat([{ id, ...data }]);
      enqueue("api_set", ["settings", id, data]);
    },
    collection: (name) => colRef(name),
    doc: (path) => {
      const i = path.lastIndexOf("/");
      return docRef(path.slice(0, i), path.slice(i + 1));
    },
    // A store visit: the small record goes to the sheet, the picture goes to Drive. Same queue as other changes.
    addCapture: async (id, data, picture) => {
      const doc = { ...data, by: window.myTag(), hasPicture: !!picture };
      putLocal("captures", id, doc);
      enqueue("api_addCapture", [id, doc, picture || null]);
      return { id };
    },
    pictureOf: (id) => call("api_getCapturePicture", id),
  };
}
// Joins several picked photos into one picture, one under another, 1200 px wide.
const readAsDataURL = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = reject;
  r.readAsDataURL(file);
});
const loadImage = (src) => new Promise((resolve, reject) => {
  const im = new Image();
  im.onload = () => resolve(im);
  im.onerror = reject;
  im.src = src;
});
const joinPictures = async (files) => {
  const W = 1200;
  const parts = [];
  for (const f of files) {
    const im = await loadImage(await readAsDataURL(f));
    parts.push({ im, h: Math.round(im.height * W / im.width) });
  }
  const H = parts.reduce((sum, p) => sum + p.h, 0);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  let y = 0;
  for (const p of parts) {
    ctx.drawImage(p.im, 0, y, W, p.h);
    y += p.h;
  }
  return canvas.toDataURL("image/jpeg", 0.8);
};
