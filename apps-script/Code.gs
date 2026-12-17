/**
 * Monthly Expenses: Apps Script backend.
 *
 * Small collections (categories, payments, recurring, events, settings) are one tab each.
 * Expenses are split into one tab per month, named expenses_YYYY-MM, so no single tab grows without limit.
 * Each tab: column A is the document id, column B the document as JSON, column C the time of the last change.
 *
 * Setup: create a Google Sheet, open Extensions > Apps Script, paste the files, run setup() once,
 * then Deploy > New deployment > Web app.
 * If you already have a single "expenses" tab from an earlier version, run migrateExpenses() once.
 */

// Store visits: one small row each in the 'captures' tab. Their pictures are files in a Drive folder, not in the sheet.
const COLLECTIONS = ['categories', 'payments', 'recurring', 'events', 'settings', 'captures'];
const CAPTURE_FOLDER_PROP = 'captureFolderId';
const EXPENSE_TAB_PREFIX = 'expenses_';
const LEGACY_EXPENSE_TAB = 'expenses';
const TIME_ZONE = 'Asia/Kolkata';

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Page')
    .setTitle('Monthly Expenses')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// ---- HTTP API for the GitHub Pages copy of the app ----
// The page sends { key, fn, args } as a POST. The key is set once in Project Settings > Script properties as APP_KEY.
// Only the functions listed here can be called over HTTP.
const API_FUNCTIONS = {
  api_getAll: api_getAll,
  api_get: api_get,
  api_add: api_add,
  api_set: api_set,
  api_setMany: api_setMany,
  api_create: api_create,
  api_update: api_update,
  api_delete: api_delete,
  api_addCapture: api_addCapture,
  api_getCapturePicture: api_getCapturePicture,
  api_ping: api_ping,
  api_batch: api_batch,
  api_buildReportPdf: api_buildReportPdf,
  api_setAlertStatus: api_setAlertStatus,
  api_gmailUnknown: api_gmailUnknown,
  api_addParserRule: api_addParserRule,
};

function doPost(e) {
  const started = Date.now();
  const reply = (obj) => ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
  let name = '(none)';
  let ok = false;
  let message = '';
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    name = String(body.fn || '(none)');
    const fn = API_FUNCTIONS[body.fn];
    if (!fn) { message = 'Unknown call'; return reply({ ok: false, error: 'Unknown call' }); }
    // The key goes first, as in every api_ function. Each one checks it.
    const value = fn.apply(null, [body.key].concat(Array.isArray(body.args) ? body.args : []));
    ok = true;
    return reply({ ok: true, value: value === undefined ? null : value });
  } catch (err) {
    message = String((err && err.message) || err);
    return reply({ ok: false, error: message });
  } finally {
    logCall_(name, Date.now() - started, ok, message);
  }
}

// Every call to the web app is written to the 'call_log' tab: when, which function, how long, and whether it worked.
// Keeps the latest 500 rows. A logging problem never stops the call itself.
const CALL_LOG_TAB = 'call_log';
const CALL_LOG_KEEP = 500;
function logCall_(name, ms, ok, message) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sh = ss.getSheetByName(CALL_LOG_TAB);
    if (!sh) {
      sh = ss.insertSheet(CALL_LOG_TAB);
      sh.getRange(1, 1, 1, 5).setValues([['When', 'Function', 'Milliseconds', 'Worked', 'Message']]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
    sh.appendRow([new Date(), name, ms, ok ? 'yes' : 'no', message || '']);
    const last = sh.getLastRow();
    if (last > CALL_LOG_KEEP + 100) sh.deleteRows(2, last - CALL_LOG_KEEP - 1);
  } catch (err) {
    Logger.log('call log skipped: ' + err);
  }
}

// Creates the collection tabs. Safe to run again. Month tabs are created as entries are added.
function setup() {
  COLLECTIONS.forEach((col) => tabFor_(col));
}

