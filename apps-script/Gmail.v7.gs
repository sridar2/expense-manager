/**
 * Gmail bank alerts (option 1: the owner's mailbox).
 *
 * syncGmailAlerts() runs once an hour. It skips night hours, reads new bank emails,
 * and either drops an email whose payment is already saved (by transaction ID, or by
 * amount, date and account) or queues it in the 'gmail_alerts' tab for review in the app.
 * Each email is recorded in the 'gmail_seen' tab, so it is never handled twice.
 *
 * Setup: paste this file next to Code.gs, run installGmailTriggers() once, and approve Gmail access.
 */

// Matches by the wording of the alert, so forwarded or relabelled copies are found too. Parsing still checks the text.
// Only mail on or after this date is read, so old alerts are not added. Change it to start from another day.
const GMAIL_START_DATE = '2026/12/10';
// The start date can be changed in the app (Bank alerts page); it is saved in the settings tab as 'gmailStart'.
function gmailStartDate_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('settings');
  const row = sh ? readTab_(sh).find((r) => r.id === 'gmailStart') : null;
  const v = row ? String(row.value || '').trim() : '';
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.replace(/-/g, '/') : GMAIL_START_DATE;
}

function gmailQuery_() {
  return '("spent on your SBI Credit Card" OR "is debited from your account ending" OR "credited to your HDFC Bank account" OR "debited from account" OR "UPI txn" OR "debited from HDFC Bank Account" OR "debited from your HDFC Bank Credit Card") after:' + gmailStartDate_();
}
const GMAIL_ALERTS_TAB = 'gmail_alerts';
const GMAIL_MAX_THREADS = 50;
const GMAIL_ACTIVE_FROM_HOUR = 7;   // no reads before 7:00
const GMAIL_ACTIVE_TO_HOUR = 23;    // no reads from 23:00

// ---- Parsing (pure: no sheet or Gmail calls, so it can be tested in Node) ----

const GMAIL_RULES = [
  {
    // HDFC: a balance update. Not an expense or income, so the sync skips it. Kept for later use.
    from: /alerts@hdfcbank\.bank\.in/i,
    re: /Available balance in your account ending XX(\d{4}) is Rs\.?\s*(?:INR\s*)?([\d,]+(?:\.\d+)?) as on (\d{2})-([A-Za-z]{3})-(\d{2})/i,
    fields: (m) => ({
      kind: 'balance', bank: 'HDFC Bank', account: 'bank', amount: gmailAmount_(m[2]), last4: m[1],
      merchant: '', date: '20' + m[5] + '-' + String(GMAIL_MONTHS[m[4].toLowerCase()]).padStart(2, '0') + '-' + m[3], ref: null,
    }),
  },
  {
    // HDFC: an ATM cash withdrawal on a debit card. The sync treats it as a cash withdrawal, not an expense.
    from: /alerts@hdfcbank\.bank\.in/i,
    re: /Debit Card ending (\d{4}) for ATM withdrawal for Rs\.?\s*([\d,]+(?:\.\d+)?) in (.+?) on (\d{2}-\d{2}-\d{4})/i,
    fields: (m) => ({
      kind: 'debit', bank: 'HDFC Bank', account: 'bank', amount: gmailAmount_(m[2]), last4: m[1],
      merchant: 'ATM withdrawal ' + m[3].trim(), date: gmailDate4_(m[4]), ref: null, atm: true,
    }),
  },
  {
    // HDFC: a debit from a bank account to a mandate payee (for example a clearing corporation, with a UMRN).
    from: /alerts@hdfcbank\.bank\.in/i,
    re: /Rs\.\s*([\d,]+(?:\.\d+)?) has been debited from HDFC Bank Account Number X+(\d{4}) towards (.+?) with UMRN (\w+) on (\d{1,2}-[A-Za-z]{3}-\d{4})/i,
    fields: (m) => ({
      kind: 'debit', bank: 'HDFC Bank', account: 'bank', amount: gmailAmount_(m[1]), last4: m[2],
      merchant: m[3].trim(), date: gmailLongDate_(m[5]), ref: null,
    }),
  },
  {
    // HDFC: a card spend on a credit card ending in the given digits.
    from: /alerts@hdfcbank\.bank\.in/i,
    re: /Rs\.?\s*([\d,]+(?:\.\d+)?) has been debited from your HDFC Bank Credit Card ending (\d{4}) towards (.+?) on (\d{1,2} [A-Za-z]{3}, \d{4})/i,
    fields: (m) => ({
      kind: 'debit', bank: 'HDFC Bank', account: 'credit', amount: gmailAmount_(m[1]), last4: m[2],
      merchant: m[3].trim(), date: gmailLongDate_(m[4]), ref: null,
    }),
  },
  {
    // HDFC: money received into a bank account by UPI.
    from: /alerts@hdfcbank\.bank\.in/i,
    re: /Rs\.\s*([\d,]+(?:\.\d+)?) has been successfully credited to your HDFC Bank account ending in (\d{4})\..*?Sender:\s*(.+?)\s*\(VPA.*?Reference No\.?:\s*(\d+)/i,
    fields: (m, body) => {
      const d = (body.match(/Date:\s*(\d{2}-\d{2}-\d{2})/) || [])[1];
      return {
        kind: 'credit', bank: 'HDFC Bank', account: 'bank', amount: gmailAmount_(m[1]), last4: m[2],
        merchant: m[3].trim(), date: d ? gmailDate_(d) : null, ref: m[4],
      };
    },
  },
  {
    // HDFC: a UPI transfer from a bank account to another account (the payee is hidden).
    from: /alerts@hdfcbank\.bank\.in/i,
    re: /Rs\.\s*([\d,]+(?:\.\d+)?) has been debited from account (\d{4}) to account .*? on (\d{2}-\d{2}-\d{2})\.\s*Your UPI transaction reference number is (\d+)/i,
    fields: (m) => ({
      kind: 'debit', bank: 'HDFC Bank', account: 'bank', amount: gmailAmount_(m[1]), last4: m[2],
      merchant: 'UPI transfer', date: gmailDate_(m[3]), ref: m[4],
    }),
  },
  {
    // SBI Card: a spend on a credit card.
    from: /onlinesbicard@sbicard\.com/i,
    re: /Rs\.\s*([\d,]+(?:\.\d+)?)\s+spent on your SBI Credit Card ending with (\d{4}) at (.+?) on (\d{2}-\d{2}-\d{2}) via (.+?) \(Ref No\.\s*(\w+)\)/i,
    fields: (m) => ({
      kind: 'debit', bank: 'SBI Card', account: 'credit', amount: gmailAmount_(m[1]), last4: m[2],
      merchant: m[3].trim(), date: gmailDate_(m[4]), ref: m[6],
    }),
  },
  {
    // HDFC: money leaves a bank account for a UPI payment.
    from: /alerts@hdfcbank\.bank\.in/i,
    re: /Rs\.\s*([\d,]+(?:\.\d+)?)\s+is debited from your account ending (\d{4}) towards (.+?) on (\d{2}-\d{2}-\d{2})\./i,
    fields: (m, body) => {
      const payee = m[3].trim();
      const ref = (body.match(/reference no\.?:?\s*(\d+)/i) || [])[1] || null;
      return {
        kind: 'debit', bank: 'HDFC Bank', account: 'bank', amount: gmailAmount_(m[1]), last4: m[2],
        merchant: (payee.match(/\(([^)]+)\)\s*$/) || [])[1] || payee, date: gmailDate_(m[4]), ref,
      };
    },
  },
];

