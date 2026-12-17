// Loan schedule engine (from the loan model). Pure functions, no DOM.
window.Loan = (() => {
// Calculation engine. Amounts are rupees rounded to paise. Dates are UTC midnight timestamps.
const r2 = (x) => Math.round(x * 100) / 100;
const dateToTs = (s) => { const [y, m, d] = String(s).split("-").map(Number); return Date.UTC(y, m - 1, d); };
const tsToDate = (t) => new Date(t).toISOString().slice(0, 10);
const addMonthsTs = (t, k, day) => {
  const d = new Date(t);
  const m = d.getUTCMonth() + k;
  const y = d.getUTCFullYear() + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(y, mm + 1, 0)).getUTCDate();
  return Date.UTC(y, mm, Math.min(day, last));
};
// Standard reducing-balance EMI: P × r × (1+r)^n / ((1+r)^n − 1), r = annual rate / 12.
const emiFor = (p, annualRate, n) => {
  const r = annualRate / 1200;
  if (n <= 0) return p;
  if (r === 0) return r2(p / n);
  const f = Math.pow(1 + r, n);
  return r2(p * r * f / (f - 1));
};

// How a bank rounds each month's interest. "paise" keeps the paisa; "nearest", "down" and "up" round to the rupee.
const roundInterest = (x, mode) => mode === "nearest" ? Math.round(x) : mode === "down" ? Math.floor(x + 1e-9) : mode === "up" ? Math.ceil(x - 1e-9) : r2(x);
// L: principal, openTs (balance is known from here), rate, firstTs (first EMI), months (EMIs from firstTs), rounding,
// emi (optional bank EMI), events: [{kind:'rate'|'prepay', ts, rate, amount, fixEnd}]
// fixEnd true: keep the loan end date (EMI is recalculated); false: keep the EMI (loan ends earlier or later).
function buildSchedule(L) {
  const day = new Date(L.firstTs).getUTCDate();
  const dueTs = (k) => addMonthsTs(L.firstTs, k, day);
  const endIdx = L.months - 1;
  const evs = L.events.filter((e) => e.ts > L.openTs).sort((a, b) => a.ts - b.ts);
  const notes = [];
  let bal = L.principal, rate = L.rate, fixEnd = true, dirty = false;
  let emi = L.emi || emiFor(bal, rate, L.months);
  const calcEmi = emiFor(bal, rate, L.months);
  if (L.emi && Math.abs(calcEmi - L.emi) > 1) {
    notes.push(`The calculated EMI is ${calcEmi.toFixed(2)}, against ${L.emi.toFixed(2)} from the bank. Check the rate and tenure, or a daily-interest method, which can differ by a few rupees.`);
  }
  const rows = [];
  let ei = 0, k = 0;
  const applyEvents = (upTo) => {
    while (ei < evs.length && evs[ei].ts <= upTo) {
      const e = evs[ei++];
      fixEnd = e.fixEnd;
      if (e.kind === "rate") {
        rate = e.rate; dirty = true;
        rows.push({ kind: "rate", ts: e.ts, rate, close: bal });
      } else {
        const amt = r2(Math.min(e.amount, bal));
        if (e.amount > amt) notes.push(`A part payment on ${tsToDate(e.ts)} was more than the balance, so it was capped.`);
        bal = r2(bal - amt); dirty = true;
        rows.push({ kind: "prepay", ts: e.ts, amount: amt, close: bal });
      }
    }
  };
  let guard = 0;
  while (bal > 0.005 && guard < 1500) {
    guard++;
    const T = dueTs(k);
    applyEvents(T);
    if (bal <= 0.005) break;
    const interest = roundInterest(bal * rate / 1200, L.rounding);
    const remaining = Math.max(1, endIdx - k + 1);
    if (dirty) {
      if (fixEnd || emi <= interest) emi = emiFor(bal, rate, remaining);
      dirty = false;
    }
    const last = fixEnd && k >= endIdx;
    const pay = (last || bal + interest <= emi + 0.005) ? r2(bal + interest) : emi;
    const principal = r2(pay - interest);
    bal = Math.max(0, r2(bal - principal));
    rows.push({ kind: "emi", no: k + 1, ts: T, emi: pay, interest, principal, close: bal });
    k++;
  }
  const emiRows = rows.filter((r) => r.kind === "emi");
  const ignored = evs.length - ei;
  if (ignored > 0) notes.push(`${ignored} entr${ignored === 1 ? "y" : "ies"} fall after the loan is fully repaid and are not used.`);
  return {
    principal: L.principal,
    openTs: L.openTs,
    rows,
    notes,
    firstEmi: emiRows.length ? emiRows[0].emi : emi,
    endTs: emiRows.length ? emiRows[emiRows.length - 1].ts : null,
    count: emiRows.length,
  };
}
// Outstanding principal on a date: the balance after the last row dated on or before it.
const outstandingAt = (S, ts) => {
  let bal = S.principal;
  for (const r of S.rows) { if (r.ts <= ts) bal = r.close; else break; }
  return bal;
};
  return { r2, dateToTs, tsToDate, addMonthsTs, emiFor, roundInterest, buildSchedule, outstandingAt };
})();