// Moves entries from the single legacy "expenses" tab into their month tabs. Run once.
function migrateExpenses() {
  return locked_(() => {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const legacy = ss.getSheetByName(LEGACY_EXPENSE_TAB);
    if (!legacy || legacy.getLastRow() < 2) return 'Nothing to move.';
    const rows = legacy.getRange(2, 1, legacy.getLastRow() - 1, 3).getValues();
    let moved = 0;
    rows.forEach((r) => {
      if (r[0] === '') return;
      tabFor_(EXPENSE_TAB_PREFIX + monthOf_(parse_(r[1]))).appendRow(r);
      moved += 1;
    });
    legacy.deleteRows(2, legacy.getLastRow() - 1);
    return 'Moved ' + moved + ' entries into month tabs.';
  });
}

// ---- Tabs ----

function tabFor_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, 3).setValues([['id', 'data', 'updatedAt']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    // Plain text so ids and JSON are stored exactly as written.
    sh.getRange('A:B').setNumberFormat('@');
  }
  return sh;
}

function isExpenseTab_(name) {
  return name === LEGACY_EXPENSE_TAB || /^expenses_\d{4}-\d{2}$/.test(name);
}

function expenseTabs_() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheets()
    .map((s) => s.getName())
    .filter(isExpenseTab_);
}

function collectionTab_(col) {
  if (COLLECTIONS.indexOf(col) < 0) throw new Error('Unknown collection: ' + col);
  return tabFor_(col);
}

// ---- Months ----

// The month an expense belongs to: its own month field, else the date, else this month.
function monthOf_(data) {
  const m = (data && (data.month || String(data.date || '').slice(0, 7))) || '';
  return /^\d{4}-\d{2}$/.test(m) ? m : Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM');
}

// Ids for expenses start with their month (for example 2026-11_ab12...), so the tab is known from the id.
function monthFromId_(id) {
  const m = String(id).match(/^(\d{4}-\d{2})/);
  return m ? m[1] : null;
}

// Where a new document goes. Expenses go to their month's tab, creating it if needed.
function homeTab_(col, id, data) {
  if (col !== 'expenses') return collectionTab_(col);
  return tabFor_(EXPENSE_TAB_PREFIX + (monthFromId_(id) || monthOf_(data)));
}

// Finds a document's row. Returns {sh, row} or null. Expenses look in the id's month tab first.
function locate_(col, id) {
  if (col !== 'expenses') {
    const sh = collectionTab_(col);
    const row = findRow_(sh, id);
    return row > 0 ? { sh: sh, row: row } : null;
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const names = expenseTabs_();
  const hint = monthFromId_(id) ? EXPENSE_TAB_PREFIX + monthFromId_(id) : null;
  const order = hint && names.indexOf(hint) >= 0 ? [hint] : [];
  names.forEach((n) => { if (order.indexOf(n) < 0) order.push(n); });
  for (const name of order) {
    const sh = ss.getSheetByName(name);
    const row = findRow_(sh, id);
    if (row > 0) return { sh: sh, row: row };
  }
  return null;
}

// ---- Rows ----

function parse_(text) {
  try {
    return JSON.parse(text || '{}');
  } catch (e) {
    return {};
  }
}

function findRow_(sh, id) {
  const last = sh.getLastRow();
  if (last < 2) return -1;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return -1;
}

function store_(sh, row, id, data) {
  sh.getRange(row, 1, 1, 3).setValues([[id, JSON.stringify(data), new Date()]]);
}

function readTab_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 2).getValues()
    .filter((r) => r[0] !== '')
    .map((r) => Object.assign({ id: String(r[0]) }, parse_(r[1])));
}

// Rows of gmail_alerts. Column C holds when a row was added or last changed.
// The parser_rules tab has named columns (not id and JSON), so each row is read by its headers.
function readParserRules_(sh) {
  if (!sh || sh.getLastRow() < 2) return [];
  const values = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  const head = values[0].map((h) => String(h).trim());
  const t = head.indexOf("template");
  const out = [];
  values.slice(1).forEach((r, i) => {
    if (t < 0 || String(r[t] || "").trim() === "") return;
    const row = { id: String(i + 2) };
    head.forEach((h, j) => { row[h] = r[j]; });
    out.push(row);
  });
  return out;
}