// Apps Script's plain text can leave out the alert sentence for HTML-only mails, so the HTML is read too.
function gmailBodyText_(msg) {
  const plain = msg.getPlainBody() || '';
  const html = msg.getBody() || '';
  const text = html
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
  return plain + '\n' + text;
}

// A short piece of the text around the alert wording, for the cross-check tab.
function gmailSnippet_(body) {
  const flat = String(body).replace(/\s+/g, ' ');
  const at = Math.max(0, flat.search(/has been (debited|credited)|spent on your|is debited|UPI txn/i));
  return flat.slice(at, at + 300);
}

// dd-mm-yyyy to yyyy-mm-dd
function gmailDate4_(s) {
  const [d, m, y] = s.split('-');
  return y + '-' + m + '-' + d;
}

function gmailAmount_(s) {
  return Number(String(s).replace(/,/g, ''));
}

// dd-mm-yy to yyyy-mm-dd
function gmailDate_(s) {
  const [d, m, y] = s.split('-');
  return '20' + y + '-' + m + '-' + d;
}

const GMAIL_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
// dd-Mon-yyyy or dd Mon, yyyy to yyyy-mm-dd
function gmailLongDate_(s) {
  const m = String(s).match(/(\d{1,2})[\s-]+([A-Za-z]{3})[a-z]*,?[\s-]+(\d{2,4})/);
  if (!m) return null;
  const year = m[3].length === 2 ? '20' + m[3] : m[3];
  return year + '-' + String(GMAIL_MONTHS[m[2].toLowerCase()]).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0');
}

// Returns the parsed alert when the text matches a rule. Otherwise { kind: 'unknown' } for mail from a bank
// that no rule covers, and null for everything else.
function parseBankEmail_(from, rawBody) {
  // Line breaks and repeated spaces differ between plain-text and HTML copies, so they are collapsed first.
  const body = String(rawBody || '').replace(/\s+/g, ' ');
  for (const rule of GMAIL_RULES) {
    const m = body.match(rule.re);
    if (m) return rule.fields(m, body);
  }
  for (const rule of GMAIL_RULES) {
    if (rule.from.test(from)) return { kind: 'unknown' };
  }
  return null;
}

