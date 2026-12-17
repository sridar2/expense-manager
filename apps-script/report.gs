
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