function readAlerts_(sh, since) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  const all = sh.getRange(2, 1, last - 1, 3).getValues()
    .filter((r) => r[0] !== "")
    .map((r) => ({
      stamp: r[2] instanceof Date ? r[2].getTime() : 0,
      row: Object.assign({ id: String(r[0]) }, parse_(r[1])),
    }));
  if (!since) return all.map((x) => x.row);
  // Changed since the last copy, plus every alert still pending: a missed one comes back on the next refresh.
  const from = Number(since) - 60000;
  return all.filter((x) => x.stamp >= from || x.row.status === "pending").map((x) => x.row);
}

function locked_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function newId_() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 20);
}

function putDoc_(col, id, data) {
  const found = locate_(col, id);
  if (found) {
    store_(found.sh, found.row, id, data);
  } else {
    homeTab_(col, id, data).appendRow([id, JSON.stringify(data), new Date()]);
  }
}

// ---- Calls from the page ----

// since (optional, ms): only the Gmail alerts changed after that time. The page keeps the rest from its copy.
function api_getAll(key, since) {
  auth_(key);
  const out = {};
  COLLECTIONS.forEach((col) => {
    out[col] = readTab_(collectionTab_(col));
  });
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  out.expenses = [];
  expenseTabs_().forEach((name) => {
    out.expenses = out.expenses.concat(readTab_(ss.getSheetByName(name)));
  });
  // Bank emails queued by Gmail.gs (created by syncGmailAlerts). Missing until the first sync.
  // Server time taken before reading, so the next call starts from here. A minute of overlap is harmless: rows are merged by id.
  out.gmailSyncAt = new Date().getTime();
  const gmailSh = ss.getSheetByName(GMAIL_ALERTS_TAB);
  out.gmailAlerts = gmailSh ? readAlerts_(gmailSh, since) : [];
  // Parsing rules (Gmail and SMS) from the parser_rules tab. The app keeps a copy in memory.
  out.parserRules = readParserRules_(ss.getSheetByName(PARSER_TAB));
  return out;
}

// Sets a bank alert's status in the gmail_alerts tab: 'pending', 'saved' or 'discarded'. Every phone shares it.
function api_setAlertStatus(key, id, status) {
  auth_(key);
  return locked_(() => {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(GMAIL_ALERTS_TAB);
    if (!sh) return false;
    const row = findRow_(sh, id);
    if (row < 0) return false;
    const data = parse_(sh.getRange(row, 2).getValue());
    data.status = status;
    sh.getRange(row, 2).setValue(JSON.stringify(data));
    sh.getRange(row, 3).setValue(new Date());
    return true;
  });
}

function api_get(key, col, id) {
  auth_(key);
  const found = locate_(col, id);
  return found ? parse_(found.sh.getRange(found.row, 2).getValue()) : null;
}

function api_add(key, col, data) {
  auth_(key);
  return locked_(() => {
    const id = col === 'expenses' ? monthOf_(data) + '_' + newId_() : newId_();
    homeTab_(col, id, data).appendRow([id, JSON.stringify(data), new Date()]);
    return id;
  });
}

function api_set(key, col, id, data) {
  auth_(key);
  return locked_(() => {
    putDoc_(col, id, data);
    return true;
  });
}

// Writes many documents in one call. items is [[collection, id, data], ...]
function api_setMany(key, items) {
  auth_(key);
  return locked_(() => {
    items.forEach((item) => putDoc_(item[0], item[1], item[2]));
    return true;
  });
}

// Creates the record only if no record with that id exists yet. An existing record is never overwritten.
function api_create(key, col, id, data) {
  auth_(key);
  return locked_(() => {
    if (locate_(col, id)) return false;
    homeTab_(col, id, data).appendRow([id, JSON.stringify(data), new Date()]);
    return true;
  });
}

// Merges the patch into the stored document. A null value is kept as null.
function api_update(key, col, id, patch) {
  auth_(key);
  return locked_(() => {
    const found = locate_(col, id);
    if (!found) throw new Error('Not found: ' + id);
    const current = parse_(found.sh.getRange(found.row, 2).getValue());
    Object.keys(patch).forEach((k) => {
      current[k] = patch[k];
    });
    store_(found.sh, found.row, id, current);
    return true;
  });
}

function api_delete(key, col, id) {
  auth_(key);
  return locked_(() => {
    const found = locate_(col, id);
    if (!found) return true;
    if (col === 'captures') {
      const fileId = parse_(found.sh.getRange(found.row, 2).getValue()).imageId;
      if (fileId) {
        try { DriveApp.getFileById(fileId).setTrashed(true); } catch (e) { /* already gone */ }
      }
    }
    found.sh.deleteRow(found.row);
    return true;
  });
}