function dayGap_(a, b) {
  return Math.abs(Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000;
}

// Finds a saved entry for the same payment. Returns the entry, 'ambiguous' when several fit, or null.
// last4Of(entry) gives the last four digits of the entry's account, when known.
function findGmailMatch_(alert, entries, last4Of) {
  if (alert.ref) {
    const byRef = entries.find((e) => e.txnId && String(e.txnId) === String(alert.ref));
    if (byRef) return byRef;
  }
  const fits = entries.filter((e) =>
    e.status === 'paid' && e.direction !== 'transfer' &&
    Number(e.amount) === alert.amount &&
    e.date && dayGap_(e.date, alert.date) <= 1 &&
    (!last4Of(e) || last4Of(e) === alert.last4));
  if (fits.length === 1) return fits[0];
  return fits.length > 1 ? 'ambiguous' : null;
}

// ---- Sheet and Gmail (Apps Script only) ----

function gmailRecentEntries_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return expenseTabs_().reduce((all, name) => all.concat(readTab_(ss.getSheetByName(name))), []);
}

function gmailLast4Map_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const accounts = readTab_(ss.getSheetByName('payments')).filter((p) => p.kind === 'account' && p.last4);
  const map = {};
  accounts.forEach((a) => { map[a.id] = a.last4; });
  return map;
}

// ---- Rules kept in the 'parser_rules' tab: a rule is added by a row, no code change needed ----

const PARSER_TAB = 'parser_rules';
const PARSER_HEADERS = ['enabled', 'source', 'sender', 'template', 'kind', 'bank', 'account', 'body', 'sample', 'result'];

// The parts a template can use. {skip} matches any text and is not kept.
const TEMPLATE_FIELDS_ = {
  amount: '\\s*([\\d,]+(?:\\.\\d+)?)',
  last4: '(\\d{4})',
  merchant: '(.+?)',
  date: '(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[\\/-]\\d{1,2}[\\/-]\\d{2,4}|\\d{1,2}[\\s-][A-Za-z]{3}[a-z]*,?[\\s-]\\d{2,4})',
  ref: '(\\w+)',
  way: '(UPI|net\\s?banking|cash|swipe)',
  skip: '.*?',
};

const SMS_SEED = [
  { enabled: 'yes', source: 'sms', template: 'Rs.{amount} spent on your SBI Credit Card ending with {last4} at {merchant} on {date} via UPI (Ref No. {ref})', kind: 'debit', bank: 'SBI Card', account: 'credit', body: 'text', sample: 'Rs.50.00 spent on your SBI Credit Card ending with 1234 at SAMPLE PERSON on 06-12-26 via UPI (Ref No. 000074024238).' },
  { enabled: 'yes', source: 'sms', template: 'Rs.{amount} spent on your SBI Credit Card ending {last4} at {merchant} on {date}', kind: 'debit', bank: 'SBI Card', account: 'credit', body: 'text', sample: 'Rs.1,000.00 spent on your SBI Credit Card ending 1234 at SAMPLE STORE on 30/11/26. Trxn...' },
  { enabled: 'yes', source: 'sms', template: 'Spent Rs.{amount} On HDFC Bank Card {last4} At {merchant} On {date}', kind: 'debit', bank: 'HDFC Bank', account: 'credit', body: 'text', sample: 'Spent Rs.2298 On HDFC Bank Card 9012 At SAMPLE SHOP On 2026-12-08:20:25:51.' },
  { enabled: 'yes', source: 'sms', template: 'Withdrawn Rs.{amount} From HDFC Bank Card x{last4} At {merchant} On {date}', kind: 'debit', bank: 'HDFC Bank', account: 'bank', body: 'text', sample: 'Withdrawn Rs.2000 From HDFC Bank Card x3456 At SAMPLE PLACE On 2026-12-05:11:57:39 Bal Rs.43600.87' },
  { enabled: 'yes', source: 'sms', template: 'Update! INR {amount} deposited in HDFC Bank A/c XX{last4} on {date}', kind: 'credit', bank: 'HDFC Bank', account: 'bank', body: 'text', sample: 'Update! INR 11,039.47 deposited in HDFC Bank A/c XX5678 on 09-DEC-26 for FT- XNSEH... - NSE CLEARING ... Avl bal INR 46,275.34.' },
  { enabled: 'yes', source: 'sms', template: 'Credit Alert! Rs.{amount} credited to HDFC Bank A/c XX{last4} on {date}', kind: 'credit', bank: 'HDFC Bank', account: 'bank', body: 'text', sample: 'Credit Alert! Rs.662.87 credited to HDFC Bank A/c XX5678 on 04-12-26 from VPA *sample@upi (UPI 000000000097)' },
  { enabled: 'yes', source: 'sms', template: 'Account No. XXXXXXXX{last4} CREDIT with amount Rs. {amount} on {date}', kind: 'credit', bank: 'HDFC Bank', account: 'bank', body: 'text', sample: 'Account No. XXXXXXXX7890 CREDIT with amount Rs. 5000.00 on 03-12-2026. Balance: Rs.243197.00. [IN0000000]' },
  { enabled: 'yes', source: 'sms', template: 'Sent Rs.{amount} From HDFC Bank A/C *{last4} To {merchant} On {date}', kind: 'debit', bank: 'HDFC Bank', account: 'bank', body: 'text', sample: 'Sent Rs.1400.00 From HDFC Bank A/C *5678 To SAMPLE PERSON On 01/12/26 Ref 000000000000 Not You?' },
  { enabled: 'yes', source: 'sms', template: 'UPI Mandate: Sent Rs.{amount} from HDFC Bank A/c {last4} To {merchant} {date}', kind: 'debit', bank: 'HDFC Bank', account: 'bank', body: 'text', sample: 'UPI Mandate: Sent Rs.10045.15 from HDFC Bank A/c 5678 To SAMPLE FUND 01/12/26 Ref 000000000000' },
  { enabled: 'yes', source: 'sms', template: 'HDFC Bank:Rs. {amount} debited from a/c *{last4} on {date}', kind: 'debit', bank: 'HDFC Bank', account: 'bank', body: 'text', sample: 'HDFC Bank:Rs. 18000.00 debited from a/c *5678 on 01/12/26 to a/c **2468 (UPI Ref No. 000000000000).' },
  { enabled: 'yes', source: 'sms', template: 'UPDATE: INR {amount} debited from HDFC Bank XX{last4} on {date}', kind: 'debit', bank: 'HDFC Bank', account: 'bank', body: 'text', sample: 'UPDATE: INR 9,203.00 debited from HDFC Bank XX5678 on 05-DEC-26. Info: ACH D- HDFC BANK LTD-000000000. Avl bal:INR 68,277.87' },
  { enabled: 'yes', source: 'sms', template: 'Payment Successful! Rs. {amount} from A/c ****{last4} to {merchant} via HDFC Bank NetBanking', kind: 'debit', bank: 'HDFC Bank', account: 'bank', body: 'text', sample: 'Payment Successful! Rs. 50022.00 from A/c ****5678 to SAMPLE LTD via HDFC Bank NetBanking. Not you?' },
  { enabled: 'yes', source: 'sms', template: 'PAYMENT ALERT! INR {amount} deducted from HDFC Bank A/C No {last4} towards {merchant} UMRN: {skip}', kind: 'debit', bank: 'HDFC Bank', account: 'bank', body: 'text', sample: 'PAYMENT ALERT! INR 22677.00 deducted from HDFC Bank A/C No 5678 towards SAMPLE LTD UMRN: HDFC7012703261008075' },
  { enabled: 'yes', source: 'sms', template: 'Rs.{amount} debited from A/c XX{last4} on {date}', kind: 'debit', bank: 'HDFC Bank', account: 'bank', body: 'text', sample: 'Rs.120 debited from A/c XX5678 on 08-12-26 ...' },
];