// ---- Store visits ----

// The Drive folder for store pictures. Made once, then remembered.
function captureFolder_() {
  const props = PropertiesService.getScriptProperties();
  const saved = props.getProperty(CAPTURE_FOLDER_PROP);
  if (saved) {
    try { return DriveApp.getFolderById(saved); } catch (e) { /* deleted: make a new one */ }
  }
  const folder = DriveApp.createFolder('Expense store captures');
  props.setProperty(CAPTURE_FOLDER_PROP, folder.getId());
  return folder;
}

// Saves a store visit. The picture (a data URL, optional) goes to Drive; the sheet keeps only the small record.
function api_addCapture(key, id, data, picture) {
  auth_(key);
  return locked_(() => {
    if (locate_('captures', id)) return false;
    const doc = Object.assign({}, data);
    if (picture) {
      const m = /^data:(image\/[a-z]+);base64,(.*)$/.exec(picture);
      if (!m) throw new Error('Picture not understood');
      const blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], id + '.jpg');
      doc.imageId = captureFolder_().createFile(blob).getId();
    }
    homeTab_('captures', id, doc).appendRow([id, JSON.stringify(doc), new Date()]);
    return true;
  });
}

// Returns a visit's picture as a data URL, or null when it has none.
function api_getCapturePicture(key, id) {
  auth_(key);
  const found = locate_('captures', id);
  if (!found) return null;
  const fileId = parse_(found.sh.getRange(found.row, 2).getValue()).imageId;
  if (!fileId) return null;
  const blob = DriveApp.getFileById(fileId).getBlob();
  return 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
}

// Run once from the editor to approve Drive access.
function authorizeDrive() {
  DriveApp.getRootFolder();
}

function auth_(key) {
  const expectedKey = PropertiesService
    .getScriptProperties()
    .getProperty("APP_API_KEY");

  if (!expectedKey || !key) {
    throw new Error("Unauthorized: missing API key");
  }

  if (key !== expectedKey) {
    throw new Error("Unauthorized: invalid API key");
  }
}

function api_ping(key) {
  auth_(key);

  return {
    success: true,
    message: "Connection successful",
    timestamp: new Date().toISOString()
  };
}

// Runs several queued changes in one request, in order. Each change reports its own result.
// Runs several queued changes in one request, in order. Each change reports its own result.
function api_batch(key, ops) {
  auth_(key);
  return ops.map(function (op) {
    try {
      var fn = API_FUNCTIONS[op.fn];
      if (typeof fn !== 'function') throw new Error('Unknown call: ' + op.fn);
      fn.apply(null, [key].concat(op.args));
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });
}
// ---- Monthly report PDF. The app sends the figures; this only lays them out and exports the PDF. ----
// No balance or total rules here: every number comes from the app. This keeps one set of rules.

const RPT_MONEY = '"₹"#,##0';
const RPT_PCT = '0%';

// Builds a temporary spreadsheet with the report, exports its tab as PDF, and deletes the temporary file.
// Returns the PDF as base64 text.
function api_buildReportPdf(key, p) {
  auth_(key);
  if (!p || !p.month) throw new Error('No month given');
  const ss = SpreadsheetApp.create('Expense report ' + p.month);
  try {
    const sh = ss.getSheets()[0];
    sh.setName('Report');
    layoutReport_(sh, p);
    SpreadsheetApp.flush();
    const url = 'https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export'
      + '?format=pdf&size=A4&portrait=true&fitw=true&gridlines=false'
      + '&printtitle=false&sheetnames=false&pagenumbers=true&gid=' + sh.getSheetId();
    const resp = UrlFetchApp.fetch(url, {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
    });
    if (resp.getResponseCode() !== 200) throw new Error('PDF export failed (' + resp.getResponseCode() + ')');
    return Utilities.base64Encode(resp.getBlob().getBytes());
  } finally {
    DriveApp.getFileById(ss.getId()).setTrashed(true);
  }
}

// Writes the rows, formats them, and adds the charts. Only sections the app switched on are written.
function layoutReport_(sh, p) {
  [300, 120, 240, 120, 120].forEach((w, i) => sh.setColumnWidth(i + 1, w));
  sh.setHiddenGridlines(true);

  const rows = [];
  const charts = [];
  // kind: title, head, colhead, row, note, chart (blank space reserved for a chart).
  // fmts: number format per column index (0 = column A).
  const add = (vals, kind, fmts) => rows.push({
    v: [vals[0] == null ? '' : vals[0], vals[1] == null ? '' : vals[1], vals[2] == null ? '' : vals[2],
        vals[3] == null ? '' : vals[3], vals[4] == null ? '' : vals[4]],
    kind: kind || 'row',
    fmts: fmts || [],
  });
  const head = (title) => { add([], 'gap'); add([title], 'head'); };
  const colHead = (vals) => add(vals, 'colhead');
  // A table of name, amount and share of the total. Returns where its data rows are.
  const table = (list, total, caption) => {
    colHead([caption, 'Amount', 'Share']);
    const first = rows.length + 1;
    list.forEach((x) => add([x.name, Number(x.amount || 0), total > 0 ? Number(x.amount || 0) / total : 0], 'row', ['', RPT_MONEY, RPT_PCT]));
    return { first: first, n: list.length, lastCol: 2 };
  };
  // Reserves space under a table and records the chart to place there.
  const chartSpace = (type, t, title) => {
    if (!t || !t.n) return;
    const slot = rows.length + 1;
    for (let i = 0; i < 16; i++) add([], 'chart');
    charts.push({ type: type, first: t.first, n: t.n, lastCol: t.lastCol, slot: slot, title: title });
  };

  add(['Expense report: ' + p.monthLabel], 'title');
  add(['Made ' + String(p.generatedAt || '').slice(0, 10) + ' from the expense sheet'], 'note');

  if (p.include && p.include.summary) {
    head('Summary');
    colHead(['Account', 'Balance or owed', 'Note']);
    (p.balances || []).forEach((b) => add([b.name, Number(b.amount || 0), b.sub || ''], 'row', ['', RPT_MONEY]));
    add(['Total spent', Number(p.spent || 0)], 'row', ['', RPT_MONEY]);
    add(['Total credits', Number(p.received || 0)], 'row', ['', RPT_MONEY]);
    add(['Net (credits less spent)', Number(p.net || 0)], 'row', ['', RPT_MONEY]);
    add(['Still due', Number(p.dueTotal || 0), (p.dueCount || 0) + ' bills not yet paid'], 'row', ['', RPT_MONEY]);
    add(['Balances are as of today.'], 'note');
  }

  if (p.include && p.include.entries) {
    head('Entries (' + (p.entries || []).length + ')');
    colHead(['Date · name', 'Amount', 'Paid via or between', 'Type']);
    if (!(p.entries || []).length) add(['No paid entries this month.'], 'note');
    (p.entries || []).forEach((e) => add([e.date + ' · ' + e.name, Number(e.amount || 0), e.via || '', e.kind], 'row', ['', RPT_MONEY]));
  }

  if (p.include && p.include.credit) {
    head('Credit charts');
    if (!(p.creditKinds || []).length) add(['No credits this month.'], 'note');
    else {
      const kinds = table(p.creditKinds, Number(p.received || 0), 'By kind');
      chartSpace('pie', kinds, 'Income by kind');
      const ins = table(p.creditIn || [], Number(p.received || 0), 'Received in');
      chartSpace('bar', ins, 'Received in');
    }
  }

  if (p.include && p.include.merch) {
    head('Top merchants');
    if (!(p.merchants || []).length) add(['No merchants recorded this month.'], 'note');
    else table(p.merchants, Number(p.spent || 0), 'Merchant');
  }

  if (p.include && p.include.pie) {
    head('Expense categories');
    if (!(p.categories || []).length) add(['No category spending this month.'], 'note');
    else chartSpace('pie', table(p.categories, Number(p.spent || 0), 'Category'), 'Spending by category');
  }

  if (p.include && p.include.budget) {
    head('Budget utilisation');
    if (!(p.budgets || []).length) add(['No budgets set for categories.'], 'note');
    else {
      colHead(['Category', 'Spent', 'Budget', 'Used']);
      const first = rows.length + 1;
      p.budgets.forEach((b) => {
        const spent = Number(b.spent || 0), limit = Number(b.limit || 0);
        add([b.name, spent, limit, limit > 0 ? spent / limit : 0], 'row', ['', RPT_MONEY, RPT_MONEY, RPT_PCT]);
      });
      chartSpace('bar', { first: first, n: p.budgets.length, lastCol: 3 }, 'Spent against budget');
    }
  }

  if (p.include && p.include.transfers) {
    head('Transfers (' + (p.transfers || []).length + ')');
    if (!(p.transfers || []).length) add(['No transfers this month.'], 'note');
    (p.transfers || []).forEach((t) => add([t.date + ' · ' + t.name, Number(t.amount || 0), t.from + ' → ' + t.to], 'row', ['', RPT_MONEY]));
  }

  if (p.include && p.include.sources) {
    const sources = sourceCounts_(p.month);
    const total = sources.reduce((t, s) => t + s.count, 0);
    head('Entry sources (' + total + ' entries)');
    colHead(['Source', 'Entries']);
    if (!sources.length) add(['No entries in the sheet this month.'], 'note');
    sources.forEach((s) => add([s.name, s.count], 'row', ['', '#,##0']));
    add(['Direct in sheet: typed into the sheet, or saved before device tags. Unreadable: rows the app cannot read.'], 'note');
  }

  if (p.skipped) add([p.skipped + ' skipped this month (not counted).'], 'note');

  // Write all rows at once, then style them.
  const data = rows.map((r) => r.v);
  sh.getRange(1, 1, data.length, 5).setValues(data).setVerticalAlignment('middle');
  rows.forEach((r, i) => {
    const row = i + 1;
    const rg = sh.getRange(row, 1, 1, 5);
    if (r.kind === 'title') rg.setFontSize(16).setFontWeight('bold');
    else if (r.kind === 'head') rg.setFontSize(12).setFontWeight('bold').setBackground('#e6efe9').setFontColor('#1f5d3a');
    else if (r.kind === 'colhead') rg.setFontWeight('bold').setFontColor('#5f6b64');
    else if (r.kind === 'note') rg.setFontColor('#6b7280').setFontSize(10);
    r.fmts.forEach((f, c) => { if (f) sh.getRange(row, c + 1).setNumberFormat(f); });
  });

  // Charts sit in the space reserved under each table. A chart that fails must not stop the PDF.
  charts.forEach((c) => {
    try {
      const range = sh.getRange(c.first, 1, c.n, c.lastCol);
      const chart = sh.newChart()
        .setChartType(c.type === 'pie' ? Charts.ChartType.PIE : Charts.ChartType.BAR)
        .addRange(range)
        .setPosition(c.slot, 1, 0, 0)
        .setOption('title', c.title)
        .setOption('width', 560)
        .setOption('height', 300)
        .build();
      sh.insertChart(chart);
    } catch (e) {
      // Left out: the tables above still show the figures.
    }
  });
}

// ---- Entry sources for the monthly report: how many entries each phone (tag) added, plus untagged and unreadable rows. ----

const SOURCE_UNTAGGED = 'Direct in sheet';
const SOURCE_BAD = 'Unreadable';

// One month's expense rows, each with its parsed data (null when the row cannot be read).
function rowsOfMonth_(month) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(EXPENSE_TAB_PREFIX + month);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues()
    .filter((r) => r[0] !== '')
    .map((r) => {
      let data = null;
      try { data = JSON.parse(r[1]); } catch (e) { data = null; }
      return data && typeof data === 'object' ? data : null;
    });
}

// Counts a month's entries by the tag that saved them. Untagged and unreadable rows get their own lines.
function sourceCounts_(month) {
  const counts = {};
  rowsOfMonth_(month).forEach((d) => {
    const name = !d ? SOURCE_BAD : (d.by ? String(d.by) : SOURCE_UNTAGGED);
    counts[name] = (counts[name] || 0) + 1;
  });
  return Object.keys(counts)
    .map((name) => ({ name: name, count: counts[name] }))
    .sort((a, b) => (a.name === SOURCE_BAD) - (b.name === SOURCE_BAD) || b.count - a.count);
}