const PARSER_SEED = [
  // One rule for SBI card alerts from Gmail and SMS: optional "with" and optional "via UPI" part.
  { enabled: 'yes', source: 'both', sender: 'onlinesbicard@sbicard.com', body: 'both', kind: 'debit', bank: 'SBI Card', account: 'credit',
    template: 'Rs.{amount} spent on your SBI Credit Card ending[ with] {last4} at {merchant} on {date}[ via {way} (Ref No. {ref})]',
    sample: 'Rs.45.00 spent on your SBI Credit Card ending with 1234 at SAMPLE MERCHANT on 11-12-26 via UPI (Ref No. 000000000000). Trxn.. not done by you?' },
  { enabled: 'yes', source: 'gmail', sender: 'onlinesbicard@sbicard.com',
    template: 'Rs.{amount} spent on your SBI Credit Card ending {last4} at {merchant} on {date}',
    kind: 'debit', bank: 'SBI Card', account: 'credit', body: 'html',
    sample: 'Rs.1,000.00 spent on your SBI Credit Card ending 1234 at SAMPLE STORE on 30/11/26. Trxn. not done by you?' },
  { enabled: 'yes', source: 'gmail', sender: 'onlinesbicard@sbicard.com',
    template: 'Rs.{amount} spent on your SBI Credit Card ending with {last4} at {merchant} on {date} via UPI (Ref No. {ref})',
    kind: 'debit', bank: 'SBI Card', account: 'credit', body: 'both',
    sample: 'Rs.45.00 spent on your SBI Credit Card ending with 1234 at SAMPLE MERCHANT on 11-12-26 via UPI (Ref No. 000000000000). Trxn.. not done by you?' },
  { enabled: 'yes', source: 'gmail', sender: 'alerts@hdfcbank.bank.in',
    template: 'Rs. {amount} has been debited from your HDFC Bank Credit Card ending {last4} towards {merchant} on {date}',
    kind: 'debit', bank: 'HDFC Bank', account: 'credit', body: 'both',
    sample: 'Rs. 2298.00 has been debited from your HDFC Bank Credit Card ending 9012 towards SAMPLE SHOP on 08 Dec, 2026 at 20:25:51. To check' },
];

function templateEscape_(text) {
  return text.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
}

// Spaces in the template match any run of spaces, since the body is collapsed to single spaces.
function templateLiteral_(text) {
  return text.split(' ').map(templateEscape_).join('\\s+');
}

// Turns a template such as "Rs.{amount} spent at {merchant}" into a regex and lists the kept fields in order.
// [text] is optional. {field} is a value to capture. Captures inside [...] are missing when that part is absent.
function templateSrc_(t, fields) {
  let out = '';
  let last = 0;
  const re = /\[([^\[\]]*)\]|\{(\w+)\}/g;
  let m;
  while ((m = re.exec(t))) {
    out += templateLiteral_(t.slice(last, m.index));
    if (m[1] !== undefined) {
      out += '(?:' + templateSrc_(m[1], fields) + ')?';
    } else {
      if (!Object.prototype.hasOwnProperty.call(TEMPLATE_FIELDS_, m[2])) throw new Error('Unknown field {' + m[2] + '}');
      fields.push(m[2]);
      out += TEMPLATE_FIELDS_[m[2]];
    }
    last = re.lastIndex;
  }
  return out + templateLiteral_(t.slice(last));
}

function templateToRegex_(template) {
  const fields = [];
  const src = templateSrc_(template, fields);
  return { re: new RegExp(src, 'i'), captures: fields.filter((f) => f !== 'skip') };
}

// The way named in a rule ('net banking', 'UPI' ...) as the app's name for it.
function wayName_(s) {
  const key = String(s || '').toLowerCase().replace(/\s+/g, '');
  return { upi: 'UPI', netbanking: 'Netbanking', cash: 'Cash', swipe: 'Swipe' }[key] || null;
}

function matchTemplate_(compiled, text) {
  const m = String(text || '').replace(/\s+/g, ' ').match(compiled.re);
  if (!m) return null;
  const out = {};
  compiled.captures.forEach((name, i) => { out[name] = m[i + 1]; });
  return out;
}

// dd/mm/yy, dd-mm-yyyy, dd Mon, yyyy or dd-Mon-yyyy to yyyy-mm-dd
function gmailAnyDate_(s) {
  const iso = String(s || '').match(/^\d{4}-\d{2}-\d{2}$/);
  if (iso) return iso[0];
  const n = String(s || '').match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})$/);
  if (n) return (n[3].length === 2 ? '20' + n[3] : n[3]) + '-' + n[2].padStart(2, '0') + '-' + n[1].padStart(2, '0');
  return gmailLongDate_(s);
}

function sheetRuleResult_(row, v) {
  return {
    kind: String(row.kind || 'debit'), bank: String(row.bank || ''), account: String(row.account || 'bank'),
    amount: gmailAmount_(v.amount), last4: v.last4 || '', merchant: String(v.merchant || '').trim(),
    date: gmailAnyDate_(v.date), ref: v.ref || null, way: wayName_(v.way),
  };
}

function gmailHtmlText_(msg) {
  return (msg.getBody() || '')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
}

// The text a rule is matched against: 'text' (plain), 'html' (tags removed) or 'both'.
function gmailTextFor_(body, msg) {
  const plain = msg.getPlainBody() || '';
  if (body === 'text') return plain;
  const html = gmailHtmlText_(msg);
  if (body === 'html') return html;
  return plain + '\n' + html;
}

function parserRowOn_(v) {
  return v === true || ['yes', 'y', 'true', '1'].indexOf(String(v).trim().toLowerCase()) >= 0;
}

function loadParserRules_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PARSER_TAB);
  if (!sh || sh.getLastRow() < 2) return [];
  const values = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  const head = values[0].map((h) => String(h).trim());
  const rules = [];
  values.slice(1).forEach((r, i) => {
    const row = {};
    head.forEach((h, j) => { row[h] = r[j]; });
    const src = String(row.source || 'gmail').trim().toLowerCase();
    if (src !== 'gmail' && src !== 'both') return; // 'sms' rules are read by the app; 'both' rules are read by both
    if (!parserRowOn_(row.enabled) || !String(row.template || '').trim()) return;
    try {
      rules.push({ row: row, compiled: templateToRegex_(String(row.template)), line: i + 2 });
    } catch (e) {
      Logger.log('parser_rules line ' + (i + 2) + ' skipped: ' + e.message);
    }
  });
  return rules;
}

// The first enabled rule whose sender and template match wins. Returns null when none does.
function parseWithSheetRules_(rules, msg) {
  const from = String(msg.getFrom() || '').toLowerCase();
  for (const rule of rules) {
    const sender = String(rule.row.sender || '').trim().toLowerCase();
    if (sender && from.indexOf(sender) < 0) continue;
    const body = String(rule.row.body || 'both').trim().toLowerCase();
    const v = matchTemplate_(rule.compiled, gmailTextFor_(body, msg));
    if (v) return sheetRuleResult_(rule.row, v);
  }
  return null;
}

// Sheet rules first, then the built-in rules in this file.
function parseAlert_(rules, msg) {
  const text = gmailTextFor_('both', msg);
  return withWay_(parseWithSheetRules_(rules, msg) || parseBankEmail_(msg.getFrom(), text), text);
}

// Adds the way of payment named in the alert, so the app can fill "Paid via".
function withWay_(p, text) {
  if (!p || p.kind === 'unknown' || p.way) return p;
  const way = wayOf_(text);
  return way ? Object.assign({}, p, { way: way }) : p;
}

function wayOf_(text) {
  const t = String(text || '');
  if (/\bUPI\b|\bVPA\b/i.test(t)) return 'UPI';
  if (/net\s?banking/i.test(t)) return 'Netbanking';
  if (/withdrawn/i.test(t)) return 'Cash';
  if (/\bcard\b/i.test(t)) return 'Swipe';
  return null;
}

// Checks every row against its sample and writes PASS, FAIL or ERROR in the result column.
function testParserRules() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PARSER_TAB);
  if (!sh || sh.getLastRow() < 2) { Logger.log('parser_rules has no rows.'); return; }
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map((h) => String(h).trim());
  const n = sh.getLastRow() - 1;
  const rows = sh.getRange(2, 1, n, head.length).getValues();
  const results = rows.map((r) => {
    const row = {};
    head.forEach((h, j) => { row[h] = r[j]; });
    if (!String(row.template || '').trim()) return [''];
    try {
      const v = matchTemplate_(templateToRegex_(String(row.template)), row.sample);
      if (!v) return ['FAIL: the sample does not match the template'];
      const res = sheetRuleResult_(row, v);
      return ['PASS: ' + res.amount + ' | ' + res.last4 + ' | ' + res.merchant + ' | ' + res.date];
    } catch (e) {
      return ['ERROR: ' + e.message];
    }
  });
  const col = head.indexOf('result') + 1;
  if (col > 0) sh.getRange(2, col, n, 1).setValues(results);
  Logger.log('parser_rules: checked ' + n + ' rows.');
}

// Creates the tab with its headers and the seed rows. Does nothing if the tab already has rows.
function seedParserRules() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(PARSER_TAB);
  if (!sh) sh = ss.insertSheet(PARSER_TAB);
  if (sh.getLastRow() > 1) { Logger.log('parser_rules already has rows; nothing seeded.'); return; }
  sh.clear();
  sh.getRange(1, 1, 1, PARSER_HEADERS.length).setValues([PARSER_HEADERS]).setFontWeight('bold');
  sh.setFrozenRows(1);
  const rows = [...PARSER_SEED, ...SMS_SEED].map((s) => PARSER_HEADERS.map((h) => (s[h] !== undefined ? s[h] : '')));
  sh.getRange(2, 1, rows.length, PARSER_HEADERS.length).setValues(rows);
  testParserRules();
}

// Gmail is read only when the app's entry choice includes Gmail (settings tab, id entrySource).
function gmailEnabled_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('settings');
  if (!sh) return false;
  const row = readTab_(sh).find((r) => r.id === 'entrySource');
  return !!row && /gmail/.test(String(row.value || ''));
}

function syncGmailAlerts() {
  const hour = Number(Utilities.formatDate(new Date(), TIME_ZONE, 'H'));
  if (!gmailEnabled_()) { gmailRunNote_('Gmail is not chosen in the app, so nothing was read.'); Logger.log('Gmail is not chosen in the app; nothing read.'); return; }
  if (hour < GMAIL_ACTIVE_FROM_HOUR || hour >= GMAIL_ACTIVE_TO_HOUR) return;

  locked_(() => {
    // The one list: pending, saved and discarded alerts all live in the gmail_alerts tab.
    const alertSh = tabFor_(GMAIL_ALERTS_TAB);
    const existing = readTab_(alertSh);
    const knownIds = new Set(existing.map((a) => a.id));
    const knownRefs = new Set(existing.filter((a) => a.ref).map((a) => String(a.ref)));
    const entries = gmailRecentEntries_();
    const sheetRules = loadParserRules_();
    const last4Of = (() => { const map = gmailLast4Map_(); return (e) => map[e.accId || e.receivedIn] || null; })();
    let queued = 0;
    let matched = 0;

    const threads = GmailApp.search(gmailQuery_(), 0, GMAIL_MAX_THREADS);
    Logger.log('Threads found: ' + threads.length);
    threads.forEach((thread) => {
      thread.getMessages().forEach((msg) => {
        const id = 'g' + msg.getId();
        if (knownIds.has(id)) return;
        const parsed = parseAlert_(sheetRules, msg);
        if (!parsed || (parsed.kind !== 'debit' && parsed.kind !== 'credit')) return;
        if (parsed.ref && knownRefs.has(String(parsed.ref))) { matched++; return; }

        // An ATM withdrawal already saved as a cash-withdrawal transfer is not listed again.
        if (parsed.atm && entries.some((e) => e.direction === 'transfer' && Number(e.amount) === parsed.amount && e.date && dayGap_(e.date, parsed.date) <= 1)) { matched++; return; }

        const hit = findGmailMatch_(parsed, entries, last4Of);
        if (hit && hit !== 'ambiguous') { matched++; return; }

        const data = Object.assign({ source: 'gmail', status: 'pending', msgDate: msg.getDate().toISOString(), ambiguous: hit === 'ambiguous' }, parsed);
        alertSh.appendRow([id, JSON.stringify(data), new Date()]);
        knownIds.add(id);
        if (parsed.ref) knownRefs.add(String(parsed.ref));
        queued++;
      });
    });
    gmailRunNote_('Read ' + threads.length + ' email thread(s). New alerts: ' + queued + '. Already listed or saved: ' + matched + '. Start date: ' + gmailStartDate_().replace(/\//g, '-') + '.');
    Logger.log('Gmail sync: queued ' + queued + ', already saved or listed ' + matched);
  });
}

// Saves a short note about the last Gmail check in the settings tab (row gmailLastRun), so the app can show it in debug messages.
function gmailRunNote_(note) {
  try { putDoc_('settings', 'gmailLastRun', { at: new Date().toISOString(), note: note }); } catch (e) { Logger.log('gmailRunNote_: ' + e); }
}

// Run once. Replaces any earlier hourly trigger for this function.
function installGmailTriggers() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'syncGmailAlerts')
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('syncGmailAlerts').timeBased().everyHours(1).create();
}

// ---- Rules from the app ----

// Money messages from the two banks that the rules do not read yet (balance notices are left out).
const GMAIL_SCAN_QUERY = '(from:(onlinesbicard@sbicard.com OR alerts@hdfcbank.bank.in) OR "debited" OR "credited" OR "spent on") after:';

// Called by the app's "Scan Gmail" button. Returns up to 40 messages that no rule reads yet.
function api_gmailUnknown(key) {
  auth_(key);
  const sheetRules = loadParserRules_();
  const threads = GmailApp.search(GMAIL_SCAN_QUERY + gmailStartDate_(), 0, 40);
  const out = [];
  threads.forEach((thread) => {
    thread.getMessages().forEach((msg) => {
      const parsed = parseAlert_(sheetRules, msg);
      if (parsed && (parsed.kind === 'debit' || parsed.kind === 'credit' || parsed.kind === 'balance')) return;
      out.push({
        id: msg.getId(),
        from: String(msg.getFrom() || ''),
        date: msg.getDate().toISOString(),
        // Some banks send only an HTML copy, so the plain text is used when there is one and the HTML text when not.
        // Both parts are read: the plain part is often only a short stub, and the rest of the mail is in the HTML copy.
        text: gmailTextFor_('both', msg).replace(/\s+/g, ' ').trim().slice(0, 4000),
      });
    });
  });
  return out.slice(0, 40);
}

// Called by the app's "Save rule" button. Appends one rule to parser_rules. Returns 'saved' or 'exists'.
function api_addParserRule(key, row) {
  auth_(key);
  return locked_(() => {
    const source = String(row.source || '').trim().toLowerCase();
    const template = String(row.template || '').trim();
    if (['gmail', 'sms'].indexOf(source) < 0) throw new Error('Unknown source: ' + source);
    if (!template) throw new Error('The template is empty.');
    templateToRegex_(template); // throws when the template has a mistake
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName(PARSER_TAB) || ss.insertSheet(PARSER_TAB);
    const dup = sh.getLastRow() > 1 && readParserRules_(sh).some((r) => String(r.source || '').toLowerCase() === source && String(r.template || '') === template);
    if (dup) return 'exists';
    const head = sh.getLastColumn() > 0
      ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map((h) => String(h).trim())
      : PARSER_HEADERS.slice();
    if (sh.getLastColumn() === 0) sh.getRange(1, 1, 1, head.length).setValues([head]);
    const values = head.map((h) => (row[h] !== undefined && row[h] !== null ? String(row[h]) : ''));
    if (head.indexOf('enabled') >= 0) values[head.indexOf('enabled')] = 'yes';
    if (head.indexOf('source') >= 0) values[head.indexOf('source')] = source;
    sh.appendRow(values);
    return 'saved';
  });
}

// ---- Test helpers: run from the editor. They do not touch Gmail. ----

const GMAIL_TEST_SBI = 'Rs.45.00 spent on your SBI Credit Card ending with 1234 at SAMPLE MERCHANT on 11-12-26 via UPI (Ref No. 000000000000). Trxn.. not done by you?';
const GMAIL_TEST_HDFC = 'Rs.25.00 is debited from your account ending 5678 towards VPA *********************sample@upi (SAMPLE MERCHANT) on 08-12-26.\n\nUPI transaction reference no.: 133939497341.';

// Logs how the two sample emails parse. Check the Execution log.
function testGmailParse() {
  const samples = [
    ['onlinesbicard@sbicard.com', GMAIL_TEST_SBI],
    ['alerts@hdfcbank.bank.in', GMAIL_TEST_HDFC],
    ['onlinesbicard@sbicard.com', 'Rs.1,732.50 spent on your SBI Credit Card ending with 1234 at SAMPLE HOTEL on 11-12-26 via UPI (Ref No. 000000000000). Trxn. not done by you?'],
    ['onlinesbicard@sbicard.com', 'Rs.147.00 spent on your SBI Credit Card ending with 1234 at SAMPLE RECHARGE on 12-12-26 via UPI (Ref No. 000000000000).. Trxn. not done by you?'],
  ];
  samples.forEach(([from, body]) => Logger.log(JSON.stringify(parseBankEmail_(from, body))));
}

// Pushes a test alert into the gmail_alerts tab, so it appears in the app's Bank Alerts list.
// Run testGmailClear() afterwards to remove the test rows.
function testGmailPush() {
  // Unique amount, date and reference, so the test never matches a real saved entry and is always shown.
  const id = 'test' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  const parsed = Object.assign({}, parseBankEmail_('alerts@hdfcbank.bank.in', GMAIL_TEST_HDFC), {
    amount: 777 + Math.floor(Math.random() * 100) / 100,
    date: Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd'),
    ref: 'TEST' + id.slice(4, 16),
  });
  const data = Object.assign({ source: 'gmail', status: 'pending', msgDate: new Date().toISOString(), ambiguous: false, test: true }, parsed);
  locked_(() => {
    tabFor_(GMAIL_ALERTS_TAB).appendRow(['g' + id, JSON.stringify(data), new Date()]);
  });
  Logger.log('Pushed test alert g' + id + ': ' + JSON.stringify(data));
}

// Removes the test rows (those with test: true) from the gmail_alerts tab.
function testGmailClear() {
  locked_(() => {
    const sh = tabFor_(GMAIL_ALERTS_TAB);
    const last = sh.getLastRow();
    if (last < 2) return;
    const rows = sh.getRange(2, 1, last - 1, 2).getValues();
    for (let i = rows.length - 1; i >= 0; i--) {
      if (String(rows[i][1]).indexOf('"test":true') >= 0) sh.deleteRow(i + 2);
    }
  });
  Logger.log('Test alerts removed.');
}

// ---- Cross-check: lists every bank alert found since GMAIL_START_DATE in the 'gmail_check' tab. ----
// Read-only for the app: it does not touch gmail_alerts or the expenses. Run it any time; the tab is rewritten.
function testGmailListAll() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName('gmail_check');
  if (!sh) sh = ss.insertSheet('gmail_check');
  sh.clear();
  sh.getRange(1, 1, 1, 10).setValues([['Mail date', 'Subject', 'Read as', 'Amount', 'Merchant or payee', 'Card or account (last 4)', 'Reference', 'Date in alert', 'Text (unread only)', 'Mail id']]).setFontWeight('bold');
  sh.setFrozenRows(1);

  const rows = [];
  const rules = loadParserRules_();
  // A wider net than the sync: the sync needs the alert wording, this also catches senders and wording it may miss.
  const query = '(from:(onlinesbicard@sbicard.com OR alerts@hdfcbank.bank.in) OR "spent on your SBI Credit Card" OR "debited from your account" OR "credited to your HDFC Bank account" OR "debited from account" OR "UPI txn" OR "debited from HDFC Bank Account" OR "debited from your HDFC Bank Credit Card") after:' + gmailStartDate_();
  GmailApp.search(query, 0, 200).forEach((thread) => {
    thread.getMessages().forEach((msg) => {
      const body = gmailBodyText_(msg);
      const parsed = parseAlert_(rules, msg);
      const ok = parsed && (parsed.kind === 'debit' || parsed.kind === 'credit');
      rows.push([
        Utilities.formatDate(msg.getDate(), TIME_ZONE, 'yyyy-MM-dd HH:mm'),
        msg.getSubject(),
        ok ? (parsed.kind === 'credit' ? 'Income' : 'Expense') : (parsed ? parsed.kind : 'Not read'),
        ok ? parsed.amount : '',
        ok ? (parsed.merchant || '') : '',
        ok ? parsed.last4 : '',
        ok ? (parsed.ref || '') : '',
        ok ? parsed.date : '',
        ok ? '' : gmailSnippet_(body),
        msg.getId(),
      ]);
    });
  });
  rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  if (rows.length) sh.getRange(2, 1, rows.length, 10).setValues(rows);
  Logger.log('gmail_check: ' + rows.length + ' emails listed. Not read: ' + rows.filter((r) => r[2] === 'Not read').length);
}
// Adds any seed row that is not in the tab yet (matched by source and template). Safe to run again.
function addMissingParserRules() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(PARSER_TAB);
  if (!sh) { seedParserRules(); return; }
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map((h) => String(h).trim());
  const have = new Set();
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues().forEach((r) => {
      const row = {};
      head.forEach((h, j) => { row[h] = r[j]; });
      have.add(String(row.source || "gmail").toLowerCase() + "|" + String(row.template || ""));
    });
  }
  const missing = [...PARSER_SEED, ...SMS_SEED].filter((s) => !have.has(String(s.source || "gmail").toLowerCase() + "|" + s.template));
  if (!missing.length) { Logger.log("parser_rules is already complete."); return; }
  const start = sh.getLastRow() + 1;
  sh.getRange(start, 1, missing.length, PARSER_HEADERS.length).setValues(missing.map((s) => PARSER_HEADERS.map((h) => (s[h] !== undefined ? s[h] : ""))));
  testParserRules();
  Logger.log("parser_rules: added " + missing.length + " rows.");
}
