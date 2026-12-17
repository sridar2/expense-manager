window.startExpenseApp = async () => {
  const $ = (id) => document.getElementById(id);
  const connectionMenuItem = document.getElementById("gearConnection");
  if (connectionMenuItem) connectionMenuItem.addEventListener("click", () => {
    const menu = document.getElementById("gearMenu");
    const gear = document.getElementById("gearBtn");
    if (menu) menu.hidden = true;
    if (gear) gear.setAttribute("aria-expanded", "false");
    window.openExpenseConnectionSettings();
  });

  const METHODS = ["Cash", "UPI", "Card", "Netbanking"];
  // Starting payment items: [id, name, kind, parentId]. Methods are top level; accounts and verify apps sit under a method.
  // Starting payment items: [id, name, kind, parentId]. Methods are top level.
  // Banks and cards are not seeded: add them in Payment categories, with their balances.
  // Sample items so a new user can see how it works. Each one can be edited or deleted.
  // Format: [id, name, kind, parentId, extra fields (optional)].
  const PAY_SEED = [
    ["p-cash", "Cash", "method", null],
    ["p-upi", "UPI", "method", null],
    ["a-sample-upi", "Sample bank (UPI)", "account", "p-upi",
      { type: "bank", openingBalance: 0, asOf: "2026-12-01" }],
    ["p-card", "Card", "method", null],
    ["a-sample-card", "Sample credit card", "account", "p-card",
      { type: "credit", openingBalance: 0, asOf: "2026-12-01", billingDate: "2026-12-15", statementDay: 15, dueAfterDays: 21 }],
    ["p-net", "Netbanking", "method", null],
    ["a-sample-net", "Sample bank (netbanking)", "account", "p-net",
      { type: "bank", openingBalance: 0, asOf: "2026-12-01" }],
  ];

  // Starting categories. Each has a fixed ID so renames never break old entries.
  const SEED = [
    { id: "c-food", name: "Food", subs: [["s-groceries", "Groceries"], ["s-eating", "Eating out"], ["s-delivery", "Delivery apps"], ["s-snacks", "Tea and snacks"]] },
    { id: "c-transport", name: "Transport", subs: [["s-fuel", "Fuel"], ["s-cab", "Cab or auto"], ["s-public", "Public transport"], ["s-vehicle", "Vehicle maintenance"]] },
    { id: "c-housing", name: "Housing", subs: [["s-rent", "Rent"], ["s-maint", "Maintenance"], ["s-repairs", "Repairs"]] },
    { id: "c-utilities", name: "Utilities", subs: [["s-electric", "Electricity"], ["s-water", "Water"], ["s-gas", "Gas"], ["s-mobile", "Mobile"], ["s-internet", "Internet"]] },
    { id: "c-loans", name: "Loans and EMI", subs: [["s-homeloan", "Home loan"], ["s-carloan", "Car loan"], ["s-personalloan", "Personal loan"], ["s-ccbill", "Credit card bill"]] },
    { id: "c-shopping", name: "Shopping", subs: [["s-clothing", "Clothing"], ["s-electronics", "Electronics"], ["s-household", "Household"], ["s-personal", "Personal care"]] },
    { id: "c-health", name: "Health", subs: [] },
    { id: "c-education", name: "Education", subs: [] },
    { id: "c-entertainment", name: "Entertainment", subs: [["s-movies", "Movies and outings"], ["s-ott", "Subscriptions"]] },
    { id: "c-travel", name: "Travel", subs: [] },
    { id: "c-gifts", name: "Gifts and family", subs: [] },
    { id: "c-other", name: "Other", subs: [] },
  ];
  // Entries saved before categories existed used flat names. These map them to the new IDs.
  const LEGACY = {
    "Housing": "c-housing", "Loans & EMI": "c-loans", "Utilities": "c-utilities", "Groceries": "s-groceries",
    "Transport": "c-transport", "Dining out": "s-eating", "Health": "c-health", "Education": "c-education",
    "Shopping": "c-shopping", "Entertainment": "c-entertainment", "Other": "c-other",
  };

  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const pad = (n) => String(n).padStart(2, "0");
  const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const monthKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const addMonths = (k, n) => { const [y, m] = k.split("-").map(Number); return monthKey(new Date(y, m - 1 + n, 1)); };
  const monthLabel = (k) => { const [y, m] = k.split("-").map(Number); return `${MONTHS[m - 1]} ${y}`; };
  const lastDayOf = (k) => { const [y, m] = k.split("-").map(Number); return localDate(new Date(y, m, 0)); };
  const dateInMonth = (k) => (k === monthKey() ? localDate() : `${k}-01`);
  // Day heading format: "28 Nov".
  const dayLabel = (d) => new Date(`${d}T00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
  // The Paid list's eye hides amounts on this page. Declared later; guarded so an early call is safe.
  const amountsHidden = () => amountsMasked;
  const money = (n) => (amountsHidden() ? "₹ ••••" : "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 }));
  const sum = (arr) => arr.reduce((s, x) => s + Number(x.amount || 0), 0);
  // A credit (salary, cashback, refund) is money in. It is kept out of every spending total.
  // A repayment names the people it settles: settles = [{ id, amount }]. Older single-id values are read too.
  const settlesOf = (x) => (Array.isArray(x.settles) ? x.settles : x.settles ? [{ id: String(x.settles), amount: Number(x.amount || 0) }] : []);
  const isCredit = (x) => x.direction === "credit" && settlesOf(x).length === 0;
  // A repayment of money you paid for someone: it adds to the account, but it is not income.
  const isSettle = (x) => x.direction === "credit" && settlesOf(x).length > 0;
  // A move (card bill, cash withdrawal, bank to bank) is not spending either. It only changes balances.
  const isMove = (x) => x.direction === "transfer";
  const notSpend = (x) => isCredit(x) || isSettle(x) || isMove(x);
  const parseAmount = (raw) => {
    const t = String(raw).trim();
    if (t === "") return null;
    const n = Number(t);
    return isFinite(n) && n >= 0 ? n : null;
  };
  const ord = (n) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
  const colorFor = (idx) => (idx < 0 ? "var(--k10)" : `var(--k${idx % 11})`);
  // ---- Payment items: methods, then accounts and verify apps under a method ----
  const pay = (id) => state.payments.find((p) => p.id === id) || null;
  const payName = (id) => (pay(id) ? pay(id).name : "");
  const paysOf = (kind, parentId) =>
    state.payments.filter((p) => p.kind === kind && (parentId === undefined || p.parentId === parentId)).sort(byOrder);
  const payFrom = (el) => ({ payId: el.method.value || null, accId: el.account.value || null, verId: el.verify.value || null });
  // Expenses saved before payment items had IDs carry plain names; map those to IDs.
  const resolvePay = (x) => {
    if (x.payId !== undefined) return { payId: x.payId, accId: x.accId || null, verId: x.verId || null };
    const m = state.payments.find((p) => p.kind === "method" && p.name === x.method);
    if (!m) return { payId: null, accId: null, verId: null };
    const under = (kind, name) => {
      const f = state.payments.find((p) => p.kind === kind && p.parentId === m.id && p.name === name);
      return f ? f.id : null;
    };
    return { payId: m.id, accId: under("account", x.account), verId: under("verify", x.verify) };
  };
  const payText = (x) => {
    const r = resolvePay(x);
    const verified = r.verId || x.verify ? `checked via ${payName(r.verId) || x.verify}` : null;
    return [payName(r.payId) || x.method, payName(r.accId) || x.account, verified].filter(Boolean).join(" · ");
  };

  // ---- Moves between accounts: card bill, cash withdrawal, bank to bank ----
  const accName = (id) => (pay(id) ? pay(id).name : "?");
  const moveText = (x) => `${accName(x.fromId)} → ${accName(x.toId)}`;
  const moveName = (to) => (to.type === "credit" ? `Card bill: ${to.name}` : to.type === "cash" ? "Cash withdrawal" : "Transfer");
  // Money leaves a bank or cash pot and goes into a bank, cash pot or credit card. Debit cards and credit cards cannot be the source.
  const moveError = (from, to) => {
    if (!from || !to) return "Pick the account the money leaves and the one it goes to.";
    if (from.id === to.id) return "Pick two different accounts.";
    if (from.type !== "bank" && from.type !== "cash") return "Money can only leave a bank account or a cash pot.";
    if (to.type === "debit") return "Money can't go into a debit card. Pick the bank it is linked to.";
    return null;
  };
  const moveFields = (fromId, toId) => ({
    direction: "transfer", fromId, toId, catId: null, payId: null, accId: null, verId: null,
    splits: null, eventId: null, merchant: "",
  });
  // Fills a select with accounts, keeping the choice if it is still in the list.
  const fillAccSelect = (sel, accs, selected, placeholder = "") => {
    const keep = selected || sel.value || "";
    sel.textContent = "";
    if (placeholder) sel.append(new Option(placeholder, ""));
    accs.forEach((a) => sel.append(new Option(a.name, a.id)));
    sel.value = [...sel.options].some((o) => o.value === keep) ? keep : (sel.options[0] ? sel.options[0].value : "");
    sel.disabled = sel.options.length === 0;
  };

  const setStatus = (msg, warn = false) => {
    $("status").textContent = msg;
    $("status").classList.toggle("warn", warn);
  };
  const errMsg = (e, fallback) => (e && e.message ? `${fallback} (${e.message})` : fallback);
  const write = async (fn, fallback) => {
    try {
      return await fn();
    } catch (e) {
      setStatus(errMsg(e, fallback), true);
      return null;
    }
  };

  const ICONS = {
    plus: ["M12 5v14", "M5 12h14"],
    x: ["M6 6l12 12", "M18 6L6 18"],
    pen: ["M4 20h4L19 9l-4-4L4 16v4z", "M13.5 6.5l4 4"],
    bin: ["M4 7h16", "M9 7V4h6v3", "M6 7l1 13h10l1-13"],
    close: ["M6 6l12 12", "M18 6L6 18"],
  };
  const iconBtn = (name, label, cls, onClick) => {
    const NS = "http://www.w3.org/2000/svg";
    const b = document.createElement("button");
    b.type = "button";
    b.className = `icon ${cls}`.trim();
    b.title = label;
    b.setAttribute("aria-label", label);
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    ICONS[name].forEach((d) => {
      const p = document.createElementNS(NS, "path");
      p.setAttribute("d", d);
      svg.append(p);
    });
    b.append(svg);
    b.addEventListener("click", onClick);
    return b;
  };
  // Double chevron: down to expand all, up to collapse all.
  const chevronsSvg = (up) => {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const paths = up ? ["M6 14l6-6 6 6", "M6 19l6-6 6 6"] : ["M6 5l6 6 6-6", "M6 10l6 6 6-6"];
    paths.forEach((d) => {
      const p = document.createElementNS(NS, "path");
      p.setAttribute("d", d);
      svg.append(p);
    });
    return svg;
  };
  const selectOf = (name, list, selected) => {
    const s = document.createElement("select");
    s.name = name;
    list.forEach((v) => s.append(new Option(v, v, false, v === selected)));
    return s;
  };
  const labelled = (text, el) => {
    const l = document.createElement("label");
    l.append(text, el);
    return l;
  };
  const button = (text, cls, type = "button") => {
    const b = document.createElement("button");
    b.type = type;
    b.className = cls;
    b.textContent = text;
    return b;
  };

  // ---- Database ----
  const db = makeDb(setStatus);
  if (!db) {
    setStatus("This view can't reach the expenses. Open the page from its link.", true);
    document.querySelectorAll("input,select,button,textarea").forEach((el) => (el.disabled = true));
    return;
  }
  const catCol = db.collection("categories");
  const recCol = db.collection("recurring");
  const expCol = db.collection("expenses");
  const settingsDoc = db.doc("settings/categories");
  const budgetsDoc = db.doc("settings/budgets");
  const payCol = db.collection("payments");
  const evCol = db.collection("events");

  // ---- State ----
  const thisMonth = monthKey();
    // Months listed in the Month dropdown: 24 back from this month, and 12 forward.
  const MONTH_KEYS = Array.from({ length: 37 }, (_, i) => addMonths(thisMonth, i - 24));
  const state = { categories: [], recurring: [], expenses: [], payments: [], events: [] };
  let catLoaded = false, recLoaded = false, expLoaded = false, payLoaded = false, evLoaded = false, ready = false;
  let selMonth = thisMonth;
  let openId = null;
  let dueOpen = true;
  let amountsMasked = false;
  let editingRecId = null;
  let pendingLoan = null;
  let catPanel = null; // { id, mode: "edit" | "delete" }
  let catOpenId = null; // the category tapped open; its edit and delete buttons show
  let showBudgets = false; // budget bars are hidden until the Budget switch is turned on
  const ensuring = new Set();

  // ---- Category helpers ----
  const cat = (id) => state.categories.find((c) => c.id === id) || null;
  const byOrder = (a, b) => (a.order || 0) - (b.order || 0) || (a.name || "").localeCompare(b.name || "");
  const tops = () => state.categories.filter((c) => !c.parentId).sort(byOrder);
  const subsOf = (pid) => state.categories.filter((c) => c.parentId === pid).sort(byOrder);
  const treeIds = (id) => [id, ...subsOf(id).map((c) => c.id)];
  const catOf = (x) => x.catId || LEGACY[x.category] || "c-other";
  const topOf = (id) => {
    const c = cat(id);
    if (!c) return null;
    return c.parentId ? cat(c.parentId) || c : c;
  };
  const labelOf = (id) => {
    const c = cat(id);
    if (!c) return "Uncategorised";
    if (c.parentId && cat(c.parentId)) return `${cat(c.parentId).name} › ${c.name}`;
    return c.name;
  };
  // A split bill counts once per line, each line under its own category. An entry without lines counts once, under its category.
  const partsOf = (x) => (Array.isArray(x.splits) && x.splits.length
    ? x.splits.map((s) => ({ catId: s.catId, amount: Number(s.amount || 0) }))
    : [{ catId: catOf(x), amount: Number(x.amount || 0) }]);
  const linesOf = (list) => list.flatMap((x) => partsOf(x).map((p) => ({ ...x, catId: p.catId, amount: p.amount })));
  // Readable category text for an entry, e.g. "Food › Vegetables ₹300 + Food › Fruits ₹200".
  const catText = (x) => (Array.isArray(x.splits) && x.splits.length
    ? x.splits.map((s) => `${labelOf(s.catId)} ₹${Number(s.amount || 0)}`).join(" + ")
    : labelOf(catOf(x)));
  const dupe = (name, parentId, exceptId) =>
    state.categories.some((c) => c.id !== exceptId && (c.parentId || null) === (parentId || null) &&
      c.name.trim().toLowerCase() === name.trim().toLowerCase());
  const useCount = (id) => {
    const ids = treeIds(id);
    return state.expenses.filter((x) => partsOf(x).some((p) => ids.includes(p.catId))).length +
      state.recurring.filter((r) => ids.includes(catOf(r))).length;
  };

  // ---- Events: optional tag on an entry, independent of category and payment ----
  const evById = (id) => state.events.find((e) => e.id === id) || null;
  const evName = (id) => (evById(id) ? evById(id).name : "");
  const evUses = (id) => state.expenses.filter((x) => x.eventId === id).length;
  const eventPickers = [];
  const buildEvent = (container, register = true) => {
    const sel = document.createElement("select");
    sel.name = "event";
    container.append(labelled("Event (optional)", sel));
    // Open events, plus the one already on the entry even if it has been closed.
    const fill = (keep) => {
      const current = keep !== undefined ? keep : sel.value;
      sel.textContent = "";
      sel.append(new Option("None", ""));
      state.events
        .filter((e) => e.status === "open" || e.id === current)
        .sort(byOrder)
        .forEach((e) => sel.append(new Option(e.status === "closed" ? `${e.name} (closed)` : e.name, e.id, false, e.id === current)));
    };
    fill("");
    if (register) eventPickers.push({ refresh: () => fill() });
    return (id) => fill(id || "");
  };

  // ---- Form pickers ----
  // Category, then subcategory (shown only when the category has subcategories).
  const pickers = [];
  const buildCatPicker = (container, register = true) => {
    const top = selectOf("catTop", [], null);
    const sub = document.createElement("select");
    sub.name = "catSub";
    const lSub = labelled("Subcategory", sub);
    container.append(labelled("Category", top), lSub);

    const fill = (selTop, selSub) => {
      top.textContent = "";
      tops().forEach((t) => top.append(new Option(t.name, t.id, false, t.id === selTop)));
      const kids = subsOf(top.value);
      sub.textContent = "";
      sub.append(new Option("None", ""));
      kids.forEach((k) => sub.append(new Option(k.name, k.id, false, k.id === selSub)));
      lSub.hidden = kids.length === 0;
    };
    top.addEventListener("change", () => fill(top.value, ""));
    fill(null, "");

    const picker = {
      set: (id) => {
        const t = topOf(id);
        const c = cat(id);
        fill(t ? t.id : null, c && c.parentId ? id : "");
      },
      refresh: () => fill(top.value, sub.value),
    };
    if (register) pickers.push(picker);
    return picker;
  };
  const catFrom = (el) => (el.catSub && el.catSub.value) || el.catTop.value;

  const payPickers = [];
  const buildPay = (container, register = true) => {
    const method = selectOf("method", [], null);
    const account = document.createElement("select");
    account.name = "account";
    const verify = document.createElement("select");
    verify.name = "verify";
    const lAccount = labelled("Account or card", account);
    const lVerify = labelled("Verified via (optional)", verify);
    container.append(labelled("Paid via", method), lAccount, lVerify);

    const fill = (sel = {}) => {
      method.textContent = "";
      paysOf("method").forEach((m) => method.append(new Option(m.name, m.id, false, m.id === sel.payId)));
      const mid = method.value;
      const accs = paysOf("account", mid);
      account.textContent = "";
      accs.forEach((a) => account.append(new Option(a.name, a.id, false, a.id === sel.accId)));
      lAccount.hidden = accs.length === 0;
      const vers = paysOf("verify", mid);
      verify.textContent = "";
      verify.append(new Option("None", ""));
      vers.forEach((v) => verify.append(new Option(v.name, v.id, false, v.id === sel.verId)));
      lVerify.hidden = vers.length === 0;
    };
    method.addEventListener("change", () => fill({ payId: method.value }));
    fill();
    if (register) payPickers.push({ refresh: () => fill({ payId: method.value, accId: account.value, verId: verify.value }) });
    return (sel) => fill(sel);
  };

  // ---- Split a bill across categories (add and edit of one-time expenses) ----
  // Each line has its own category and amount. The lines must add up to the bill amount.
  const buildSplitEditor = (container, defaultCat, getTotal, choices) => {
    const C = choices || { tops, subsOf, labelOf, openLabel: "+ Split this bill across categories" };
    const wrap = document.createElement("div");
    wrap.className = "split-ed";
    wrap.hidden = true;
    const openBtn = button(C.openLabel, "ghost");
    const rows = document.createElement("div");
    const hint = document.createElement("p");
    hint.className = "note";
    hint.textContent = "Use this when one bill covers several categories, such as vegetables and fruits. The lines must add up to the bill amount.";
    const msg = document.createElement("p");
    msg.className = "note split-msg";
    const actsRow = document.createElement("div");
    actsRow.className = "acts";
    const addLine = button("+ Add a line", "ghost");
    const dropBtn = button("Remove split", "ghost");
    actsRow.append(addLine, dropBtn);
    wrap.append(hint, rows, msg, actsRow);

    const catSelect = (sel) => {
      const s = document.createElement("select");
      s.name = "splitCat";
      C.tops().forEach((t) => {
        s.append(new Option(t.name, t.id, false, t.id === sel));
        C.subsOf(t.id).forEach((k) => s.append(new Option(C.labelOf(k.id), k.id, false, k.id === sel)));
      });
      return s;
    };
    const update = () => {
      const planned = [...rows.querySelectorAll(".split-row input")]
        .reduce((s, i) => s + (parseAmount(i.value) || 0), 0);
      const total = getTotal();
      if (total === null) {
        msg.textContent = `Lines: ${money(planned)}. Enter the bill amount above to see what is left.`;
        msg.classList.remove("warn");
        return;
      }
      const rest = total - planned;
      const even = Math.abs(rest) < 0.005;
      msg.textContent = even ? "Lines add up to the bill." : rest > 0 ? `${money(rest)} still to assign.` : `${money(-rest)} more than the bill.`;
      msg.classList.toggle("warn", !even);
    };
    const addRow = (catId, amount) => {
      const row = document.createElement("div");
      row.className = "split-row";
      const sel = catSelect(catId || defaultCat());
      const amt = document.createElement("input");
      amt.type = "number"; amt.min = "0"; amt.step = "0.01"; amt.inputMode = "decimal";
      amt.placeholder = "Amount (₹)";
      amt.setAttribute("aria-label", "Amount for this line");
      if (amount !== undefined && amount !== null) amt.value = String(amount);
      amt.addEventListener("input", update);
      const del = iconBtn("bin", "Remove this line", "bin", () => { row.remove(); update(); });
      row.append(sel, amt, del);
      rows.append(row);
    };
    const reset = () => {
      rows.textContent = "";
      wrap.hidden = true;
      openBtn.hidden = false;
      msg.textContent = "";
    };
    openBtn.addEventListener("click", () => {
      wrap.hidden = false;
      openBtn.hidden = true;
      if (!rows.children.length) addRow(null, null);
      update();
    });
    addLine.addEventListener("click", () => { addRow(null, null); update(); });
    dropBtn.addEventListener("click", reset);

    container.append(openBtn, wrap);
    return {
      update,
      reset,
      set: (list) => {
        reset();
        if (!Array.isArray(list) || !list.length) return;
        wrap.hidden = false;
        openBtn.hidden = true;
        list.forEach((l) => addRow(l.catId, l.amount));
        update();
      },
      // Returns the lines when the split is in use, or null. error is set when the lines do not match the bill.
      read: (total) => {
        if (wrap.hidden) return { splits: null, error: null };
        const lines = [...rows.querySelectorAll(".split-row")].map((r) => ({
          catId: r.querySelector("select").value,
          amount: parseAmount(r.querySelector("input").value),
        }));
        if (!lines.length) return { splits: null, error: null };
        if (lines.some((l) => l.amount === null || l.amount <= 0)) return { splits: null, error: "Each split line needs an amount above 0." };
        if (total === null) return { splits: null, error: "Enter the bill amount first." };
        const s = lines.reduce((a, l) => a + l.amount, 0);
        if (Math.abs(s - total) >= 0.005) return { splits: null, error: `The split lines add up to ${money(s)}, but the bill is ${money(total)}.` };
        return { splits: lines, error: null };
      },
    };
  };

  // ---- Form setup ----
  const mSel = $("mSel");
  MONTH_KEYS.forEach((k) => mSel.append(new Option(monthLabel(k) + (k === thisMonth ? " (this month)" : ""), k)));
  mSel.value = selMonth;

  const addForm = $("addForm");
  const recForm = $("recForm");
  const catForm = $("catForm");
  const addCatPicker = buildCatPicker($("addCat"));
  // The picker reads the lists directly: the list helpers below are defined later in the file, so they are not ready yet at startup.
  const byPos = (a, b) => (a.order || 0) - (b.order || 0);
  const waysList = () => state.payments.filter((p) => p.kind === "way").sort(byPos);
  const accountList = () => state.payments.filter((p) => p.kind === "account" && p.type && !p.closed).sort(byPos);
  const verifyList = () => state.payments.filter((p) => p.kind === "verifyapp").sort(byPos);
  // Paid via: the ways to pay that have at least one account linked. The verify apps enrolled under the chosen way show beside Paid from.
  const howPickers = [];
  const wayById = (id) => waysList().find((w) => w.id === id) || null;
  const accountsWithWay = (w) => accountList().filter((a) => (a.ways || []).includes(w.id));
  const usableWays = () => waysList().filter((w) => accountsWithWay(w).length > 0);
  const verifyAppsFor = (wayId) => verifyList().filter((v) => (v.wayIds || []).includes(wayId));
  const buildHowPicker = (container) => {
    let how = null;   // the chosen way's id
    let verId = null; // the chosen verify app's id
    if (!document.getElementById("howCss")) {
      const st = document.createElement("style");
      st.id = "howCss";
      st.textContent = ".how-chips { display: flex; flex-wrap: wrap; gap: 8px; } .how-chips button { border: 1px solid var(--line); background: var(--bg); color: var(--fg); padding: 8px 12px; border-radius: 999px; font: inherit; font-size: 14px; cursor: pointer; } .how-chips button[aria-pressed='true'] { background: var(--accent); color: var(--accent-ink, #fff); border-color: var(--accent); } .pay-title { font-size: 12px; color: var(--muted); } .pay-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; min-width: 0; } .pay-row > label { min-width: 0; } .pay-row select { width: 100%; min-width: 0; font-size: 15px; text-overflow: ellipsis; }";
      document.head.append(st);
    }
    container.textContent = "";
    container.style.display = "grid";
    container.style.gridTemplateColumns = "1fr"; // one column: label, then bubbles below it, then the selects
    container.style.gap = "8px";
    const title = document.createElement("span");
    title.className = "pay-title";
    title.textContent = "Paid via";
    const chips = document.createElement("div");
    chips.className = "how-chips";
    const none = document.createElement("span");
    none.className = "note";
    const row = document.createElement("div");
    row.className = "pay-row";
    const label2 = document.createElement("label");
    label2.append("Paid from");
    const sel = document.createElement("select");
    sel.setAttribute("aria-label", "Paid from");
    label2.append(sel);
    const label3 = document.createElement("label");
    label3.append("Verified via (optional)");
    const ver = document.createElement("select");
    ver.setAttribute("aria-label", "Verified via");
    label3.append(ver);
    row.append(label2, label3);
    container.append(title, chips, none, row);
    label3.hidden = true;
    ver.addEventListener("change", () => { verId = ver.value || null; });
    const render = () => {
      // A way that was removed, or lost its last account, drops out of the selection.
      if (how && !usableWays().some((w) => w.id === how)) { how = null; verId = null; }
      chips.textContent = "";
      const ways = usableWays();
      ways.forEach((w) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = w.name;
        b.setAttribute("aria-pressed", String(w.id === how));
        b.addEventListener("click", () => { how = w.id; verId = null; render(); });
        chips.append(b);
      });
      none.hidden = ways.length > 0;
      none.textContent = "No way has an account yet. Link one in Accounts.";
      sel.textContent = "";
      const accs = how ? accountsWithWay(wayById(how)) : [];
      accs.forEach((a) => sel.append(new Option(a.name, a.id)));
      sel.disabled = accs.length === 0;
      const vers = how ? verifyAppsFor(how) : [];
      label3.hidden = vers.length === 0;
      ver.textContent = "";
      ver.append(new Option("None", ""));
      vers.forEach((v) => ver.append(new Option(v.name, v.id, false, v.id === verId)));
      ver.value = verId || "";
    };
    // No render here: the lists it reads are not loaded yet. refreshHowPickers() fills it once the data arrives.
    const picker = {
      container,
      render,
      set: (v) => {
        const pid = v && v.payId;
        // Entries saved before ways existed carry a method id; use the way with the same name.
        const legacy = pid && !wayById(pid) ? state.payments.find((p) => p.id === pid && p.kind === "method") : null;
        const wid = pid && wayById(pid) ? pid : legacy ? ((waysList().find((w) => w.name === legacy.name) || {}).id || null) : null;
        how = wid && usableWays().some((w) => w.id === wid) ? wid : null;
        verId = how && v && v.verId ? v.verId : null;
        render();
        if (v && v.accId) sel.value = v.accId;
        ver.value = verId || "";
      },
      read: () => ({
        how,
        payId: how,
        accId: sel.disabled || !sel.value ? null : sel.value,
        verId: label3.hidden || !ver.value ? null : ver.value,
      }),
      reset: () => { how = null; verId = null; render(); },
    };
    howPickers.push(picker);
    return picker;
  };
  // Run when ways, verify apps or accounts change, so every Paid via picker shows the current list.
  const refreshHowPickers = () => {
    for (let i = howPickers.length - 1; i >= 0; i--) {
      if (!howPickers[i].container.isConnected) howPickers.splice(i, 1);
      else howPickers[i].render();
    }
  };
  const addPay = buildHowPicker($("addPay"));
  const addEvent = buildEvent($("addEv"));
  const addSplit = buildSplitEditor($("addSplit"), () => catFrom(addForm.elements), () => parseAmount(addForm.elements.amount.value));
  addForm.elements.amount.addEventListener("input", addSplit.update);
  const recCat = buildCatPicker($("recCat"));
  const recHow = buildHowPicker($("recPay"));
  // Recurring kind: an expense (How and Paid from) or a card bill (bank or cash pays a credit card).
  const setRecKind = () => {
    const bill = recForm.elements.kind.value === "bill";
    $("recCat").hidden = bill;
    $("recPay").hidden = bill;
    $("recBill").hidden = !bill;
    if (bill) {
      fillAccSelect($("recFrom"), accountsOf().filter((a) => a.type === "bank" || a.type === "cash"), null);
      fillAccSelect($("recTo"), accountsOf().filter((a) => a.type === "credit"), null);
    }
  };
  recForm.elements.kind.addEventListener("change", setRecKind);

  const fillParents = () => {
    const s = catForm.elements.parent;
    s.textContent = "";
    s.append(new Option("Top level (new category)", ""));
    tops().forEach((t) => s.append(new Option(t.name, t.id)));
  };
  const refreshAll = () => {
    pickers.forEach((p) => p.refresh());
    payPickers.forEach((p) => p.refresh());
    eventPickers.forEach((p) => p.refresh());
    fillParents();
    fillPayParents();
  };

  const setDateLimits = (input, k) => { input.min = `${k}-01`; input.max = lastDayOf(k); };
  // One picker holds date and time. The hidden date and time fields are what the rest of the code reads.
  const setWhen = (date, time) => {
    const f = addForm.elements;
    f.date.value = date || "";
    f.time.value = date ? (time || "00:00") : "";
    f.when.value = date ? `${date}T${f.time.value}` : "";
  };
  addForm.elements.when.addEventListener("input", () => {
    const v = addForm.elements.when.value;
    addForm.elements.date.value = v.slice(0, 10);
    addForm.elements.time.value = v.slice(11, 16) || "00:00";
  });
  addForm.elements.when.addEventListener("change", () => addForm.elements.when.dispatchEvent(new Event("input")));
  const syncAddDate = () => {
    setDateLimits(addForm.elements.date, selMonth);
    setWhen(dateInMonth(selMonth), "00:00");
  };

  const resetRec = () => {
    editingRecId = null;
    $("recSmsBox").hidden = true;
    recForm.reset();
    recCat.set(null);
    pendingLoan = null;
    syncLoanLink();
    recHow.reset();
    recForm.elements.kind.value = "expense";
    setRecKind();
    const sm = recForm.elements.startMonth;
    sm.disabled = false;
    sm.value = thisMonth;
    sm.min = thisMonth;
    recForm.elements.endMonth.min = thisMonth;
    $("recFormTitle").textContent = "Add a recurring expense";
    $("recSave").textContent = "Save recurring expense";
    $("recCancel").hidden = true;
  };
  resetRec();

  // ---- Budgets: each category (main or sub) holds its own monthly budget, set in the Categories page ----
  // Budgets saved by the earlier separate page are moved onto their categories once.
  let legacyBudgets = null;
  const loadBudgets = async () => {
    try {
      const snap = await budgetsDoc.get();
      if (snap && snap.exists) legacyBudgets = (snap.data() || {}).limits || null;
    } catch (e) { /* tried again the next time the page loads */ }
    // If the page is already ready, move the budgets now; otherwise the ready step does it.
    if (ready) migrateBudgets();
  };
  const migrateBudgets = async () => {
    const src = legacyBudgets;
    legacyBudgets = null;
    if (!src) return;
    const todo = state.categories.filter((c) => c.budget === undefined && Number(src[c.id]) > 0);
    let moved = 0;
    for (const c of todo) {
      const v = Math.round(Number(src[c.id]));
      const ok = await write(() => catCol.doc(c.id).update({ budget: v }), "Could not move a budget.");
      if (ok !== null) { c.budget = v; moved += 1; }
    }
    if (moved) { refreshAll(); renderAll(); }
  };
  const parseBudget = (raw) => {
    const t = String(raw == null ? "" : raw).trim();
    const v = Number(t);
    return t !== "" && Number.isFinite(v) && v > 0 ? Math.round(v) : null;
  };
  const mainCats = () => state.categories.filter((c) => !c.parentId).sort(byOrder);
  const spentIn = (id, k) => {
    const ids = treeIds(id);
    const lines = linesOf(state.expenses.filter((x) => x.month === k && x.status === "paid" && !notSpend(x)));
    return sum(lines.filter((l) => ids.includes(l.catId)));
  };
  // A category's limit: its own budget, or the total of its subcategory budgets when it has none of its own.
  const limitOf = (c) => {
    if (Number(c.budget) > 0) return { limit: Number(c.budget), split: false };
    const subTotal = subsOf(c.id).reduce((s, t) => s + (Number(t.budget) > 0 ? Number(t.budget) : 0), 0);
    return subTotal > 0 ? { limit: subTotal, split: true } : { limit: null, split: false };
  };
  const rowFor = (c, k) => {
    const { limit, split } = limitOf(c);
    return { id: c.id, name: c.name, spent: spentIn(c.id, k), prev: spentIn(c.id, addMonths(k, -1)), limit, split };
  };
  // Five states: nothing spent, under 80%, close to the limit (80 to 99%), at the limit, and over it.
  const stateOf = (spent, limit) => {
    const r = spent / limit;
    const pct = Math.round(r * 100);
    if (spent <= 0) return { cls: "st-none", text: "Nothing spent yet" };
    if (r < 0.8) return { cls: "st-ok", text: `${pct}% used · ${money(limit - spent)} left` };
    if (r < 0.995) return { cls: "st-near", text: `${pct}% used · close to the limit` };
    if (r <= 1.005) return { cls: "st-limit", text: "100% · limit reached" };
    return { cls: "st-over", text: `${pct}% · over by ${money(spent - limit)}` };
  };
  const compareText = (spent, prev) => {
    if (!spent && !prev) return "";
    if (!prev) return "New this month (nothing last month)";
    const diff = spent - prev;
    const pct = Math.round((Math.abs(diff) / prev) * 100);
    if (diff > 0) return `▲ ${money(diff)} more than last month (+${pct}%)`;
    if (diff < 0) return `▼ ${money(-diff)} less than last month (−${pct}%)`;
    return "Same as last month";
  };
  const SCALE = 1.5; // the bar runs to 150% of the limit
  const budgetBlock = (row, withName) => {
    const wrap = document.createElement("div");
    wrap.className = "bb";
    if (withName) {
      const nm = document.createElement("div");
      nm.className = "bb-name";
      nm.textContent = row.name;
      wrap.append(nm);
    }
    const line = document.createElement("div");
    line.className = "bb-line";
    const amt = document.createElement("span");
    amt.className = "bb-amt";
    const pill = document.createElement("span");
    line.append(amt, pill);
    wrap.append(line);
    if (!row.limit) {
      amt.textContent = `Spent ${money(row.spent)}`;
      pill.className = "bb-pill st-none";
      pill.textContent = "No budget";
    } else {
      const st = stateOf(row.spent, row.limit);
      amt.textContent = `${money(row.spent)} of ${money(row.limit)}${row.split ? " (from subcategory budgets)" : ""}`;
      pill.className = `bb-pill ${st.cls}`;
      pill.textContent = st.text;
      const track = document.createElement("div");
      track.className = "bb-track";
      track.setAttribute("role", "img");
      track.setAttribute("aria-label", `${row.name}: ${st.text}`);
      const fill = document.createElement("div");
      fill.className = `bb-fill ${st.cls}`;
      fill.style.width = `${Math.min(row.spent / (row.limit * SCALE), 1) * 100}%`;
      const mark = document.createElement("div");
      mark.className = "bb-mark";
      mark.title = `Budget ${money(row.limit)}`;
      mark.style.left = `${(1 / SCALE) * 100}%`;
      track.append(fill, mark);
      if (row.prev > 0) {
        const prev = document.createElement("div");
        prev.className = "bb-prev";
        prev.title = `Last month ${money(row.prev)}`;
        prev.style.left = `${Math.min(row.prev / (row.limit * SCALE), 1) * 100}%`;
        track.append(prev);
      }
      wrap.append(track);
    }
    const cmp = compareText(row.spent, row.prev);
    if (cmp) {
      const c = document.createElement("div");
      c.className = "bb-cmp" + (row.spent > row.prev ? " bb-more" : row.spent < row.prev ? " bb-less" : "");
      c.textContent = cmp;
      wrap.append(c);
    }
    return wrap;
  };
  // A main category shows its own bar. When its subcategories have budgets or spending, tap it to see them.
  const budgetGroup = (c, k) => {
    const row = rowFor(c, k);
    const subs = subsOf(c.id).map((s) => rowFor(s, k)).filter((r) => r.limit || r.spent || r.prev);
    if (!subs.length) return budgetBlock(row, true);
    const det = document.createElement("details");
    det.className = "bgrp";
    const head = document.createElement("summary");
    head.append(budgetBlock(row, true));
    const list = document.createElement("div");
    list.className = "bgrp-subs";
    subs.forEach((r) => list.append(budgetBlock(r, true)));
    det.append(head, list);
    return det;
  };
  // Main categories that have a limit (own or from subcategories), as one fragment; null when none.
  const budgetGroups = (k) => {
    const cats = mainCats().filter((c) => limitOf(c).limit);
    if (!cats.length) return null;
    const frag = document.createDocumentFragment();
    cats.forEach((c) => frag.append(budgetGroup(c, k)));
    return frag;
  };
  const budgetsSection = (k) => {
    const groups = budgetGroups(k);
    if (!groups) return null;
    const frag = document.createDocumentFragment();
    const h = document.createElement("h3");
    h.textContent = "Budgets";
    frag.append(h, groups);
    return frag;
  };

  // ---- Configure views: each device can hide the parts it does not use. Grouped by the tab they belong to. ----
  const VIEW_GROUPS = [
    { name: "This month", items: [
      { key: "dateGroup", label: "Group paid list by date" },
    ] },
    { name: "History", items: [
      { key: "hbudgets", label: "Budgets" },
      { key: "chart", label: "Spending chart" },
      { key: "incomeChart", label: "Income chart" },
      { key: "allChart", label: "All chart" },
      { key: "merch", label: "Top merchants" },
      { key: "events", label: "Events filter" },
    ] },
    { name: "Monthly report", items: [
      { key: "rpSummary", label: "Summary" },
      { key: "rpEntries", label: "Entries list" },
      { key: "rpCredit", label: "Credit charts" },
      { key: "rpMerch", label: "Expense: top merchants" },
      { key: "rpPie", label: "Expense: category pie" },
      { key: "rpBudget", label: "Expense: budget utilisation" },
      { key: "rpTransfers", label: "Transfers" },
      { key: "rpSources", label: "Entry sources" },
    ] },
    { name: "Pivot", items: [
      { key: "pivot", label: "Pivot tab" },
      { key: "pivotPie", label: "Pie chart" },
      { key: "pivotItems", label: "Item ranking" },
      { key: "pivotTrend", label: "Trend chart" },
    ] },
  ];
  // The three parts of the Pivot tab. They need the tab on, and the tab turns off when all three are off.
  const PIVOT_PARTS = ["pivotPie", "pivotItems", "pivotTrend"];
  const VIEW_KEY = "expenses.views.v1";
  const DEFAULT_OFF = ["dateGroup"]; // these stay off until switched on; the pivot tab is on
  const viewPrefs = (() => {
    try { const v = JSON.parse(localStorage.getItem(VIEW_KEY) || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; }
  })();
  const viewOn = (key) => (typeof viewPrefs[key] === "boolean" ? viewPrefs[key] : !DEFAULT_OFF.includes(key));
  const applyViews = () => {
    $("hEventRow").hidden = !viewOn("events");
    if (!viewOn("events")) $("hEvent").value = "";
    $("hMerch").hidden = !viewOn("merch");
    $("t-pivot").hidden = !viewOn("pivot");
    if (!viewOn("pivot")) {
      $("v-pivot").hidden = true;
      if ($("t-pivot").getAttribute("aria-selected") === "true") $("t-month").click();
    }
    $("pivPie").hidden = !viewOn("pivotPie");
    $("pivItems").hidden = !viewOn("pivotItems");
    $("pivTrend").hidden = !viewOn("pivotTrend");
  };
  const setView = (key, on) => {
    viewPrefs[key] = on;
    // Pivot: turning the tab on with no parts on turns all three on; turning off the last part turns the tab off.
    if (key === "pivot" && on && !PIVOT_PARTS.some((p) => viewOn(p))) PIVOT_PARTS.forEach((p) => { viewPrefs[p] = true; });
    if (PIVOT_PARTS.includes(key) && !on && !PIVOT_PARTS.some((p) => viewOn(p))) viewPrefs.pivot = false;
    try { localStorage.setItem(VIEW_KEY, JSON.stringify(viewPrefs)); } catch (e) { /* kept for this visit only */ }
    applyViews();
    renderAll();
  };
  const renderViews = () => {
    const list = $("viewsList");
    list.textContent = "";
    VIEW_GROUPS.forEach((g) => {
      // One card per tab or menu: its heading, then its switches.
      const card = document.createElement("div");
      card.className = "view-card";
      const head = document.createElement("h3");
      head.className = "view-group";
      head.textContent = g.name;
      card.append(head);
      list.append(card);
      g.items.forEach((v) => {
        const row = document.createElement("div");
        row.className = "view-row";
        const text = document.createElement("div");
        text.className = "view-text";
        const name = document.createElement("div");
        name.className = "view-name";
        name.textContent = v.label;
        text.append(name);
        // The Pivot parts are greyed out, and do not change, while the Pivot tab is off.
        const locked = PIVOT_PARTS.includes(v.key) && !viewOn("pivot");
        row.classList.toggle("dim", locked);
        const sw = document.createElement("button");
        sw.type = "button";
        sw.className = "switch";
        sw.setAttribute("role", "switch");
        sw.setAttribute("aria-label", v.label);
        const isOn = viewOn(v.key);
        sw.setAttribute("aria-checked", String(isOn));
        sw.textContent = isOn ? "On" : "Off";
        sw.disabled = locked;
        sw.addEventListener("click", () => { if (locked) return; setView(v.key, !viewOn(v.key)); renderViews(); });
        row.append(text, sw);
        card.append(row);
      });
    });
  };
  applyViews();
  $("gearViews").addEventListener("click", () => {
    setGear(false);
    renderViews();
    $("v-views").hidden = false;
  });
  $("viewsClose").addEventListener("click", () => { $("v-views").hidden = true; });

  // ---- Monthly report (plain, no AI) ----
  // Spent counts paid entries. Still due counts entries marked due. Skipped entries are left out.
  const groupTotals = (list, keyOf) => {
    const m = new Map();
    list.forEach((x) => {
      const key = keyOf(x) || "Unknown";
      m.set(key, (m.get(key) || 0) + Number(x.amount || 0));
    });
    return [...m.entries()].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
  };
  const reportData = (k) => {
    const inMonth = state.expenses.filter((x) => x.month === k);
    const paid = inMonth.filter((x) => x.status === "paid" && !notSpend(x));
    const due = inMonth.filter((x) => x.status === "due").sort(byDate);
    const skipped = inMonth.filter((x) => x.status === "skipped").length;
    const prevSpent = sum(state.expenses.filter((x) => x.month === addMonths(k, -1) && x.status === "paid" && !notSpend(x)));
    const spent = sum(paid);
    const evIds = [...new Set(paid.filter((x) => x.eventId).map((x) => x.eventId))];
    return {
      k,
      budgets: mainCats().map((c) => rowFor(c, k)).filter((r) => r.limit),
      spent,
      dueTotal: sum(due),
      planned: spent + sum(due),
      prevSpent,
      count: paid.length,
      byCat: groupTotals(linesOf(paid), (x) => { const t = topOf(x.catId); return t ? t.name : "Uncategorised"; }),
      byPay: groupTotals(paid, (x) => payName(resolvePay(x).payId)),
      byMerchant: groupTotals(paid.filter((x) => (x.merchant || "").trim()), (x) => x.merchant.trim()).slice(0, 5),
      biggest: [...paid].sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0)).slice(0, 5),
      events: evIds.map((id) => ({ name: (evById(id) || {}).name || "Event", amount: sum(paid.filter((x) => x.eventId === id)) }))
        .sort((a, b) => b.amount - a.amount),
      due,
      skipped,
    };
  };
  const pctOf = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
  const changeText = (now, before) => {
    if (!before && !now) return "No spending in either month.";
    if (!before) return `Up from nothing last month (${money(now)} now).`;
    const diff = now - before;
    const pct = Math.round((Math.abs(diff) / before) * 100);
    if (diff === 0) return "Same as last month.";
    return `${diff > 0 ? "Up" : "Down"} ${money(Math.abs(diff))} (${pct}%) from last month (${money(before)}).`;
  };
  const reportText = (d) => {
    const lines = [];
    lines.push(`Expense report: ${monthLabel(d.k)}`);
    lines.push("");
    lines.push(`Spent: ${money(d.spent)} (${d.count} paid entries)`);
    lines.push(`Still due: ${money(d.dueTotal)} (${d.due.length} bills)`);
    lines.push(`Planned total: ${money(d.planned)}`);
    lines.push(changeText(d.spent, d.prevSpent));
    if (d.budgets.length) {
      lines.push("", "Budgets:");
      d.budgets.forEach((b) => {
        const cmp = compareText(b.spent, b.prev);
        lines.push(`- ${b.name}: ${money(b.spent)} of ${money(b.limit)} (${pctOf(b.spent, b.limit)}%)${b.split ? " from subcategory budgets" : ""}${cmp ? `. ${cmp}` : ""}`);
      });
    }
    if (d.byCat.length) {
      lines.push("", "By category:");
      d.byCat.forEach((c) => lines.push(`- ${c.name}: ${money(c.amount)} (${pctOf(c.amount, d.spent)}%)`));
    }
    if (d.byPay.length) {
      lines.push("", "By payment method:");
      d.byPay.forEach((c) => lines.push(`- ${c.name}: ${money(c.amount)} (${pctOf(c.amount, d.spent)}%)`));
    }
    if (d.byMerchant.length) {
      lines.push("", "Top merchants:");
      d.byMerchant.forEach((c) => lines.push(`- ${c.name}: ${money(c.amount)}`));
    }
    if (d.biggest.length) {
      lines.push("", "Biggest entries:");
      d.biggest.forEach((x) => lines.push(`- ${x.name || "(no name)"}${x.date ? ` (${x.date})` : ""}: ${money(x.amount)}`));
    }
    if (d.events.length) {
      lines.push("", "Events:");
      d.events.forEach((e) => lines.push(`- ${e.name}: ${money(e.amount)}`));
    }
    if (d.due.length) {
      lines.push("", "Still due:");
      d.due.forEach((x) => lines.push(`- ${x.name || "(no name)"}: ${money(x.amount)}`));
    }
    if (d.skipped) lines.push("", `Skipped this month: ${d.skipped}`);
    return lines.join("\n");
  };
  const reportSection = (title, rows, whole) => {
    if (!rows.length) return null;
    const wrap = document.createDocumentFragment();
    const h = document.createElement("h3");
    h.textContent = title;
    wrap.append(h);
    rows.forEach((r) => {
      const row = document.createElement("div");
      row.className = "rpt-row";
      const n = document.createElement("span");
      n.className = "n";
      n.textContent = r.name;
      const a = document.createElement("span");
      a.className = "a";
      a.textContent = money(r.amount) + (whole ? ` · ${pctOf(r.amount, whole)}%` : "");
      row.append(n, a);
      if (whole) {
        const bar = document.createElement("div");
        bar.className = "rpt-bar";
        const fill = document.createElement("i");
        fill.style.width = `${pctOf(r.amount, whole)}%`;
        bar.append(fill);
        row.append(bar);
      }
      wrap.append(row);
    });
    return wrap;
  };
  const kpi = (label, value) => {
    const box = document.createElement("div");
    box.className = "rpt-kpi";
    const v = document.createElement("div");
    v.className = "v";
    v.textContent = value;
    const l = document.createElement("div");
    l.className = "l";
    l.textContent = label;
    box.append(v, l);
    return box;
  };
  // ---- On-screen monthly report: sections switched on or off under Configure views → Monthly report. ----
  const rptBlock = (title, content) => {
    const s = document.createElement("section");
    s.className = "rs-sec";
    const h = document.createElement("h2");
    h.textContent = title;
    s.append(h, content);
    return s;
  };
  const rptNote = (text) => {
    const p = document.createElement("p");
    p.className = "rpt-note";
    p.textContent = text;
    return p;
  };
  // Name on the left, amount on the right, and an optional small line under it.
  const rptList = (lines) => {
    const box = document.createElement("div");
    box.className = "rs-list";
    lines.forEach((l) => {
      const row = document.createElement("div");
      row.className = "rs-line";
      const a = document.createElement("span");
      a.textContent = l.name;
      const b = document.createElement("span");
      b.className = "rs-amt";
      b.textContent = l.value;
      row.append(a, b);
      if (l.sub) {
        const s = document.createElement("span");
        s.className = "rs-sub";
        s.textContent = l.sub;
        row.append(s);
      }
      box.append(row);
    });
    return box;
  };
  // Horizontal bars. Each row is {name, amount, whole?, label?}; the bar shows amount as a share of whole.
  const rptBars = (rows, whole) => {
    const box = document.createElement("div");
    box.className = "rs-bars";
    rows.forEach((r) => {
      const base = r.whole || whole;
      const pct = pctOf(r.amount, base);
      const line = document.createElement("div");
      line.className = "rs-bar";
      const top = document.createElement("div");
      top.className = "rs-bar-top";
      const nm = document.createElement("span");
      nm.textContent = r.name;
      const v = document.createElement("span");
      v.textContent = r.label || `${money(r.amount)}${base > 0 ? ` · ${pct}%` : ""}`;
      top.append(nm, v);
      const track = document.createElement("div");
      track.className = "rs-track";
      const fill = document.createElement("span");
      fill.style.width = `${Math.min(100, Math.max(0, pct))}%`;
      if (r.whole && r.amount > r.whole) fill.className = "over";
      track.append(fill);
      line.append(top, track);
      box.append(line);
    });
    return box;
  };
  // Category pie with a legend, drawn with the same donut as History.
  const rptPie = (rows, whole) => {
    const wrap = document.createElement("div");
    wrap.className = "rs-pie";
    if (!rows.length) { wrap.append(rptNote("No category spending this month.")); return wrap; }
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 180 180");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Category split");
    const parts = rows.map((r, i) => ({ key: r.name, amount: r.amount, idx: i }));
    donut(svg, parts, whole);
    const legend = document.createElement("ul");
    legend.className = "legend";
    parts.forEach((p) => {
      const li = document.createElement("li");
      const sw = document.createElement("span");
      sw.className = "sw";
      sw.style.background = colorFor(p.idx);
      const name = document.createElement("span");
      name.textContent = p.key;
      const v = document.createElement("span");
      v.className = "v";
      v.textContent = money(p.amount);
      const pc = document.createElement("span");
      pc.className = "pct";
      pc.textContent = whole > 0 ? `${pctOf(p.amount, whole)}%` : "";
      li.append(sw, name, v, pc);
      legend.append(li);
    });
    wrap.append(svg, legend);
    return wrap;
  };

  // The figures for one month. The on-screen report and the PDF both use these, so they always agree.
  const reportFigures = (k) => {
    const d = reportData(k);
    const monthRows = state.expenses.filter((x) => x.month === k && x.status === "paid");
    const credits = monthRows.filter((x) => isCredit(x));
    const moves = monthRows.filter((x) => isMove(x));
    const received = sum(credits);
    const spent = d.spent;
    const dated = (a, b) => (a.date || "").localeCompare(b.date || "") || (a.createdAt || 0) - (b.createdAt || 0);
    return {
      k,
      monthLabel: monthLabel(k),
      spent,
      received,
      net: received - spent,
      dueTotal: d.dueTotal,
      dueCount: d.due.length,
      skipped: d.skipped,
      balances: accountsOf().filter((a) => a.type !== "debit").map((a) => (a.type === "credit"
        ? { name: a.name, amount: cardOwed(a), sub: "Owed on card" }
        : { name: a.name, amount: bankBalance(a), sub: a.type === "cash" ? "Cash" : "Bank balance" })),
      entries: [...monthRows].sort(dated).map((x) => {
        const r = resolvePay(x);
        return {
          date: x.date || "",
          name: x.name || "(no name)",
          kind: isCredit(x) || isSettle(x) ? "↙" : isMove(x) ? "⇄" : "↗",
          amount: Number(x.amount || 0),
          via: isCredit(x) ? payName(x.receivedIn)
            : isMove(x) ? `${payName(x.fromId)} → ${payName(x.toId)}`
              : [payName(r.payId), payName(r.accId)].filter(Boolean).join(" · "),
        };
      }),
      creditKinds: groupTotals(credits, (x) => x.creditKind || "Other"),
      creditIn: groupTotals(credits, (x) => payName(x.receivedIn) || "Unknown"),
      merchants: d.byMerchant,
      categories: d.byCat,
      budgets: d.budgets.map((b) => ({ name: b.name, spent: Number(b.spent || 0), limit: Number(b.limit || 0) })),
      transfers: [...moves].sort(dated).map((x) => ({
        date: x.date || "",
        name: x.name || "Transfer",
        amount: Number(x.amount || 0),
        from: payName(x.fromId),
        to: payName(x.toId),
      })),
    };
  };

  const renderReport = () => {
    showReady();
    const k = $("reportMonth").value || selMonth;
    const f = reportFigures(k);
    const body = $("reportBody");
    body.textContent = "";
    const head = document.createElement("h3");
    head.textContent = f.monthLabel;
    body.append(head);
    const sections = [];

    // 1. Summary: balances (as of today) and the month's totals.
    if (viewOn("rpSummary")) {
      const lines = f.balances.map((b) => ({ name: b.name, value: money(b.amount), sub: b.sub }));
      lines.push({ name: "Total spent", value: money(f.spent) });
      lines.push({ name: "Total credits", value: money(f.received) });
      lines.push({ name: "Net (credits less spent)", value: money(f.net) });
      lines.push({ name: "Still due", value: money(f.dueTotal), sub: `${f.dueCount} bill${f.dueCount === 1 ? "" : "s"} not yet paid` });
      const wrap = document.createElement("div");
      wrap.append(rptList(lines), rptNote("Balances are as of today."));
      sections.push(rptBlock("Summary", wrap));
    }

    // 2. Entries: every paid credit, expense and transfer, by date, for tallying against the bank.
    if (viewOn("rpEntries")) {
      if (!f.entries.length) {
        sections.push(rptBlock("Entries", rptNote("No paid entries this month.")));
      } else {
        const lines = f.entries.map((e) => ({ name: `${e.date} · ${e.name}`, value: `${e.kind} ${money(e.amount)}`, sub: e.via }));
        sections.push(rptBlock(`Entries (${f.entries.length})`, rptList(lines)));
      }
    }

    // 3. Credit charts: income by kind and by the account it went into.
    if (viewOn("rpCredit")) {
      const wrap = document.createElement("div");
      if (!f.received) {
        wrap.append(rptNote("No credits this month."));
      } else {
        wrap.append(rptNote("By kind"), rptBars(f.creditKinds, f.received));
        wrap.append(rptNote("Received in"), rptBars(f.creditIn, f.received));
      }
      sections.push(rptBlock("Credit charts", wrap));
    }

    // 4. Expense charts: top merchants, category pie, budget utilisation.
    if (viewOn("rpMerch")) {
      sections.push(rptBlock("Top merchants", f.merchants.length
        ? rptBars(f.merchants, f.spent)
        : rptNote("No merchants recorded this month.")));
    }
    if (viewOn("rpPie")) {
      sections.push(rptBlock("Expense categories", rptPie(f.categories, f.spent)));
    }
    if (viewOn("rpBudget")) {
      const rows = f.budgets.map((b) => ({ name: b.name, amount: b.spent, whole: b.limit, label: `${money(b.spent)} of ${money(b.limit)}` }));
      sections.push(rptBlock("Budget utilisation", rows.length
        ? rptBars(rows, 0)
        : rptNote("No budgets set for categories.")));
    }

    // 5. Transfers: card bills and moves between accounts. Never counted as spending.
    if (viewOn("rpTransfers")) {
      if (!f.transfers.length) {
        sections.push(rptBlock("Transfers", rptNote("No transfers this month.")));
      } else {
        const lines = f.transfers.map((t) => ({ name: `${t.date} · ${t.name}`, value: money(t.amount), sub: `${t.from} → ${t.to}` }));
        sections.push(rptBlock(`Transfers (${f.transfers.length})`, rptList(lines)));
      }
    }

    if (!sections.length) sections.push(rptNote("Every section is switched off. Turn some on under Configure views → Monthly report."));
    sections.forEach((sec) => body.append(sec));
    if (f.skipped) body.append(rptNote(`${f.skipped} skipped this month (not counted).`));
    return reportData(k);
  };

  const closeReport = () => { $("v-report").hidden = true; };
  $("gearReport").addEventListener("click", () => {
    setGear(false);
    fillMonthSelect($("reportMonth"));
    $("reportNote").textContent = "";
    $("reportText").hidden = true;
    $("v-report").hidden = false;
    renderReport();
  });
  $("reportMonth").addEventListener("change", renderReport);
  $("reportClose").addEventListener("click", closeReport);
  // ---- Monthly report PDF. The app sends the figures; Google Sheets lays them out and makes the PDF. ----
  // On the phone the PDF is saved to Documents (Filesystem plugin), then Share opens the "Open with" sheet.
  // The last report stays on the report screen until it is dismissed.
  const READY_KEY = "expenses.report.ready.v1";
  const nativePlugins = () => {
    const C = window.Capacitor;
    if (!C || !C.isNativePlatform || !C.isNativePlatform()) return null;
    return C.Plugins && C.Plugins.Filesystem && C.Plugins.Share ? C.Plugins : null;
  };
  const shareSheet = (uri, name) => nativePlugins().Share.share({ title: name, dialogTitle: "Open PDF with", files: [uri] });
  const setReportStatus = (msg, isError) => {
    $("reportNote").textContent = msg;
    $("reportNote").style.color = isError ? "var(--danger)" : "";
    // Keep the status next to the buttons in view, even when the report below is showing.
    $("reportNote").scrollIntoView({ block: "nearest" });
  };
  const readReady = () => { try { return JSON.parse(localStorage.getItem(READY_KEY) || "null"); } catch (e) { return null; } };
  const writeReady = (v) => {
    try {
      if (v) localStorage.setItem(READY_KEY, JSON.stringify(v));
      else localStorage.removeItem(READY_KEY);
    } catch (e) { /* kept for this visit only */ }
  };
  const showReady = () => {
    const r = readReady();
    $("reportReady").hidden = !r;
    if (!r) return;
    $("reportReadyName").textContent = r.name;
    $("reportReadyAt").textContent = `Ready ${new Date(r.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`;
  };
  // A report that finished while the app was closed or in the background opens its card once.
  // The card stays until it is dismissed; this only chooses when the report screen opens by itself.
  const openReportIfNew = () => {
    const r = readReady();
    if (!r || r.seen || !nativePlugins()) return;
    writeReady({ ...r, seen: true });
    $("reportNote").textContent = "";
    $("reportText").hidden = true;
    $("v-report").hidden = false;
    renderReport();
  };
  const openReady = async () => {
    const r = readReady();
    if (!r) return;
    if (!nativePlugins()) return setReportStatus("Open the app on your phone to share this PDF.", true);
    try {
      const plugins = window.Capacitor && window.Capacitor.Plugins;
      if (plugins && plugins.FileOpener) await plugins.FileOpener.open({ filePath: r.uri, contentType: "application/pdf" });
      else await shareSheet(r.uri, r.name);
    } catch (err) {
      setReportStatus("Could not open the PDF. " + ((err && err.message) || ""), true);
    }
  };
  // The figures for the chosen month, plus which sections are switched on. Google Sheets lays out only what is on.
  const reportPayload = (k) => {
    const f = reportFigures(k);
    return {
      month: k,
      monthLabel: f.monthLabel,
      generatedAt: new Date().toISOString(),
      spent: f.spent,
      received: f.received,
      net: f.net,
      dueTotal: f.dueTotal,
      dueCount: f.dueCount,
      skipped: f.skipped,
      include: {
        summary: viewOn("rpSummary"),
        entries: viewOn("rpEntries"),
        credit: viewOn("rpCredit"),
        merch: viewOn("rpMerch"),
        pie: viewOn("rpPie"),
        budget: viewOn("rpBudget"),
        transfers: viewOn("rpTransfers"),
        sources: viewOn("rpSources"),
      },
      balances: f.balances,
      entries: f.entries,
      creditKinds: f.creditKinds,
      creditIn: f.creditIn,
      merchants: f.merchants,
      categories: f.categories,
      budgets: f.budgets,
      transfers: f.transfers,
    };
  };
  const requestPdf = async () => {
    const k = $("reportMonth").value || selMonth;
    const btn = $("reportPdf");
    btn.disabled = true;
    setReportStatus("Preparing your report. This takes a few seconds…");
    try {
      const b64 = await window.callApi("api_buildReportPdf", reportPayload(k));
      if (!b64) throw new Error("The sheet sent nothing back.");
      const name = `expense-report-${k}.pdf`;
      const P = nativePlugins();
      if (!P) {
        // In a browser the file downloads directly.
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        setReportStatus("Report downloaded.");
        return;
      }
      const written = await P.Filesystem.writeFile({ path: name, data: b64, directory: "DOCUMENTS", recursive: true });
      writeReady({ name, uri: written.uri, at: Date.now(), seen: false });
      showReady();
      // Saved to Documents. Sharing is manual: the card's Open button opens the share sheet.
      setReportStatus("Report ready. Tap Open on the card to share it.");
      if (document.hidden && window.Reminders && Reminders.showReportReady) {
        try { Reminders.showReportReady(name); } catch (e) { /* no notification */ }
      }
    } catch (err) {
      setReportStatus("Could not make the report. " + ((err && err.message) || ""), true);
    } finally {
      btn.disabled = false;
    }
  };
  $("reportPdf").addEventListener("click", requestPdf);
  $("reportOpenFile").addEventListener("click", openReady);
  // Opening the app from the notification (or coming back to it) shows an unseen report once.
  setTimeout(openReportIfNew, 1500);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(openReportIfNew, 300); });
  $("reportDismiss").addEventListener("click", () => { writeReady(null); showReady(); });

  $("reportCopy").addEventListener("click", async () => {
    const text = reportText(reportData($("reportMonth").value || selMonth));
    try {
      await navigator.clipboard.writeText(text);
      $("reportNote").textContent = "Report copied. You can paste it into WhatsApp or a message.";
      $("reportText").hidden = true;
    } catch (e) {
      $("reportText").value = text;
      $("reportText").hidden = false;
      $("reportText").select();
      $("reportNote").textContent = "Copy did not work here. Press and hold the text below to copy it.";
    }
  });

  // ---- Export and backup ----
  const csvCell = (v) => {
    const t = v == null ? "" : String(v);
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  // Excel reads the byte-order mark as UTF-8, so names with ₹ or other characters display correctly.
  const toCsv = (rows) => "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  const EXPORT_HEAD = ["Month", "Date", "Item", "Merchant", "Category", "Payment method", "Account or card", "Verified via", "Event", "Amount", "Status", "Note"];
  const exportLine = (x) => {
    const r = resolvePay(x);
    const ev = evById(x.eventId);
    return [
      x.month || "", x.date || "", x.name || "", x.merchant || "", catText(x),
      payName(r.payId) || x.method || "", payName(r.accId) || x.account || "", payName(r.verId) || x.verify || "",
      ev ? ev.name : "", x.amount, x.status || "", x.note || "",
    ];
  };
  const byDate = (a, b) => (a.month || "").localeCompare(b.month || "") || (a.date || "").localeCompare(b.date || "") || (a.name || "").localeCompare(b.name || "");
  const exportMonths = () => {
    const set = new Set([thisMonth, ...state.expenses.map((x) => x.month).filter(Boolean)]);
    return [...set].sort().reverse();
  };
  const fillMonthSelect = (sel) => {
    const keep = sel.value;
    sel.textContent = "";
    exportMonths().forEach((k) => sel.append(new Option(monthLabel(k), k)));
    sel.value = exportMonths().includes(keep) ? keep : selMonth;
  };
  const fillExportMonths = () => {
    const sel = $("exportMonth");
    const keep = sel.value;
    sel.textContent = "";
    exportMonths().forEach((k) => sel.append(new Option(monthLabel(k), k)));
    sel.value = exportMonths().includes(keep) ? keep : selMonth;
  };
  // Saves a file. The text also goes in a box below, so it can be copied if the download does not start.
  const saveFile = (filename, text, type, msg) => {
    try {
      const url = URL.createObjectURL(new Blob([text], { type }));
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (e) { /* the box below still has the file text */ }
    const big = text.length > 20000;
    $("exportText").value = big ? "" : text;
    $("exportText").hidden = big;
    $("exportNote").textContent = `${msg} Saved as ${filename}.${big ? "" : " If no file downloaded, copy the text in the box below."}`;
  };
  const exportReady = () => {
    if (ready) return true;
    setStatus("Wait for the list to finish loading, then export.", true);
    return false;
  };
  const closeExport = () => { $("v-export").hidden = true; };
  $("gearExport").addEventListener("click", () => {
    setGear(false);
    fillExportMonths();
    $("exportNote").textContent = "";
    $("exportText").hidden = true;
    $("v-export").hidden = false;
  });
  $("exportClose").addEventListener("click", closeExport);
  $("exportMonthGo").addEventListener("click", () => {
    if (!exportReady()) return;
    const k = $("exportMonth").value || selMonth;
    const list = state.expenses.filter((x) => x.month === k && x.status !== "skipped").sort(byDate);
    const text = toCsv([EXPORT_HEAD, ...list.map(exportLine)]);
    saveFile(`expenses-${k}.csv`, text, "text/csv", list.length ? `${list.length} entries for ${monthLabel(k)}.` : `No entries for ${monthLabel(k)}.`);
  });
  $("exportAllGo").addEventListener("click", () => {
    if (!exportReady()) return;
    const list = state.expenses.filter((x) => x.status !== "skipped").sort(byDate);
    const text = toCsv([EXPORT_HEAD, ...list.map(exportLine)]);
    saveFile(`expenses-all-${localDate()}.csv`, text, "text/csv", `${list.length} entries in total.`);
  });
  $("exportBackupGo").addEventListener("click", () => {
    if (!exportReady()) return;
    const backup = {
      app: "monthly-expenses",
      version: 1,
      exportedAt: new Date().toISOString(),
      categories: state.categories,
      payments: state.payments,
      events: state.events,
      recurring: state.recurring,
      expenses: state.expenses,
    };
    const count = state.expenses.length;
    saveFile(`expenses-backup-${localDate()}.json`, JSON.stringify(backup, null, 2), "application/json", `Full backup: ${count} entries, ${state.categories.length} categories, ${state.payments.length} payment items.`);
  });

  // ---- Tabs ----
  const tabs = ["month", "recurring", "history", "balances", "owed", "pivot"];
  const showTab = (name) => {
    tabs.forEach((t) => {
      $("t-" + t).setAttribute("aria-selected", String(t === name));
      $("v-" + t).hidden = t !== name;
    });
    renderAll();
  };
  tabs.forEach((t) => $("t-" + t).addEventListener("click", () => showTab(t)));

  // ---- Swipe between tabs. The page follows the finger; a long enough drag goes to the next tab on the left or right,
  // a short one springs back. Vertical scrolling and sideways scrolling areas (tables, charts) are left alone,
  // and drags that start at the screen edge are ignored so the Android back gesture still works.
  (() => {
    const area = document;
    const EDGE = 24;
    const visibleTabs = () => tabs.filter((t) => !$("t-" + t).hidden);
    const current = () => tabs.find((t) => $("t-" + t).getAttribute("aria-selected") === "true");
    const scrollsSideways = (el) => {
      for (let n = el; n && n !== area; n = n.parentElement) {
        const o = getComputedStyle(n).overflowX;
        if ((o === "auto" || o === "scroll") && n.scrollWidth > n.clientWidth + 2) return true;
      }
      return false;
    };
    let g = null; // the drag in progress
    area.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1) { g = null; return; }
      const p = e.touches[0];
      if (p.clientX < EDGE || p.clientX > window.innerWidth - EDGE) return;
      if (e.target.closest("input, textarea, select, [contenteditable]") || scrollsSideways(e.target)) return;
      if (document.querySelector(".float:not([hidden])")) return;
      g = { x: p.clientX, y: p.clientY, dx: 0, axis: null, el: $("v-" + current()) };
    }, { passive: true });
    area.addEventListener("touchmove", (e) => {
      if (!g || e.touches.length !== 1) return;
      const p = e.touches[0];
      const dx = p.clientX - g.x;
      const dy = p.clientY - g.y;
      if (!g.axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        g.axis = Math.abs(dx) > Math.abs(dy) * 1.5 ? "x" : "y";
      }
      if (g.axis !== "x") { g = null; return; }
      g.dx = dx;
      const list = visibleTabs();
      const i = list.indexOf(current());
      // At the first or last tab the page moves only a little, so the end is felt.
      const stuck = (dx > 0 && i === 0) || (dx < 0 && i === list.length - 1);
      g.el.style.transform = `translateX(${stuck ? dx * 0.2 : dx}px)`;
    }, { passive: true });
    const finish = () => {
      if (!g) return;
      const d = g;
      g = null;
      const el = d.el;
      if (d.axis !== "x") { el.style.transform = ""; return; }
      const list = visibleTabs();
      const i = list.indexOf(current());
      const width = window.innerWidth;
      const next = d.dx < 0 ? i + 1 : i - 1;
      const go = !!list[next] && Math.abs(d.dx) > Math.max(60, width * 0.2);
      if (!go) {
        el.animate([{ transform: el.style.transform }, { transform: "translateX(0)" }], { duration: 150, easing: "ease-out" })
          .onfinish = () => { el.style.transform = ""; };
        return;
      }
      const out = d.dx < 0 ? -width : width;
      el.animate([{ transform: el.style.transform }, { transform: `translateX(${out}px)` }], { duration: 140, easing: "ease-in" })
        .onfinish = () => {
          el.style.transform = "";
          showTab(list[next]);
          $("v-" + list[next]).animate(
            [{ transform: `translateX(${-out}px)` }, { transform: "translateX(0)" }],
            { duration: 200, easing: "ease-out" }
          );
        };
    };
    area.addEventListener("touchend", finish, { passive: true });
    area.addEventListener("touchcancel", finish, { passive: true });
  })();

  // ---- Settings (gear) ----
  const gearBtn = $("gearBtn");
  const gearMenu = $("gearMenu");
  const setGear = (open) => {
    gearMenu.hidden = !open;
    gearBtn.setAttribute("aria-expanded", String(open));
  };
  const closeCats = () => {
    catPanel = null;
    $("v-categories").hidden = true;
  };
    // ---- Settings page ----
  const settingsEl = $("v-settings");
  // A screen opened from the Settings page returns to Settings when Android back is pressed.
  let settingsParent = false;
  const openSettings = () => { setGear(false); settingsParent = false; settingsEl.hidden = false; };
  const closeSettings = () => { settingsEl.hidden = true; };
  const returnToSettings = () => {
    if (settingsParent) { settingsParent = false; settingsEl.hidden = false; }
  };
  gearBtn.addEventListener("click", openSettings);
  $("settingsClose").addEventListener("click", closeSettings);
  // Done on the Security sheet also goes back to Settings when it was opened from there.
  $("secClose").addEventListener("click", returnToSettings);
  settingsEl.querySelectorAll("[data-go]").forEach((btn) => {
    btn.addEventListener("click", () => {
      closeSettings();
      settingsParent = true;
      $(btn.dataset.go).click(); // runs the existing action for that feature
    });
  });

  // ---- About: version and developer details. Edit APP_INFO when you release a new version. ----
  const APP_INFO = {
    name: "Expense Tracker",
    version: "2.0",
    build: "2",
    released: "2026-12-09",
  };
  const openAbout = () => {
    setGear(false);
    settingsParent = true;
    $("aboutName").textContent = APP_INFO.name;
    $("aboutVersion").textContent = APP_INFO.version;
    $("aboutBuild").textContent = APP_INFO.build;
    $("aboutDate").textContent = APP_INFO.released;
    $("v-about").hidden = false;
  };
  $("gearAbout").addEventListener("click", openAbout);
  $("aboutClose").addEventListener("click", () => {
    $("v-about").hidden = true;
    if (settingsParent) openSettings();
  });

  // ---- Theme ----
  const THEME_KEY = "expenses.theme.v1";
  const applyTheme = (v) => {
    if (v === "light" || v === "dark") document.documentElement.setAttribute("data-theme", v);
    else document.documentElement.removeAttribute("data-theme");
  };
  const themePick = $("themePick");
  let savedTheme = "system";
  try { savedTheme = localStorage.getItem(THEME_KEY) || "system"; } catch (e) { savedTheme = "system"; }
  themePick.value = savedTheme;
  applyTheme(savedTheme);
  themePick.addEventListener("change", () => {
    try { localStorage.setItem(THEME_KEY, themePick.value); } catch (e) { /* applies until reload */ }
    applyTheme(themePick.value);
  });
    // ---- Reminders ----
  const REM_KEY = "expenses.reminders.v1";
  // Morning and evening (the old "night" reminder). Each has its own on/off, time, and two content choices.
  const remDefaults = {
    morningOn: false, morningTime: "08:00", morningVisits: true, morningBills: true, morningAlerts: false,
    nightOn: false, nightTime: "21:00", nightVisits: true, nightBills: true, nightAlerts: false,
  };
  const remState = (() => {
    try { return { ...remDefaults, ...JSON.parse(localStorage.getItem(REM_KEY) || "{}") }; }
    catch (e) { return { ...remDefaults }; }
  })();
  const remEls = {
    morningOn: $("remMorningOn"),
    morningTime: $("remMorningTime"),
    morningVisits: $("remMorningVisits"),
    morningBills: $("remMorningBills"),
    morningAlerts: $("remMorningAlerts"),
    nightOn: $("remEveningOn"),
    nightTime: $("remEveningTime"),
    nightVisits: $("remEveningVisits"),
    nightBills: $("remEveningBills"),
    nightAlerts: $("remEveningAlerts"),
  };
  const toMinutes = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  // Saves the choices and tells the phone when to remind. The old keys stay so the phone code keeps working.
  const pushReminders = () => {
    try { localStorage.setItem(REM_KEY, JSON.stringify(remState)); } catch (e) { /* kept on the phone only */ }
    if (window.Reminders) {
      Reminders.setSettings(JSON.stringify({
        morningOn: remState.morningOn,
        morningMin: toMinutes(remState.morningTime),
        morningVisits: remState.morningVisits,
        morningBills: remState.morningBills,
        morningAlerts: remState.morningAlerts,
        nightOn: remState.nightOn,
        nightMin: toMinutes(remState.nightTime),
        nightVisits: remState.nightVisits,
        nightBills: remState.nightBills,
        nightAlerts: remState.nightAlerts,
      }));
    }
  };
  // Everything under a notification is greyed out while that notification is off.
  const syncRemindersUi = () => {
    $("remMorningSub").classList.toggle("off", !remState.morningOn);
    $("remEveningSub").classList.toggle("off", !remState.nightOn);
    [remEls.morningTime, remEls.morningVisits, remEls.morningBills, remEls.morningAlerts].forEach((el) => { el.disabled = !remState.morningOn; });
    [remEls.nightTime, remEls.nightVisits, remEls.nightBills, remEls.nightAlerts].forEach((el) => { el.disabled = !remState.nightOn; });
  };
  Object.keys(remEls).forEach((k) => {
    const el = remEls[k];
    if (el.type === "checkbox") el.checked = remState[k];
    else el.value = remState[k];
    el.addEventListener("change", () => {
      remState[k] = el.type === "checkbox" ? el.checked : el.value;
      syncRemindersUi();
      pushReminders();
    });
  });
  $("gearRem").addEventListener("click", () => {
    setGear(false);
    $("v-reminders").hidden = false;
    syncRemindersUi();
  });
  $("remClose").addEventListener("click", () => { $("v-reminders").hidden = true; });

  // ---- Who is using this phone: asked once, then changeable under Settings → This phone ----
  const showWho = (first) => {
    const w = window.readWho();
    $("whoName").value = w ? w.name : "";
    $("whoPhone").textContent = `Phone: ${window.phoneModel()}`;
    $("whoCancel").hidden = first;
    $("whoBox").hidden = false;
    $("whoName").focus();
  };
  const showWhoNow = () => { $("whoNow").textContent = window.myTag() || "Not set"; };
  $("whoForm").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const name = $("whoName").value.trim();
    if (!name) return setStatus("Enter a name.", true);
    window.saveWho(name);
    $("whoBox").hidden = true;
    showWhoNow();
    setStatus("Saved.");
  });
  $("whoCancel").addEventListener("click", () => { $("whoBox").hidden = true; });
  $("whoOpen").addEventListener("click", () => showWho(false));
  showWhoNow();
  if (!window.readWho()) showWho(true);
  syncRemindersUi();
  pushReminders();
    // ---- Hardware back button ----
  // Closes the topmost open panel. Returns false when nothing is open, so the app can leave as usual.
  window.handleBack = () => {
    if (!$("v-ledger").hidden) { closeLedger(); return true; }
    if (!$("v-rule").hidden) { closeRule(); return true; }
    if (window.lightboxOpen && window.lightboxOpen()) {
    window.closeLightbox();
    return true;
    }
    // The PIN setup sheet goes back to the Security sheet, the same as its Cancel button.
    const pinSheet = $("pinSheet");
    if (pinSheet && !pinSheet.hidden) { $("pinCancel").click(); return true; }
    // Security and privacy is a sheet of its own; back closes it and returns to Settings.
    const sec = $("securitySheet");
    if (sec && !sec.hidden) { sec.hidden = true; returnToSettings(); return true; }
    // The Profile name form closes first. Settings underneath stays open.
    const who = $("whoBox");
    if (who && !who.hidden && window.readWho()) { who.hidden = true; return true; }
    // Recurring tab: back closes the add-recurring form first.
    if (!$("v-recurring").hidden && !$("recPanel").hidden) { setRecOpen(false); return true; }
    // This month shows one form at a time. Back closes that form first; the app leaves only when none is open.
    if (!$("v-month").hidden && !$("addPanel").hidden) { setAddOpen(false); return true; }
    if (!$("v-month").hidden && openId) { openId = null; renderMonth(true); return true; }
    const open = [...document.querySelectorAll(".float")].filter((el) => !el.hidden);
    if (!open.length) return false;
    const top = open[open.length - 1];
    // Settings is the top level: back from it returns to the home screen.
    if (top === settingsEl) { closeSettings(); return true; }
    const hooks = {
      "v-categories": closeCats,
      "v-payments": closePays,
      "v-events": closeEvents,
      "v-export": closeExport,
      "v-report": closeReport,
    };
    if (hooks[top.id]) hooks[top.id](); else top.hidden = true;
    // A screen opened from Settings goes back to Settings.
    returnToSettings();
    return true;
  };

  $("gearCats").addEventListener("click", () => {
    setGear(false);
    $("v-categories").hidden = false;
    renderCategories(true);
  });
  $("catClose").addEventListener("click", closeCats);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    setGear(false);
    closeSettings();
    closeCats();
    closePays();
    closeEvents();
    closeExport();
    closeReport();
  });

  // ---- Store mode: mark a store visit now (picture, location or just a mark); make the entry later ----
  // A visit is saved to the cloud, so any device can make the entry. The sheet keeps a small record; pictures go to Drive.
  const MODE_KEY = "expenses.mode.v1";
  const OLD_CAP_KEY = "expenses.captures.v1";
  const CAP_LABEL = { photo: "Bill picture", location: "Location", mark: "Marked, no details" };
  const STORE_ICON = '<path d="M4 9h16l-1-5H5z"/><path d="M5 9v11h14V9"/><path d="M9 20v-6h6v6"/>';
  const HOME_ICON = '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>';
  const capCol = db.collection("captures");
  const pictures = new Map(); // capture id -> picture (data URL), kept while this page is open
  const fetching = new Map(); // capture id -> download of its picture in progress
  let captures = [];
  let activeCaptureId = null;
  let storeMode = false;
  try { storeMode = localStorage.getItem(MODE_KEY) === "store"; } catch (e) { storeMode = false; }
  let clearArmed = false;
  let pendingPicture = null; // picture chosen for the visit being marked
  let locOn = false; // location switch on the message bar

  const capMsg = (text, bad = false) => {
    const m = $("capMsg");
    m.textContent = text;
    m.classList.toggle("warn", bad);
  };
  const timeText = (t) => new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const dayKey = (t) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const mapsLink = (c) => `https://www.google.com/maps?q=${c.lat},${c.lng}`;
  const newCaptureId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const capRef = (id) => db.doc(`captures/${id}`);

  // Shrinks a picked or taken picture so it is small to save; bill text stays readable at this size.
  const shrinkImage = (file) => new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      // 1400px keeps the printed amount on a bill readable when zoomed; the picture is still small enough to store.
      const r = Math.min(1, 1400 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * r);
      c.height = Math.round(img.height * r);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("not a picture")); };
    img.src = url;
  });
  const getPlace = () => new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("no location"));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), acc: Math.round(p.coords.accuracy) }),
      () => reject(new Error("denied")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });

  // The picture of a saved visit: from memory when we have it, otherwise from Drive.
  const pictureOf = (id) => {
    if (pictures.has(id)) return Promise.resolve(pictures.get(id));
    if (!fetching.has(id)) {
      const job = db.pictureOf(id).then((url) => {
        fetching.delete(id);
        if (url) pictures.set(id, url);
        return url || null;
      }, (e) => {
        fetching.delete(id);
        throw e;
      });
      fetching.set(id, job);
    }
    return fetching.get(id);
  };
  // Full-size viewer: tap the picture to zoom in and out, scroll to read a long bill, tap × or outside it to close.
  let lightboxEl = null;
  const closeLightbox = () => { if (lightboxEl) lightboxEl.hidden = true; };
  window.lightboxOpen = () => !!lightboxEl && !lightboxEl.hidden;
  window.closeLightbox = closeLightbox;
  const showLightbox = (url) => {
    if (!lightboxEl) {
      lightboxEl = document.createElement("div");
      lightboxEl.className = "lightbox";
      lightboxEl.setAttribute("role", "dialog");
      lightboxEl.setAttribute("aria-label", "Bill picture");
      lightboxEl.hidden = true;
      const close = document.createElement("button");
      close.type = "button";
      close.className = "lb-close";
      close.textContent = "×";
      close.setAttribute("aria-label", "Close picture");
      close.addEventListener("click", (e) => { e.stopPropagation(); closeLightbox(); });
      const big = document.createElement("img");
      big.alt = "Bill picture, full size";
      big.addEventListener("click", (e) => { e.stopPropagation(); lightboxEl.classList.toggle("zoomed"); });
      lightboxEl.append(close, big);
      lightboxEl.addEventListener("click", (e) => { if (e.target === lightboxEl) closeLightbox(); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeLightbox(); });
      document.body.append(lightboxEl);
    }
    lightboxEl.querySelector("img").src = url;
    lightboxEl.classList.remove("zoomed");
    lightboxEl.scrollTop = 0;
    lightboxEl.hidden = false;
  };
  const openPicture = (c) => {
    pictureOf(c.id)
      .then((url) => {
        if (url) showLightbox(url);
        else capMsg("This picture is not available yet. It may still be uploading.", true);
      })
      .catch(() => capMsg("The picture could not be loaded. Check the connection and try again.", true));
  };
  // A small picture you can tap to open full size.
  const thumbOf = (c, cls) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cap-open";
    btn.title = "Open picture";
    btn.setAttribute("aria-label", "Open bill picture");
    const img = document.createElement("img");
    img.className = cls;
    img.alt = "Bill picture";
    pictureOf(c.id)
      .then((url) => { if (url) img.src = url; })
      .catch(() => { img.alt = "Picture not available right now"; });
    btn.append(img);
    btn.addEventListener("click", () => openPicture(c));
    return btn;
  };
  $("trayThumb").addEventListener("click", () => { if (pendingPicture) showLightbox(pendingPicture); });
  const linkOf = (c) => {
    const a = document.createElement("a");
    a.href = mapsLink(c);
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = "Open location";
    return a;
  };
  // Shows the reference of the visit being entered, above the add form.
  const showRef = (c) => {
    const box = $("addRef");
    box.textContent = "";
    box.hidden = !c;
    if (!c) return;
    if (c.hasPicture) box.append(thumbOf(c, "cap-thumb"));
    const text = document.createElement("div");
    text.className = "cap-ref-text";
    text.textContent = `From store visit · ${timeText(c.at)}${c.note ? " · " + c.note : ""}`;
    box.append(text);
    if (c.lat !== undefined) box.append(linkOf(c));
  };
  const clearRef = () => { activeCaptureId = null; showRef(null); };

  const makeEntry = (c) => {
    activeCaptureId = c.id;
    const day = dayKey(c.at);
    const month = day.slice(0, 7);
    if (month !== selMonth && mSel.querySelector(`option[value="${month}"]`)) {
      mSel.value = month;
      mSel.dispatchEvent(new Event("change"));
    }
    resetExpEdit();
    addForm.elements.name.value = c.note || "Store visit";
    if (day.slice(0, 7) === selMonth) addForm.elements.date.value = day;
    resetTxn();
    showRef(c);
    setAddOpen(true);
    $("addPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Removes a visit from every device once it is processed or discarded (its picture goes to the Drive trash).
  const removeCapture = (id) => {
    pictures.delete(id);
    capRef(id).delete();
  };

  const showTray = () => {
    $("capTray").hidden = !pendingPicture;
    if (pendingPicture) $("trayThumb").src = pendingPicture;
  };
  const setLoc = (on) => {
    locOn = on;
    const b = $("capLoc");
    const text = on ? "Location on: saved with this visit" : "Location off";
    b.setAttribute("aria-pressed", String(on));
    b.title = text;
    b.setAttribute("aria-label", text);
  };
    const onPicture = async (input) => {
    const files = [...input.files].slice(0, 10); // same limit as the widget
    input.value = ""; // lets the same photo be picked again later
    if (!files.length) return;
    capMsg("Preparing the picture…");
    try {
      pendingPicture = files.length === 1
        ? await shrinkImage(files[0])
        : await joinPictures(files);
      showTray();
      capMsg(files.length > 1
        ? files.length + " pictures joined. Add a note if you like, then tap send."
        : "Picture ready. Add a note if you like, then tap send.");
    } catch (e) {
      capMsg("That file could not be read as a picture.", true);
    }
  };
  // The send button marks the visit. With nothing typed, it is a plain mark.
  const sendVisit = async () => {
    const send = $("capSend");
    if (send.disabled) return;
    send.disabled = true;
    let place = null;
    let missed = false;
    if (locOn) {
      capMsg("Getting your location…");
      try { place = await getPlace(); } catch (e) { missed = true; }
    }
    const id = newCaptureId();
    const picture = pendingPicture;
    const note = $("capNote").value.trim();
    if (picture) pictures.set(id, picture);
    db.addCapture(id, { kind: picture ? "photo" : place ? "location" : "mark", at: Date.now(), note, ...(place || {}) }, picture);
    pendingPicture = null;
    $("capNote").value = "";
    showTray();
    send.disabled = false;
    capMsg(missed ? "Marked. Location was not available, so it is not saved." : "Marked. Make the entry when you are at home.", missed);
  };

  // Eye icons for the amounts button on the Paid list.
  const EYE_ATTR = 'viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"';
  const EYE_CLOSED = `<svg ${EYE_ATTR}><path d="M3.5 9.5 Q12 17.5 20.5 9.5"/><path d="M7.75 12.5 L6.8 15.8"/><path d="M12 13.5 L12 17"/><path d="M16.25 12.5 L17.2 15.8"/></svg>`;
  const EYE_OPEN = `<svg ${EYE_ATTR}><path d="M3.5 12.5 Q12 3.5 20.5 12.5"/><path d="M7.75 9.1 L5.6 6.2"/><path d="M12 8 L12 4.3"/><path d="M16.25 9.1 L18.4 6.2"/><circle cx="12" cy="15.5" r="4.6" fill="currentColor" stroke="none"/></svg>`;
  $("capLoc").addEventListener("click", () => setLoc(!locOn));
  $("capPhoto").addEventListener("change", () => onPicture($("capPhoto")));
  $("capPick").addEventListener("change", () => onPicture($("capPick")));
  $("trayRemove").addEventListener("click", () => { pendingPicture = null; showTray(); capMsg(""); });
  $("capSend").addEventListener("click", sendVisit);
  $("capNote").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sendVisit(); } });

    // Visits saved by the home-screen widget. Read when the page is shown, then sent through the same queue.
  const takeWidgetVisits = () => {
    if (!window.WidgetQueue) return; // not running inside the Android app
    let items = [];
    try { items = JSON.parse(WidgetQueue.take() || "[]"); } catch (e) { return; }
    items.forEach((v) => {
      const place = v.lat !== undefined ? { lat: v.lat, lng: v.lng, acc: v.acc } : {};
      const picture = v.picture ? (WidgetQueue.readPicture(v.picture) || null) : null;
      db.addCapture(v.id, { kind: v.kind || "mark", at: v.at || Date.now(), note: v.note || "", ...place }, picture);
      WidgetQueue.ack(1);
      if (v.picture) WidgetQueue.deletePicture(v.picture);
    });
  };
    // Gives the phone today's count of unpaid bills and visits waiting to be entered.
  const publishReminders = () => {
    if (!window.Reminders) return;
    const now = new Date();
    const day = now.getDate();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const unpaidToday = state.expenses.filter((x) => x.status === "due" && x.month === thisMonth && x.dueDay && x.dueDay <= day).length;
    Reminders.setPlan(JSON.stringify({ date, unpaidToday, pendingVisits: captures.length }));
  };

  document.addEventListener("visibilitychange", () => { if (!document.hidden) takeWidgetVisits(); });
  takeWidgetVisits();

    const renderPending = () => {
    const list = $("pendList");
    list.textContent = "";
    $("pendingBox").hidden = !captures.length;
    $("pendCount").textContent = captures.length ? `(${captures.length})` : "";
    [...captures].sort((a, b) => b.at - a.at).forEach((c) => {
      const kind = CAP_LABEL[c.kind] || "Store visit";
      const li = document.createElement("li");
      li.className = "row cap compact";
      if (c.hasPicture) li.append(thumbOf(c, "cap-thumb small"));
      const main = document.createElement("div");
      main.className = "main";
      const nm = document.createElement("div");
      nm.className = "nm";
      nm.textContent = c.note || kind;
      const meta = document.createElement("div");
      meta.className = "meta";
      meta.textContent = `${kind} · ${timeText(c.at)}`;
      main.append(nm, meta);
      if (c.lat !== undefined) main.append(linkOf(c));
      const acts = document.createElement("div");
      acts.className = "actions";
      acts.append(
        iconBtn("pen", "Make entry", "", () => makeEntry(c)),
        iconBtn("bin", "Discard", "bin", () => {
          if (activeCaptureId === c.id) clearRef();
          removeCapture(c.id);
        })
      );
      li.append(main, acts);
      list.append(li);
    });
  };

  $("pendClear").addEventListener("click", () => {
    const btn = $("pendClear");
    if (!clearArmed) {
      clearArmed = true;
      btn.textContent = "Tap again to clear all";
      setTimeout(() => { clearArmed = false; btn.textContent = "Clear all"; }, 4000);
      return;
    }
    clearArmed = false;
    btn.textContent = "Clear all";
    clearRef();
    captures.forEach((c) => removeCapture(c.id));
    capMsg("");
  });

  const applyMode = () => {
    const btn = $("modeBtn");
    const text = storeMode ? "Store mode. Tap for home mode" : "Home mode. Tap for store mode";
    btn.setAttribute("aria-pressed", String(storeMode));
    btn.title = text;
    btn.setAttribute("aria-label", text);
    $("modeIcon").innerHTML = storeMode ? STORE_ICON : HOME_ICON;
    $("storePanel").hidden = !storeMode;
    try { localStorage.setItem(MODE_KEY, storeMode ? "store" : "home"); } catch (e) { /* kept for this visit only */ }
  };
  $("modeBtn").addEventListener("click", () => {
    storeMode = !storeMode;
    applyMode();
    renderAll();
  });
  setLoc(false);
  applyMode();
  renderPending();

  // Visits made before the cloud version were kept on this device only. Send them once, then drop the local copy.
  try {
    const old = JSON.parse(localStorage.getItem(OLD_CAP_KEY) || "null");
    if (Array.isArray(old)) {
      old.forEach((c) => {
        const place = c.lat !== undefined ? { lat: c.lat, lng: c.lng, acc: c.acc } : {};
        db.addCapture(c.id || newCaptureId(), { kind: c.kind || "mark", at: c.at || Date.now(), note: c.note || "", ...place }, c.image || null);
      });
      localStorage.removeItem(OLD_CAP_KEY);
    }
  } catch (e) { /* kept on this device until the next visit */ }

  const addToggle = $("addToggle");
  // ---- Editing a one-time expense: the add form is reused, and saving updates the same record ----
  let editingExpId = null;
  const resetExpEdit = () => {
    editingExpId = null;
    $("addBtn").textContent = "Record expense";
    $("expCancel").hidden = true;
    $("expDelete").hidden = true;
    $("expDelete").textContent = "Delete";
    addPay.reset();
    addSplit.reset();
  };
  const clearAddFields = () => {
    const el = addForm.elements;
    el.name.value = "";
    el.amount.value = "";
    el.note.value = "";
    el.txnId.value = "";
    el.merchant.value = "";
    syncAddDate();
  };
  const addPanel = $("addPanel");
  // The form makes one of two entries: "expense" (money out) or "credit" (money in). The switch picks which.
  let entryDirection = "expense";
  // ---- People in an expense (Amount, Percentage or Shares). Each other person becomes an owed record; your own row is what the expense counts. ----
  const owedPaid = (id) => state.expenses.reduce((t, x) => t + settlesOf(x).filter((s) => s.id === id).reduce((u, s) => u + Number(s.amount || 0), 0), 0);
  const owedLeft = (d) => Math.max(0, Math.round((Number(d.amount) - owedPaid(d.id)) * 100) / 100);
  const openOwed = () => db.owed().filter((d) => !d.removed && owedLeft(d) > 0).sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const owedBoxOn = () => !$("owedBox").hidden;
  const myName = () => ((((document.getElementById("whoNow") || {}).textContent) || "").split("·")[0].trim()) || "Me";
  const pplNum = (v) => { const t = String(v === undefined || v === null ? "" : v).replace(/,/g, "").trim(); if (t === "") return null; const n = Number(t); return Number.isFinite(n) ? n : null; };
  let pplRows = [];
  const pplMode = () => $("pplMode").value;
  const pplDefault = (me) => (me && pplMode() === "shares" ? "1" : me && pplMode() === "percent" ? "100" : "");

  // Works out each row's money value. Returns the error (if any), your share (mine) and the people who owe you.
  const pplCompute = (total) => {
    const mode = pplMode();
    const me = pplRows.find((r) => r.me) || null;
    const others = pplRows.filter((r) => !r.me);
    const num = (r) => { const v = pplNum(r.value); return v === null || v < 0 ? 0 : v; };
    const calc = new Map();
    let error = null;
    others.forEach((r) => {
      if ((r.name.trim() !== "") !== (String(r.value).trim() !== "")) error = "Each person needs a name and an amount, share or percentage.";
    });
    if (total === null) error = "Enter the bill amount first.";
    const S = mode === "shares" ? (me ? num(me) : 0) + others.reduce((t, r) => t + num(r), 0) : 0;
    let sumOthers = 0;
    let pctSum = 0;
    others.forEach((r) => {
      let eq = 0;
      if (total !== null) {
        if (mode === "amount") eq = Math.round(num(r) * 100) / 100;
        else if (mode === "percent") eq = Math.round(total * num(r)) / 100;
        else eq = S > 0 ? Math.round((total * num(r) / S) * 100) / 100 : 0;
      }
      if (mode === "percent") pctSum += num(r);
      calc.set(r, { eq });
      sumOthers += eq;
    });
    let mine = 0;
    if (total !== null) {
      mine = me ? Math.round((total - sumOthers) * 100) / 100 : 0;
      if (me) {
        const c = { eq: mine };
        if (mode === "percent") c.pct = Math.round((100 - pctSum) * 100) / 100;
        calc.set(me, c);
      }
      if (!me && Math.abs(sumOthers - total) >= 0.005) error = error || "Without your own row, the people must add up to the bill.";
      if (me && mine < -0.005) error = error || (mode === "percent" ? "The percentages add up to more than 100%." : "The others add up to more than the bill.");
      if (mode === "shares" && S <= 0) error = error || "Enter a share for at least one person.";
    }
    const named = others.filter((r) => r.name.trim() !== "" && ((calc.get(r) || { eq: 0 }).eq > 0));
    const parts = named.map((r) => `${r.name.trim()} ${money(calc.get(r).eq)}`);
    if (me && total !== null) parts.push(`you ${money(mine)}`);
    return {
      error, total, mine, calc, summary: parts.join(" · "),
      others: named.map((r) => ({ name: r.name.trim(), eq: calc.get(r).eq, mode, value: String(r.value) })),
    };
  };
  const pplRefresh = () => {
    const total = parseAmount(addForm.elements.amount.value);
    const res = pplCompute(total);
    pplRows.forEach((r) => {
      const c = res.calc.get(r);
      if (r.eqBox) r.eqBox.value = c ? String(c.eq) : "";
      if (r.shareBox) r.shareBox.value = c && c.pct !== undefined ? String(c.pct) : "";
    });
    $("owedMsg").textContent = owedBoxOn() ? (res.error || res.summary || "") : "";
    return res;
  };
  const updateOwedMsg = () => pplRefresh();
  const pplRenderRows = () => {
    const box = $("pplRows");
    box.textContent = "";
    const mode = pplMode();
    pplRows.forEach((r) => {
      const line = document.createElement("div");
      line.className = "ppl-row" + (mode === "amount" ? " amt" : "");
      const name = document.createElement("input");
      name.type = "text"; name.maxLength = 60; name.autocomplete = "off";
      name.placeholder = r.me ? "You" : "Name"; name.value = r.name;
      name.setAttribute("aria-label", r.me ? "Your name" : "Name of the person");
      name.addEventListener("input", () => { r.name = name.value; pplRefresh(); });
      line.append(name);
      r.shareBox = null;
      r.eqBox = null;
      if (mode !== "amount") {
        const sh = document.createElement("input");
        sh.type = "text"; sh.inputMode = "decimal";
        sh.setAttribute("aria-label", mode === "percent" ? "Percentage" : "Shares");
        if (r.me && mode === "percent") { sh.readOnly = true; r.shareBox = sh; }
        else {
          sh.value = r.value; sh.placeholder = mode === "percent" ? "%" : "Shares";
          sh.addEventListener("input", () => { r.value = sh.value; pplRefresh(); });
        }
        line.append(sh);
      }
      if (mode === "amount" && !r.me) {
        const am = document.createElement("input");
        am.type = "text"; am.inputMode = "decimal"; am.placeholder = "Amount"; am.value = r.value;
        am.setAttribute("aria-label", "Amount");
        am.addEventListener("input", () => { r.value = am.value; pplRefresh(); });
        line.append(am);
      } else {
        const eq = document.createElement("input");
        eq.type = "text"; eq.readOnly = true; eq.tabIndex = -1; eq.placeholder = "₹";
        eq.setAttribute("aria-label", "Amount");
        r.eqBox = eq;
        line.append(eq);
      }
      const x = document.createElement("button");
      x.type = "button"; x.className = "ppl-x";
      x.setAttribute("aria-label", r.me ? "Remove your row" : "Remove this person"); x.title = x.getAttribute("aria-label");
      x.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      x.addEventListener("click", () => { pplRows = pplRows.filter((q) => q !== r); pplRenderRows(); pplRefresh(); });
      line.append(x);
      box.append(line);
    });
    pplRefresh();
  };
  const pplClear = () => { pplRows = []; $("pplRows").textContent = ""; };
  const setPeople = (on) => {
    if (on && !$("addSplit").querySelector(".split-ed").hidden) addSplit.reset();
    $("owedBox").hidden = !on;
    if (on) { if (!pplRows.length) pplRows = [{ me: true, name: myName(), value: pplDefault(true) }]; pplRenderRows(); }
    else pplClear();
    pplRefresh();
    paintIcons();
  };
  // Brings the owed records of one entry in line with the People split (null = no split).
  // Matches by name first, then reuses leftovers, so repayment links (settles ids) stay intact.
  const makeOwedFromForm = (entryId, people, date) => {
    const existing = db.owed().filter((d) => d.sourceId === entryId && !d.removed);
    const want = people ? people.others : [];
    const used = new Set();
    const pick = (o) => existing.find((d) => !used.has(d.id) && d.name === o.name) || existing.find((d) => !used.has(d.id));
    want.forEach((o) => {
      const m = pick(o);
      const data = { name: o.name, amount: o.eq, bill: people.total, date, sourceId: entryId, mode: o.mode, value: o.value, removed: false };
      if (m) { used.add(m.id); const { id, ...rest } = m; db.setOwed(m.id, { ...rest, ...data }); }
      else db.setOwed("o" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), data);
    });
    existing.forEach((d) => { if (!used.has(d.id)) { const { id, ...rest } = d; db.setOwed(d.id, { ...rest, removed: true }); } });
  };

  // ---- Repayments: one credit, paid back by one or more people. Each person's amount reduces their owed record. ----
  let credRows = [];
  const credRowsCheck = () => {
    const amount = parseAmount(addForm.elements.amount.value);
    const msg = $("credPayMsg");
    if (!credRows.length) { msg.textContent = ""; return { error: null, allocs: [] }; }
    const allocs = credRows.map((r) => ({ id: r.debt, amount: pplNum(r.amount) }));
    let error = null;
    if (allocs.some((a) => !a.id || a.amount === null || a.amount <= 0)) error = "Each person needs a name and an amount above 0.";
    else {
      const open = openOwed();
      const per = {};
      allocs.forEach((a) => { per[a.id] = (per[a.id] || 0) + a.amount; });
      Object.keys(per).forEach((id) => {
        const d = open.find((x) => x.id === id);
        if (!error && (!d || per[id] > owedLeft(d) + 0.005)) error = d ? `Only ${money(owedLeft(d))} is still owed by ${d.name}.` : "That amount is no longer owed.";
      });
      const sum = allocs.reduce((t, a) => t + a.amount, 0);
      if (!error && amount !== null && Math.abs(sum - amount) >= 0.005) error = `The people add up to ${money(sum)}, but the credit is ${money(amount)}.`;
    }
    msg.textContent = error || "";
    return { error, allocs };
  };
  const credRowsRender = () => {
    const box = $("credPayRows");
    box.textContent = "";
    const open = openOwed();
    credRows.forEach((r) => {
      const line = document.createElement("div");
      line.className = "ppl-row cred";
      const sel = document.createElement("select");
      sel.setAttribute("aria-label", "Person who paid back");
      sel.append(new Option("Choose person", ""));
      open.forEach((d) => sel.append(new Option(`${d.name} · ${money(owedLeft(d))} left`, d.id)));
      if (r.debt && !open.some((d) => d.id === r.debt)) sel.append(new Option("(no longer owed)", r.debt));
      sel.value = r.debt;
      sel.addEventListener("change", () => { r.debt = sel.value; credRowsCheck(); });
      const amt = document.createElement("input");
      amt.type = "text"; amt.inputMode = "decimal"; amt.placeholder = "Amount"; amt.value = r.amount;
      amt.setAttribute("aria-label", "Amount paid back");
      amt.addEventListener("input", () => { r.amount = amt.value; credRowsCheck(); });
      const x = document.createElement("button");
      x.type = "button"; x.className = "ppl-x";
      x.setAttribute("aria-label", "Remove this person"); x.title = "Remove this person";
      x.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      x.addEventListener("click", () => { credRows = credRows.filter((q) => q !== r); credRowsRender(); });
      line.append(sel, amt, x);
      box.append(line);
    });
    credRowsCheck();
  };

  // The owed list on the Owed tab. Each row is one person's debt.
  const renderOwed = () => {
    const list = $("owedList");
    list.textContent = "";
    const open = openOwed();
    $("owedTotal").textContent = open.length ? `${money(open.reduce((t, d) => t + owedLeft(d), 0))} in all` : "";
    $("owedEmpty").hidden = open.length > 0;
    open.forEach((d) => {
      const li = document.createElement("li");
      li.className = "row compact";
      const main = document.createElement("div");
      main.className = "main";
      const nm = document.createElement("div");
      nm.className = "nm";
      nm.textContent = `${d.name} owes ${money(owedLeft(d))}`;
      const sub = document.createElement("div");
      sub.className = "sub";
      const paid = owedPaid(d.id);
      sub.textContent = `from a ${money(d.bill)} bill on ${d.date || ""}${paid > 0 ? ` · ${money(paid)} repaid so far` : ""}`;
      main.append(nm, sub);
      const rec = button("Record repayment", "ghost");
      rec.addEventListener("click", () => {
        showTab("month");
        credRows = [{ debt: d.id, amount: String(owedLeft(d)) }];
        addForm.elements.amount.value = String(owedLeft(d));
        setAddOpen(true, "credit");
      });
      const rm = button("Remove", "ghost");
      rm.addEventListener("click", () => { const { id, ...rest } = d; db.setOwed(d.id, { ...rest, removed: true }); renderOwed(); });
      const acts = document.createElement("div");
      acts.style.cssText = "display:flex;gap:6px;flex-wrap:wrap";
      acts.append(rec, rm);
      li.append(main, acts);
      list.append(li);
    });
  };
  const resetOwed = () => {
    pplClear();
    $("owedBox").hidden = true;
    $("owedMsg").textContent = "";
    credRows = [];
    $("credPayRows").textContent = "";
    $("credPayMsg").textContent = "";
    if (window.__paintIcons) window.__paintIcons();
  };
  const creditKindsOf = () => state.payments.filter((p) => p.kind === "creditkind").sort(byOrder);
  // One credit split across several kinds, such as principal and interest from one payout. Lines must add up to the amount.
  const creditSplit = buildSplitEditor($("creditSplit"), () => $("creditKind").value, () => parseAmount(addForm.elements.amount.value), {
    tops: () => credTops(),
    subsOf: (id) => credSubs(id),
    labelOf: (id) => (creditKindsOf().find((k) => k.id === id) || {}).name || "",
    openLabel: "+ Split this credit across kinds",
  });
  addForm.elements.amount.addEventListener("input", creditSplit.update);
  const fillCreditOptions = () => {
    const k = $("creditKind");
    k.textContent = "";
    creditKindsOf().forEach((c) => { const parent = c.parentId ? state.payments.find((q) => q.id === c.parentId) : null; k.append(new Option(parent ? `${parent.name} › ${c.name}` : c.name, c.name)); });
    const r = $("receivedIn");
    r.textContent = "";
    accountsOf().filter((a) => a.type === "bank" || a.type === "cash")
      .forEach((a) => r.append(new Option(a.name, a.id)));
    credRowsRender();
  };
  const fillMoveOptions = () => {
    fillAccSelect($("moveFrom"), accountsOf().filter((a) => a.type === "bank" || a.type === "cash"), null);
    fillAccSelect($("moveTo"), accountsOf().filter((a) => a.type !== "debit"), null);
  };
  // Three modes: "expense" and "credit" (the switch), and "move" (reached from the link at the bottom).
  const setDirection = (d) => {
    entryDirection = d;
    const moving = d === "move";
    const sw = $("dirBtn");
    sw.hidden = moving;
    sw.classList.toggle("credit", d === "credit");
    sw.querySelector(".sym").textContent = d === "credit" ? "+" : "−";
    sw.setAttribute("aria-label", d === "credit" ? "Credit: tap for expense" : "Expense: tap for credit");
    $("formTitle").textContent = d === "credit" ? "New credit" : moving ? "Move money" : "New expense";
    $("expOnly").hidden = d !== "expense";
    $("addSplit").hidden = d !== "expense";
    $("splitIcon").hidden = d !== "expense";
    $("shareIcon").hidden = d !== "expense";
    if (d !== "expense") $("owedBox").hidden = true;
    $("credOnly").hidden = d !== "credit";
    $("creditSplit").hidden = d !== "credit";
    if (d !== "credit") creditSplit.reset();
    $("moveOnly").hidden = !moving;
    $("moveInfo").hidden = !moving;
    if (!moving) $("moveHelp").hidden = true;
    $("nameLabel").hidden = moving;
    addForm.elements.name.required = !moving;
    $("moveLink").textContent = moving ? "← Back to expense" : "Move money between accounts";
    if (!editingExpId) $("addBtn").textContent = d === "credit" ? "Record credit" : moving ? "Record move" : "Record expense";
    if (d === "credit") fillCreditOptions();
    if (moving) fillMoveOptions();
  };
  $("moveLink").addEventListener("click", () => setDirection(entryDirection === "move" ? "expense" : "move"));
  // Transaction ID: hidden unless the alert has one or the user adds it. Never carried into the next entry.
  // Split, Transaction ID and Note are on/off icons. Tapping shows the section; tapping again hides it and clears it.
  const paintIcons = () => {
    const on = { splitIcon: !$("addSplit").querySelector(".split-ed").hidden, shareIcon: owedBoxOn(), txnAdd: !$("txnBox").hidden, noteIcon: !$("noteBox").hidden };
    Object.keys(on).forEach((id) => $(id).setAttribute("aria-pressed", String(on[id])));
  };
  window.__paintIcons = paintIcons;
  const showTxn = (on) => { $("txnBox").hidden = !on; paintIcons(); };
  const resetTxn = () => { addForm.elements.txnId.value = ""; showTxn(false); };
  const showNote = (on) => { $("noteBox").hidden = !on; paintIcons(); };
  const resetNote = () => { addForm.elements.note.value = ""; showNote(false); };
  $("txnAdd").addEventListener("click", () => {
    if ($("txnBox").hidden) { showTxn(true); addForm.elements.txnId.focus(); } else resetTxn();
  });
  $("noteIcon").addEventListener("click", () => {
    if ($("noteBox").hidden) { showNote(true); addForm.elements.note.focus(); } else resetNote();
  });
  $("splitIcon").addEventListener("click", () => {
    if (owedBoxOn()) setPeople(false);
    if (!$("addSplit").querySelector(".split-ed").hidden) addSplit.reset();
    else $("addSplit").querySelector("button").click();
    paintIcons();
  });
  $("shareIcon").addEventListener("click", () => setPeople(!owedBoxOn()));
  $("pplMode").addEventListener("change", () => {
    pplRows.forEach((r) => { r.value = pplDefault(r.me); });
    pplRenderRows();
  });
  $("pplAdd").addEventListener("click", () => {
    pplRows.push({ me: false, name: "", value: "" });
    pplRenderRows();
    const last = $("pplRows").lastElementChild;
    if (last) last.querySelector("input").focus();
  });
  $("credPayAdd").addEventListener("click", () => { credRows.push({ debt: "", amount: "" }); credRowsRender(); });
  addForm.elements.amount.addEventListener("input", updateOwedMsg);
  $("refreshBtn").addEventListener("click", async () => {
    const btn = $("refreshBtn");
    btn.classList.add("busy");
    try { await db.sync(); setStatus("Up to date."); } finally { btn.classList.remove("busy"); }
  });

  const setAddOpen = (open, direction = open ? entryDirection : "expense") => {
    if (open && openId) { openId = null; renderMonth(true); }
    addPanel.hidden = !open;
    document.body.classList.toggle("sheet-open", open);
    if (!open) { clearRef(); resetExpEdit(); resetTxn(); resetNote(); resetOwed(); $("smsDueBox").hidden = true; }
    setDirection(direction);
    addToggle.setAttribute("aria-expanded", String(open));
    addToggle.textContent = open ? "Close" : "+ Add entry";
    if (open) addForm.elements.name.focus();
  };
  addToggle.addEventListener("click", () => setAddOpen(addPanel.hidden));
  $("dirBtn").addEventListener("click", () => setDirection(entryDirection === "expense" ? "credit" : "expense"));

  // Saves a credit (salary, interest, other). It is kept out of every spending total.
  const saveCredit = async (el, name, amount, date) => {
    const kind = el.creditKind.value;
    const receivedIn = el.receivedIn.value || null;
    if (!kind) return setStatus("Add a credit category in Settings first.", true);
    if (!receivedIn) return setStatus("Pick the account the money went into.", true);
    if (!editingExpId) {
      const cs = creditSplit.read(amount);
      if (cs.error) return setStatus(cs.error, true);
      if (cs.splits) return saveCreditSplit(el, name, amount, date, cs.splits);
    }
    const alloc = credRowsCheck();
    if (alloc.error) return setStatus(alloc.error, true);
    const data = {
      name, amount, date, time: el.time.value || null, month: selMonth, direction: "credit", creditKind: kind,
      receivedIn, note: el.note.value.trim(), status: "paid", recurringId: null, dueDay: null,
      createdAt: Date.now(), catId: null, payId: null, accId: receivedIn, verId: null,
      splits: null, eventId: null, merchant: "", settles: alloc.allocs.length ? alloc.allocs : null,
    };
    $("addBtn").disabled = true;
    const ok = editingExpId
      ? await write(() => expCol.doc(editingExpId).update(data), "Could not save the changes.")
      : await write(() => expCol.add({ ...data, by: window.myTag() }), "Could not record the credit.");
    $("addBtn").disabled = false;
    if (ok === null) return;
    smsMarkDone();
    if (editingExpId) {
      state.expenses = state.expenses.map((y) => (y.id === editingExpId ? { id: editingExpId, ...data } : y));
    } else {
      state.expenses.push({ id: ok.id, ...data });
    }
    clearAddFields();
    setAddOpen(false);
    setStatus("Credit saved.");
    renderAll();
  };

  // Saves one credit per line of a split. The alert leaves the list once any line is saved, so a failed line is never saved twice.
  const saveCreditSplit = async (el, name, amount, date, splits) => {
    const base = {
      name, date, time: el.time.value || null, month: selMonth, direction: "credit", receivedIn: el.receivedIn.value || null,
      note: el.note.value.trim(), status: "paid", recurringId: null, dueDay: null, catId: null, payId: null,
      accId: el.receivedIn.value || null, verId: null, splits: null, eventId: null, merchant: "", settles: null,
      txnId: el.txnId.value.trim() || null,
    };
    $("addBtn").disabled = true;
    const added = [];
    for (const line of splits) {
      const data = { ...base, amount: line.amount, creditKind: line.catId, createdAt: Date.now(), note: [base.note, "part of " + money(amount)].filter(Boolean).join(" · ") };
      const ref = await write(() => expCol.add({ ...data, by: window.myTag() }), "Could not record the credit.");
      if (!ref) break;
      added.push({ id: ref.id, ...data });
    }
    $("addBtn").disabled = false;
    if (!added.length) return;
    state.expenses.push(...added);
    smsMarkDone();
    clearAddFields();
    creditSplit.reset();
    setAddOpen(false);
    setStatus(added.length === splits.length ? "Credit saved in parts." : `Saved ${added.length} of ${splits.length} parts. Check the list before adding the rest.`, added.length !== splits.length);
    renderAll();
  };

  // Saves a move. It changes balances only; it is never spending.
  const saveMove = async (el, amount, date) => {
    if (amount === null || amount <= 0) return setStatus("Enter the amount moved, above 0.", true);
    if (!date || date.slice(0, 7) !== selMonth) return setStatus(`Pick a date in ${monthLabel(selMonth)}.`, true);
    const from = pay($("moveFrom").value);
    const to = pay($("moveTo").value);
    const err = moveError(from, to);
    if (err) return setStatus(err, true);
    const data = {
      name: moveName(to),
      amount,
      date,
      month: selMonth,
      ...moveFields(from.id, to.id),
      note: el.note.value.trim(),
      status: "paid",
      recurringId: null,
      dueDay: null,
      createdAt: Date.now(),
    };
    $("addBtn").disabled = true;
    const ok = editingExpId
      ? await write(() => expCol.doc(editingExpId).update(data), "Could not save the changes.")
      : await write(() => expCol.add({ ...data, by: window.myTag() }), "Could not record the move.");
    $("addBtn").disabled = false;
    if (ok === null) return;
    if (editingExpId) {
      state.expenses = state.expenses.map((y) => (y.id === editingExpId ? { id: editingExpId, ...data } : y));
    } else {
      state.expenses.push({ id: ok.id, ...data });
    }
    clearAddFields();
    setAddOpen(false);
    setStatus("Move saved.");
    renderAll();
  };

  const startEditExpense = (x) => {
    clearRef();
    editingExpId = x.id;
    const el = addForm.elements;
    if (isMove(x)) {
      el.amount.value = x.amount ?? "";
      setWhen(x.date || "", x.time || "00:00");
      el.note.value = x.note || "";
      fillMoveOptions();
      $("moveFrom").value = x.fromId || "";
      $("moveTo").value = x.toId || "";
      $("addBtn").textContent = "Save changes";
      $("expCancel").hidden = false;
$("expDelete").hidden = false;
      setAddOpen(true, "move");
      $("addPanel").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    el.name.value = x.name || "";
    el.amount.value = x.billTotal ?? x.amount ?? "";
    setWhen(x.date || "", x.time || "00:00");
    el.merchant.value = x.merchant || "";
    el.note.value = x.note || "";
    el.txnId.value = x.txnId || "";
    showTxn(!!x.txnId);
    showNote(!!(x.note || "").trim());
    addCatPicker.set(x.catId || null);
    addPay.set({ payId: x.payId || null, accId: x.accId || null, verId: x.verId || null });
    addEvent(x.eventId || "");
    addSplit.set(x.splits || null);
    $("addBtn").textContent = "Save changes";
    $("expCancel").hidden = false;
$("expDelete").hidden = false;
    const kind = isCredit(x) ? "credit" : "expense";
    const recs = db.owed().filter((d) => d.sourceId === x.id && !d.removed);
    setAddOpen(true, kind);
    if (kind === "expense" && recs.length) {
      // Rebuild the People split: your share first, then each person's amount.
      $("pplMode").value = "amount";
      pplRows = [{ me: true, name: myName(), value: "" }, ...recs.map((d) => ({ me: false, name: d.name || "", value: String(d.amount ?? "") }))];
      setPeople(true);
    }
    $("addPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  };
  // Delete from the entry form: first tap asks, second tap deletes. Works only while editing an existing entry.
  let expDeleteArmed = false;
  $("expDelete").addEventListener("click", () => {
    if (!expDeleteArmed) {
      expDeleteArmed = true;
      $("expDelete").textContent = "Tap again to delete";
      setTimeout(() => { expDeleteArmed = false; $("expDelete").textContent = "Delete"; }, 4000);
      return;
    }
    expDeleteArmed = false;
    const x = editingExpId ? state.expenses.find((y) => y.id === editingExpId) : null;
    setAddOpen(false);
    if (x) removeExpense(x);
  });
  $("expCancel").addEventListener("click", () => {
    clearAddFields();
    setAddOpen(false);
  });

  const recPanel = $("recPanel");
  const setRecOpen = (open) => {
    recPanel.hidden = !open;
    $("recToggle").setAttribute("aria-expanded", String(open));
    $("recToggle").textContent = open ? "Close" : "+ Add recurring";
    if (open) recForm.elements.name.focus();
  };
  $("recToggle").addEventListener("click", () => {
    if (recPanel.hidden) resetRec();
    setRecOpen(recPanel.hidden);
  });

  // ---- Due items for recurring expenses ----
  const occurrenceData = (r, k) => ({
    name: r.name,
    ...(isMove(r) ? moveFields(r.fromId, r.toId) : { catId: catOf(r), ...resolvePay(r) }),
    merchant: r.merchant || "",
    amount: r.amount,
    dueDay: r.dueDay,
    month: k,
    status: "due",
    date: null,
    recurringId: r.id,
    note: r.note || "",
    createdAt: Date.now(),
  });

  // Adds the due item for each recurring expense that applies in month k, unless it already exists.
  const ensureDue = async (k) => {
    if (!ready || k < thisMonth || ensuring.has(k)) return;
    ensuring.add(k);
    try {
      let added = false;
      for (const r of state.recurring) {
        if (r.startMonth > k || (r.endMonth && r.endMonth < k)) continue;
        if (state.expenses.some((x) => x.recurringId === r.id && x.month === k)) continue;
        const ref = expCol.doc(`${k}__${r.id}`);
        const snap = await write(() => ref.get(), "Could not check recurring expenses.");
        if (!snap || snap.exists) continue;
        const ok = await write(() => ref.create(occurrenceData(r, k)), "Could not add a recurring expense.");
        if (ok) added = true;
      }
      if (added) renderAll();
    } finally {
      ensuring.delete(k);
    }
  };

  // ---- This month ----
  const monthExpenses = (k) => state.expenses.filter((x) => x.month === k && x.status !== "skipped");

  const removeExpense = async (x) => {
    if (openId === x.id) openId = null;
    if (x.recurringId) {
      // Recurring payments are hidden, not deleted, so the month is not recreated as due on reload.
      state.expenses = state.expenses.map((y) => (y.id === x.id ? { ...y, status: "skipped" } : y));
      renderAll();
      await write(() => expCol.doc(x.id).update({ status: "skipped" }), "Could not remove that payment.");
    } else {
      state.expenses = state.expenses.filter((y) => y.id !== x.id);
      makeOwedFromForm(x.id, null, x.date);
      renderAll();
      await write(() => expCol.doc(x.id).delete(), "Could not delete that expense.");
    }
  };

  const markPaid = async (x, form) => {
    const el = form.elements;
    const amount = parseAmount(el.amount.value);
    if (amount === null) return setStatus("Enter the amount paid, 0 or more.", true);
    const date = el.date.value;
    if (!date || date.slice(0, 7) !== x.month) return setStatus(`Pick a date in ${monthLabel(x.month)}.`, true);
    let fields;
    if (isMove(x)) {
      const err = moveError(pay(el.fromAcc.value), pay(el.toAcc.value));
      if (err) return setStatus(err, true);
      fields = moveFields(el.fromAcc.value, el.toAcc.value);
    } else {
      const how = form._how ? form._how.read() : { how: null };
      if (!how.how) return setStatus("Pick how it was paid.", true);
      const sp = form._split ? form._split.read(amount) : { splits: null, error: null };
      if (sp.error) return setStatus(sp.error, true);
      fields = {
        catId: sp.splits ? sp.splits[0].catId : catFrom(el),
        splits: sp.splits,
        payId: how.payId,
        accId: how.accId,
        verId: how.verId,
        eventId: el.event.value || null,
        merchant: el.merchant.value.trim(),
      };
    }
    // The device that marked it paid is recorded, so the monthly report can show who paid it.
    const patch = { amount, ...fields, date, note: el.note.value.trim(), status: "paid", by: window.myTag() };
    const submit = form.querySelector(".primary");
    submit.disabled = true;
    const ok = await write(() => expCol.doc(x.id).update(patch), "Could not save the payment.");
    submit.disabled = false;
    if (ok !== null) {
      Object.assign(x, patch);
      openId = null;
      setStatus("");
      renderAll();
    }
  };

  // Due card bill: amount, date, the bank or cash pot that pays it, and the card it pays.
  const buildMoveSheet = (x) => {
    const f = document.createElement("form");
    f.className = "sheet";
    f.autocomplete = "off";

    const amount = document.createElement("input");
    amount.type = "number"; amount.name = "amount"; amount.min = "0"; amount.step = "0.01"; amount.inputMode = "decimal";
    amount.value = x.amount ?? "";

    const date = document.createElement("input");
    date.type = "date"; date.name = "date"; date.required = true;
    setDateLimits(date, x.month);
    date.value = dateInMonth(x.month);

    const from = document.createElement("select");
    from.name = "fromAcc";
    fillAccSelect(from, accountsOf().filter((a) => a.type === "bank" || a.type === "cash"), x.fromId);
    const to = document.createElement("select");
    to.name = "toAcc";
    fillAccSelect(to, accountsOf().filter((a) => a.type === "credit"), x.toId);

    const note = document.createElement("textarea");
    note.name = "note"; note.maxLength = 300; note.rows = 2;
    note.value = x.note || "";

    const acts = document.createElement("div");
    acts.className = "acts";
    const skip = button("Skip this month", "ghost");
    skip.addEventListener("click", async () => {
      openId = null;
      state.expenses = state.expenses.map((y) => (y.id === x.id ? { ...y, status: "skipped" } : y));
      renderAll();
      await write(() => expCol.doc(x.id).update({ status: "skipped" }), "Could not skip that payment.");
    });
    const later = button("Not yet", "ghost");
    later.addEventListener("click", () => { openId = null; renderAll(); });
    acts.append(skip, later, button("Mark paid", "primary", "submit"));

    f.append(
      labelled("Amount paid (₹)", amount),
      labelled("Date paid", date),
      labelled("Paid from (bank or cash)", from),
      labelled("Card it pays", to),
      Object.assign(labelled("Note (optional)", note), { className: "wide" }),
      acts
    );
    f.addEventListener("submit", (ev) => { ev.preventDefault(); markPaid(x, f); });
    return f;
  };

  const buildSheet = (x) => {
    if (isMove(x)) return buildMoveSheet(x);
    const f = document.createElement("form");
    f.className = "sheet";
    f.autocomplete = "off";

    const amount = document.createElement("input");
    amount.type = "number"; amount.name = "amount"; amount.min = "0"; amount.step = "0.01"; amount.inputMode = "decimal";
    amount.value = x.amount ?? "";

    const catBox = document.createElement("div");
    catBox.className = "pay wide";
    buildCatPicker(catBox, false).set(catOf(x));

    const payBox = document.createElement("div");
    payBox.className = "pay wide";
    const how = buildHowPicker(payBox);
    how.set(resolvePay(x));
    f._how = how;
    const evBox = document.createElement("div");
    evBox.className = "wide";
    buildEvent(evBox, false)(x.eventId);
    const splitBox = document.createElement("div");
    splitBox.className = "wide";
    const split = buildSplitEditor(splitBox, () => catFrom(f.elements), () => parseAmount(amount.value));
    amount.addEventListener("input", split.update);
    f._split = split;
    if (x.splits) split.set(x.splits);

    const date = document.createElement("input");
    date.type = "date"; date.name = "date"; date.required = true;
    setDateLimits(date, x.month);
    date.value = dateInMonth(x.month);

    const note = document.createElement("textarea");
    note.name = "note"; note.maxLength = 300; note.rows = 2;
    const merchant = document.createElement("input");
    merchant.type = "text"; merchant.name = "merchant"; merchant.maxLength = 120; merchant.setAttribute("list", "merchants");
    merchant.value = x.merchant || "";
    note.value = x.note || "";

    const acts = document.createElement("div");
    acts.className = "acts";
    const skip = button("Skip this month", "ghost");
    skip.addEventListener("click", async () => {
      openId = null;
      state.expenses = state.expenses.map((y) => (y.id === x.id ? { ...y, status: "skipped" } : y));
      renderAll();
      await write(() => expCol.doc(x.id).update({ status: "skipped" }), "Could not skip that expense.");
    });
    const later = button("Not yet", "ghost");
    later.addEventListener("click", () => { openId = null; renderAll(); });
    acts.append(skip, later, button("Mark paid", "primary", "submit"));

    f.append(
      labelled("Amount paid (₹)", amount),
      labelled("Date paid", date),
      catBox,
      payBox,
      evBox,
      splitBox,
      Object.assign(labelled("Merchant (shop, app or person)", merchant), { className: "wide" }),
      Object.assign(labelled("Note (e.g. brand or reference)", note), { className: "wide" }),
      acts
    );
    f.addEventListener("submit", (ev) => { ev.preventDefault(); markPaid(x, f); });
    return f;
  };

  const renderDueList = (due) => {
    const ul = $("dueList");
    ul.textContent = "";
    due.forEach((x) => {
      const li = document.createElement("li");
      li.className = "row";
      const main = document.createElement("div");
      main.className = "main";
      const label = document.createElement("label");
      label.className = "tick";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = openId === x.id;
      cb.addEventListener("change", () => {
        if (cb.checked && !addPanel.hidden) setAddOpen(false);
        openId = cb.checked ? x.id : null;
        renderMonth(true);
      });
      const nm = document.createElement("span");
      nm.className = "nm";
      nm.textContent = x.name || "";
      label.append(cb, nm);
      main.append(label);
      const amt = document.createElement("span");
      amt.className = "amt";
      amt.textContent = money(x.amount);
      li.append(main, amt);
      if (openId === x.id) li.append(buildSheet(x));
      ul.append(li);
    });
  };

  // Rows show name and amount only. Tapping a row shows the details and delete.
  const expanded = new Set();
  const expenseRow = (x, onDelete) => {
    const isOpen = expanded.has(x.id);
    const li = document.createElement("li");
    li.className = "row";

    const head = document.createElement("button");
    head.type = "button";
    head.className = "head";
    head.setAttribute("aria-expanded", String(isOpen));
    const nm = document.createElement("span");
    nm.className = "nm";
    nm.textContent = x.name || "";
    const amt = document.createElement("span");
    amt.className = "amt";
    // Incoming (credit) arrow points down-left; outgoing (debit) arrow points up-right; moves keep the double arrow.
    const SVG_NS = "http://www.w3.org/2000/svg";
    const callArrow = (d) => {
      const s = document.createElementNS(SVG_NS, "svg");
      s.setAttribute("viewBox", "0 0 20 20");
      s.setAttribute("width", "12");
      s.setAttribute("height", "12");
      s.setAttribute("aria-hidden", "true");
      s.style.cssText = "margin-right:4px;vertical-align:-1px;flex:none";
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      p.setAttribute("fill", "none");
      p.setAttribute("stroke", "currentColor");
      p.setAttribute("stroke-width", "2");
      p.setAttribute("stroke-linecap", "round");
      p.setAttribute("stroke-linejoin", "round");
      s.append(p);
      return s;
    };
    amt.replaceChildren();
    if (isCredit(x) || isSettle(x)) amt.append(callArrow("M16 4 L4 16 M4 9 V16 H11"));
    else if (isMove(x)) amt.append("⇄ ");
    else amt.append(callArrow("M4 16 L16 4 M9 4 H16 V11"));
    amt.append(money(x.amount));
    head.append(nm, amt);
    head.addEventListener("click", () => {
      if (isOpen) expanded.delete(x.id); else expanded.add(x.id);
      renderAll();
    });
    li.append(head);

    if (isOpen) {
      const detail = document.createElement("div");
      detail.className = "detail";
      const meta = document.createElement("div");
      meta.className = "meta";
      meta.textContent = (isMove(x)
        ? [x.date, moveText(x)]
        : [x.date, x.time || null, x.merchant, catText(x), payText(x), x.eventId ? `Event: ${evName(x.eventId)}` : null]).filter(Boolean).join(" · ");
      detail.append(meta);
      if (x.note) {
        const memo = document.createElement("div");
        memo.className = "meta memo";
        memo.textContent = x.note;
        detail.append(memo);
      }
      detail.append(
        iconBtn("pen", "Edit " + (x.name || "expense"), "", () => startEditExpense(x)),
        iconBtn("bin", "Delete " + (x.name || "expense"), "bin", onDelete)
      );
      li.append(detail);
    }
    return li;
  };

  // Three levels, one chevron: 0 = month card, 1 = day cards, 2 = entries inside each day card.
  // The chevron's shape shows the next tap; it resets when the month changes.
  let monthLevel = 0, monthDir = 1, paidMonthKey = "";
  // Days opened by tapping their card (level 1). Level 2 opens every day.
  const openDays = new Set();
  const navSvg = (kind) => {
    if (kind === "double-down") return chevronsSvg(false);
    if (kind === "double-up") return chevronsSvg(true);
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", kind === "up" ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6");
    svg.append(p);
    return svg;
  };
  const renderPaidList = (paid) => {
    const ul = $("paidList");
    const toggle = $("dayToggle");
    ul.textContent = "";
    if (paidMonthKey !== selMonth) { paidMonthKey = selMonth; monthLevel = 0; monthDir = 1; openDays.clear(); }
    if (!viewOn("dateGroup")) {
      toggle.hidden = true;
      paid.forEach((x) => ul.append(expenseRow(x, () => removeExpense(x))));
      return;
    }
    const byDay = new Map();
    paid.forEach((x) => {
      const d = x.date || "";
      if (!byDay.has(d)) byDay.set(d, []);
      byDay.get(d).push(x);
    });
    const days = [...byDay.keys()].sort((a, b) => b.localeCompare(a));

    toggle.hidden = paid.length === 0;
    let next, label;
    if (monthLevel === 0) { next = "down"; label = "Show dates"; }
    else if (monthLevel === 1 && monthDir > 0) { next = "double-down"; label = "Show entries"; }
    else if (monthLevel === 1) { next = "up"; label = "Show month total"; }
    else { next = "double-up"; label = "Show dates only"; }
    toggle.textContent = "";
    toggle.append(navSvg(next));
    toggle.title = label;
    toggle.setAttribute("aria-label", label);
    toggle.onclick = () => {
      openDays.clear();
      if (monthLevel === 0) { monthLevel = 1; monthDir = 1; }
      else if (monthLevel === 1 && monthDir > 0) { monthLevel = 2; }
      else if (monthLevel === 1) { monthLevel = 0; }
      else { monthLevel = 1; monthDir = -1; }
      renderMonth(true);
    };

    if (monthLevel === 0) {
      const card = document.createElement("li");
      card.className = "month-card";
      const head = document.createElement("div");
      head.className = "day-card-head";
      const t = document.createElement("span");
      t.textContent = `${monthLabel(selMonth)} (${paid.length})`;
      const a = document.createElement("span");
      a.className = "amt";
      a.textContent = money(sum(paid.filter((x) => !notSpend(x))));
      head.append(t, a);
      card.append(head);
      // Tapping the month card opens its day cards (the chevron closes them again).
      head.setAttribute("role", "button");
      head.tabIndex = 0;
      head.addEventListener("click", () => { monthLevel = 1; monthDir = 1; renderMonth(true); });
      ul.append(card);
      return;
    }

    days.forEach((d) => {
      const list = byDay.get(d);
      const card = document.createElement("li");
      card.className = "day-card";
      const head = document.createElement("div");
      head.className = "day-card-head";
      const t = document.createElement("span");
      t.textContent = `${d ? dayLabel(d) : "No date"} (${list.length})`;
      const a = document.createElement("span");
      a.className = "amt";
      a.textContent = money(sum(list.filter((x) => !notSpend(x))));
      head.append(t, a);
      card.append(head);
      const isOpen = monthLevel === 2 || openDays.has(d);
      // Tapping a day card opens its entries. Entries open their details, and the pen icon edits them.
      head.setAttribute("role", "button");
      head.setAttribute("aria-expanded", String(isOpen));
      head.tabIndex = 0;
      head.addEventListener("click", () => {
        if (openDays.has(d)) openDays.delete(d); else openDays.add(d);
        renderMonth(true);
      });
      if (isOpen) {
        const inner = document.createElement("ul");
        inner.className = "day-card-list";
        list.forEach((x) => inner.append(expenseRow(x, () => removeExpense(x))));
        card.append(inner);
      }
      ul.append(card);
    });
  };

  // Newest day first. Within a day, latest time first; entries with no time come after timed ones, newest logged first.
  const byWhen = (a, b) => (b.date || "").localeCompare(a.date || "") || (b.time || "").localeCompare(a.time || "") || (b.createdAt || 0) - (a.createdAt || 0);
  const renderMonth = (force = false) => {
    const all = monthExpenses(selMonth);
    const due = all
      .filter((x) => x.status === "due")
      .sort((a, b) => (a.dueDay || 0) - (b.dueDay || 0) || (a.name || "").localeCompare(b.name || ""));
    const paid = all
      .filter((x) => x.status === "paid")
      .sort(byWhen);
    $("dueBox").hidden = due.length === 0;
    $("paidEmpty").hidden = paid.length > 0;

    // To pay: the chevron collapses or expands the list.
    const dueToggle = $("dueToggle");
    dueToggle.textContent = "";
    dueToggle.append(chevronsSvg(dueOpen));
    dueToggle.title = dueOpen ? "Collapse to pay" : "Expand to pay";
    dueToggle.setAttribute("aria-label", dueToggle.title);
    dueToggle.setAttribute("aria-expanded", String(dueOpen));
    dueToggle.onclick = () => { dueOpen = !dueOpen; renderMonth(true); };
    $("dueList").hidden = !dueOpen;

    if (force || !openId) renderDueList(due);
    renderPaidList(paid);
  };

    // The eye hides or shows every amount on the page, in both lists.
  const amountEye = $("amountEye");
  const setAmountEye = () => {
    amountEye.innerHTML = amountsMasked ? EYE_CLOSED : EYE_OPEN;
    amountEye.setAttribute("aria-pressed", String(!amountsMasked));
    amountEye.setAttribute("aria-label", amountsMasked ? "Show amounts" : "Hide amounts");
    amountEye.title = amountEye.getAttribute("aria-label");
  };
  amountEye.addEventListener("click", () => {
    amountsMasked = !amountsMasked;
    setAmountEye();
    renderAll();
  });
  setAmountEye();

  // ---- Bank SMS parser: generated from scratchpad/sms/parser.js (edit that file, then regenerate). ----
  const SmsParse = (() => {
  // SMS alert parser. Pure functions: no DOM, no native calls, so it can be tested in Node.
  // Returns null for messages that are not money movements (OTPs, promos),
  // { kind: "skip" } for balance notices, and { kind: "unknown" } for money wording no rule covers yet.

  const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

  const toAmount = (s) => {
    const n = Number(String(s).replace(/,/g, ""));
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  };

  // Accepts yyyy-mm-dd, dd-mm-yy, dd-mm-yyyy, dd/mm/yy, dd/mm/yyyy (day first, as Indian banks write it),
  // and dd-MMM-yy (09-DEC-26). Returns yyyy-mm-dd, or null.
  const toIsoDate = (s) => {
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (m) return s;
    m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
    m = /^(\d{2})[-/](\d{2})[-/](\d{2})$/.exec(s);
    if (m) return `20${m[3]}-${m[2]}-${m[1]}`;
    m = /^(\d{2})-([A-Z]{3})-(\d{2,4})$/i.exec(s);
    if (m && MONTHS[m[2].toUpperCase()]) {
      const year = m[3].length === 2 ? `20${m[3]}` : m[3];
      return `${year}-${String(MONTHS[m[2].toUpperCase()]).padStart(2, "0")}-${m[1]}`;
    }
    return null;
  };

  // SMS rules come from the parser_rules tab (source sms). The app copies them from the sheet with the rest of the data.
  let smsRules = [];
  const smsCompiled = new Map();
  const TPL = {
    amount: "\\s*([\\d,]+(?:\\.\\d+)?)",
    last4: "(\\d{4})",
    merchant: "(.+?)",
    date: "(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[\\/-]\\d{1,2}[\\/-]\\d{2,4}|\\d{1,2}[\\s-][A-Za-z]{3}[a-z]*,?[\\s-]\\d{2,4})",
    ref: "(\\w+)",
    way: "(UPI|net\\s?banking|cash|swipe)",
    skip: ".*?",
  };
  const tplEsc = (t) => t.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");
  const tplLit = (t) => t.split(" ").map(tplEsc).join("\\s+");
  // [text] is optional; {field} captures a value. Same rules as the sheet's templates.
  const tplSrc = (t, fields) => {
    let out = "", last = 0; let m; const re = /\[([^\[\]]*)\]|\{(\w+)\}/g;
    while ((m = re.exec(t))) {
      out += tplLit(t.slice(last, m.index));
      if (m[1] !== undefined) out += "(?:" + tplSrc(m[1], fields) + ")?";
      else {
        if (!Object.prototype.hasOwnProperty.call(TPL, m[2])) throw new Error("unknown field");
        fields.push(m[2]); out += TPL[m[2]];
      }
      last = re.lastIndex;
    }
    return out + tplLit(t.slice(last));
  };
  const wayName = (s) => { const k = String(s || "").toLowerCase().replace(/\s+/g, ""); return { upi: "UPI", netbanking: "Netbanking", cash: "Cash", swipe: "Swipe" }[k] || null; };
  const compileTpl = (template) => {
    if (smsCompiled.has(template)) return smsCompiled.get(template);
    try {
      const fields = [];
      const src = tplSrc(template, fields);
      const out = { re: new RegExp(src, "i"), captures: fields.filter((f) => f !== "skip") };
      smsCompiled.set(template, out); return out;
    } catch (e) { smsCompiled.set(template, null); return null; }
  };
  const smsDate = (s) => {
    if (!s) return null;
    const t = String(s).trim().replace(/^(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*,?[\s-](\d{2,4})$/, (_, d, mon, y) => `${d.padStart(2, "0")}-${mon}-${y}`);
    return toIsoDate(t);
  };
  const parserOn = (v) => v === true || ["yes", "y", "true", "1"].includes(String(v).trim().toLowerCase());
  function setRules(list) {
    smsRules = (Array.isArray(list) ? list : []).filter((r) => ["sms", "both"].includes(String(r.source || "").trim().toLowerCase()) && parserOn(r.enabled) && String(r.template || "").trim());
  }
  function matchRule(r, text) {
    const c = compileTpl(String(r.template)); if (!c) return null;
    const m = text.match(c.re); if (!m) return null;
    const out = {}; c.captures.forEach((name, i) => { out[name] = m[i + 1]; }); return out;
  }

  // Balance notices and other non-transaction text are recognised and skipped.
  const NOT_A_TRANSACTION = /Avail(?:able)?\s+Bal|A\/C Bal|OTP|one.?time password/i;
  // Wording that means money moved. A message with this but no rule is kept as "unknown" so it can be reviewed.
  const MONEY_WORDS = /spent|deposited|credited|debited|deducted|withdrawn|\bsent\b|\bINR\b|\bRs\.?\s*\d/i;

  // fallbackDate: yyyy-mm-dd from the SMS arrival time, used when the text has no date.
  function parseSms(body, fallbackDate) {
    const text = String(body || "").replace(/\s+/g, " ").trim();
    if (!text) return null;
    for (const r of smsRules) {
      const v = matchRule(r, text);
      if (!v) continue;
      const f = { amount: toAmount(v.amount), bank: r.bank || null, last4: v.last4 || null, merchant: (v.merchant || "").trim() || null, date: smsDate(v.date), ref: v.ref || null, payee: null, way: wayName(v.way) };
      if (!f.date && fallbackDate) f.date = fallbackDate;
      if (!f.amount || !f.date) return null; // matched but unusable: leave it out rather than guess
      return { kind: r.kind || "debit", ...f, raw: text };
    }
    if (NOT_A_TRANSACTION.test(text)) return { kind: "skip", reason: "balance or notice", raw: text };
    if (MONEY_WORDS.test(text)) return { kind: "unknown", raw: text };
    return null;
  }

  // Stable key so re-reading the inbox never saves the same message twice.
  function smsKey(sms) {
    const base = `${sms.date || ""}|${sms.amount || ""}|${sms.kind}|${sms.last4 || ""}|${sms.ref || sms.merchant || sms.payee || ""}`;
    return "sms:" + base.toLowerCase().replace(/[^a-z0-9|.:-]/g, "");
  }
    // Live check for the rule form: does this template read this message, and what does it capture?
    function testTemplate(template, text) {
      const t = String(text || "").replace(/\s+/g, " ").trim();
      const v = matchRule({ template }, t);
      if (!v) return null;
      return { amount: toAmount(v.amount), last4: v.last4 || null, merchant: (v.merchant || "").trim() || null, date: smsDate(v.date), ref: v.ref || null, way: wayName(v.way) };
    }
    return { parseSms, smsKey, setRules, testTemplate };
  })();

  const SMS_SEEN_KEY = "expenses.sms.seen.v1";
  const SMS_LAST_KEY = "expenses.sms.last.v1";
  const smsSeen = () => { try { return JSON.parse(localStorage.getItem(SMS_SEEN_KEY) || "[]"); } catch (e) { return []; } };
  const smsMarkSeen = (key) => { try { localStorage.setItem(SMS_SEEN_KEY, JSON.stringify([...smsSeen(), key].slice(-2000))); } catch (e) { /* per-phone convenience only */ } };
  const smsLast = () => { try { const v = Number(localStorage.getItem(SMS_LAST_KEY)); if (v) return v; } catch (e) { /* use the start date */ } return smsFloor() - 1; };
  const smsSetLast = (t) => { try { localStorage.setItem(SMS_LAST_KEY, String(t)); } catch (e) { /* ignore */ } };
  const smsBridge = () => (window.SmsReader && typeof window.SmsReader.readSince === "function" ? window.SmsReader : null);
  const smsCards = new Map(); // key -> card element, so a dismissed or saved card disappears

  const SMS_ON_KEY = "expenses.sms.on.v1";
  const SMS_START_KEY = "expenses.sms.start.v1";
  const smsStartDate = () => { try { return localStorage.getItem(SMS_START_KEY) || localDate(); } catch (e) { return localDate(); } };
  const smsFloor = () => new Date(`${smsStartDate()}T00:00`).getTime();
  const smsOn = () => { try { return localStorage.getItem(SMS_ON_KEY) === "1"; } catch (e) { return false; } };
  // Turning reading off also drops anything queued natively, so nothing is read in the background.
  const smsSetOn = (v) => {
    try { localStorage.setItem(SMS_ON_KEY, v ? "1" : "0"); } catch (e) { /* ignore */ }
    const b = smsBridge();
    if (b && typeof b.setEnabled === "function") { try { b.setEnabled(!!v); } catch (e) { /* ignore */ } }
  };
  // Same arrows as the completed list: credit points down-left, expense points up-right.
  const smsArrow = (isIn) => {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("width", "12");
    svg.setAttribute("height", "12");
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText = "margin-right:4px;vertical-align:-1px;flex:none";
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", isIn ? "M16 4 L4 16 M4 9 V16 H11" : "M4 16 L16 4 M9 4 H16 V11");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "2");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return svg;
  };
  const fmtInr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  // Settings → Bank SMS: 1. enable or disable, 2. start date, 3. authenticate.
  const renderSmsPanel = () => {
    const bridge = smsBridge();
    const status = $("smsStatus");
    const auth = $("smsAuth");
    $("smsOn").checked = smsOn();
    $("smsStart").value = smsStartDate();
    const modeNow = document.body.dataset.entry || "manual";
    $("smsStart").closest("label").hidden = !(modeNow === "sms" || modeNow === "sms+gmail");
    $("gmailStartRow").hidden = !(modeNow === "gmail" || modeNow === "sms+gmail");
    $("gmailStart").value = (db.setting("gmailStart") || {}).value || "";
    if (!bridge) {
      status.textContent = "Bank SMS reading works in the Android app only.";
      auth.hidden = true;
      $("smsOn").disabled = true;
      $("smsStart").disabled = true;
      return;
    }
    const allowed = bridge.hasPermission();
    auth.hidden = true;
    auth.disabled = allowed;
    auth.textContent = allowed ? "Authenticated" : "Authenticate";
    status.textContent = !allowed
      ? "SMS access is not allowed. Choose a Mode with Bank SMS to allow it."
      : smsOn()
        ? "On. New bank and card alerts appear under This month."
        : "Off. Turn it on to read alerts.";
    renderUnknown();
  };

  // Rows on This month use the same layout as the store-visit list: newest first, pen opens the entry, bin discards.
  // Where an alert came from. SMS is the only source built so far; Gmail is added here later, and its badge shows only when Gmail is on.
  const badgeSources = (item) => {
    const out = item.source === "gmail" ? [] : ["sms"];
    if (item.gmail) out.push("gmail");
    return out;
  };
  const sourceBadges = (item) => {
    const wrap = document.createElement("div");
    wrap.className = "src-badges";
    badgeSources(item).forEach((src) => {
      const b = document.createElement("span");
      b.className = "src-badge src-" + src;
      b.title = src === "sms" ? "From bank SMS" : "From Gmail";
      b.setAttribute("aria-label", b.title);
      if (src === "sms") b.textContent = "SMS";
      else {
        const NS = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(NS, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("width", "11");
        svg.setAttribute("height", "11");
        svg.setAttribute("aria-hidden", "true");
        const r = document.createElementNS(NS, "rect");
        r.setAttribute("x", "3"); r.setAttribute("y", "5"); r.setAttribute("width", "18"); r.setAttribute("height", "14"); r.setAttribute("rx", "2");
        r.setAttribute("fill", "none"); r.setAttribute("stroke", "#D93025"); r.setAttribute("stroke-width", "2.4");
        const p2 = document.createElementNS(NS, "path");
        p2.setAttribute("d", "M3 7 L12 13 L21 7");
        p2.setAttribute("fill", "none"); p2.setAttribute("stroke", "#D93025"); p2.setAttribute("stroke-width", "2.4"); p2.setAttribute("stroke-linejoin", "round");
        svg.append(r, p2);
        b.append(svg);
      }
      wrap.append(b);
    });
    return wrap;
  };
  const smsRender = (items) => {
    const list = $("smsMonthList");
    list.textContent = "";
    $("smsMonthBox").hidden = !items.length;
    $("smsMonthCount").textContent = items.length ? `(${items.length})` : "";
    // Newest transaction date first; ties keep the newer arrival first.
    const sorted = [...items].sort((x, y) => (y.date || "").localeCompare(x.date || "") || (y.at || 0) - (x.at || 0));
    sorted.forEach((item) => {
      const li = document.createElement("li");
      li.className = "row compact";
      const main = document.createElement("div");
      main.className = "main";
      const nm = document.createElement("div");
      nm.className = "nm";
      nm.replaceChildren(smsArrow(item.kind === "credit"), fmtInr(item.amount));
      const meta = document.createElement("div");
      meta.className = "meta";
      const vendor = item.merchant || item.payee || "";
      const day = new Date(`${item.date}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
      meta.textContent = [vendor, day].filter(Boolean).join(" · ");
      main.append(nm, meta);
      const hits = billsMatchingMerchant(vendor);
      if (hits.length) {
        const tag = document.createElement("span");
        tag.className = "tag";
        tag.style.cssText = "display:inline-block;margin-top:6px;background:#E6F0EA;color:#1F5D3A;border-color:transparent";
        tag.textContent = hits.length === 1 ? `Recurring · ${hits[0].name}` : "Recurring";
        main.append(tag);
      }
      const acts = document.createElement("div");
      acts.className = "actions";
      acts.append(
        iconBtn("plus", "Make entry", "", () => smsMark(item)),
        iconBtn("x", "Ignore", "x-ignore", () => { if (item.gmailId) gmailSetStatus(item.gmailId, "discarded"); if (item.key.startsWith("g:")) gmailSetStatus(item.key.slice(2), "discarded"); else smsDone(item.key); li.remove(); smsCards.delete(item.key); renderSmsCount(); })
      );
      li.append(main, sourceBadges(item), acts);
      li.addEventListener("click", (e) => { if (!e.target.closest(".actions")) li.classList.toggle("touched"); });
      list.append(li);
      smsCards.set(item.key, li);
    });
  };
  const renderSmsCount = () => {
    const n = allAlerts().length;
    $("smsMonthBox").hidden = !n;
    $("smsMonthCount").textContent = n ? `(${n})` : "";
  };

  // Mark: opens the entry (or credit) form filled from the alert. The alert leaves the list once that entry is saved.
  let smsMarkKey = null;
  let smsMarkAcc = null;
  const smsMarkDone = () => {
    if (!smsMarkKey) return;
    smsDone(smsMarkKey);
    smsMarkKey = null;
    smsMarkAcc = null;
    $("smsDueBox").hidden = true;
    smsRender(allAlerts());
  };
  // Fills category, payment way, verify app and account from the last paid expense with the same merchant.
  // Only for new entries. For a bank alert, the account matched from its last 4 digits wins.
  const fillFromMerchant = ({ keepAcc = false } = {}) => {
    if (editingExpId || entryDirection !== "expense") return;
    const key = (s) => (s || "").trim().toLowerCase();
    const m = key(addForm.elements.merchant.value);
    if (!m) return;
    const last = state.expenses
      .filter((x) => key(x.merchant) === m && x.catId && x.status === "paid" && x.direction !== "credit" && !isMove(x))
      .sort(byWhen)[0];
    if (!last) return;
    addCatPicker.set(last.catId);
    addPay.set({
      payId: last.payId || null,
      accId: (keepAcc && smsMarkAcc) || last.accId || null,
      verId: last.verId || null,
    });
  };
  addForm.elements.merchant.addEventListener("change", () => fillFromMerchant());

  // ---- Bank SMS and recurring bills: merchant names, due-entry dropdown, remember tick ----
  let smsMarkMerchant = "";
  const smsKeyName = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  // A bill matches an alert when one of its saved names (at least 6 letters or digits) appears in the alert's merchant.
  const billsMatchingMerchant = (merchant) => {
    const m = smsKeyName(merchant);
    if (!m) return [];
    return state.recurring.filter((r) => (r.smsMerchants || []).some((n) => {
      const k = smsKeyName(n);
      return k.length >= 6 && m.includes(k);
    }));
  };
  // Every recurring entry still due (not yet paid), for any bill.
  const dueEntries = () => state.expenses.filter((x) => x.recurringId && x.status === "due");
  const billName = (x) => ((state.recurring.find((r) => r.id === x.recurringId) || {}).name) || "Recurring";
  const refreshSmsRemember = () => {
    const id = $("smsDueSel").value;
    const due = id ? state.expenses.find((x) => x.id === id) : null;
    const bill = due ? state.recurring.find((r) => r.id === due.recurringId) : null;
    const known = !!bill && (bill.smsMerchants || []).some((n) => smsKeyName(n) === smsKeyName(smsMarkMerchant));
    const show = !!bill && !known && !!smsKeyName(smsMarkMerchant) && !$("smsDueBox").hidden;
    $("smsRememberBox").hidden = !show;
    if (show) $("smsRememberName").textContent = bill.name;
  };
  // Fills the dropdown with the due recurring entries. The one for the matched bill and month is preselected.
  const fillSmsDue = (item) => {
    const box = $("smsDueBox");
    const sel = $("smsDueSel");
    const entries = dueEntries().sort((a, b) => a.month.localeCompare(b.month));
    sel.textContent = "";
    sel.append(new Option("Not recurring", ""));
    entries.forEach((x) => sel.append(new Option(`${billName(x)} · ${monthLabel(x.month)}`, x.id)));
    box.hidden = item.kind === "credit" || !entries.length;
    $("smsRemember").checked = true;
    let pick = "";
    const hits = billsMatchingMerchant(item.merchant || item.payee);
    if (hits.length === 1) {
      const mine = entries.filter((x) => x.recurringId === hits[0].id);
      const m = (item.date || "").slice(0, 7);
      const best = mine.find((x) => x.month === m) || mine[0];
      if (best) pick = best.id;
    }
    sel.value = pick;
    applySmsDue();
  };
  // Picking a due entry fills category, way and account from it (the account from the alert still wins).
  const applySmsDue = () => {
    const due = state.expenses.find((x) => x.id === $("smsDueSel").value);
    if (due) {
      addCatPicker.set(due.catId || null);
      addPay.set({ payId: due.payId || null, accId: smsMarkAcc || due.accId || null, verId: due.verId || null });
    }
    refreshSmsRemember();
  };
  $("smsDueSel").addEventListener("change", applySmsDue);
  const setRecMerchants = async (billId, next) => {
    const r = state.recurring.find((q) => q.id === billId);
    if (!r) return;
    const ok = await write(() => recCol.doc(billId).update({ smsMerchants: next }), "Could not update the bill's merchants.");
    if (ok !== null) { r.smsMerchants = next; renderRecSms(r); }
  };
  const rememberMerchantFor = async (billId, name) => {
    const r = state.recurring.find((q) => q.id === billId);
    if (!r || !smsKeyName(name)) return;
    const list = r.smsMerchants || [];
    if (list.some((n) => smsKeyName(n) === smsKeyName(name))) return;
    await setRecMerchants(billId, [...list, name.trim()]);
  };
  const renderRecSms = (r) => {
    $("recSmsBox").hidden = !editingRecId;
    const chips = $("recSmsChips");
    chips.textContent = "";
    const list = (r && r.smsMerchants) || [];
    if (!list.length) { chips.textContent = "No merchants yet. They are added when you tick Remember on a bank alert."; return; }
    list.forEach((n) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = n + "  ×";
      b.setAttribute("aria-label", "Remove " + n);
      b.style.margin = "4px";
      b.addEventListener("click", () => setRecMerchants(r.id, (r.smsMerchants || []).filter((q) => q !== n)));
      chips.append(b);
    });
  };
  const addRecSmsName = () => {
    const input = $("recSmsAdd");
    const name = input.value.trim();
    const r = state.recurring.find((q) => q.id === editingRecId);
    if (!r) return;
    if (smsKeyName(name).length < 6) return setStatus("Use at least 6 letters or digits, so alerts are matched safely.", true);
    if ((r.smsMerchants || []).some((n) => smsKeyName(n) === smsKeyName(name))) { input.value = ""; return; }
    setRecMerchants(r.id, [...(r.smsMerchants || []), name]).then(() => { input.value = ""; });
  };
  $("recSmsAddBtn").addEventListener("click", addRecSmsName);
  $("recSmsAdd").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addRecSmsName(); } });
  $("recSmsClear").addEventListener("click", () => {
    const r = state.recurring.find((q) => q.id === editingRecId);
    if (r) setRecMerchants(r.id, []);
  });

  // Bank alert time: the phone's arrival time, when the alert arrived on the transaction date.
  const smsTimeOf = (item) => {
    if (!item.at || isoOf(item.at) !== item.date) return "";
    const t = new Date(item.at);
    return `${pad(t.getHours())}:${pad(t.getMinutes())}`;
  };
  const smsMark = (item) => {
    const isIn = item.kind === "credit";
    const acc = smsMatchAccount(item.last4);
    $("v-sms").hidden = true;
    settingsEl.hidden = true;
    settingsParent = false;
    showTab("month");
    const month = item.date.slice(0, 7);
    if (selMonth !== month) {
      if (![...mSel.options].some((o) => o.value === month)) return setStatus(`${month} is not in the month list.`, true);
      mSel.value = month;
      mSel.dispatchEvent(new Event("change"));
    }
    setDirection(isIn ? "credit" : "expense");
    setAddOpen(true, isIn ? "credit" : "expense");
    const el = addForm.elements;
    el.name.value = item.merchant || item.payee || item.bank || "";
    el.amount.value = item.amount;
    setWhen(item.date, smsTimeOf(item) || "00:00");
    el.merchant.value = item.merchant || item.payee || "";
    el.note.value = `From bank SMS (${item.bank || "bank"}${item.last4 ? " " + item.last4 : ""})`;
    el.txnId.value = item.ref || "";
    showTxn(!!item.ref);
    showNote(!!el.note.value.trim());
    smsMarkKey = item.key;
    smsMarkAcc = acc ? acc.id : null;
    fillFromMerchant({ keepAcc: true });
    // The way (UPI, Netbanking, Swipe, Cash) and the card or account come from the alert itself.
    const wayName = smsWayOf(item);
    const way = wayName ? waysList().find((w) => String(w.name).toLowerCase() === wayName.toLowerCase()) : null;
    addPay.set({ payId: way ? way.id : null, accId: acc ? acc.id : null, verId: null });
    smsMarkMerchant = item.merchant || item.payee || "";
    fillSmsDue(item);
    setStatus("Check the details, pick a category, then save. The alert leaves the list once saved.");
  };

  // Pending alerts stay until they are saved or dismissed, so a second check never clears them.
  const SMS_PENDING_KEY = "expenses.sms.pending.v1";
  const smsPending = () => { try { return JSON.parse(localStorage.getItem(SMS_PENDING_KEY) || "[]"); } catch (e) { return []; } };
  const smsSetPending = (arr) => {
    try { localStorage.setItem(SMS_PENDING_KEY, JSON.stringify(arr)); } catch (e) { /* ignore */ }
    // The phone's daily reminder shows this count, so it must match the list on This month.
    const bridge = smsBridge();
    if (bridge && typeof bridge.setPendingCount === "function") { try { bridge.setPendingCount(arr.length); } catch (e) { /* ignore */ } }
  };
  // The account whose last 4 digits match the alert, if any.
  // The way of payment named in the alert. UPI wording wins, since bank alerts say UPI in card messages too.
  const smsWayOf = (item) => {
    if (item.way) return item.way;
    const raw = String(item.raw || "");
    if (/\bUPI\b|\bVPA\b/i.test(raw)) return "UPI";
    if (/net\s?banking/i.test(raw)) return "Netbanking";
    if (/withdrawn/i.test(raw)) return "Cash";
    if (/\bcard\b/i.test(raw)) return "Swipe";
    return null;
  };
  const smsMatchAccount = (last4) => (last4 ? accountsOf().find((a) => a.last4 && a.last4 === last4) || null : null);
  const smsDone = (key) => {
    if (key.startsWith("g:")) { gmailSetStatus(key.slice(2), "saved"); return; }
    smsMarkSeen(key); smsSetPending(smsPending().filter((p) => p.key !== key));
  };

  // Gmail alerts come from the sheet (gmail_alerts tab). Each stays until an entry with its reference, or the same amount and date, is saved, or until it is discarded on this phone.
  const GMAIL_DISMISS_KEY = "expenses.gmail.dismissed.v1";
  const gmailDismissed = () => { try { return new Set(JSON.parse(localStorage.getItem(GMAIL_DISMISS_KEY) || "[]")); } catch (e) { return new Set(); } };
  const gmailDismiss = (id) => { try { localStorage.setItem(GMAIL_DISMISS_KEY, JSON.stringify([...gmailDismissed(), id])); } catch (e) { /* not kept: the sheet status still hides it */ } };
  // Hides the alert at once on this phone and saves the status in the sheet.
  const gmailSetStatus = (id, status) => { gmailDismiss(id); db.setAlertStatus(id, status); };
  // Gmail alerts show only when Gmail is chosen: the sheet's choice first, then this phone's copy.
  const gmailWanted = () => {
    const f = db.setting("entrySource");
    let v = f ? f.value : null;
    if (!v) { try { v = localStorage.getItem("expenses.entrySource.v1"); } catch (e) { v = null; } }
    return v === "gmail" || v === "sms+gmail";
  };
  const gmailAlerts = () => {
    if (!gmailWanted()) return [];
    const dismissed = gmailDismissed();
    const saved = db.savedEntries();
    return db.gmailAlerts()
      .filter((a) => a.status === "pending" && !dismissed.has(a.id))
      .filter((a) => !saved.some((e) => (a.ref && e.txnId && String(e.txnId) === String(a.ref)) ||
        (e.status === "paid" && (Number(e.amount) === Number(a.amount) || Number(e.billTotal) === Number(a.amount)) && e.date === a.date && (e.direction === "credit") === (a.kind === "credit"))))
      .map((a) => ({ key: "g:" + a.id, gmail: true, source: "gmail", kind: a.kind === "credit" ? "credit" : "debit", amount: a.amount, bank: a.bank, last4: a.last4, merchant: a.merchant, payee: null, date: a.date, ref: a.ref || null, way: a.way || null, at: Date.parse(a.msgDate) || 0 }));
  };
  // The same payment in SMS and in Gmail is shown once: the SMS row, with both badges.
  const dayGapOf = (a, b) => Math.abs(Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86400000;
  const sameTxn = (s, g) => {
    if ((s.kind || "debit") !== (g.kind || "debit")) return false;
    if (Number(s.amount) !== Number(g.amount)) return false;
    if (!s.date || !g.date || dayGapOf(s.date, g.date) > 1) return false;
    if (s.ref && g.ref) return String(s.ref) === String(g.ref);
    return !s.last4 || !g.last4 || String(s.last4) === String(g.last4);
  };
  const allAlerts = () => {
    const gm = gmailAlerts();
    const used = new Set();
    const sms = smsPending().map((s) => {
      const g = gm.find((x) => !used.has(x.key) && sameTxn(s, x));
      if (!g) return s;
      used.add(g.key);
      return { ...s, gmail: true, gmailId: g.key.slice(2) };
    });
    return [...sms, ...gm.filter((g) => !used.has(g.key))];
  };
  // Called after each sheet refresh, so Gmail alerts appear once the data arrives.
  window.__redrawAlerts = () => { if (window.__applyEntrySource) window.__applyEntrySource(); smsRender(allAlerts()); };

  // Date of an SMS (its arrival time) as yyyy-mm-dd, used when the text itself has no date.
  const isoOf = (ms) => {
    const d = new Date(Number(ms));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  // Money messages no rule reads yet. Kept so the user can see what is missing; never saved.
  const SMS_UNKNOWN_KEY = "expenses.sms.unknown.v1";
  const smsUnknown = () => { try { return JSON.parse(localStorage.getItem(SMS_UNKNOWN_KEY) || "[]"); } catch (e) { return []; } };
  const noteUnknown = (row) => {
    const list = smsUnknown();
    if (list.some((u) => u.id === row.id)) return;
    list.push({ id: row.id, date: isoOf(row.date), text: String(row.body || "").slice(0, 400) });
    try { localStorage.setItem(SMS_UNKNOWN_KEY, JSON.stringify(list.slice(-30))); } catch (e) { /* ignore */ }
  };
  const renderUnknown = () => {
    const box = $("smsUnknownBox");
    const list = $("smsUnknownList");
    if (!box || !list) return;
    const u = smsUnknown();
    box.hidden = !u.length;
    box.querySelector("summary").textContent = `${u.length} money message${u.length === 1 ? "" : "s"} not read yet`;
    list.textContent = "";
    u.forEach((x) => {
      const li = document.createElement("li");
      li.className = "note";
      li.textContent = `${x.date}: ${x.text}`;
      const add = document.createElement("button");
      add.type = "button"; add.className = "ghost"; add.textContent = "Add rule";
      add.addEventListener("click", () => openRule({ source: "sms", id: x.id, text: x.text }));
      li.append(" ", add);
      list.append(li);
    });
  };
  // ---- New rule: from an SMS or a Gmail message the rules do not read yet ----
  // The message text becomes the template. The user selects a part and taps a mark; the form checks the template live.
  let ruleItem = null;
  let ruleMessage = "";
  const ruleResultEl = () => $("ruleResult");
  const setRuleStatus = (text) => { $("ruleStatus").textContent = text; };
  const ruleCheck = () => {
    const tpl = $("ruleTemplate").value;
    let res = null;
    try { res = SmsParse.testTemplate(tpl, ruleMessage); } catch (e) { res = null; }
    if (!res) {
      ruleResultEl().textContent = "The template does not read this message yet. Check the marked parts.";
      return null;
    }
    const money = res.amount ? "₹" + res.amount : "no amount";
    ruleResultEl().textContent = "Reads: amount " + money + " · last 4 " + (res.last4 || "none") + " · merchant " + (res.merchant || "none") + " · date " + (res.date || "none") + " · way " + (res.way || "not named");
    return res;
  };
  const replaceSelection = (text) => {
    const t = $("ruleTemplate");
    const a = t.selectionStart, b = t.selectionEnd;
    if (a === b) { setRuleStatus("Select the part of the message first, then tap a mark."); return; }
    t.value = t.value.slice(0, a) + text + t.value.slice(b);
    t.setSelectionRange(a, a + text.length);
    t.focus();
    setRuleStatus("");
    ruleCheck();
  };
  const wrapSelection = (open, close) => {
    const t = $("ruleTemplate");
    const a = t.selectionStart, b = t.selectionEnd;
    if (a === b) { setRuleStatus("Select the part of the message first, then tap a mark."); return; }
    t.value = t.value.slice(0, a) + open + t.value.slice(a, b) + close + t.value.slice(b);
    t.setSelectionRange(a, b + open.length + close.length);
    t.focus();
    setRuleStatus("");
    ruleCheck();
  };
  document.querySelectorAll("[data-mark]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = btn.dataset.mark;
      if (m === "optional") wrapSelection("[", "]");
      else replaceSelection("{" + m + "}");
    });
  });
  $("ruleTemplate").addEventListener("input", ruleCheck);
  // Bank or card name: suggestions from your accounts and the banks already in rules. A name that is not an account is only noted; saving still works.
  const BANK_DEFAULTS = ["HDFC Bank", "SBI Card", "ICICI Bank", "Axis Bank", "Kotak Mahindra Bank"];
  const fillBankList = () => {
    const names = new Set([...accountsOf().map((a) => a.name), ...db.parserRules().map((r) => r.bank), ...BANK_DEFAULTS].map((n) => String(n || "").trim()).filter(Boolean));
    const dl = $("ruleBankList");
    dl.textContent = "";
    names.forEach((n) => { const o = document.createElement("option"); o.value = n; dl.append(o); });
  };
  const checkBankName = () => {
    const v = $("ruleBank").value.trim().toLowerCase();
    const note = $("ruleBankNote");
    if (!v) { note.textContent = ""; return; }
    const known = accountsOf().some((a) => String(a.name || "").toLowerCase().includes(v));
    note.textContent = known ? "" : "Not in your accounts yet. Add it under Accounts to link the card, or save as typed.";
  };
  $("ruleBank").addEventListener("input", checkBankName);
  const senderOf = (from) => ((String(from || "").match(/<([^>]+)>/) || [])[1] || String(from || "")).trim();
  // Keeps the words of a mail: image labels and links are dropped.
  const cleanMailText = (text) => String(text || "")
    .replace(/\[image:[^\]]*\]/gi, " ")
    .replace(/<?https?:\/\/\S+>?/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const openRule = (item) => {
    ruleItem = item;
    ruleMessage = cleanMailText(item.text);
    const isGmail = item.source === "gmail";
    $("ruleTitle").textContent = isGmail ? "New Gmail rule" : "New SMS rule";
    $("ruleFrom").textContent = isGmail ? "From: " + senderOf(item.from) : "From: bank SMS";
    $("ruleTemplate").value = ruleMessage;
    $("ruleSender").value = isGmail ? senderOf(item.from) : "";
    $("ruleSenderRow").hidden = !isGmail;
    $("ruleKind").value = "debit";
    $("ruleBank").value = "";
    fillBankList();
    checkBankName();
    $("ruleAccount").value = "bank";
    setRuleStatus("");
    $("v-rule").hidden = false;
    $("v-rule").scrollTop = 0;
    ruleCheck();
  };
  const closeRule = () => { $("v-rule").hidden = true; ruleItem = null; };
  $("ruleCancel").addEventListener("click", closeRule);
  $("ruleSave").addEventListener("click", async () => {
    if (!ruleItem) return;
    const tpl = $("ruleTemplate").value.trim();
    if (!tpl.includes("{amount}") || !tpl.includes("{date}")) return setRuleStatus("Mark the amount and the date first.");
    if (!ruleCheck()) return setRuleStatus("The template does not read this message yet.");
    const isGmail = ruleItem.source === "gmail";
    const sender = isGmail ? $("ruleSender").value.trim() : "";
    if (isGmail && !sender) return setRuleStatus("Enter the sender's email address.");
    const row = { enabled: "yes", source: isGmail ? "gmail" : "sms", sender, template: tpl, kind: $("ruleKind").value, bank: $("ruleBank").value.trim(), account: $("ruleAccount").value, body: isGmail ? "both" : "text", sample: ruleMessage.slice(0, 300), result: "" };
    setRuleStatus("Saving…");
    try {
      const out = await db.saveRule(row);
      if (out === "exists") { setRuleStatus("This rule is already saved."); return; }
      await db.sync();
      const id = ruleItem.id;
      if (isGmail) gmailUnknown = gmailUnknown.filter((m) => m.id !== id);
      else {
        try { localStorage.setItem(SMS_UNKNOWN_KEY, JSON.stringify(smsUnknown().filter((u) => u.id !== id))); } catch (e) { /* ignore */ }
        renderUnknown();
        smsCheck();
      }
      renderGmailScan();
      closeRule();
    } catch (e) {
      setRuleStatus("Could not save: " + ((e && e.message) || "server error"));
    }
  });
  // Gmail: scan the mail for money messages no rule reads yet
  let gmailUnknown = [];
  const renderGmailScan = () => {
    const ul = $("gmailScanList");
    const box = $("gmailScanCard");
    ul.textContent = "";
    box.querySelector("h3").textContent = gmailUnknown.length ? gmailUnknown.length + " Gmail message" + (gmailUnknown.length === 1 ? "" : "s") + " not read yet" : "Gmail messages not read yet";
    gmailUnknown.forEach((m) => {
      const li = document.createElement("li");
      li.className = "note";
      const preview = cleanMailText(m.text);
      li.textContent = (m.date ? new Date(m.date).toLocaleDateString("en-IN") + ": " : "") + preview.slice(0, 220) + (preview.length > 220 ? "…" : "");
      const add = document.createElement("button");
      add.type = "button"; add.className = "ghost"; add.textContent = "Add rule";
      add.addEventListener("click", () => openRule({ source: "gmail", id: m.id, from: m.from, text: m.text }));
      li.append(" ", add);
      ul.append(li);
    });
    if (!gmailUnknown.length) { const li = document.createElement("li"); li.className = "note"; li.textContent = "Tap Scan Gmail to look for money messages the rules do not read."; ul.append(li); }
  };
  $("gmailScan").addEventListener("click", async () => {
    const btn = $("gmailScan");
    btn.disabled = true;
    try {
      gmailUnknown = (await db.scanGmail()) || [];
    } catch (e) {
      gmailUnknown = [];
      $("gmailScanList").textContent = "Could not scan Gmail: " + ((e && e.message) || "server error");
      btn.disabled = false;
      return;
    }
    btn.disabled = false;
    renderGmailScan();
  });
  renderGmailScan();

  // TEMPORARY debug line under the SMS status: what the last check received and why each message was kept or left out.
  const DEBUG_KEY = "expenses.debug.v1";
  const debugOn = () => { try { return localStorage.getItem(DEBUG_KEY) === "1"; } catch (e) { return false; } };
  const debugLine = (id, after, text) => {
    let line = document.getElementById(id);
    if (!debugOn()) { if (line) line.remove(); return; }
    if (!line) { line = document.createElement("p"); line.id = id; line.className = "note"; after.after(line); }
    line.textContent = text;
  };
  const smsDebugLine = (text) => { const status = $("smsStatus"); if (status) debugLine("smsDebug", status, text); };
  const gmailDebugLine = (text) => { const sms = document.getElementById("smsDebug") || $("smsStatus"); debugLine("gmailDebug", sms, text); };
  // Shows what the Gmail side sees on this phone and what the last Gmail check in the sheet did.
  const gmailDebugReport = () => {
    const copy = db.gmailAlerts();
    const pending = copy.filter((a) => a.status === "pending").length;
    const shown = gmailAlerts().length;
    const note = db.setting("gmailLastRun");
    const start = db.setting("gmailStart");
    const when = (t) => t ? new Date(t).toLocaleString("en-IN") : "never";
    gmailDebugLine("Debug Gmail: mode " + getEntrySource() + ". Gmail chosen on this phone: " + (gmailWanted() ? "yes" : "no") + ". Sheet copy refreshed: " + (db.lastError ? "failed, " + db.lastError : when(db.lastSync)) + (db.pending ? ". Changes still waiting to send: " + db.pending : "") + ". Alerts in copy: " + copy.length + ", pending " + pending + ", shown " + shown + ", hidden as saved or discarded " + Math.max(0, pending - shown) + ". Start date: " + (start && start.value ? start.value : "built-in default") + ". Last Gmail check in sheet (" + (note ? when(note.at ? Date.parse(note.at) : 0) : "never") + "): " + (note ? note.note : "no check recorded yet") + "");
  };
  const smsCheck = () => {
    const bridge = smsBridge();
    if (!bridge || !smsOn() || !bridge.hasPermission()) {
      smsDebugLine("Debug: not reading. " + (!bridge ? "No phone SMS bridge." : !smsOn() ? "SMS reading is off." : "SMS permission is not granted."));
      return renderSmsPanel();
    }
    // Alerts that arrived while the app was closed come from the queue; the inbox read covers the rest.
    // Both return the same shape, and duplicates are dropped by key below.
    let rows = [];
    try { rows = typeof bridge.drainQueue === "function" ? JSON.parse(bridge.drainQueue() || "[]") : []; } catch (e) { rows = []; }
    try { rows = rows.concat(JSON.parse(bridge.readSince(smsLast()) || "[]")); } catch (e) { /* keep the queued rows */ }
    const floor = smsFloor();
    // An alert already saved as an entry (same reference, or same amount, date and direction) is not shown again.
    const savedNow = db.savedEntries();
    const isSaved = (a) => savedNow.some((e) => (a.ref && e.txnId && String(e.txnId) === String(a.ref)) ||
      (e.status === "paid" && (Number(e.amount) === Number(a.amount) || Number(e.billTotal) === Number(a.amount)) && e.date === a.date && (e.direction === "credit") === (a.kind === "credit")));
    const pending = smsPending().filter((p) => !isSaved(p));
    const known = new Set([...smsSeen(), ...pending.map((p) => p.key)]);
    let added = 0;
    let newest = smsLast();
    SmsParse.setRules(db.parserRules());
    const dbg = { rules: (db.parserRules() || []).filter((r) => ["sms", "both"].includes(String(r.source || "").toLowerCase()) && String(r.enabled || "").toLowerCase() === "yes").length, old: 0, none: 0, skipped: 0, unknown: 0, dup: 0 };
    rows.forEach((row) => {
      newest = Math.max(newest, Number(row.date) || 0);
      if ((Number(row.date) || 0) < floor) { dbg.old += 1; return; } // before the start date the user chose
      const p = SmsParse.parseSms(row.body, isoOf(row.date));
      if (p && p.kind === "unknown") { dbg.unknown += 1; noteUnknown(row); return; }
      if (!p) { dbg.none += 1; return; }
      if (p.kind === "skip") { dbg.skipped += 1; return; }
      const key = SmsParse.smsKey(p);
      noteSource(row.body, p, key);
      if (known.has(key)) { dbg.dup += 1; return; }
      if (isSaved(p)) { dbg.dup += 1; return; }
      known.add(key);
      pending.push({ ...p, key, at: Number(row.date) || null });
      added += 1;
    });
    smsSetLast(newest);
    smsDebugLine("Debug: phone sent " + rows.length + " message(s). SMS rules loaded: " + dbg.rules + ". Before start date: " + dbg.old + ". No rule matched: " + dbg.none + ". Balance or OTP: " + dbg.skipped + ". Unknown money message: " + dbg.unknown + ". Already had: " + dbg.dup + ". New: " + added + ". Latest message: " + (newest ? new Date(newest).toLocaleString("en-IN") : "none") + ".");
    smsSetPending(pending);
    smsRender(allAlerts());
    renderUnknown();
    renderFound();
    setStatus(added ? `${added} new bank alert${added === 1 ? "" : "s"} to review.` : pending.length ? `${pending.length} alert${pending.length === 1 ? "" : "s"} waiting to review.` : "No new bank alerts.");
  };

  // ---- Entry source: manual, or bank SMS (Gmail is not available yet). Manual turns SMS off and greys its settings. ----
  const ENTRY_SRC_KEY = "expenses.entrySource.v1";
  const ENTRY_OPTIONS = ["manual", "sms", "gmail", "sms+gmail"];
  // The choice is kept in the sheet (settings tab, id entrySource), so every phone and Gmail.gs share it. This phone's copy is the fallback.
  const getEntrySource = () => {
    const fromSheet = db.setting("entrySource");
    if (fromSheet && ENTRY_OPTIONS.includes(fromSheet.value)) return fromSheet.value;
    try { const v = localStorage.getItem(ENTRY_SRC_KEY); if (ENTRY_OPTIONS.includes(v)) return v; } catch (e) { /* ignore */ }
    return smsOn() ? "sms" : "manual";
  };
  const smsModeOn = () => { const m = getEntrySource(); return m === "sms" || m === "sms+gmail"; };
  const gmailModeOn = () => { const m = getEntrySource(); return m === "gmail" || m === "sms+gmail"; };
  const applyEntrySource = () => {
    const m = getEntrySource();
    document.body.dataset.entry = m;
    $("modePick").value = m;
    if (smsModeOn() !== smsOn()) smsSetOn(smsModeOn());
    renderFound();
  };
  window.__applyEntrySource = applyEntrySource;
  $("modePick").addEventListener("change", () => {
    const v = $("modePick").value;
    try { localStorage.setItem(ENTRY_SRC_KEY, v); } catch (e) { /* ignore */ }
    db.setSetting("entrySource", { value: v });
    applyEntrySource();
    if ((v === "sms" || v === "sms+gmail") && smsBridge() && !smsBridge().hasPermission()) smsBridge().requestPermission();
    renderSmsPanel();
    if (window.__redrawAlerts) window.__redrawAlerts();
  });

  $("gmailStart").addEventListener("change", () => { db.setSetting("gmailStart", { value: $("gmailStart").value }); renderSmsPanel(); });

  // ---- Accounts and cards seen in bank SMS. Counted per message, and kept until the account is added or dismissed. ----
  const SMS_SRC_KEY = "expenses.sms.sources.v1";
  const SMS_NOT_KEY = "expenses.sms.sources.dismissed.v1";
  const smsSources = () => { try { return JSON.parse(localStorage.getItem(SMS_SRC_KEY) || "{}"); } catch (e) { return {}; } };
  const smsSourcesSave = (o) => { try { localStorage.setItem(SMS_SRC_KEY, JSON.stringify(o)); } catch (e) { /* ignore */ } };
  const smsDismissed = () => { try { return JSON.parse(localStorage.getItem(SMS_NOT_KEY) || "[]"); } catch (e) { return []; } };
  const noteSource = (body, p, msgKey) => {
    if (!p || !/^\d{4}$/.test(p.last4 || "")) return;
    const bank = (p.bank || "Bank").trim();
    const key = `${bank}|${p.last4}`;
    const type = /credit card/i.test(body) ? "credit" : /card/i.test(body) ? "debit" : "bank";
    const all = smsSources();
    const cur = all[key] || { bank, last4: p.last4, type, keys: [] };
    if (!cur.keys.includes(msgKey)) cur.keys = [...cur.keys, msgKey].slice(-60);
    cur.type = type;
    all[key] = cur;
    smsSourcesSave(all);
  };
  // Accounts seen in Gmail alerts, kept with the SMS ones so the same suggestion appears.
  const noteAlertSource = (a) => {
    if (!/^\d{4}$/.test(a.last4 || "")) return;
    const bank = String(a.bank || "Bank").trim();
    const key = `${bank}|${a.last4}`;
    const type = a.account === "credit" ? "credit" : "bank";
    const all = smsSources();
    const cur = all[key] || { bank, last4: a.last4, type, keys: [] };
    const msgKey = "g:" + a.id;
    if (!cur.keys.includes(msgKey)) cur.keys = [...cur.keys, msgKey].slice(-60);
    cur.type = type;
    all[key] = cur;
    smsSourcesSave(all);
  };
  const foundCards = () => {
    const have = accountsOf();
    const dismissed = smsDismissed();
    return Object.entries(smsSources())
      .filter(([key, s]) => !have.some((a) => a.last4 === s.last4) && !dismissed.includes(key))
      .map(([key, s]) => ({ ...s, key }))
      .sort((a, b) => b.keys.length - a.keys.length);
  };
  const typeWords = { bank: "bank account", debit: "debit card", credit: "credit card" };
  const foundRow = (s) => {
    const li = document.createElement("li");
    li.className = "row compact";
    const main = document.createElement("div");
    main.className = "main";
    const nm = document.createElement("div");
    nm.className = "nm";
    nm.textContent = `${s.bank} ••${s.last4}`;
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = `${typeWords[s.type] || "account"} · seen in ${s.keys.length} alert${s.keys.length === 1 ? "" : "s"}`;
    main.append(nm, meta);
    const add = button("Add", "");
    add.addEventListener("click", () => addFoundCard(s));
    const later = button("Not now", "ghost");
    later.addEventListener("click", () => {
      try { localStorage.setItem(SMS_NOT_KEY, JSON.stringify([...smsDismissed(), s.key])); } catch (e) { /* ignore */ }
      renderFound();
    });
    li.append(main, add, later);
    return li;
  };
  const renderFound = () => {
    if (gmailModeOn()) db.gmailAlerts().filter((a) => a.status === "pending").forEach(noteAlertSource);
    const items = smsModeOn() || gmailModeOn() ? foundCards() : [];
    ["cardFoundList", "smsFoundList"].forEach((id) => {
      const ul = $(id);
      ul.textContent = "";
      items.forEach((s) => ul.append(foundRow(s)));
    });
    $("cardFoundBox").hidden = !items.length;
    $("smsFoundCard").hidden = !items.length;
  };
  // Opens the Accounts form with the bank, last 4 digits and type filled in. Saving it removes the suggestion.
  const addFoundCard = (s) => {
    $("gearAcc").click();
    if ($("accForm").hidden) setAccFormOpen(true);
    const f = $("accForm").elements;
    f.name.value = `${s.bank} ••${s.last4}`;
    f.last4.value = s.last4;
    f.type.value = s.type;
    f.type.dispatchEvent(new Event("change"));
    f.name.focus();
  };
  window.addEventListener("load", () => { applyEntrySource(); });

  $("gearSms").addEventListener("click", () => {
    setGear(false);
    settingsParent = true;
    renderSmsPanel();
    $("v-sms").hidden = false;
    if (smsOn() && smsBridge() && smsBridge().hasPermission()) smsCheck();
  });
  $("smsClose").addEventListener("click", () => {
    $("v-sms").hidden = true;
    if (settingsParent) openSettings();
  });
  $("smsOn").addEventListener("change", () => {
    const on = $("smsOn").checked;
    smsSetOn(on);
    if (!on && smsBridge() && typeof smsBridge().drainQueue === "function") {
      try { smsBridge().drainQueue(); } catch (e) { /* ignore */ } // discard what was queued while reading was off
    }
    renderSmsPanel();
    if (on) smsCheck();
  });
  $("smsStart").addEventListener("change", () => {
    const d = $("smsStart").value || localDate();
    try { localStorage.setItem(SMS_START_KEY, d); } catch (e) { /* ignore */ }
    smsSetLast(new Date(`${d}T00:00`).getTime() - 1);
    // Alerts dated before the new start are dropped from the list.
    const floor = smsFloor();
    smsSetPending(smsPending().filter((p) => (new Date(`${p.date}T00:00`).getTime()) >= floor));
    smsRender(allAlerts());
    renderSmsPanel();
    smsCheck();
  });
  $("smsAuth").addEventListener("click", () => {
    const b = smsBridge();
    if (b && !b.hasPermission()) b.requestPermission();
  });
  window.addEventListener("smsPermission", () => { renderSmsPanel(); smsCheck(); });
  $("smsRefresh").addEventListener("click", () => {
    renderSmsPanel();
    renderUnknown();
    smsCheck();
    // Also reads the sheet, which brings in new Gmail alerts and the latest Gmail check note.
    Promise.resolve(db.sync()).then(() => { if (debugOn()) gmailDebugReport(); });
    if (debugOn()) gmailDebugLine("Debug Gmail: reading the sheet…");
  });
  const dbgBox = $("dbgOn");
  dbgBox.checked = debugOn();
  dbgBox.addEventListener("change", () => {
    try { localStorage.setItem(DEBUG_KEY, dbgBox.checked ? "1" : "0"); } catch (e) { /* ignore */ }
    if (!dbgBox.checked) { smsDebugLine(""); gmailDebugLine(""); }
  });
  // New alerts are picked up on their own: when the app starts, comes back to the front, or the Month tab is opened.
  const smsAutoCheck = () => { if (smsOn() && smsBridge() && smsBridge().hasPermission()) smsCheck(); };
  window.__smsAutoCheck = smsAutoCheck;
  window.addEventListener("load", () => { smsRender(allAlerts()); renderUnknown(); setTimeout(smsAutoCheck, 800); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) smsAutoCheck(); });
  $("t-month").addEventListener("click", smsAutoCheck);

  $("addForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const el = addForm.elements;
    const name = el.name.value.trim();
    const amount = parseAmount(el.amount.value);
    const date = el.date.value;
    if (entryDirection === "move") return saveMove(el, amount, date);
    if (!name) return setStatus("Enter what the expense was for.", true);
    if (amount === null) return setStatus("Enter the amount, 0 or more.", true);
    if (!date || date.slice(0, 7) !== selMonth) return setStatus(`Pick a date in ${monthLabel(selMonth)}.`, true);
    if (entryDirection === "credit") return saveCredit(el, name, amount, date);
    if (!addPay.read().how) return setStatus("Pick how you paid.", true);
    const sp = addSplit.read(amount);
    if (sp.error) return setStatus(sp.error, true);
    const people = owedBoxOn() ? pplCompute(amount) : null;
    if (people && people.error) return setStatus(people.error, true);
    const data = {
      name,
      amount,
      date,
      time: el.time.value || null,
      month: selMonth,
      catId: sp.splits ? sp.splits[0].catId : catFrom(el),
      splits: sp.splits,
      payId: addPay.read().payId,
      accId: addPay.read().accId || smsMarkAcc,
      verId: addPay.read().verId,
      merchant: el.merchant.value.trim(),
      eventId: el.event.value || null,
      note: el.note.value.trim(),
      txnId: el.txnId.value.trim() || null, // optional: lets bank or Gmail records be matched later
      status: "paid",
      direction: entryDirection === "credit" ? "credit" : "expense",
      recurringId: null,
      dueDay: null,
      createdAt: Date.now(),
    };
    const dueId = !editingExpId && smsMarkKey && !$("smsDueBox").hidden ? $("smsDueSel").value : "";
    const dueX = dueId ? state.expenses.find((x) => x.id === dueId) : null;
    const rememberFor = dueX && !$("smsRememberBox").hidden && $("smsRemember").checked ? dueX.recurringId : null;
    const prev = editingExpId ? state.expenses.find((y) => y.id === editingExpId) : null;
    if (editingExpId && !prev) {
      resetExpEdit();
      return setStatus("That expense is no longer there.", true);
    }
    if (prev) {
      // Keep the link to its recurring bill and its status; only the details change.
      Object.assign(data, { status: prev.status, recurringId: prev.recurringId ?? null, dueDay: prev.dueDay ?? null, createdAt: prev.createdAt || Date.now() });
      if (people) Object.assign(data, { amount: people.mine, billTotal: amount });
      else data.billTotal = null;
      $("addBtn").disabled = true;
      const saved = await write(() => expCol.doc(prev.id).update(data), "Could not save the changes.");
      $("addBtn").disabled = false;
      if (saved) {
        makeOwedFromForm(prev.id, people, data.date);
        state.expenses = state.expenses.map((y) => (y.id === prev.id ? { id: prev.id, ...data } : y));
        clearAddFields();
        setAddOpen(false);
        setStatus("Changes saved.");
        renderAll();
      }
      return;
    }
    if (dueX) {
      const patch = { ...data, status: "paid", recurringId: dueX.recurringId, dueDay: dueX.dueDay ?? null, createdAt: dueX.createdAt || Date.now() };
      $("addBtn").disabled = true;
      const saved = await write(() => expCol.doc(dueX.id).update(patch), "Could not record the payment.");
      $("addBtn").disabled = false;
      if (saved !== null) {
        state.expenses = state.expenses.map((y) => (y.id === dueX.id ? { id: dueX.id, ...patch } : y));
        if (rememberFor) await rememberMerchantFor(rememberFor, smsMarkMerchant);
        smsMarkDone();
        clearRef();
        el.name.value = "";
        el.amount.value = "";
        el.note.value = "";
        el.merchant.value = "";
        addSplit.reset();
        syncAddDate();
        resetTxn();
        setAddOpen(false);
        setStatus("Saved.");
        renderAll();
      }
      return;
    }
    const pf = people ? { amount: people.mine, billTotal: amount } : {};
    $("addBtn").disabled = true;
    const ref = await write(() => expCol.add({ ...data, ...pf, by: window.myTag() }), "Could not record the expense.");
    $("addBtn").disabled = false;
    if (ref) {
      state.expenses.push({ id: ref.id, ...data, ...pf });
      makeOwedFromForm(ref.id, people, data.date);
      smsMarkDone();
      const usedCapture = activeCaptureId;
      clearRef();
      if (usedCapture) removeCapture(usedCapture);
      el.name.value = "";
      el.amount.value = "";
      el.note.value = "";
      el.merchant.value = "";
      addSplit.reset();
      syncAddDate();
      resetTxn();
      setAddOpen(false);
      setStatus("Saved.");
      renderAll();
    }
  });

  mSel.addEventListener("change", () => {
    selMonth = mSel.value;
    openId = null;
    syncAddDate();
    ensureDue(selMonth);
    renderAll();
  });

  // ---- Recurring ----
  const startEditRec = (r) => {
    editingRecId = r.id;
    const el = recForm.elements;
    el.name.value = r.name || "";
    el.amount.value = r.amount ?? "";
    el.dueDay.value = r.dueDay ?? "";
    el.kind.value = isMove(r) ? "bill" : "expense";
    setRecKind();
    if (isMove(r)) {
      $("recFrom").value = r.fromId || "";
      $("recTo").value = r.toId || "";
    } else {
      recCat.set(catOf(r));
      recHow.set(resolvePay(r));
    }
    el.merchant.value = r.merchant || "";
    el.note.value = r.note || "";
    el.startMonth.value = r.startMonth;
    el.startMonth.disabled = true;
    el.endMonth.value = r.endMonth || "";
    $("recFormTitle").textContent = "Edit recurring expense";
    $("recSave").textContent = "Save changes";
    $("recCancel").hidden = false;
    setRecOpen(true);
    showTab("recurring");
    renderRecSms(r);
    recForm.scrollIntoView({ block: "start" });
    el.name.focus();
  };

  const deleteRec = async (r) => {
    if (editingRecId === r.id) resetRec();
    const future = state.expenses.filter((x) => x.recurringId === r.id && x.status === "due" && x.month >= thisMonth);
    if (future.some((x) => x.id === openId)) openId = null;
    state.recurring = state.recurring.filter((x) => x.id !== r.id);
    state.expenses = state.expenses.filter((x) => !future.includes(x));
    renderAll();
    await write(() => recCol.doc(r.id).delete(), "Could not delete that recurring expense.");
    for (const x of future) await write(() => expCol.doc(x.id).delete(), "Some unpaid months could not be removed.");
  };

  // Rows show name and amount only. Tapping a row shows the details, edit and delete.
  const recExpanded = new Set();
  const recRow = (r) => {
    const isOpen = recExpanded.has(r.id);
    const li = document.createElement("li");
    li.className = "row";

    const head = document.createElement("button");
    head.type = "button";
    head.className = "head";
    head.setAttribute("aria-expanded", String(isOpen));
    const nm = document.createElement("span");
    nm.className = "nm";
    nm.textContent = r.name || "";
    const amt = document.createElement("span");
    amt.className = "amt";
    amt.textContent = money(r.amount);
    head.append(nm, amt);
    head.addEventListener("click", () => {
      if (isOpen) recExpanded.delete(r.id); else recExpanded.add(r.id);
      renderRecurring();
    });
    li.append(head);

    if (isOpen) {
      const detail = document.createElement("div");
      detail.className = "detail";
      const meta = document.createElement("div");
      meta.className = "meta";
      const span = `from ${monthLabel(r.startMonth)}` + (r.endMonth ? ` until ${monthLabel(r.endMonth)}` : " · no end date");
      const parts = isMove(r) ? [r.merchant, moveText(r)] : [r.merchant, labelOf(catOf(r)), payText(r)];
      meta.textContent = [...parts, r.dueDay ? `due ${ord(r.dueDay)}` : null, span].filter(Boolean).join(" · ");
      detail.append(meta);
      if (r.note) {
        const memo = document.createElement("div");
        memo.className = "meta memo";
        memo.textContent = r.note;
        detail.append(memo);
      }
      const actions = document.createElement("div");
      actions.className = "actions";
      actions.append(
        iconBtn("pen", "Edit " + (r.name || "item"), "", () => startEditRec(r)),
        iconBtn("bin", "Delete " + (r.name || "item"), "bin", () => deleteRec(r))
      );
      detail.append(actions);
      li.append(detail);
    }
    return li;
  };

  const renderRecurring = () => {
    const ul = $("recList");
    ul.textContent = "";
    const rows = [...state.recurring].sort((a, b) => (a.dueDay || 0) - (b.dueDay || 0) || (a.name || "").localeCompare(b.name || ""));
    $("recEmpty").hidden = rows.length > 0;
    rows.forEach((r) => ul.append(recRow(r)));
  };

  // ---- Loan form, opened from the recurring form (slice 2) ----
  const LN = window.Loan;
  let loanState = null; // { name, L, S }
  let loanEdits = {};   // emi no -> { interest, principal } typed from the bank
  let loanTitle = "";

  const roundingLabel = { paise: "to the paisa", nearest: "to the nearest rupee", down: "rounded down to the rupee", up: "rounded up to the rupee" };

  function syncLoanLink() {
    const top = $("recCat").querySelector("select");
    const isLoan = !!top && top.value === "c-loans";
    $("recLoanLink").hidden = !isLoan;
    if (!isLoan) pendingLoan = null;
  }

  function openLoanPanel() {
    loanState = null;
    loanEdits = {};
    $("loanName").value = "";
    $("loanAmt").value = "";
    $("loanRate").value = "";
    $("loanMonths").value = "";
    $("loanEmi").value = "";
    const today = localDate();
    $("loanStart").value = today;
    $("loanFirst").value = LN.tsToDate(LN.addMonthsTs(LN.dateToTs(today), 1, new Date().getDate()));
    $("loanCards").textContent = "";
    $("loanInfo").hidden = true;
    $("loanUse").disabled = true;
    loanTitle = $("recFormTitle").textContent;
    $("recFormTitle").textContent = "Add a new loan";
    recForm.hidden = true;
    $("loanPanel").hidden = false;
  }

  function closeLoanPanel() {
    $("loanPanel").hidden = true;
    recForm.hidden = false;
    if (loanTitle) $("recFormTitle").textContent = loanTitle;
  }

  // Reads the loan form. Returns { err } or { name, L }.
  function readLoanForm() {
    const v = (id) => $(id).value.trim();
    const principal = parseAmount(v("loanAmt"));
    const rate = Number(v("loanRate"));
    const months = Math.floor(Number(v("loanMonths")));
    const emiRaw = v("loanEmi");
    const emi = emiRaw ? parseAmount(emiRaw) : null;
    const start = v("loanStart");
    const first = v("loanFirst");
    if (!v("loanName")) return { err: "Enter a name for the loan." };
    if (principal === null || principal <= 0) return { err: "Enter the loan amount." };
    if (!(v("loanRate") !== "" && rate >= 0 && rate < 100)) return { err: "Enter the interest rate." };
    if (!(months >= 1 && months <= 600)) return { err: "Enter the tenure in months." };
    if (emiRaw && (emi === null || emi <= 0)) return { err: "The EMI must be more than 0, or left empty." };
    if (!start || !first) return { err: "Enter the loan date and the first EMI date." };
    if (LN.dateToTs(first) <= LN.dateToTs(start)) return { err: "The first EMI date must be after the loan date." };
    return { name: v("loanName"), L: { principal, openTs: LN.dateToTs(start), rate, firstTs: LN.dateToTs(first), months, emi: emi || null, events: [], rounding: "paise" } };
  }

  // Runs the calculation with any bank figures typed so far. The first method (paise, nearest, down, up)
  // that reproduces every typed EMI is used. If none does, paise is used and the user is told.
  function calcLoan() {
    const { L } = loanState;
    const nos = Object.keys(loanEdits).map(Number);
    let chosen = "paise";
    let note = "";
    if (nos.length) {
      const hit = ["paise", "nearest", "down", "up"].find((m) => {
        const S = LN.buildSchedule({ ...L, rounding: m });
        return nos.every((no) => {
          const r = S.rows.find((x) => x.kind === "emi" && x.no === no);
          const e = loanEdits[no];
          return r && Math.abs(r.interest - e.interest) < 0.005 && Math.abs(r.principal - e.principal) < 0.005;
        });
      });
      if (hit) chosen = hit;
      else note = "None of the usual rounding methods gives the bank's figures, so the app uses paise. Check the figures you typed.";
    }
    L.rounding = chosen;
    loanState.S = LN.buildSchedule(L);
    renderLoanCards(note);
  }

  function renderLoanCards(note) {
    const { S, L } = loanState;
    const box = $("loanCards");
    box.textContent = "";
    S.rows.filter((r) => r.kind === "emi").slice(0, 2).forEach((r) => {
      const card = document.createElement("div");
      card.className = "loan-card";
      const head = document.createElement("strong");
      head.textContent = `EMI ${r.no} · ${LN.tsToDate(r.ts)}${loanEdits[r.no] ? " (bank figures)" : ""}`;
      const lines = [["EMI", money(r.emi)], ["Interest", money(r.interest)], ["Principal", money(r.principal)], ["Balance after", money(r.close)]];
      card.append(head);
      lines.forEach(([k, val]) => {
        const p = document.createElement("div");
        p.textContent = `${k}: ${val}`;
        card.append(p);
      });
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "ghost";
      edit.textContent = "Edit to match the bank";
      edit.addEventListener("click", () => openLoanEdit(card, r, edit));
      card.append(edit);
      box.append(card);
    });
    const info = $("loanInfo");
    info.textContent = `Interest is worked out ${roundingLabel[L.rounding]}. If these two EMIs match your bank's schedule, tap "Use this loan". If not, tap "Edit to match the bank" and type the bank's figures.`;
    if (note) info.textContent += " " + note;
    info.hidden = false;
    $("loanUse").disabled = !S.count;
  }

  function openLoanEdit(card, r, btn) {
    btn.hidden = true;
    const wrap = document.createElement("div");
    wrap.className = "loan-edit";
    const field = (label, val) => {
      const l = document.createElement("label");
      l.textContent = label;
      const i = document.createElement("input");
      i.type = "number";
      i.step = "0.01";
      i.inputMode = "decimal";
      i.value = val;
      l.append(i);
      return { l, i };
    };
    const fi = field("Bank interest (₹)", r.interest);
    const fp = field("Bank principal (₹)", r.principal);
    const ok = document.createElement("button");
    ok.type = "button";
    ok.className = "primary";
    ok.textContent = "Confirm these figures";
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "ghost";
    reset.textContent = "Use calculated figures";
    ok.addEventListener("click", () => {
      const it = parseAmount(fi.i.value);
      const pr = parseAmount(fp.i.value);
      if (it === null || pr === null) return setStatus("Enter the bank's interest and principal.", true);
      loanEdits[r.no] = { interest: it, principal: pr };
      calcLoan();
    });
    reset.addEventListener("click", () => {
      delete loanEdits[r.no];
      calcLoan();
    });
    wrap.append(fi.l, fp.l, ok, reset);
    card.append(wrap);
  }

  function useLoan() {
    const { name, L, S } = loanState;
    const emis = S.rows.filter((r) => r.kind === "emi");
    const first = emis[0];
    const lastTs = S.endTs;
    const el = recForm.elements;
    el.name.value = name;
    el.amount.value = String(S.firstEmi);
    el.dueDay.value = String(new Date(L.firstTs).getUTCDate());
    el.startMonth.value = thisMonth;
    el.endMonth.value = lastTs ? LN.tsToDate(lastTs).slice(0, 7) : "";
    recCat.set("s-loanemi");
    pendingLoan = {
      name,
      principal: L.principal,
      rate: L.rate,
      months: L.months,
      emi: L.emi,
      start: LN.tsToDate(L.openTs),
      first: LN.tsToDate(L.firstTs),
      rounding: L.rounding,
      edits: loanEdits,
      firstEmi: S.firstEmi,
      endMonth: el.endMonth.value || null,
    };
    syncLoanLink();
    closeLoanPanel();
    setStatus(`Loan set up. Check the amount and due day, then save.`);
  }

  $("recCat").addEventListener("change", syncLoanLink);
  $("recLoanLink").addEventListener("click", openLoanPanel);
  $("loanBack").addEventListener("click", closeLoanPanel);
  $("loanCalc").addEventListener("click", () => {
    const res = readLoanForm();
    if (res.err) return setStatus(res.err, true);
    loanState = { name: res.name, L: res.L, S: null };
    loanEdits = {};
    calcLoan();
  });
  $("loanUse").addEventListener("click", useLoan);

  recForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const el = recForm.elements;
    const name = el.name.value.trim();
    const amount = parseAmount(el.amount.value);
    const dueDay = Math.floor(Number(el.dueDay.value));
    const startMonth = el.startMonth.value;
    const endMonth = el.endMonth.value || null;

    if (!name) return setStatus("Enter a name for the recurring expense.", true);
    if (amount === null) return setStatus("Enter the usual amount, 0 or more.", true);
    if (!(dueDay >= 1 && dueDay <= 31)) return setStatus("Due day must be between 1 and 31.", true);
    if (!editingRecId) {
      if (!startMonth || startMonth < thisMonth) return setStatus("Start from this month or a later month.", true);
      if (endMonth && endMonth < startMonth) return setStatus("The end month is before the start month.", true);
    } else if (endMonth && endMonth < thisMonth) {
      return setStatus("The end month can't be in the past.", true);
    }

    let kindFields;
    if (el.kind.value === "bill") {
      const fromAcc = pay($("recFrom").value);
      const toAcc = pay($("recTo").value);
      const err = moveError(fromAcc, toAcc);
      if (err) return setStatus(err, true);
      if (toAcc.type !== "credit") return setStatus("A card bill is paid into a credit card. Pick the card.", true);
      kindFields = moveFields(fromAcc.id, toAcc.id);
    } else {
      const how = recHow.read();
      if (!how.how) return setStatus("Pick how it is paid.", true);
      kindFields = { direction: null, fromId: null, toId: null, catId: catFrom(el), payId: how.payId, accId: how.accId, verId: how.verId };
    }
    const common = {
      name,
      amount,
      dueDay,
      ...kindFields,
      merchant: el.merchant.value.trim(),
      note: el.note.value.trim(),
    };
    $("recSave").disabled = true;

    if (editingRecId) {
      const id = editingRecId;
      const patch = { ...common, endMonth };
      if (pendingLoan) patch.loan = pendingLoan;
      const ok = await write(() => recCol.doc(id).update(patch), "Could not save the changes.");
      if (ok !== null) {
        const r = state.recurring.find((x) => x.id === id);
        if (r) Object.assign(r, patch);
        const future = state.expenses.filter((x) => x.recurringId === id && x.status === "due" && x.month >= thisMonth);
        for (const x of future) {
          if (endMonth && x.month > endMonth) {
            state.expenses = state.expenses.filter((y) => y.id !== x.id);
            await write(() => expCol.doc(x.id).delete(), "Some months after the end date could not be removed.");
          } else {
            Object.assign(x, common);
            await write(() => expCol.doc(x.id).update(common), "Some unpaid months could not be updated.");
          }
        }
        resetRec();
      }
    } else {
      const data = { ...common, startMonth, endMonth, createdAt: Date.now() };
      if (pendingLoan) data.loan = pendingLoan;
      const ref = await write(() => recCol.add(data), "Could not save the recurring expense.");
      if (ref) {
        state.recurring.push({ id: ref.id, ...data });
        resetRec();
        setRecOpen(false);
        await ensureDue(thisMonth);
        await ensureDue(selMonth);
      }
    }
    $("recSave").disabled = false;
    renderAll();
  });

  $("recCancel").addEventListener("click", () => { resetRec(); setRecOpen(false); renderAll(); });

  // ---- Categories tab ----
  // Renames change only the category record, so past entries follow automatically.
  // Deleting moves its entries and recurring items to a category the user picks.
  const saveCatEdit = async (c, form) => {
    const el = form.elements;
    const name = el.name.value.trim();
    const parentId = c.parentId ? el.under.value : null;
    if (!name) return setStatus("Enter a name.", true);
    if (dupe(name, parentId, c.id)) return setStatus("That name already exists there.", true);
    const patch = { name, parentId, budget: parseBudget(el.budget.value) };
    const subChanges = [...form.querySelectorAll("input[data-sub]")]
      .map((inp) => ({ cat: state.categories.find((t) => t.id === inp.dataset.sub), budget: parseBudget(inp.value) }))
      .filter((p) => p.cat && p.budget !== (Number(p.cat.budget) > 0 ? Number(p.cat.budget) : null));
    const ok = await write(() => catCol.doc(c.id).update(patch), "Could not save the change.");
    if (ok === null) return;
    Object.assign(c, patch);
    for (const p of subChanges) {
      const r = await write(() => catCol.doc(p.cat.id).update({ budget: p.budget }), "Could not save a subcategory budget.");
      if (r !== null) p.cat.budget = p.budget;
    }
    catPanel = null;
    setStatus("");
    refreshAll();
    renderAll();
  };

  const removeCategory = async (c, targetId, hasUse) => {
    const ids = treeIds(c.id);
    if (hasUse && (!targetId || ids.includes(targetId))) return setStatus("Pick a category to move the entries to.", true);
    const movedExp = state.expenses.filter((x) => ids.includes(catOf(x)));
    const movedRec = state.recurring.filter((r) => ids.includes(catOf(r)));
    state.expenses = state.expenses.map((x) => (ids.includes(catOf(x)) ? { ...x, catId: targetId } : x));
    state.recurring = state.recurring.map((r) => (ids.includes(catOf(r)) ? { ...r, catId: targetId } : r));
    state.categories = state.categories.filter((t) => !ids.includes(t.id));
    catPanel = null;
    refreshAll();
    renderAll();
    for (const x of movedExp) await write(() => expCol.doc(x.id).update({ catId: targetId }), "Some entries could not be moved.");
    for (const r of movedRec) await write(() => recCol.doc(r.id).update({ catId: targetId }), "Some recurring items could not be moved.");
    for (const id of ids) await write(() => catCol.doc(id).delete(), "Some categories could not be removed.");
    setStatus("");
  };

  // Optional split: subcategory budgets, with a line showing what is planned and what is still unsplit.
  const splitBox = (c, mainInput) => {
    const subs = subsOf(c.id);
    const box = document.createElement("div");
    box.className = "split";
    if (!subs.length) return box;
    const head = document.createElement("p");
    head.className = "note";
    head.textContent = "Split the budget across subcategories (optional). Leave a box empty for no separate budget.";
    box.append(head);
    const inputs = subs.map((s) => {
      const i = document.createElement("input");
      i.type = "number"; i.min = "0"; i.step = "1"; i.inputMode = "decimal"; i.placeholder = "No budget";
      i.dataset.sub = s.id;
      i.setAttribute("aria-label", `Budget for ${s.name}`);
      i.value = Number(s.budget) > 0 ? String(s.budget) : "";
      box.append(labelled(s.name, i));
      return i;
    });
    const msg = document.createElement("p");
    msg.className = "note split-msg";
    const update = () => {
      const total = parseBudget(mainInput.value);
      const planned = inputs.reduce((s, i) => s + (parseBudget(i.value) || 0), 0);
      let text = `Subcategories: ${money(planned)} planned`;
      if (total && planned > total) text += `. That is more than the ${money(total)} set for ${c.name}.`;
      else if (total) text += `, ${money(total - planned)} not split yet.`;
      msg.textContent = text;
      msg.classList.toggle("warn", !!total && planned > total);
    };
    const equal = button("Split the rest equally", "ghost");
    equal.addEventListener("click", () => {
      const total = parseBudget(mainInput.value);
      const blank = inputs.filter((i) => parseBudget(i.value) === null);
      const filled = inputs.reduce((s, i) => s + (parseBudget(i.value) || 0), 0);
      const rest = (total || 0) - filled;
      if (!total || !blank.length || rest <= 0) return;
      const each = Math.floor(rest / blank.length);
      blank.forEach((i) => { i.value = String(each); });
      update();
    });
    inputs.forEach((i) => i.addEventListener("input", update));
    mainInput.addEventListener("input", update);
    update();
    box.append(msg, equal);
    return box;
  };

  const editPanel = (c) => {
    const f = document.createElement("form");
    f.className = "panel";
    f.autocomplete = "off";
    const name = document.createElement("input");
    name.type = "text"; name.name = "name"; name.maxLength = 60; name.required = true; name.value = c.name;
    f.append(labelled("Name", name));
    if (c.parentId) {
      const under = document.createElement("select");
      under.name = "under";
      tops().forEach((t) => under.append(new Option(t.name, t.id, false, t.id === c.parentId)));
      f.append(labelled("Under", under));
    }
    const budgetIn = document.createElement("input");
    budgetIn.type = "number"; budgetIn.name = "budget"; budgetIn.min = "0"; budgetIn.step = "1"; budgetIn.inputMode = "decimal";
    budgetIn.placeholder = "No budget";
    budgetIn.value = Number(c.budget) > 0 ? String(c.budget) : "";
    f.append(labelled(c.parentId ? "Monthly budget (optional)" : "Monthly budget for this category (optional)", budgetIn));
    if (!c.parentId) f.append(splitBox(c, budgetIn));
    const acts = document.createElement("div");
    acts.className = "acts";
    const cancel = button("Cancel", "ghost");
    cancel.addEventListener("click", () => { catPanel = null; renderCategories(true); });
    acts.append(cancel, button("Save", "primary", "submit"));
    f.append(acts);
    f.addEventListener("submit", (ev) => { ev.preventDefault(); saveCatEdit(c, f); });
    return f;
  };

  const deletePanel = (c) => {
    const ids = treeIds(c.id);
    const n = useCount(c.id);
    const f = document.createElement("form");
    f.className = "panel";
    const p = document.createElement("p");
    p.className = "note";
    p.textContent = n ? `${n} entr${n === 1 ? "y uses" : "ies use"} this. Move ${n === 1 ? "it" : "them"} to:` : "Nothing uses this. Subcategories go with it.";
    f.append(p);
    if (n) {
      const target = document.createElement("select");
      target.name = "target";
      state.categories
        .filter((t) => !ids.includes(t.id))
        .sort(byOrder)
        .forEach((t) => target.append(new Option(labelOf(t.id), t.id)));
      f.append(labelled("Move to", target));
    }
    const acts = document.createElement("div");
    acts.className = "acts";
    const cancel = button("Cancel", "ghost");
    cancel.addEventListener("click", () => { catPanel = null; renderCategories(true); });
    acts.append(cancel, button(n ? "Delete and move" : "Delete", "primary", "submit"));
    f.append(acts);
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const target = f.elements.target ? f.elements.target.value : null;
      removeCategory(c, target, n > 0);
    });
    return f;
  };

  // A row shows only its name (and budget when the Budget switch is on). Tapping it shows edit and delete.
  // Categories as bubbles: each top-level category is a bubble, and its subcategories sit on the same line inside it.
  const catItem = (c, isSub) => {
    const wrap = document.createElement("div");
    wrap.className = "cat-item";
    const open = catOpenId === c.id;
    const b = document.createElement("button");
    b.type = "button";
    b.className = `cat-chip ${isSub ? "sub" : "top"}${open ? " open" : ""}`;
    b.textContent = c.name;
    b.setAttribute("aria-expanded", String(open));
    b.addEventListener("click", () => {
      catOpenId = open ? null : c.id;
      if (open && catPanel && catPanel.id === c.id) catPanel = null;
      renderCategories(true);
    });
    wrap.append(b);
    return wrap;
  };

  // The tapped category's edit and delete buttons, shown on a full line below the bubbles.
  const catOpenPanel = (c) => {
    const box = document.createElement("div");
    box.className = "cat-open";
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(
      iconBtn("pen", "Edit " + c.name, "", () => {
        catPanel = catPanel && catPanel.id === c.id && catPanel.mode === "edit" ? null : { id: c.id, mode: "edit" };
        renderCategories(true);
      }),
      iconBtn("bin", "Delete " + c.name, "bin", () => {
        if (useCount(c.id) === 0 && subsOf(c.id).length === 0) return removeCategory(c, null, false);
        catPanel = { id: c.id, mode: "delete" };
        renderCategories(true);
      })
    );
    box.append(actions);
    if (catPanel && catPanel.id === c.id) box.append(catPanel.mode === "edit" ? editPanel(c) : deletePanel(c));
    return box;
  };

  // Keeps an open panel intact when live data changes, unless force is set.
  const renderCategories = (force = false) => {
    if (!force && catPanel) return;
    const wrap = $("catList");
    wrap.textContent = "";
    const topList = tops();
    $("catEmpty").hidden = topList.length > 0;
    const openCat = state.categories.find((c) => c.id === catOpenId);
    let openPlaced = false;
    topList.forEach((t) => {
      // Main category on the first line; its subcategories wrap onto the lines below inside the same card.
      const group = document.createElement("div");
      group.className = "cat-group";
      group.append(catItem(t, false));
      const subs = subsOf(t.id);
      if (subs.length) {
        const row = document.createElement("div");
        row.className = "cat-subs";
        subs.forEach((s) => row.append(catItem(s, true)));
        group.append(row);
      }
      // Edit and delete appear right inside the tapped card, not at the bottom of the page.
      if (openCat && (openCat.id === t.id || subs.some((s) => s.id === openCat.id))) {
        group.append(catOpenPanel(openCat));
        openPlaced = true;
      }
      wrap.append(group);
    });
    if (openCat && !openPlaced) wrap.append(catOpenPanel(openCat));
  };

  // The add form stays closed until "+ Add a category" is tapped. Cancel or a saved category closes it again.
  const setCatFormOpen = (open) => {
    catForm.hidden = !open;
    $("catAddLink").hidden = open;
    if (open) catForm.elements.name.focus();
    else catForm.reset();
  };
  $("catAddLink").addEventListener("click", () => setCatFormOpen(true));
  $("catCancel").addEventListener("click", () => setCatFormOpen(false));
  // Info icons: a circled "i" opens the help text beside it.
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-info]");
    if (!b) return;
    const h = $(b.dataset.info);
    h.hidden = !h.hidden;
    b.setAttribute("aria-expanded", String(!h.hidden));
  });
  $("catInfo").addEventListener("click", () => {
    const opening = $("catHelp").hidden;
    $("catHelp").hidden = !opening;
    $("catInfo").setAttribute("aria-expanded", String(opening));
  });

  catForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const el = catForm.elements;
    const name = el.name.value.trim();
    const parentId = el.parent.value || null;
    if (!name) return setStatus("Enter a name.", true);
    if (dupe(name, parentId, null)) return setStatus("That name already exists there.", true);
    const data = { name, parentId, order: Date.now(), budget: parseBudget(el.budget.value) };
    $("catAdd").disabled = true;
    const ref = await write(() => catCol.add(data), "Could not add the category.");
    $("catAdd").disabled = false;
    if (ref) {
      state.categories.push({ id: ref.id, ...data });
      el.name.value = "";
      el.parent.value = "";
      el.budget.value = "";
      setCatFormOpen(false);
      setStatus("Saved.");
      refreshAll();
      renderAll();
    }
  });

  // ---- Events (gear) ----
  let evPanel = null;
  const uniqById = (list) => [...new Map(list.map((x) => [x.id, x])).values()];
  const fillHEvents = () => {
    const s = $("hEvent");
    const keep = s.value;
    s.textContent = "";
    s.append(new Option("Whole month", ""));
    [...state.events]
      .sort((a, b) => (a.status === "closed") - (b.status === "closed") || byOrder(a, b))
      .forEach((e) => s.append(new Option(e.status === "closed" ? `${e.name} (closed)` : e.name, e.id)));
    s.value = [...s.options].some((o) => o.value === keep) ? keep : "";
  };

  const setEventStatus = async (e, status) => {
    const ok = await write(() => evCol.doc(e.id).update({ status }), "Could not change the event.");
    if (ok !== null) {
      e.status = status;
      refreshAll();
      renderAll();
    }
  };

  const saveEvEdit = async (e, form) => {
    const name = form.elements.name.value.trim();
    if (!name) return setStatus("Enter a name.", true);
    if (state.events.some((o) => o.id !== e.id && o.name.trim().toLowerCase() === name.toLowerCase())) {
      return setStatus("That event name already exists.", true);
    }
    const ok = await write(() => evCol.doc(e.id).update({ name }), "Could not save the change.");
    if (ok !== null) {
      e.name = name;
      evPanel = null;
      setStatus("");
      refreshAll();
      renderAll();
    }
  };

  // Entries tagged with the event move to the chosen event, or lose the tag when target is "".
  const evDelete = async (e, targetId) => {
    const moved = [];
    state.expenses = state.expenses.map((x) => {
      if (x.eventId !== e.id) return x;
      moved.push(x.id);
      return { ...x, eventId: targetId || null };
    });
    state.events = state.events.filter((o) => o.id !== e.id);
    evPanel = null;
    refreshAll();
    renderAll();
    for (const id of moved) await write(() => expCol.doc(id).update({ eventId: targetId || null }), "Some entries could not be moved.");
    await write(() => evCol.doc(e.id).delete(), "Could not delete the event.");
    setStatus("");
  };

  const evEditPanel = (e) => {
    const f = document.createElement("form");
    f.className = "panel";
    f.autocomplete = "off";
    const name = document.createElement("input");
    name.type = "text"; name.name = "name"; name.maxLength = 60; name.required = true; name.value = e.name;
    f.append(labelled("Name", name));
    const acts = document.createElement("div");
    acts.className = "acts";
    const cancel = button("Cancel", "ghost");
    cancel.addEventListener("click", () => { evPanel = null; renderEvents(true); });
    acts.append(cancel, button("Save", "primary", "submit"));
    f.append(acts);
    f.addEventListener("submit", (ev) => { ev.preventDefault(); saveEvEdit(e, f); });
    return f;
  };

  const evDeletePanel = (e) => {
    const n = evUses(e.id);
    const f = document.createElement("form");
    f.className = "panel";
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = n
      ? `${n} entr${n === 1 ? "y is" : "ies are"} tagged with this. Move ${n === 1 ? "it" : "them"} to:`
      : "Nothing is tagged with this.";
    f.append(note);
    if (n) {
      const target = document.createElement("select");
      target.name = "target";
      target.append(new Option("No event (clear the tag)", ""));
      state.events.filter((o) => o.id !== e.id).sort(byOrder).forEach((o) => target.append(new Option(o.name, o.id)));
      f.append(labelled("Move to", target));
    }
    const acts = document.createElement("div");
    acts.className = "acts";
    const cancel = button("Cancel", "ghost");
    cancel.addEventListener("click", () => { evPanel = null; renderEvents(true); });
    acts.append(cancel, button(n ? "Delete and move" : "Delete", "primary", "submit"));
    f.append(acts);
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      evDelete(e, f.elements.target ? f.elements.target.value : null);
    });
    return f;
  };

  const evRow = (e) => {
    const li = document.createElement("li");
    li.className = "row";
    const main = document.createElement("div");
    main.className = "main";
    const nm = document.createElement("div");
    nm.className = "nm";
    nm.textContent = e.name;
    const meta = document.createElement("div");
    meta.className = "meta";
    const n = evUses(e.id);
    meta.textContent = `${e.status === "closed" ? "Closed" : "Open"} · ${n} entr${n === 1 ? "y" : "ies"}`;
    main.append(nm, meta);
    const actions = document.createElement("div");
    actions.className = "actions";
    const toggle = button(e.status === "closed" ? "Reopen" : "Close", "ghost");
    toggle.addEventListener("click", () => setEventStatus(e, e.status === "closed" ? "open" : "closed"));
    actions.append(
      toggle,
      iconBtn("pen", "Rename " + e.name, "", () => {
        evPanel = evPanel && evPanel.id === e.id && evPanel.mode === "edit" ? null : { id: e.id, mode: "edit" };
        renderEvents(true);
      }),
      iconBtn("bin", "Delete " + e.name, "bin", () => {
        if (n === 0) return evDelete(e, null);
        evPanel = { id: e.id, mode: "delete" };
        renderEvents(true);
      })
    );
    li.append(main, actions);
    if (evPanel && evPanel.id === e.id) li.append(evPanel.mode === "edit" ? evEditPanel(e) : evDeletePanel(e));
    return li;
  };

  // Open events are always listed. Closed events collapse under one row showing their count.
  let evClosedOpen = false;
  const renderEvents = (force = false) => {
    if (!force && evPanel) return;
    const ul = $("evList");
    ul.textContent = "";
    const all = uniqById(state.events).sort(byOrder);
    const open = all.filter((e) => e.status !== "closed");
    const closed = all.filter((e) => e.status === "closed");
    $("evEmpty").hidden = all.length > 0;
    open.forEach((e) => ul.append(evRow(e)));
    if (closed.length) {
      const li = document.createElement("li");
      li.className = "row";
      const head = document.createElement("button");
      head.type = "button";
      head.className = "head";
      head.setAttribute("aria-expanded", String(evClosedOpen));
      const nm = document.createElement("span");
      nm.className = "nm";
      nm.textContent = `Closed events ${evClosedOpen ? "▴" : "▾"}`;
      const count = document.createElement("span");
      count.className = "amt";
      count.textContent = String(closed.length);
      head.append(nm, count);
      head.addEventListener("click", () => {
        evClosedOpen = !evClosedOpen;
        renderEvents(true);
      });
      li.append(head);
      ul.append(li);
      if (evClosedOpen) closed.forEach((e) => ul.append(evRow(e)));
    }
  };

  const closeEvents = () => {
    evPanel = null;
    $("v-events").hidden = true;
  };
  $("gearEv").addEventListener("click", () => {
    setGear(false);
    $("v-events").hidden = false;
    renderEvents(true);
  });
  $("evClose").addEventListener("click", closeEvents);

  $("evForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const el = $("evForm").elements;
    const name = el.name.value.trim();
    if (!name) return setStatus("Enter a name for the event.", true);
    if (state.events.some((o) => o.name.trim().toLowerCase() === name.toLowerCase())) {
      return setStatus("That event name already exists.", true);
    }
    const data = { name, status: "open", order: Date.now() };
    $("evAdd").disabled = true;
    const ref = await write(() => evCol.add({ ...data, by: window.myTag() }), "Could not add the event.");
    $("evAdd").disabled = false;
    if (ref) {
      state.events = uniqById([...state.events, { id: ref.id, ...data }]);
      el.name.value = "";
      setStatus("Saved.");
      refreshAll();
      renderAll();
    }
  });

  // ---- Payment categories (gear) ----
  let payPanel = null;
  const KIND_NAME = { method: "Payment method", account: "Account or card", verify: "Verify app" };
  const payLabel = (q) => (q.parentId && pay(q.parentId) ? `${pay(q.parentId).name} › ${q.name}` : q.name);
  // Where an expense or recurring item points after a payment item is deleted, or null if it is unaffected.
  const reassign = (x, p, targetId) => {
    const r = resolvePay(x);
    if (p.kind === "method") return r.payId === p.id ? { payId: targetId, accId: null, verId: null } : null;
    const key = p.kind === "account" ? "accId" : "verId";
    return r[key] === p.id ? { ...r, [key]: targetId } : null;
  };
  const payUses = (p) => [...state.expenses, ...state.recurring].filter((x) => reassign(x, p, null) !== null).length;

  const ensurePaySeeded = async () => {
    const snap = await write(() => db.doc("settings/payments").get(), "Could not load payment items.");
    if (!snap || snap.exists) return;
    let order = 0;
    const items = PAY_SEED.map(([id, name, kind, parentId, extra]) => {
      order += 1;
      return ["payments", id, { name, kind, parentId, order, ...(extra || {}) }];
    });
    items.push(["settings", "payments", { seededAt: Date.now() }]);
    await write(() => db.seedMany(items), "Could not set up payment items.");
  };

  const savePayEdit = async (p, form) => {
    const name = form.elements.name.value.trim();
    if (!name) return setStatus("Enter a name.", true);
    const clash = state.payments.some((q) => q.id !== p.id && q.kind === p.kind &&
      (q.parentId || null) === (p.parentId || null) && q.name.trim().toLowerCase() === name.toLowerCase());
    if (clash) return setStatus("That name already exists there.", true);
    const ok = await write(() => payCol.doc(p.id).update({ name }), "Could not save the change.");
    if (ok !== null) {
      p.name = name;
      payPanel = null;
      setStatus("");
      refreshAll();
      renderAll();
    }
  };

  const payDelete = async (p, targetId) => {
    const doomed = [p.id, ...state.payments.filter((q) => q.parentId === p.id).map((q) => q.id)];
    const writes = [];
    const apply = (list, col) => list.map((x) => {
      const patch = reassign(x, p, targetId);
      if (!patch) return x;
      writes.push({ col, id: x.id, patch });
      return { ...x, ...patch };
    });
    state.expenses = apply(state.expenses, expCol);
    state.recurring = apply(state.recurring, recCol);
    state.payments = state.payments.filter((q) => !doomed.includes(q.id));
    payPanel = null;
    refreshAll();
    renderAll();
    for (const w of writes) await write(() => w.col.doc(w.id).update(w.patch), "Some entries could not be moved.");
    for (const id of doomed) await write(() => payCol.doc(id).delete(), "Some payment items could not be removed.");
    setStatus("");
  };

  const payEditPanel = (p) => {
    const f = document.createElement("form");
    f.className = "panel";
    f.autocomplete = "off";
    const name = document.createElement("input");
    name.type = "text"; name.name = "name"; name.maxLength = 60; name.required = true; name.value = p.name;
    f.append(labelled("Name", name));
    const acts = document.createElement("div");
    acts.className = "acts";
    const cancel = button("Cancel", "ghost");
    cancel.addEventListener("click", () => { payPanel = null; renderPayments(true); });
    acts.append(cancel, button("Save", "primary", "submit"));
    f.append(acts);
    f.addEventListener("submit", (ev) => { ev.preventDefault(); savePayEdit(p, f); });
    return f;
  };

  const payDeletePanel = (p) => {
    const doomed = [p.id, ...state.payments.filter((q) => q.parentId === p.id).map((q) => q.id)];
    const n = payUses(p);
    const f = document.createElement("form");
    f.className = "panel";
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = n
      ? `${n} entr${n === 1 ? "y uses" : "ies use"} this. Move ${n === 1 ? "it" : "them"} to:`
      : "Nothing uses this." + (doomed.length > 1 ? " Items under it go with it." : "");
    f.append(note);
    if (n) {
      const target = document.createElement("select");
      target.name = "target";
      state.payments
        .filter((q) => q.kind === p.kind && !doomed.includes(q.id))
        .sort(byOrder)
        .forEach((q) => target.append(new Option(payLabel(q), q.id)));
      f.append(labelled("Move to", target));
    }
    const acts = document.createElement("div");
    acts.className = "acts";
    const cancel = button("Cancel", "ghost");
    cancel.addEventListener("click", () => { payPanel = null; renderPayments(true); });
    acts.append(cancel, button(n ? "Delete and move" : "Delete", "primary", "submit"));
    f.append(acts);
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const target = f.elements.target ? f.elements.target.value : null;
      if (n && !target) return setStatus("Pick an item to move the entries to.", true);
      payDelete(p, target);
    });
    return f;
  };

  const payRow = (p, isSub) => {
    const li = document.createElement("li");
    li.className = "row" + (isSub ? " sub" : "");
    const main = document.createElement("div");
    main.className = "main";
    const nm = document.createElement("div");
    nm.className = "nm";
    nm.textContent = p.name;
    const meta = document.createElement("div");
    meta.className = "meta";
    const n = payUses(p);
    meta.textContent = `${KIND_NAME[p.kind]} · ${n} entr${n === 1 ? "y" : "ies"}`;
    main.append(nm, meta);
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(
      iconBtn("pen", "Edit " + p.name, "", () => {
        payPanel = payPanel && payPanel.id === p.id && payPanel.mode === "edit" ? null : { id: p.id, mode: "edit" };
        renderPayments(true);
      }),
      iconBtn("bin", "Delete " + p.name, "bin", () => {
        const hasKids = state.payments.some((q) => q.parentId === p.id);
        if (payUses(p) === 0 && !hasKids) return payDelete(p, null);
        payPanel = { id: p.id, mode: "delete" };
        renderPayments(true);
      })
    );
    li.append(main, actions);
    if (payPanel && payPanel.id === p.id) li.append(payPanel.mode === "edit" ? payEditPanel(p) : payDeletePanel(p));
    return li;
  };

  const renderPayments = (force = false) => {
    if (!force && payPanel) return;
    const ul = $("payList");
    ul.textContent = "";
    const methods = paysOf("method");
    $("payEmpty").hidden = methods.length > 0;
    methods.forEach((m) => {
      ul.append(payRow(m, false));
      paysOf("account", m.id).forEach((a) => ul.append(payRow(a, true)));
      paysOf("verify", m.id).forEach((v) => ul.append(payRow(v, true)));
    });
  };

  const fillPayParents = () => {
    const s = $("payForm").elements.parent;
    s.textContent = "";
    paysOf("method").forEach((m) => s.append(new Option(m.name, m.id)));
  };

  const closePays = () => {
    payPanel = null;
    $("v-payments").hidden = true;
  };
  $("gearPay").addEventListener("click", () => {
    setGear(false);
    $("v-payments").hidden = false;
    renderPayments(true);
  });
  $("payClose").addEventListener("click", closePays);

  // Shows the balance fields only for accounts, and the statement fields only for credit cards.
  // Fills the Linked bank list with bank accounts, each bank once.
  const fillLinkedBanks = () => {
    const s = $("payForm").elements.linkedBank;
    const seen = new Set();
    s.textContent = "";
    state.payments
      .filter((p) => p.kind === "account" && p.type === "bank")
      .sort(byOrder)
      .forEach((b) => {
        if (seen.has(b.name)) return;
        seen.add(b.name);
        s.append(new Option(b.name, b.id));
      });
  };
  const syncAccFields = () => {
    const f = $("payForm").elements;
    fillPayParents(); // refresh the Under list so it always shows the current methods
    fillLinkedBanks();
    const isAcc = f.kind.value === "account";
    const type = f.accType.value;
    $("accFields").hidden = !isAcc;
    $("balFields").hidden = !isAcc || type === "debit";
    $("debitFields").hidden = !(isAcc && type === "debit");
    $("ccFields").hidden = !(isAcc && type === "credit");
  };
  // Keeps the billing date, the due days and the due date in step with each other.
  const pd = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const showDueCalc = (days) => {
    $("dueCalc").textContent = `Due ${days} days after the billing date.`;
    $("dueCalc").hidden = false;
  };
  $("payForm").elements.dueDate.addEventListener("change", () => {
    const f = $("payForm").elements;
    if (!f.billingDate.value || !f.dueDate.value) return;
    const days = Math.round((pd(f.dueDate.value) - pd(f.billingDate.value)) / 86400000);
    f.dueAfter.value = days;
    showDueCalc(days);
  });
  $("payForm").elements.dueAfter.addEventListener("input", () => {
    const f = $("payForm").elements;
    if (!f.billingDate.value || !f.dueAfter.value) return;
    const d = pd(f.billingDate.value);
    d.setDate(d.getDate() + Number(f.dueAfter.value));
    f.dueDate.value = localDate(d);
    showDueCalc(Number(f.dueAfter.value));
  });
  $("payForm").elements.billingDate.addEventListener("change", () => {
    const f = $("payForm").elements;
    if (f.dueAfter.value) f.dueAfter.dispatchEvent(new Event("input"));
  });

  $("payForm").elements.kind.addEventListener("change", syncAccFields);
  $("payForm").elements.accType.addEventListener("change", syncAccFields);
  $("gearPay").addEventListener("click", syncAccFields);

  $("payForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const el = $("payForm").elements;
    const name = el.name.value.trim();
    const kind = el.kind.value;
    const parentId = kind === "method" ? null : el.parent.value || null;
    if (!name) return setStatus("Enter a name.", true);
    if (kind !== "method" && !parentId) return setStatus("Pick the method it belongs under.", true);
    const clash = state.payments.some((q) => q.kind === kind && (q.parentId || null) === parentId &&
      q.name.trim().toLowerCase() === name.toLowerCase());
    if (clash) return setStatus("That name already exists there.", true);
    const data = { name, kind, parentId, order: Date.now() };
    if (kind === "account") {
      data.type = el.accType.value;
      if (data.type === "debit") {
        // A debit card has no balance of its own. It spends from the linked bank.
        if (!el.linkedBank.value) return setStatus("Pick the bank this debit card spends from.", true);
        data.linkedBankId = el.linkedBank.value;
      } else {
        data.openingBalance = Number(el.openingBalance.value || 0);
        data.asOf = el.asOf.value || localDate();
      }
      if (data.type === "credit") {
        if (!el.billingDate.value || !el.dueAfter.value) return setStatus("Enter the billing date and the due days.", true);
        data.billingDate = el.billingDate.value;
        data.statementDay = Number(el.billingDate.value.slice(8, 10));
        data.dueAfterDays = Number(el.dueAfter.value);
      }
    }
    $("payAdd").disabled = true;
    const ref = await write(() => payCol.add(data), "Could not add the item.");
    $("payAdd").disabled = false;
    if (ref) {
      state.payments.push({ id: ref.id, ...data });
      el.name.value = "";
      setStatus("Saved.");
      refreshAll();
      renderAll();
    }
  });

  // ---- Accounts: one card per bank, card or cash pot. Ticks link each one to Ways to pay. ----
  const ACC_TYPE_NAME = { bank: "Bank", debit: "Debit card", credit: "Credit card", cash: "Cash" };
  // Closed accounts leave the lists, pickers and balances; their past entries still show their name.
  const accountsOf = () => state.payments.filter((p) => p.kind === "account" && p.type && !p.closed).sort(byOrder);
  const accWaysAllowed = (type) => waysOf().filter((w) => (w.appliesTo || []).includes(type));
  const accWaysNames = (a) => (a.ways || []).map((id) => (waysOf().find((w) => w.id === id) || {}).name).filter(Boolean);
  let accOpen = null;

  const setAccWays = async (a, ways) => {
    const ok = await write(() => payCol.doc(a.id).update({ ways }), "Could not save the ways.");
    if (ok === null) return;
    a.ways = ways;
    renderAccounts();
  };

  // Accounts: tapping a card opens it and shows its ways to pay, with three icons: edit (pen), close and delete.
  // Each icon opens its own panel. Nothing changes on a tap alone: edit saves, and close and delete ask first.
  let accPanel = null; // { id, mode: "edit" | "close" | "delete" }
  const usesOfAccount = (a) => [...state.expenses, ...state.recurring].filter((x) => reassign(x, a, null) !== null).length;

  // The "Other" account that receives transactions from a deleted account. Created when it does not exist.
  const otherAccountId = async (exceptId) => {
    const found = accountsOf().find((q) => q.id !== exceptId && q.name.trim().toLowerCase() === "other");
    if (found) return found.id;
    const data = { name: "Other", kind: "account", type: "cash", parentId: null, ways: [], openingBalance: 0, asOf: localDate(), order: Date.now() };
    const ref = await write(() => payCol.add(data), "Could not add the Other account.");
    if (!ref) return null;
    state.payments.push({ id: ref.id, ...data });
    return ref.id;
  };

  const deleteAccount = async (a) => {
    const uses = usesOfAccount(a);
    let targetId = null;
    if (uses > 0) {
      if (a.name.trim().toLowerCase() === "other") return setStatus("Other is kept so moved transactions are never orphaned.", true);
      targetId = await otherAccountId(a.id);
      if (!targetId) return;
    }
    const writes = [];
    const apply = (list, col) => list.map((x) => {
      const patch = reassign(x, a, targetId);
      if (!patch) return x;
      writes.push({ col, id: x.id, patch });
      return { ...x, ...patch };
    });
    state.expenses = apply(state.expenses, expCol);
    state.recurring = apply(state.recurring, recCol);
    // Debit cards linked to this bank are left unlinked, so they can be linked again.
    state.payments.filter((q) => q.kind === "account" && q.linkedBankId === a.id).forEach((q) => {
      q.linkedBankId = null;
      writes.push({ col: payCol, id: q.id, patch: { linkedBankId: null } });
    });
    state.payments = state.payments.filter((q) => q.id !== a.id);
    accPanel = null;
    accOpen = null;
    renderAll();
    for (const w of writes) await write(() => w.col.doc(w.id).update(w.patch), "Some entries could not be moved.");
    await write(() => payCol.doc(a.id).delete(), "Could not delete the account.");
    setStatus(uses ? `Deleted. ${uses} transaction${uses === 1 ? "" : "s"} moved to Other.` : "Deleted.");
  };

  // Edit form: name, balance or outstanding amount, as-of date (date picker), and the linked bank for a debit card.
  const accEditForm = (a) => {
    // Uses the same form layout as the add-account form, so the inputs show full width.
    const form = document.createElement("form");
    form.className = "form";
    form.autocomplete = "off";
    form.style.marginTop = "10px";
    const field = (text, input) => {
      const l = document.createElement("label");
      l.className = "wide";
      l.append(text, input);
      return l;
    };
    const nameI = document.createElement("input");
    nameI.type = "text";
    nameI.maxLength = 60;
    nameI.required = true;
    nameI.value = a.name;
    form.append(field("Name", nameI));
    const last4I = document.createElement("input");
    last4I.type = "text";
    last4I.maxLength = 4;
    last4I.inputMode = "numeric";
    last4I.autocomplete = "off";
    last4I.placeholder = "e.g. 5678";
    last4I.value = a.last4 || "";
    form.append(field("Last 4 digits (optional, matches bank SMS)", last4I));
    let balI = null;
    let asI = null;
    let bankSel = null;
    if (a.type === "debit") {
      bankSel = document.createElement("select");
      const banks = accountsOf().filter((b) => b.type === "bank");
      if (!banks.length) bankSel.append(new Option("Add a bank account first", ""));
      banks.forEach((b) => bankSel.append(new Option(b.name, b.id, false, b.id === a.linkedBankId)));
      if (!a.linkedBankId) bankSel.prepend(new Option("Not linked yet", ""));
      bankSel.value = a.linkedBankId || "";
      form.append(field("Linked bank (the bank this card spends from)", bankSel));
    } else {
      balI = document.createElement("input");
      balI.type = "number";
      balI.step = "0.01";
      balI.inputMode = "decimal";
      balI.value = a.openingBalance ?? 0;
      asI = document.createElement("input");
      asI.type = "date";
      asI.value = a.asOf || localDate();
      form.append(
        field(a.type === "credit" ? "Outstanding on the as-of date (₹)" : "Balance on the as-of date (₹)", balI),
        field("As of", asI)
      );
    }
    const acts = document.createElement("div");
    acts.className = "acts";
    const cancel = button("Cancel", "ghost", "button");
    cancel.addEventListener("click", () => { accPanel = null; renderAccounts(); });
    acts.append(cancel, button("Save changes", "primary", "submit"));
    form.append(acts);
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const name = nameI.value.trim();
      if (!name) return setStatus("Enter a name.", true);
      if (accountsOf().some((o) => o.id !== a.id && o.name.toLowerCase() === name.toLowerCase())) return setStatus("That account already exists.", true);
      const data = { name };
      const last4 = last4I.value.trim();
      if (last4 && !/^\d{4}$/.test(last4)) return setStatus("Enter exactly 4 digits, or leave it empty.", true);
      data.last4 = last4 || null;
      if (balI) {
        data.openingBalance = Number(balI.value || 0);
        data.asOf = asI.value || localDate();
      }
      if (bankSel) data.linkedBankId = bankSel.value || null;
      const ok = await write(() => payCol.doc(a.id).update(data), "Could not save the changes.");
      if (ok === null) return;
      Object.assign(a, data);
      accPanel = null;
      setStatus("Saved.");
      renderAccounts();
      renderAll();
    });
    return form;
  };

  // Confirm step for closing or deleting an account.
  const accConfirm = (a, mode) => {
    const box = document.createElement("div");
    box.style.cssText = "display:grid;gap:8px";
    const p = document.createElement("p");
    p.className = "note";
    const uses = mode === "delete" ? usesOfAccount(a) : 0;
    p.textContent = mode === "close"
      ? "Close this account? It stops appearing in lists, pickers and balances. Past entries keep their name."
      : uses > 0
        ? `Only this account is deleted. Its ${uses} transaction${uses === 1 ? "" : "s"} move to "Other", so nothing is lost.`
        : "Delete this account? No transactions use it.";
    const acts = document.createElement("div");
    acts.className = "acts";
    const cancel = button("Cancel", "ghost", "button");
    cancel.addEventListener("click", () => { accPanel = null; renderAccounts(); });
    const go = button(mode === "close" ? "Close account" : "Delete account", "primary", "button");
    go.addEventListener("click", async () => {
      if (mode === "close") {
        const ok = await write(() => payCol.doc(a.id).update({ closed: true, closedOn: localDate() }), "Could not close the account.");
        if (ok === null) return;
        a.closed = true;
        accPanel = null;
        accOpen = null;
        setStatus("Closed. Past entries keep their name.");
        renderAll();
      } else {
        await deleteAccount(a);
      }
    });
    acts.append(cancel, go);
    box.append(p, acts);
    return box;
  };

  const renderAccounts = () => {
    const box = $("accList");
    box.textContent = "";
    const accs = accountsOf();
    $("accEmpty").hidden = accs.length > 0;
    accs.forEach((a) => {
      const card = document.createElement("div");
      card.className = "acc";

      const head = document.createElement("button");
      head.type = "button";
      head.className = "acc-head";
      const left = document.createElement("div");
      left.style.minWidth = "0";
      const nm = document.createElement("div");
      nm.className = "nm";
      nm.textContent = a.name;
      const faded = document.createElement("div");
      faded.className = "acc-faded";
      faded.textContent = a.type === "cash" ? "Paid in cash" : (accWaysNames(a).join(" · ") || "No ways to pay yet");
      left.append(nm, faded);
      const kind = document.createElement("span");
      kind.className = "tag";
      kind.textContent = ACC_TYPE_NAME[a.type] || a.type;
      head.append(left, kind);
      head.addEventListener("click", () => {
        accOpen = accOpen === a.id ? null : a.id;
        accPanel = null;
        renderAccounts();
      });
      card.append(head);

      if (accOpen === a.id) {
        const body = document.createElement("div");
        body.className = "acc-body";
        // Cash pots get the same ticks as cards and banks: a way that "Works with: Cash" can be linked to them.
        const allowed = accWaysAllowed(a.type);
        if (!allowed.length) {
          const p = document.createElement("p");
          p.className = "note";
          p.textContent = a.type === "cash"
            ? "No way works with cash yet. In Settings → Ways to pay, tick Cash under a way, such as Wallet."
            : "No ways fit this account yet. Add ways in Settings → Ways to pay.";
          body.append(p);
        }
        allowed.forEach((w) => {
          const label = document.createElement("label");
          label.className = "acc-check";
          const tick = document.createElement("input");
          tick.type = "checkbox";
          tick.checked = (a.ways || []).includes(w.id);
          tick.addEventListener("change", () => {
            const current = a.ways || [];
            const next = tick.checked ? [...current, w.id] : current.filter((x) => x !== w.id);
            setAccWays(a, [...new Set(next)]);
          });
          const t = document.createElement("span");
          t.textContent = w.name;
          label.append(tick, t);
          body.append(label);
        });

        const toggle = (mode) => {
          accPanel = accPanel && accPanel.id === a.id && accPanel.mode === mode ? null : { id: a.id, mode };
          renderAccounts();
        };
        const acts = document.createElement("div");
        acts.className = "actions";
        acts.append(
          iconBtn("pen", "Edit " + a.name, "", () => toggle("edit")),
          iconBtn("close", "Close " + a.name, "", () => toggle("close")),
          iconBtn("bin", "Delete " + a.name, "bin", () => toggle("delete"))
        );
        body.append(acts);
        if (accPanel && accPanel.id === a.id) {
          body.append(accPanel.mode === "edit" ? accEditForm(a) : accConfirm(a, accPanel.mode));
        }
        card.append(body);
      }
      box.append(card);
    });
  };

  // Banks a debit card can be linked to. The chosen bank is the one its spending comes out of.
  const fillAccBanks = (selected) => {
    fillAccSelect($("accForm").elements.linkedBank, accountsOf().filter((b) => b.type === "bank"), selected, "Pick a bank");
  };
  $("accForm").elements.type.addEventListener("change", () => {
    const type = $("accForm").elements.type.value;
    $("accCredit").hidden = type !== "credit";
    $("accDebit").hidden = type !== "debit";
    // A debit card has no balance of its own: its spending comes out of the linked bank.
    $("accBalFields").hidden = type === "debit";
    if (type === "debit") fillAccBanks(null);
  });

  // The add form stays closed until "+ Add an account" is tapped. Cancel or a saved account closes it again.
  const setAccFormOpen = (open) => {
    $("accForm").hidden = !open;
    $("accAddLink").hidden = open;
    if (open) {
      $("accForm").elements.name.focus();
    } else {
      $("accForm").reset();
      $("accCredit").hidden = true;
      $("accDebit").hidden = true;
      $("accBalFields").hidden = false;
    }
  };
  $("accAddLink").addEventListener("click", () => setAccFormOpen(true));
  $("accCancel").addEventListener("click", () => setAccFormOpen(false));
  $("accForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const el = $("accForm").elements;
    const name = el.name.value.trim();
    const type = el.type.value;
    if (!name) return setStatus("Enter a name.", true);
    if (accountsOf().some((a) => a.name.toLowerCase() === name.toLowerCase())) return setStatus("That account already exists.", true);
    const data = {
      name, kind: "account", type, parentId: null, ways: [],
      openingBalance: type === "debit" ? 0 : Number(el.balance.value || 0),
      asOf: el.asOf.value || localDate(),
      order: Date.now(),
    };
    if (type === "debit" && !el.linkedBank.value) return setStatus("Pick the bank this debit card spends from.", true);
    if (type === "credit") {
      if (!el.billingDate.value || !el.dueAfter.value) return setStatus("Enter the billing date and the due days.", true);
      data.billingDate = el.billingDate.value;
      data.statementDay = Number(el.billingDate.value.slice(8, 10));
      data.dueAfterDays = Number(el.dueAfter.value);
    }
    if (type === "debit") data.linkedBankId = el.linkedBank.value;
    const last4 = el.last4.value.trim();
    if (last4 && !/^\d{4}$/.test(last4)) return setStatus("Enter exactly 4 digits, or leave it empty.", true);
    data.last4 = last4 || null; // matches bank SMS that end with these digits
    $("accAdd").disabled = true;
    const ref = await write(() => payCol.add(data), "Could not add the account.");
    $("accAdd").disabled = false;
    if (ref) {
      state.payments.push({ id: ref.id, ...data });
      accOpen = ref.id;
      setAccFormOpen(false);
      setStatus("Saved.");
      renderAccounts();
    }
  });

  $("gearAcc").addEventListener("click", () => {
    setGear(false);
    $("v-accounts").hidden = false;
    renderAccounts();
  });
  $("accClose").addEventListener("click", () => { $("v-accounts").hidden = true; });

  // ---- Credit categories (kinds of money in). Top categories and subcategories, same look as expense categories. ----
  let credPanel = null; // { id, mode: "edit" | "delete" }
  const credTops = () => creditKindsOf().filter((c) => !c.parentId);
  const credSubs = (id) => creditKindsOf().filter((c) => c.parentId === id);
  const credTaken = (name, exceptId) => creditKindsOf().some((c) => c.id !== exceptId && c.name.trim().toLowerCase() === name.trim().toLowerCase());
  const credUse = (name) => state.expenses.filter((x) => x.direction === "credit" && x.creditKind === name).length;
  const isOtherKind = (c) => c.name.trim().toLowerCase() === "other";
  const ensureOtherKind = async () => {
    const found = credTops().find(isOtherKind);
    if (found) return found;
    const data = { name: "Other", kind: "creditkind", parentId: null, order: Date.now() };
    const ref = await write(() => payCol.add(data), "Could not add Other.");
    if (!ref) return null;
    const other = { id: ref.id, ...data };
    state.payments.push(other);
    return other;
  };
  // Credits filed under the given names keep their money: they are re-filed under another kind.
  const refileCredits = async (names, target) => {
    const moved = state.expenses.filter((x) => x.direction === "credit" && names.includes(x.creditKind));
    state.expenses = state.expenses.map((x) => (moved.includes(x) ? { ...x, creditKind: target.name } : x));
    for (const x of moved) await write(() => expCol.doc(x.id).update({ creditKind: target.name }), "Some credits could not be moved.");
    return moved.length;
  };
  const saveCredRename = async (c, raw) => {
    const name = raw.trim();
    if (!name) return setStatus("Enter a name.", true);
    if (credTaken(name, c.id)) return setStatus("That kind already exists.", true);
    const old = c.name;
    const ok = await write(() => payCol.doc(c.id).update({ name }), "Could not rename that kind.");
    if (ok === null) return;
    c.name = name;
    state.expenses = state.expenses.map((x) => (x.direction === "credit" && x.creditKind === old ? { ...x, creditKind: name } : x));
    for (const x of state.expenses.filter((y) => y.direction === "credit" && y.creditKind === name)) await write(() => expCol.doc(x.id).update({ creditKind: name }), "Some credits could not be renamed.");
    credPanel = null;
    renderCredCats();
    refreshAll();
    setStatus("Renamed.");
  };
  const removeCredKind = async (c) => {
    if (isOtherKind(c) && !c.parentId) return setStatus("Other is kept so moved credits are never orphaned.", true);
    const other = await ensureOtherKind();
    if (!other) return;
    const subs = credSubs(c.id);
    const names = [c.name, ...subs.map((s) => s.name)];
    const count = await refileCredits(names, other);
    const ids = [c.id, ...subs.map((s) => s.id)];
    state.payments = state.payments.filter((q) => !ids.includes(q.id));
    credPanel = null;
    renderCredCats();
    refreshAll();
    for (const id of ids) await write(() => payCol.doc(id).delete(), "Could not remove the kind.");
    setStatus(`Removed. ${count} credit${count === 1 ? "" : "s"} moved to Other.`);
  };
  // Bubbles like expense categories. Tapping a bubble shows its pen and bin below it.
  let credOpenId = null;
  const credChip = (c, isSub) => {
    const wrap = document.createElement("div");
    wrap.className = "cat-item";
    const open = credOpenId === c.id;
    const b = document.createElement("button");
    b.type = "button";
    b.className = `cat-chip ${isSub ? "sub" : "top"}${open ? " open" : ""}`;
    b.textContent = c.name;
    b.setAttribute("aria-expanded", String(open));
    b.addEventListener("click", () => {
      credOpenId = open ? null : c.id;
      credPanel = null;
      renderCredCats();
    });
    wrap.append(b);
    return wrap;
  };
  const credOpenPanel = (c) => {
    const box = document.createElement("div");
    box.className = "cat-open";
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(
      iconBtn("pen", "Edit " + c.name, "", () => {
        credPanel = credPanel && credPanel.id === c.id && credPanel.mode === "edit" ? null : { id: c.id, mode: "edit" };
        renderCredCats();
      }),
      iconBtn("bin", "Delete " + c.name, "bin", () => {
        credPanel = credPanel && credPanel.id === c.id && credPanel.mode === "delete" ? null : { id: c.id, mode: "delete" };
        renderCredCats();
      })
    );
    box.append(actions);
    if (credPanel && credPanel.id === c.id) box.append(credPanelBox(c));
    return box;
  };
  const credPanelBox = (c) => {
    const box = document.createElement("div");
    box.className = "cat-open";
    box.style.cssText = "padding:8px 2px 12px";
    if (credPanel.mode === "edit") {
      const f = document.createElement("div");
      f.className = "form";
      f.style.marginTop = "0";
      const input = document.createElement("input");
      input.type = "text";
      input.maxLength = 60;
      input.value = c.name;
      input.setAttribute("aria-label", "New name");
      const save = button("Save", "primary");
      const cancel = button("Cancel", "ghost");
      save.addEventListener("click", () => saveCredRename(c, input.value));
      cancel.addEventListener("click", () => { credPanel = null; renderCredCats(); });
      const acts = document.createElement("div");
      acts.className = "acts";
      acts.append(cancel, save);
      f.append(input, acts);
      box.append(f);
    } else {
      const n = credUse(c.name) + credSubs(c.id).reduce((t, s) => t + credUse(s.name), 0);
      const text = document.createElement("p");
      text.className = "note";
      text.textContent = n || credSubs(c.id).length
        ? `Delete ${c.name}? ${n} credit${n === 1 ? "" : "s"} and any subcategories move to Other.`
        : `Delete ${c.name}?`;
      const acts = document.createElement("div");
      acts.className = "acts";
      const cancel = button("Cancel", "ghost");
      const del = button("Delete", "ghost danger");
      cancel.addEventListener("click", () => { credPanel = null; renderCredCats(); });
      del.addEventListener("click", () => removeCredKind(c));
      acts.append(cancel, del);
      box.append(text, acts);
    }
    return box;
  };
  const renderCredCats = () => {
    const wrap = $("credCatList");
    wrap.textContent = "";
    const tops = credTops();
    $("credCatEmpty").hidden = tops.length > 0;
    // The "usual three" helper shows only when there are no credit kinds at all (first use or after a reset).
    $("credCatSeed").parentElement.hidden = tops.length > 0;
    $("credCatSeed").hidden = tops.length > 0;
    const sel = $("credUnder");
    const keep = sel.value;
    sel.textContent = "";
    sel.append(new Option("Top level", ""));
    tops.forEach((t) => sel.append(new Option(t.name, t.id)));
    sel.value = [...sel.options].some((o) => o.value === keep) ? keep : "";
    const openKind = creditKindsOf().find((c) => c.id === credOpenId);
    let placed = false;
    tops.forEach((t) => {
      const group = document.createElement("div");
      group.className = "cat-group";
      group.append(credChip(t, false));
      const subs = credSubs(t.id);
      if (subs.length) {
        const row = document.createElement("div");
        row.className = "cat-subs";
        subs.forEach((s) => row.append(credChip(s, true)));
        group.append(row);
      }
      if (openKind && (openKind.id === t.id || subs.some((s) => s.id === openKind.id))) {
        group.append(credOpenPanel(openKind));
        placed = true;
      }
      wrap.append(group);
    });
    if (openKind && !placed) wrap.append(credOpenPanel(openKind));
  };
  const setCredFormOpen = (open) => {
    $("credCatForm").hidden = !open;
    $("credAddLink").hidden = open;
    if (open) $("credCatForm").elements.name.focus();
    else $("credCatForm").reset();
  };
  $("gearCredCats").addEventListener("click", () => {
    setGear(false);
    $("v-credcats").hidden = false;
    credPanel = null;
    setCredFormOpen(false);
    renderCredCats();
  });
  $("credCatsClose").addEventListener("click", () => { $("v-credcats").hidden = true; });
  $("credAddLink").addEventListener("click", () => setCredFormOpen(true));
  $("credCatCancel").addEventListener("click", () => setCredFormOpen(false));
  $("credCatSeed").addEventListener("click", async () => {
    const existing = new Set(creditKindsOf().map((c) => c.name.toLowerCase()));
    let order = Date.now();
    for (const name of ["Salary", "Interest", "Other"]) {
      if (existing.has(name.toLowerCase())) continue;
      order += 1;
      const data = { name, kind: "creditkind", parentId: null, order };
      const ref = await write(() => payCol.add(data), "Could not add the kinds.");
      if (!ref) break;
      state.payments.push({ id: ref.id, ...data });
    }
    renderCredCats();
    setStatus("Usual kinds added.");
  });
  $("credCatForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const el = $("credCatForm").elements;
    const name = el.name.value.trim();
    const parentId = $("credUnder").value || null;
    if (!name) return setStatus("Enter a name.", true);
    if (credTaken(name, null)) return setStatus("That kind already exists.", true);
    const data = { name, kind: "creditkind", parentId, order: Date.now() };
    $("credCatAdd").disabled = true;
    const ref = await write(() => payCol.add(data), "Could not add the kind.");
    $("credCatAdd").disabled = false;
    if (ref) {
      if (!state.payments.some((q) => q.id === ref.id)) state.payments.push({ id: ref.id, ...data });
      setCredFormOpen(false);
      setStatus("Saved.");
      renderCredCats();
    }
  });

  // ---- Reset this phone: like a fresh install. The Google Sheet is not touched. ----
  $("resetOpen").addEventListener("click", () => {
    const unsent = db.pending;
    const wipe = "Wipes this expense app's cache files and inputs, and makes the app look like a fresh install. The saved web address, the API key and all expense app data on this phone are erased. Your Google Sheet is not changed. To delete the Google Sheet, log in to Google Sheets in a browser or the Sheets app.";
    $("resetWarn").textContent = unsent > 0
      ? `${unsent} change${unsent === 1 ? "" : "s"} not yet sent to the sheet will be lost. ${wipe}`
      : wipe;
    $("resetWord").value = "";
    $("resetConfirm").hidden = false;
  });
  $("resetGo").addEventListener("click", () => {
    if ($("resetWord").value.trim() !== "RESET") return setStatus("Type RESET to confirm.", true);
    const doomed = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith("expenses.")) doomed.push(k);
      }
    } catch (e) { /* nothing readable */ }
    doomed.forEach((k) => { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } });
    window.location.reload();
  });

  // ---- Ways to pay: how you pay (UPI, Netbanking, Online, Swipe). Verify apps (GPay etc.) sit under the ways they are enrolled in. ----
  const WAY_TYPES = { bank: "Bank account", debit: "Debit card", credit: "Credit card", cash: "Cash" };
  const USUAL_WAYS = [
    ["UPI", ["bank", "credit", "debit"]],
    ["Netbanking", ["bank"]],
    ["Online", ["bank", "credit", "debit"]],
    ["Swipe", ["credit", "debit"]],
  ];
  const waysOf = () => state.payments.filter((p) => p.kind === "way").sort(byOrder);
  const verifyOf = () => state.payments.filter((p) => p.kind === "verifyapp").sort(byOrder);
  const appliesText = (w) => (w.appliesTo || []).map((t) => WAY_TYPES[t] || t).join(", ") || "No account types";
  // Which way cards are expanded, which verify app bubble is selected, and which item a form is editing.
  const openWays = new Set();
  let pickedVerify = null;
  let wayEdit = null;
  let verifyEdit = null;

  // The add-a-way form opens only from its link, or from Edit on a way. It is filled in when editing.
  const showWayForm = (on, w = null) => {
    wayEdit = on && w ? w.id : null;
    $("waysFormTitle").textContent = wayEdit ? "Edit way" : "Add a way";
    $("waysAdd").textContent = wayEdit ? "Save" : "Add";
    const el = $("waysForm").elements;
    el.name.value = wayEdit ? w.name : "";
    [...el.applies].forEach((b) => { b.checked = !!wayEdit && (w.appliesTo || []).includes(b.value); });
    $("waysForm").hidden = !on;
    if (on) {
      el.name.focus();
      $("waysForm").scrollIntoView({ block: "nearest" });
    }
  };

  // The verify form opens from its link, or from the pen beside a selected bubble. Its ways come from the list above.
  const showVerifyForm = (on, v = null) => {
    verifyEdit = on && v ? v.id : null;
    $("verifyFormTitle").textContent = verifyEdit ? "Edit verify app" : "Add verify app";
    $("verifyAdd").textContent = verifyEdit ? "Save" : "Add";
    const f = $("verifyForm").elements;
    f.name.value = verifyEdit ? v.name : "";
    const box = $("verifyWays");
    box.querySelectorAll("label, p").forEach((n) => n.remove());
    const ways = waysOf();
    if (!ways.length) {
      const p = document.createElement("p");
      p.className = "note";
      p.textContent = "Add a way first, then tick the ways this app works with.";
      box.append(p);
    }
    ways.forEach((w) => {
      const lab = document.createElement("label");
      lab.className = "chk-row";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.value = w.id;
      cb.checked = !!verifyEdit && (v.wayIds || []).includes(w.id);
      lab.append(cb, " " + w.name);
      box.append(lab);
    });
    $("verifyForm").hidden = !on;
    if (on) {
      f.name.focus();
      $("verifyForm").scrollIntoView({ block: "nearest" });
    }
  };

  const renderWays = () => {
    const ul = $("waysList");
    ul.textContent = "";
    const ways = waysOf();
    const verifies = verifyOf();
    $("waysEmpty").hidden = ways.length > 0;
    // The "usual four" helper shows only when there are no ways at all (first use or after a reset).
    const noneYet = ways.length === 0;
    $("waysSeed").parentElement.hidden = !noneYet;
    $("waysSeed").hidden = !noneYet;
    ways.forEach((w) => {
      const isOpen = openWays.has(w.id);
      const li = document.createElement("li");
      li.className = "row way-card";
      // Title line: the name, and when expanded, the pen and bin icons on the same line.
      const title = document.createElement("div");
      title.className = "way-title";
      const head = document.createElement("button");
      head.type = "button";
      head.className = "way-head";
      head.setAttribute("aria-expanded", String(isOpen));
      head.textContent = w.name;
      head.addEventListener("click", () => {
        if (isOpen) openWays.delete(w.id); else openWays.add(w.id);
        renderWays();
      });
      title.append(head);
      if (isOpen) {
        title.append(
          iconBtn("pen", "Edit way", "", () => showWayForm(true, w)),
          iconBtn("bin", "Delete way", "", () => deleteWay(w))
        );
      }
      li.append(title);
      if (isOpen) {
        const body = document.createElement("div");
        body.className = "way-body";
        const meta = document.createElement("div");
        meta.className = "meta";
        meta.textContent = "Works with: " + appliesText(w);
        const bubbles = document.createElement("div");
        bubbles.className = "bubbles";
        const mine = verifies.filter((v) => (v.wayIds || []).includes(w.id));
        if (!mine.length) {
          const none = document.createElement("span");
          none.className = "note";
          none.textContent = "No verify apps under this way yet.";
          bubbles.append(none);
        }
        mine.forEach((v) => {
          const on = !!pickedVerify && pickedVerify.wayId === w.id && pickedVerify.verifyId === v.id;
          const bub = document.createElement("button");
          bub.type = "button";
          bub.className = "bubble";
          bub.textContent = v.name;
          bub.setAttribute("aria-pressed", String(on));
          bub.addEventListener("click", () => {
            pickedVerify = on ? null : { wayId: w.id, verifyId: v.id };
            renderWays();
          });
          bubbles.append(bub);
          // The pen sits in the same row, beside the selected bubble.
          if (on) bubbles.append(iconBtn("pen", "Edit " + v.name, "", () => showVerifyForm(true, v)));
        });
        body.append(meta, bubbles);
        li.append(body);
      }
      ul.append(li);
    });
    refreshHowPickers();
  };

  // Removes a way. Verify apps that worked with it lose that way; one left with no ways is removed too.
  const deleteWay = async (w) => {
    const ok = await write(() => payCol.doc(w.id).delete(), "Could not remove the way.");
    if (ok === null) return;
    state.payments = state.payments.filter((q) => q.id !== w.id);
    openWays.delete(w.id);
    if (pickedVerify && pickedVerify.wayId === w.id) pickedVerify = null;
    for (const v of verifyOf().filter((x) => (x.wayIds || []).includes(w.id))) {
      const left = (v.wayIds || []).filter((id) => id !== w.id);
      if (left.length) {
        if ((await write(() => payCol.doc(v.id).update({ wayIds: left }), "Could not update the verify app.")) === null) break;
        v.wayIds = left;
      } else {
        if ((await write(() => payCol.doc(v.id).delete(), "Could not remove the verify app.")) === null) break;
        state.payments = state.payments.filter((q) => q.id !== v.id);
      }
    }
    renderWays();
    setStatus("Removed. Past entries keep their text.");
  };

  $("gearWays").addEventListener("click", () => {
    setGear(false);
    $("v-ways").hidden = false;
    showWayForm(false);
    showVerifyForm(false);
    renderWays();
  });
  $("waysClose").addEventListener("click", () => { $("v-ways").hidden = true; });
  $("waysAddOpen").addEventListener("click", () => showWayForm(true));
  $("waysCancel").addEventListener("click", () => showWayForm(false));
  $("verifyAddOpen").addEventListener("click", () => showVerifyForm(true));
  $("verifyCancel").addEventListener("click", () => showVerifyForm(false));

  $("waysSeed").addEventListener("click", async () => {
    const existing = new Set(waysOf().map((w) => w.name.toLowerCase()));
    let order = Date.now();
    for (const [name, appliesTo] of USUAL_WAYS) {
      if (existing.has(name.toLowerCase())) continue;
      order += 1;
      const data = { name, kind: "way", appliesTo, order };
      const ref = await write(() => payCol.add(data), "Could not add the ways.");
      if (!ref) break;
      state.payments.push({ id: ref.id, ...data });
    }
    renderWays();
    setStatus("Usual ways added.");
  });

  $("waysForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const el = $("waysForm").elements;
    const name = el.name.value.trim();
    const appliesTo = [...el.applies].filter((b) => b.checked).map((b) => b.value);
    if (!name) return setStatus("Enter a name.", true);
    if (!appliesTo.length) return setStatus("Pick at least one account type it works with.", true);
    if (waysOf().some((w) => w.id !== wayEdit && w.name.toLowerCase() === name.toLowerCase())) return setStatus("That way already exists.", true);
    $("waysAdd").disabled = true;
    let saved = false;
    if (wayEdit) {
      const cur = state.payments.find((q) => q.id === wayEdit);
      const patch = { name, appliesTo };
      if ((await write(() => payCol.doc(wayEdit).update(patch), "Could not save the way.")) !== null && cur) {
        Object.assign(cur, patch);
        saved = true;
      }
    } else {
      const data = { name, kind: "way", appliesTo, order: Date.now() };
      const ref = await write(() => payCol.add(data), "Could not add the way.");
      if (ref) {
        state.payments.push({ id: ref.id, ...data });
        saved = true;
      }
    }
    $("waysAdd").disabled = false;
    if (saved) {
      showWayForm(false);
      setStatus("Saved.");
      renderWays();
    }
  });

  $("verifyForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const name = $("verifyForm").elements.name.value.trim();
    const wayIds = [...$("verifyWays").querySelectorAll('input[type="checkbox"]')].filter((b) => b.checked).map((b) => b.value);
    if (!name) return setStatus("Enter the app's name.", true);
    if (!wayIds.length) return setStatus("Tick at least one way it works with.", true);
    if (verifyOf().some((v) => v.id !== verifyEdit && v.name.toLowerCase() === name.toLowerCase())) return setStatus("That app is already listed.", true);
    $("verifyAdd").disabled = true;
    let saved = false;
    if (verifyEdit) {
      const cur = state.payments.find((q) => q.id === verifyEdit);
      const patch = { name, wayIds };
      if ((await write(() => payCol.doc(verifyEdit).update(patch), "Could not save the verify app.")) !== null && cur) {
        Object.assign(cur, patch);
        saved = true;
      }
    } else {
      const data = { name, kind: "verifyapp", wayIds, order: Date.now() };
      const ref = await write(() => payCol.add(data), "Could not add the verify app.");
      if (ref) {
        state.payments.push({ id: ref.id, ...data });
        saved = true;
      }
    }
    $("verifyAdd").disabled = false;
    if (saved) {
      pickedVerify = null;
      showVerifyForm(false);
      setStatus("Saved.");
      renderWays();
    }
  });

  // ---- History ----
  const hMonth = $("hMonth");
  hMonth.value = thisMonth;
  hMonth.addEventListener("input", () => renderHistory());
  $("hGroup").addEventListener("change", () => renderHistory());
  $("hEvent").addEventListener("change", () => renderHistory());

  const donut = (svg, parts, total) => {
    svg.textContent = "";
    const NS = "http://www.w3.org/2000/svg";
    const cx = 90, cy = 90, R = 84, r = 54;
    const ring = (color) => {
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("cx", cx); c.setAttribute("cy", cy);
      c.setAttribute("r", (R + r) / 2); c.setAttribute("fill", "none");
      c.setAttribute("stroke-width", R - r);
      c.style.stroke = color;
      svg.append(c);
    };
    if (total <= 0) { ring("var(--line)"); return; }
    const pt = (a, rad) => [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
    let a = -Math.PI / 2;
    parts.forEach((p) => {
      const frac = p.amount / total;
      const color = colorFor(p.idx);
      if (frac >= 0.9999) { ring(color); return; }
      const b = a + frac * 2 * Math.PI;
      const large = frac > 0.5 ? 1 : 0;
      const [x1, y1] = pt(a, R), [x2, y2] = pt(b, R);
      const [x3, y3] = pt(b, r), [x4, y4] = pt(a, r);
      const path = document.createElementNS(NS, "path");
      path.setAttribute("d", `M${x1} ${y1} A${R} ${R} 0 ${large} 1 ${x2} ${y2} L${x3} ${y3} A${r} ${r} 0 ${large} 0 ${x4} ${y4} Z`);
      path.style.fill = color;
      svg.append(path);
      a = b;
    });
  };

  // History is live: Spending (expenses), Income (credits), or All (credits and expenses, plus transfers if chosen).
  let historyMode = "spend";
  const renderHistory = () => {
    const k = hMonth.value || thisMonth;
    const ev = historyMode === "spend" ? $("hEvent").value : "";
    // The group choices follow the mode: spending by category or method, income by kind or account.
    const groupSel = $("hGroup");
    if (groupSel.dataset.mode !== historyMode) {
      groupSel.textContent = "";
      const opts = historyMode === "income"
        ? [["kind", "Kind"], ["account", "Received in"]]
        : [["category", "Category"], ["subcategory", "Subcategory"], ["method", "Paid via"]];
      opts.forEach(([v, t]) => groupSel.append(new Option(t, v)));
      groupSel.dataset.mode = historyMode;
    }
    groupSel.closest("label").hidden = historyMode === "all";
    const group = groupSel.value;
    $("hMonth").disabled = !!ev;
    $("hEventRow").hidden = historyMode !== "spend";
    $("hXferRow").hidden = historyMode !== "all";
    const chartKey = historyMode === "income" ? "incomeChart" : historyMode === "all" ? "allChart" : "chart";
    $("hChart").hidden = !viewOn(chartKey);
    $("hMerch").hidden = historyMode !== "spend";
    const showXfer = historyMode === "all" && $("hXfer").checked;
    const paid = state.expenses
      .filter((x) => x.status === "paid" && (ev ? x.eventId === ev : x.month === k) && (
        historyMode === "spend" ? !notSpend(x)
          : historyMode === "income" ? isCredit(x)
            : !isMove(x) || showXfer))
      .sort(byWhen);
    const spentTotal = sum(paid.filter((x) => !isCredit(x) && !isSettle(x) && !isMove(x)));
    const receivedTotal = sum(paid.filter((x) => isCredit(x)));
    // Income shares its chart against received; All shares its chart against received plus spent.
    const total = historyMode === "income" ? receivedTotal : historyMode === "all" ? receivedTotal + spentTotal : spentTotal;
    $("hTotal").textContent = money(spentTotal);
    $("hIn").textContent = money(receivedTotal);
    $("hCount").textContent = String(paid.length);
    $("hListTitle").textContent = { spend: "Spending this month", income: "Income this month", all: "All entries this month" }[historyMode];
    const showBud = viewOn("hbudgets") && !ev && historyMode === "spend";
    $("hBudgetBox").hidden = !showBud;
    if (showBud) {
      const bl = $("hBudgets");
      bl.textContent = "";
      const groups = budgetGroups(k);
      $("hBudEmpty").hidden = !!groups;
      if (groups) bl.append(groups);
    }

    const keyOf = (x) => {
      if (group === "kind") return x.creditKind || "Other";
      if (group === "account") return payName(x.receivedIn) || "Unknown";
      if (group === "method") return payName(resolvePay(x).payId) || "Unknown";
      if (group === "subcategory") return labelOf(x.catId);
      const t = topOf(x.catId);
      return t ? t.name : "Uncategorised";
    };
    const keyList = group === "kind"
      ? creditKindsOf().map((c) => c.name)
      : group === "account"
        ? accountsOf().map((a) => a.name)
        : group === "method"
          ? paysOf("method").map((m) => m.name)
          : group === "subcategory"
            ? state.categories.map((c) => labelOf(c.id))
            : tops().map((t) => t.name);

    const byKey = {};
    linesOf(paid).forEach((x) => {
      const key = keyOf(x);
      byKey[key] = (byKey[key] || 0) + Number(x.amount || 0);
    });
    let parts = Object.keys(byKey)
      .map((key) => ({ key, amount: byKey[key], idx: keyList.indexOf(key) }))
      .sort((a, b) => b.amount - a.amount);
    // All: the chart shows money in against money out.
    if (historyMode === "all") {
      parts = [
        { key: "Received", amount: receivedTotal, idx: 0 },
        { key: "Spent", amount: spentTotal, idx: 1 },
      ].filter((p) => p.amount > 0);
    }

    donut($("donut"), parts, total);

    const legend = $("legend");
    legend.textContent = "";
    if (!parts.length) {
      const li = document.createElement("li");
      li.textContent = "No payments this month.";
      li.style.color = "var(--muted)";
      legend.append(li);
    }
    parts.forEach((p) => {
      const li = document.createElement("li");
      const sw = document.createElement("span");
      sw.className = "sw";
      sw.style.background = colorFor(p.idx);
      const name = document.createElement("span");
      name.textContent = p.key;
      const v = document.createElement("span");
      v.className = "v";
      v.textContent = money(p.amount);
      const pc = document.createElement("span");
      pc.className = "pct";
      pc.textContent = total > 0 ? Math.round((p.amount / total) * 100) + "%" : "";
      li.append(sw, name, v, pc);
      legend.append(li);
    });

    const byMerchant = {};
    paid.forEach((x) => {
      const m = (x.merchant || "").trim();
      if (!m) return;
      const e = byMerchant[m] || (byMerchant[m] = { name: m, amount: 0, count: 0 });
      e.amount += Number(x.amount || 0);
      e.count += 1;
    });
    const topM = Object.values(byMerchant).sort((a, b) => b.amount - a.amount).slice(0, 5);
    const ml = $("merchList");
    ml.textContent = "";
    $("merchEmpty").hidden = topM.length > 0;
    topM.forEach((m) => {
      const li = document.createElement("li");
      li.className = "row";
      const main = document.createElement("div");
      main.className = "main";
      const nm = document.createElement("div");
      nm.className = "nm";
      nm.textContent = m.name;
      const meta = document.createElement("div");
      meta.className = "meta";
      meta.textContent = `${m.count} payment${m.count === 1 ? "" : "s"}`;
      main.append(nm, meta);
      const amt = document.createElement("span");
      amt.className = "amt";
      amt.textContent = money(m.amount);
      li.append(main, amt);
      ml.append(li);
    });

    $("hEmpty").hidden = paid.length > 0;
    const hList = $("hList");
    hList.textContent = "";
    paid.forEach((x) => hList.append(expenseRow(x, () => removeExpense(x))));
  };

  // History switch and its transfers option.
  document.querySelectorAll("#hMode button").forEach((b) => {
    b.addEventListener("click", () => {
      historyMode = b.dataset.mode;
      document.querySelectorAll("#hMode button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      renderHistory();
    });
  });
  $("hXfer").addEventListener("change", renderHistory);

  // ---- Pivot: pie of spend, item ranking and trend chart over a chosen period ----
  const SVGNS = "http://www.w3.org/2000/svg";
  const svgNode = (tag, attrs = {}) => {
    const n = document.createElementNS(SVGNS, tag);
    Object.keys(attrs).forEach((k) => n.setAttribute(k, attrs[k]));
    return n;
  };
  const shortMonth = (k) => {
    const [y, m] = k.split("-").map(Number);
    return `${MONTHS[m - 1].slice(0, 3)} ${String(y).slice(2)}`;
  };
  const fmtDate = (d) => new Date(`${d}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const monthStart = (k) => `${k}-01`;
  const paidDates = () => state.expenses.filter((x) => x.status === "paid" && x.date).map((x) => x.date).sort();
  const minPaidDate = () => paidDates()[0] || localDate();
  const maxPaidDate = () => {
    const last = paidDates().pop();
    return last && last > localDate() ? last : localDate();
  };
  const presetRange = (p, arg) => {
    if (p === "this") return [monthStart(thisMonth), lastDayOf(thisMonth)];
    if (p === "last") {
      const k = addMonths(thisMonth, -1);
      return [monthStart(k), lastDayOf(k)];
    }
    if (p === "month") {
      const k = /^\d{4}-\d{2}$/.test(arg) ? arg : thisMonth;
      return [monthStart(k), lastDayOf(k)];
    }
    if (p === "year") {
      const y = /^\d{4}$/.test(arg) ? arg : thisMonth.slice(0, 4);
      return [`${y}-01-01`, `${y}-12-31`];
    }
    if (p === "all") return [minPaidDate(), maxPaidDate()];
    return null; // custom: keep the dates as they are
  };
  const applyPreset = () => {
    const p = $("pvPreset").value;
    const arg = $("pvArg");
    arg.hidden = p !== "month" && p !== "year";
    if (p === "month") {
      arg.type = "month";
      arg.value = /^\d{4}-\d{2}$/.test(arg.value) ? arg.value : thisMonth;
    }
    if (p === "year") {
      arg.type = "number";
      arg.min = "2000";
      arg.max = "2100";
      arg.value = /^\d{4}$/.test(arg.value) ? arg.value : thisMonth.slice(0, 4);
    }
    const r = presetRange(p, arg.value);
    if (r) {
      $("pvFrom").value = r[0];
      $("pvTo").value = r[1];
      $("pvGroup").value = defaultGroup(r[0], r[1]);
    }
    renderPivot();
  };
  const manualRange = () => {
    $("pvPreset").value = "custom";
    $("pvArg").hidden = true;
    $("pvGroup").value = defaultGroup($("pvFrom").value, $("pvTo").value);
    renderPivot();
  };
  // Fills both pivot pickers: the top filter (categories) and the trend picker (categories and subcategories).
  const fillPivotCats = () => {
    const cs = $("pvCat");
    const keep = cs.value;
    cs.textContent = "";
    cs.append(new Option("All categories", ""));
    tops().forEach((t) => cs.append(new Option(t.name, t.id)));
    cs.value = [...cs.options].some((o) => o.value === keep) ? keep : "";

    const ts = $("pvItem");
    const keepT = ts.value;
    ts.textContent = "";
    ts.append(new Option("All categories", ""));
    tops().forEach((t) => {
      ts.append(new Option(t.name, t.id));
      subsOf(t.id).forEach((k) => ts.append(new Option(labelOf(k.id), k.id)));
    });
    ts.value = [...ts.options].some((o) => o.value === keepT) ? keepT : "";
  };

  const itemKey = (x) => (x.name || "").trim().toLowerCase() || "(no name)";
  const pieKey = (x, catSel) => {
    const id = x.catId;
    if (!catSel) {
      const t = topOf(id);
      return t ? t.name : "Uncategorised";
    }
    if (id === catSel) return `${cat(catSel).name} (general)`;
    return cat(id) ? cat(id).name : "Uncategorised";
  };
  const renderPie = (list, catSel) => {
    const totals = new Map();
    list.forEach((x) => {
      const k = pieKey(x, catSel);
      totals.set(k, (totals.get(k) || 0) + Number(x.amount || 0));
    });
    const parts = [...totals.entries()]
      .map(([key, amount]) => ({ key, amount }))
      .sort((a, b) => b.amount - a.amount);
    parts.forEach((p, i) => { p.idx = i; });
    const total = sum(list);
    donut($("pvDonut"), parts, total);
    const ul = $("pvLegend");
    ul.textContent = "";
    if (!parts.length) {
      const li = document.createElement("li");
      li.textContent = "Nothing paid in this period.";
      li.style.color = "var(--muted)";
      ul.append(li);
      return;
    }
    parts.forEach((p) => {
      const li = document.createElement("li");
      const sw = document.createElement("span");
      sw.className = "sw";
      sw.style.background = colorFor(p.idx);
      const nm = document.createElement("span");
      nm.textContent = p.key;
      const v = document.createElement("span");
      v.className = "v";
      v.textContent = money(p.amount);
      const pc = document.createElement("span");
      pc.className = "pct";
      pc.textContent = total > 0 ? Math.round((p.amount / total) * 100) + "%" : "";
      li.append(sw, nm, v, pc);
      ul.append(li);
    });
  };

  const renderItems = (list) => {
    const map = new Map();
    list.forEach((x) => {
      const k = itemKey(x);
      const e = map.get(k) || { key: k, name: (x.name || "").trim() || "(no name)", amount: 0, count: 0 };
      e.amount += Number(x.amount || 0);
      e.count += 1;
      map.set(k, e);
    });
    const items = [...map.values()].sort((a, b) => b.amount - a.amount);
    const box = $("pvItemList");
    box.textContent = "";
    if (!items.length) {
      const p = document.createElement("p");
      p.className = "rpt-note";
      p.textContent = "No items in this period.";
      box.append(p);
    } else {
      box.append(reportSection(
        "Items by amount",
        items.slice(0, 15).map((i) => ({ name: `${i.name} · ${i.count}×`, amount: i.amount })),
        sum(list)
      ));
    }
  };

  // Keys for each month from one month to another, as "YYYY-MM".
  const monthsBetween = (from, to) => {
    const out = [];
    let k = from.slice(0, 7);
    const end = to.slice(0, 7);
    while (k <= end && out.length < 600) {
      out.push(k);
      k = addMonths(k, 1);
    }
    return out;
  };
  // Keys for each calendar day from one date to another, as "YYYY-MM-DD".
  const daysBetween = (from, to) => {
    const out = [];
    const d = new Date(`${from}T00:00`);
    const end = new Date(`${to}T00:00`);
    while (d <= end && out.length < 800) {
      out.push(localDate(d));
      d.setDate(d.getDate() + 1);
    }
    return out;
  };

    // The Monday on or before a date, as "YYYY-MM-DD". Empty dates return "" so they never match a bucket.
  const weekStartOf = (d) => {
    if (!d) return "";
    const dt = new Date(`${d}T00:00`);
    const back = (dt.getDay() + 6) % 7; // Monday = 0 ... Sunday = 6
    dt.setDate(dt.getDate() - back);
    return localDate(dt);
  };

  // Monday keys for every week that overlaps from..to, in order.
  const weeksBetween = (from, to) => {
    const out = [];
    const d = new Date(`${weekStartOf(from)}T00:00`);
    const end = new Date(`${to}T00:00`);
    while (d <= end && out.length < 800) {
      out.push(localDate(d));
      d.setDate(d.getDate() + 7);
    }
    return out;
  };

  // Number of days in a range, counting both ends.
  const spanDays = (from, to) => Math.max(1, Math.round((new Date(`${to}T00:00`) - new Date(`${from}T00:00`)) / 86400000) + 1);
  // Day view for ranges up to 62 days, month view for longer ones.
  const defaultGroup = (from, to) => {
    const days = spanDays(from, to);
    if (days <= 62) return "day";
    if (days <= 365) return "week";
    return "month";
  };
  const niceMax = (max) => {
    if (max <= 0) return 1000;
    const p = Math.pow(10, Math.floor(Math.log10(max)));
    return Math.ceil(max / p) * p;
  };
  const compactMoney = (v) => {
    if (amountsHidden()) return "••••";
    if (v >= 100000) return `₹${(v / 100000).toFixed(1)}L`;
    if (v >= 1000) return `₹${Math.round(v / 1000)}k`;
    return `₹${Math.round(v)}`;
  };
  // labels: one text per bar or point, in order. Labels are thinned so they do not overlap.
  const drawTrend = (labels, vals, kind) => {
    const box = $("pvTrendBox");
    box.textContent = "";
    const W = 640, H = 240, L = 56, R = 10, T = 12, B = 30;
    const top = niceMax(Math.max(0, ...vals));
    const y = (v) => T + (H - T - B) * (1 - v / top);
    const svg = svgNode("svg", {
      viewBox: `0 0 ${W} ${H}`,
      class: "trend-svg",
      role: "img",
      "aria-label": `Spending, ${kind} chart`,
    });
    for (let i = 0; i <= 4; i++) {
      const v = (top * i) / 4;
      svg.append(svgNode("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }));
      const t = svgNode("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" });
      t.textContent = compactMoney(v);
      svg.append(t);
    }
    const n = labels.length;
    const slot = (W - L - R) / n;
    const xs = labels.map((_, i) => L + slot * (i + 0.5));
    if (kind === "line") {
      svg.append(svgNode("polyline", {
        points: xs.map((x, i) => `${x},${y(vals[i])}`).join(" "),
        class: "line",
      }));
    }
    const every = Math.max(1, Math.ceil(n / 8));
    labels.forEach((label, i) => {
      const cx = xs[i];
      const v = vals[i];
      const tip = svgNode("title");
      tip.textContent = `${label}: ${money(v)}`;
      if (kind === "bar") {
        const bw = Math.max(2, slot * 0.7);
        const r = svgNode("rect", { x: cx - bw / 2, y: y(v), width: bw, height: Math.max(0, y(0) - y(v)), class: "bar", rx: 2 });
        r.append(tip);
        svg.append(r);
      } else {
        const c = svgNode("circle", { cx, cy: y(v), r: 3.5, class: "dot" });
        c.append(tip);
        svg.append(c);
      }
      if (i % every === 0) {
        const t = svgNode("text", { x: cx, y: H - 8, "text-anchor": "middle" });
        t.textContent = label;
        svg.append(t);
      }
    });
    box.append(svg);
  };
    const renderTrendSection = (list, from, to) => {
    const sel = $("pvItem").value;
    const ids = sel ? treeIds(sel) : null;
    const shown = ids ? list.filter((x) => ids.includes(x.catId)) : list;

    // Group by day, week or month. Very long ranges fall back to months so the chart stays readable.
    let group = $("pvGroup").value;
    const days = spanDays(from, to);
    const tooLong = (group === "day" && days > 800) || (group === "week" && days > 800 * 7);
    if (tooLong) group = "month";

    const keys = group === "day" ? daysBetween(from, to)
      : group === "week" ? weeksBetween(from, to)
      : monthsBetween(from, to);
    const keyOf = (x) => {
      if (group === "day") return x.date;
      if (group === "week") return weekStartOf(x.date);
      return (x.date || "").slice(0, 7);
    };
    const labelOf2 = (k) => (group === "month" ? shortMonth(k) : dayLabel(k));
    const sums = new Map(keys.map((k) => [k, 0]));
    shown.forEach((x) => {
      const k = keyOf(x);
      if (sums.has(k)) sums.set(k, sums.get(k) + Number(x.amount || 0));
    });
    const vals = keys.map((k) => sums.get(k));
    const total = sum(shown);
    const peakI = vals.reduce((best, v, i) => (v > vals[best] ? i : best), 0);
    const active = vals.filter((v) => v > 0).length;
    const unit = group === "day" ? "day" : group === "week" ? "week" : "month";
    const count = keys.length;
    const avg = total / count;
    const peakPhrase = group === "day" ? `on ${labelOf2(keys[peakI])}`
      : group === "week" ? `in the week of ${labelOf2(keys[peakI])}`
      : `in ${labelOf2(keys[peakI])}`;

    let text = total > 0
      ? `Total ${money(total)} across ${count} ${unit}${count === 1 ? "" : "s"}. Average ${money(avg)} a ${unit}. Highest ${peakPhrase} at ${money(vals[peakI])}. Spent in ${active} of them.`
      : "Nothing paid for this selection in this period.";
    if (tooLong) {
      text += ` The range is too long for the ${$("pvGroup").value} view, so months are shown.`;
    }
    $("pvTrendNote").textContent = text;

    drawTrend(keys.map(labelOf2), vals, $("pvChart").value);
  };

  const renderPivot = () => {
    const from = $("pvFrom").value;
    const to = $("pvTo").value;
    const note = $("pvNote");
    if (!from || !to || from > to) {
      note.textContent = "Pick a from date and a to date, with from on or before to.";
      note.classList.add("warn");
      return;
    }
    note.classList.remove("warn");
    note.textContent = `${fmtDate(from)} to ${fmtDate(to)}. Paid entries only.`;
    const catSel = $("pvCat").value;
    const inRange = state.expenses.filter((x) => x.status === "paid" && !notSpend(x) && x.date && x.date >= from && x.date <= to);
    const lines = linesOf(inRange);
    const scoped = catSel ? lines.filter((l) => (topOf(l.catId) || {}).id === catSel) : lines;
    renderPie(scoped, catSel);
    renderItems(scoped);
    renderTrendSection(scoped, from, to);
  };

  $("pvCat").addEventListener("change", () => { $("pvItem").value = ""; renderPivot(); });
  $("pvPreset").addEventListener("change", applyPreset);
  $("pvArg").addEventListener("change", applyPreset);
  $("pvFrom").addEventListener("change", manualRange);
  $("pvTo").addEventListener("change", manualRange);
  $("pvItem").addEventListener("change", renderPivot);
  $("pvGroup").addEventListener("change", renderPivot);
  $("pvChart").addEventListener("change", renderPivot);
  applyPreset();

  // ---- Render ----
  // Suggestions for the merchant field: every merchant used so far.
  const fillMerchants = () => {
    const dl = $("merchants");
    const names = new Set();
    [...state.expenses, ...state.recurring].forEach((x) => {
      const m = (x.merchant || "").trim();
      if (m) names.add(m);
    });
    dl.textContent = "";
    [...names].sort((a, b) => a.localeCompare(b)).forEach((m) => dl.append(new Option(m, m)));
  };

  // ---- Balances: what each bank, cash pot and card holds now. Debit card spending comes out of its linked bank. ----
  const BAL_VIEW_KEY = "expenses.balances.view.v1";
  let balView = "each";
  try { balView = localStorage.getItem(BAL_VIEW_KEY) === "combined" ? "combined" : "each"; } catch (e) { balView = "each"; }

  // Money in and out of one account, from `from` up to today. Due and skipped recurring items are not money yet.
  const flowsOf = (id, from) => {
    const out = { inflow: 0, outflow: 0 };
    state.expenses.forEach((x) => {
      if (x.status === "due" || x.status === "skipped") return;
      const d = x.date || "";
      if (d < (from || "") || d > localDate()) return;
      const amt = Number(x.amount || 0);
      if (isMove(x)) {
        // A card bill or cash withdrawal: money leaves one account and arrives in another.
        if (x.fromId === id) out.outflow += amt;
        if (x.toId === id) out.inflow += amt;
        return;
      }
      if ((x.accId || x.receivedIn) !== id) return;
      if (isCredit(x) || isSettle(x)) out.inflow += amt; else out.outflow += amt;
    });
    return out;
  };
  const debitsOf = (bank) => accountsOf().filter((a) => a.type === "debit" && a.linkedBankId === bank.id);
  const bankBalance = (a) => {
    const from = a.asOf || "";
    const f = flowsOf(a.id, from);
    const onDebit = debitsOf(a).reduce((s, d) => s + flowsOf(d.id, from).outflow, 0);
    return Number(a.openingBalance || 0) + f.inflow - f.outflow - onDebit;
  };
  const cardOwed = (a) => {
    const f = flowsOf(a.id, a.asOf || "");
    return Number(a.openingBalance || 0) + f.outflow - f.inflow;
  };

  const balRow = (name, detail, amount, tone, indent) => {
    const el = document.createElement("div");
    el.className = "bal-row" + (indent ? " sub" : "");
    const left = document.createElement("div");
    left.style.minWidth = "0";
    const nm = document.createElement("div");
    nm.className = "nm";
    nm.textContent = name;
    left.append(nm);
    if (detail) {
      const d = document.createElement("div");
      d.className = "bal-sub";
      d.textContent = detail;
      left.append(d);
    }
    el.append(left);
    if (amount !== null) {
      const amt = document.createElement("strong");
      amt.className = "bal-amt " + (tone || "");
      amt.textContent = amount;
      el.append(amt);
    }
    return el;
  };

  const renderBalances = () => {
    const box = $("balList");
    if (!box) return;
    box.textContent = "";
    const accs = accountsOf();
    const banks = accs.filter((a) => a.type === "bank");
    const cashPots = accs.filter((a) => a.type === "cash");
    const cards = accs.filter((a) => a.type === "credit");
    const debits = accs.filter((a) => a.type === "debit");
    const bankTotal = [...banks, ...cashPots].reduce((s, a) => s + bankBalance(a), 0);
    const owedTotal = cards.reduce((s, a) => s + cardOwed(a), 0);
    const net = bankTotal - owedTotal;
    const signed = (n) => (n < 0 ? "−" : "") + money(Math.abs(n));

    $("balAssets").textContent = money(bankTotal);
    $("balOwed").textContent = money(owedTotal);
    $("balNet").textContent = signed(net);
    $("balNet").style.color = net < 0 ? "var(--danger)" : "";
    $("balDebt").textContent = money(Math.max(0, -net));
    $("balView").value = balView;
    $("balEmpty").hidden = accs.length > 0;

    if (balView === "combined") {
      box.append(balRow(`Banks (${banks.length})`, "Balance across all bank accounts", money(banks.reduce((s, a) => s + bankBalance(a), 0)), "pos", false));
      box.append(balRow(`Cash pots (${cashPots.length})`, "Cash in hand, all pots", money(cashPots.reduce((s, a) => s + bankBalance(a), 0)), "pos", false));
      box.append(balRow(`Cards (${cards.length})`, "Owed across all credit cards", money(owedTotal), owedTotal > 0 ? "neg" : "", false));
      if (debits.length) {
        const spent = debits.reduce((s, d) => {
          const bank = accs.find((b) => b.id === d.linkedBankId);
          return s + flowsOf(d.id, bank ? bank.asOf || "" : "").outflow;
        }, 0);
        box.append(balRow(`Debit cards (${debits.length})`, "Already taken out of the banks above", money(spent), "", false));
      }
      return;
    }

    [...banks, ...cashPots].forEach((a) => {
      const bal = bankBalance(a);
      box.append(pickable(balRow(a.name, a.type === "cash" ? "Cash pot" : "Bank account", money(bal), bal < 0 ? "neg" : "pos", false), a));
      debitsOf(a).forEach((d) => {
        const spent = flowsOf(d.id, a.asOf || "").outflow;
        box.append(balRow(d.name, `Debit card · spent ${money(spent)} from ${a.name}`, null, "", true));
      });
    });
    cards.forEach((a) => {
      const owed = cardOwed(a);
      box.append(pickable(balRow(a.name, "Credit card · owed so far", money(owed), owed > 0 ? "neg" : "", false), a));
    });
    debits
      .filter((d) => !accs.some((b) => b.id === d.linkedBankId && (b.type === "bank" || b.type === "cash")))
      .forEach((d) => box.append(balRow(d.name, "Debit card not linked to a bank. Delete it under Accounts and add it again with its bank chosen.", null, "", false)));
  };

  // ---- Filter view: every entry behind one balance, so the number can be checked ----
  let balPicked = null; // the account card the user tapped last (in memory only)
  const FILTER_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg>';
  const pickable = (row, a) => {
    row.style.cursor = "pointer";
    row.addEventListener("click", () => { balPicked = balPicked === a.id ? null : a.id; renderBalances(); });
    if (balPicked === a.id) {
      row.classList.add("picked");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "bal-filter";
      btn.setAttribute("aria-label", "Show every entry for " + a.name);
      btn.innerHTML = FILTER_ICON;
      btn.addEventListener("click", (e) => { e.stopPropagation(); openLedger(a.id); });
      row.append(btn);
    }
    return row;
  };

  // One entry's effect on one balance. A bank also carries its debit cards' spending, as bankBalance does.
  const effectOn = (x, a, debitIds) => {
    if (x.status === "due" || x.status === "skipped") return null;
    const amt = Number(x.amount || 0);
    if (isMove(x)) {
      if (x.fromId === a.id || debitIds.has(x.fromId)) return { inflow: 0, outflow: amt };
      if (x.toId === a.id) return { inflow: amt, outflow: 0 };
      return null;
    }
    const acc = x.accId || x.receivedIn;
    if (debitIds.has(acc)) return { inflow: 0, outflow: amt };
    if (acc !== a.id) return null;
    return isCredit(x) || isSettle(x) ? { inflow: amt, outflow: 0 } : { inflow: 0, outflow: amt };
  };

  const ledgerRows = (a) => {
    const isCard = a.type === "credit";
    const debitIds = new Set(isCard ? [] : debitsOf(a).map((d) => d.id));
    const from = a.asOf || "";
    const today = localDate();
    const rows = [];
    state.expenses.forEach((x) => {
      const d = x.date || "";
      if (d < from || d > today) return;
      const e = effectOn(x, a, debitIds);
      if (e) rows.push({ x, date: d, time: x.time || "", ...e });
    });
    rows.sort((p, q) => (p.date + p.time).localeCompare(q.date + q.time));
    return { rows, isCard, opening: Number(a.openingBalance || 0) };
  };

  const SVG_NS = "http://www.w3.org/2000/svg";
  const svgEl = (name, attrs) => {
    const el = document.createElementNS(SVG_NS, name);
    Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, String(v)));
    return el;
  };

  // Pie of { label, value } parts.
  const pieSvg = (parts) => {
    const total = parts.reduce((t, p) => t + p.value, 0);
    if (!total) return null;
    const svg = svgEl("svg", { viewBox: "-1 -1 2 2" });
    let a0 = -Math.PI / 2;
    parts.forEach((p, i) => {
      const frac = p.value / total;
      const a1 = a0 + frac * 2 * Math.PI;
      const d = frac >= 0.9999
        ? "M 0 -1 A 1 1 0 1 1 0 1 A 1 1 0 1 1 0 -1"
        : "M 0 0 L " + Math.cos(a0) + " " + Math.sin(a0) + " A 1 1 0 " + (frac > 0.5 ? 1 : 0) + " 1 " + Math.cos(a1) + " " + Math.sin(a1) + " Z";
      const path = svgEl("path", { d, fill: "hsl(" + ((i * 137) % 360) + " 55% 52%)" });
      const t = svgEl("title");
      t.textContent = p.label + ": " + money(p.value) + " (" + Math.round(frac * 100) + "%)";
      path.append(t);
      svg.append(path);
      a0 = a1;
    });
    return svg;
  };

  // Line of { label, value } points.
  const trendSvg = (pts) => {
    if (!pts.length) return null;
    const W = 300, H = 160, P = 24;
    const max = Math.max(...pts.map((p) => p.value), 1);
    const x = (i) => (pts.length === 1 ? W / 2 : P + (i * (W - 2 * P)) / (pts.length - 1));
    const y = (v) => H - P - (v / max) * (H - 2 * P);
    const svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H });
    svg.append(svgEl("polyline", { fill: "none", stroke: "var(--accent)", "stroke-width": 2, points: pts.map((p, i) => x(i) + "," + y(p.value)).join(" ") }));
    pts.forEach((p, i) => {
      const c = svgEl("circle", { cx: x(i), cy: y(p.value), r: 3, fill: "var(--accent)" });
      const t = svgEl("title");
      t.textContent = p.label + ": " + money(p.value);
      c.append(t);
      svg.append(c);
      const lb = svgEl("text", { x: x(i), y: H - 6, "text-anchor": "middle", "font-size": 10, fill: "var(--muted)" });
      lb.textContent = p.label;
      svg.append(lb);
    });
    return svg;
  };

  const openLedger = (id) => {
    const a = accountsOf().find((x) => x.id === id);
    if (!a) return;
    const { rows, isCard, opening } = ledgerRows(a);
    let inSum = 0, outSum = 0, run = opening;
    const lines = rows.map((r) => {
      inSum += r.inflow; outSum += r.outflow;
      run += isCard ? r.outflow - r.inflow : r.inflow - r.outflow;
      return { ...r, run };
    });
    const shown = isCard ? cardOwed(a) : bankBalance(a);
    const computed = isCard ? opening + outSum - inSum : opening + inSum - outSum;
    $("ledgerTitle").textContent = a.name;
    $("ledNowLabel").textContent = isCard ? "Owed now" : "Balance now";
    $("ledOpen").textContent = money(opening);
    $("ledIn").textContent = money(inSum);
    $("ledOut").textContent = money(outSum);
    $("ledNow").textContent = money(shown);
    $("ledCheck").textContent = Math.abs(computed - shown) < 0.005
      ? "Checked: opening " + money(opening) + (isCard ? " + spent − paid" : " + in − out") + " = " + money(shown) + ", the same as the Balances tab" + (a.asOf ? ", counting entries from " + dayLabel(a.asOf) : "") + "."
      : "Does not add up: the entries give " + money(computed) + " but the balance shows " + money(shown) + ". Check the list below.";

    // Pie: spending only, so card payments and cash withdrawals are left out.
    const byCat = new Map();
    rows.forEach((r) => {
      if (isMove(r.x) || !r.outflow) return;
      const label = (cat(catOf(r.x)) || {}).name || "Other";
      byCat.set(label, (byCat.get(label) || 0) + r.outflow);
    });
    $("ledPie").textContent = "";
    $("ledPie").append(pieSvg([...byCat].map(([label, value]) => ({ label, value })).sort((p, q) => q.value - p.value)) || "No spending yet.");

    // Trend: spending per month, last 12 months.
    const byMonth = new Map();
    rows.forEach((r) => {
      if (isMove(r.x) || !r.outflow) return;
      const k = r.date.slice(0, 7);
      byMonth.set(k, (byMonth.get(k) || 0) + r.outflow);
    });
    const months = [...byMonth].sort((p, q) => p[0].localeCompare(q[0])).slice(-12)
      .map(([k, value]) => ({ label: monthLabel(k).slice(0, 3), value }));
    $("ledTrend").textContent = "";
    $("ledTrend").append(trendSvg(months) || "No spending yet.");

    const list = $("ledList");
    list.textContent = "";
    if (!lines.length) {
      const empty = document.createElement("li");
      empty.className = "empty";
      empty.textContent = "No entries since the balance started.";
      list.append(empty);
    }
    lines.slice().reverse().forEach((r) => {
      const li = document.createElement("li");
      li.className = "led-row";
      const left = document.createElement("div");
      left.style.minWidth = "0";
      const nm = document.createElement("div");
      nm.textContent = r.x.name || r.x.merchant || (isMove(r.x) ? "Move between accounts" : "Entry");
      const sub = document.createElement("div");
      sub.className = "led-sub";
      const parts = [dayLabel(r.date), isMove(r.x) ? "Move" : ((cat(catOf(r.x)) || {}).name || "Other")];
      if (r.x.note) parts.push(r.x.note);
      sub.textContent = parts.join(" · ");
      left.append(nm, sub);
      const amt = document.createElement("div");
      amt.className = "led-amt " + (r.inflow ? "in" : "out");
      amt.textContent = (r.inflow ? "+" : "−") + money(r.inflow || r.outflow);
      const runEl = document.createElement("div");
      runEl.className = "led-run";
      runEl.textContent = "Balance " + money(r.run);
      li.append(left, amt, runEl);
      list.append(li);
    });

    $("v-balances").hidden = true;
    $("v-ledger").hidden = false;
    $("v-ledger").scrollIntoView({ block: "start" });
  };
  const closeLedger = () => {
    $("v-ledger").hidden = true;
    $("v-balances").hidden = false;
    renderBalances();
  };
  $("ledgerBack").addEventListener("click", closeLedger);

  $("balView").addEventListener("change", (e) => {
    balView = e.target.value === "combined" ? "combined" : "each";
    try { localStorage.setItem(BAL_VIEW_KEY, balView); } catch (err) { /* per-viewer convenience only */ }
    renderBalances();
  });

  const renderAll = () => {
    refreshHowPickers();
    smsRender(allAlerts());
    fillMerchants();
    fillHEvents();
    fillPivotCats();
    renderOwed();
    renderMonth(false);
    renderRecurring();
    renderCategories(false);
    renderPayments(false);
    renderEvents(false);
    renderHistory();
    renderBalances();
    if (!$("v-pivot").hidden) renderPivot();
  };

  // ---- Live data ----
  const slowTimer = setTimeout(() => {
    if (!ready) setStatus("Can't reach the expenses yet. " + (db.lastError ? "Server said: " + db.lastError : "Changes may take a moment to appear."), true);
  }, 10000);

  const subErr = (e, what) => {
    setStatus(e && e.code === "revoked"
      ? "Your access to this list has changed. Reload the page."
      : `${what} stopped updating. Reload the page.`, true);
  };

  // A bill can end up with a paid record and a due copy for the same month. The due copy is removed; paid records are never removed.
  const dedupeDue = async () => {
    const groups = new Map();
    state.expenses.forEach((x) => {
      if (!x.recurringId || !x.month) return;
      const key = `${x.month}|${x.recurringId}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(x);
    });
    const extra = [];
    groups.forEach((list) => {
      if (!list.some((x) => x.status === "paid")) return;
      list.filter((x) => x.status === "due").forEach((x) => extra.push(x));
    });
    if (!extra.length) return;
    const gone = new Set();
    for (const x of extra) {
      const ok = await write(() => expCol.doc(x.id).delete(), "Could not remove a duplicate recurring entry.");
      if (ok !== null) gone.add(x.id);
    }
    if (gone.size) {
      state.expenses = state.expenses.filter((y) => !gone.has(y.id));
      renderAll();
      setStatus(`Removed ${gone.size} duplicate recurring entr${gone.size === 1 ? "y" : "ies"} that were already paid.`);
    }
  };

  // Loan categories added once per install: Loan EMI and Part payment under "Loans and EMI" (expenses),
  // and "Loan received" under credit kinds (income). Runs after everything has loaded, so it can see the parent.
  const LOAN_SUBS = [["s-loanemi", "Loan EMI"], ["s-loanpart", "Part payment"]];
  const LOAN_KIND = "Loan received";
  const loanSetupDoc = db.doc("settings/loanSetup");
  const ensureLoanSetup = async () => {
    const snap = await write(() => loanSetupDoc.get(), "Could not check loan setup.");
    if (!snap || snap.exists) return;
    const items = [];
    if (state.categories.some((c) => c.id === "c-loans")) {
      LOAN_SUBS.forEach(([id, name], i) => {
        if (!state.categories.some((c) => c.id === id)) items.push(["categories", id, { name, parentId: "c-loans", order: 50 + i }]);
      });
    }
    if (items.length && (await write(() => db.seedMany(items), "Could not add the loan categories.")) === null) return;
    if (!creditKindsOf().some((c) => c.name.toLowerCase() === LOAN_KIND.toLowerCase())) {
      const data = { name: LOAN_KIND, kind: "creditkind", parentId: null, order: Date.now() };
      const ref = await write(() => payCol.add(data), "Could not add the Loan received kind.");
      if (!ref) return;
      state.payments.push({ id: ref.id, ...data });
    }
    await write(() => db.seedMany([["settings", "loanSetup", { seededAt: Date.now() }]]), "Could not save loan setup.");
    renderAll();
  };

  const maybeReady = () => {
    if (ready || !(catLoaded && recLoaded && expLoaded && payLoaded && evLoaded)) return;
    ready = true;
    clearTimeout(slowTimer);
    setStatus("");
    ensureLoanSetup();
    migrateBudgets().then(() => dedupeDue()).then(() => ensureDue(thisMonth)).then(() => ensureDue(selMonth));
  };

  // Seeds the starting categories once. The settings record stops it running again.
  const ensureSeeded = async () => {
    const snap = await write(() => settingsDoc.get(), "Could not load categories.");
    if (!snap || snap.exists) return;
    const items = [];
    let order = 0;
    for (const top of SEED) {
      order += 1;
      items.push(["categories", top.id, { name: top.name, parentId: null, order }]);
      let so = 0;
      for (const [id, name] of top.subs) {
        so += 1;
        items.push(["categories", id, { name, parentId: top.id, order: so }]);
      }
    }
    items.push(["settings", "categories", { seededAt: Date.now() }]);
    await write(() => db.seedMany(items), "Could not set up categories.");
  };

  ensureSeeded();
  ensurePaySeeded();
  loadBudgets();

  catCol.onSnapshot(
    (snap) => {
      catLoaded = true;
      state.categories = snap.docs.filter((d) => d.exists).map((d) => ({ id: d.id, ...d.data() }));
      maybeReady();
      refreshAll();
      renderAll();
    },
    (e) => subErr(e, "Categories")
  );

  recCol.onSnapshot(
    (snap) => {
      recLoaded = true;
      state.recurring = snap.docs.filter((d) => d.exists).map((d) => ({ id: d.id, ...d.data() }));
      maybeReady();
      renderAll();
    },
    (e) => subErr(e, "Recurring expenses")
  );

  expCol.onSnapshot(
    (snap) => {
      expLoaded = true;
      state.expenses = snap.docs.filter((d) => d.exists).map((d) => ({ id: d.id, ...d.data() }));
      maybeReady();
      renderAll();
      publishReminders();
    },
    (e) => subErr(e, "Expenses")
  );

  evCol.onSnapshot(
    (snap) => {
      evLoaded = true;
      state.events = uniqById(snap.docs.filter((d) => d.exists).map((d) => ({ id: d.id, ...d.data() })));
      maybeReady();
      refreshAll();
      renderAll();
    },
    (e) => subErr(e, "Events")
  );

  payCol.onSnapshot(
    (snap) => {
      payLoaded = true;
      state.payments = snap.docs.filter((d) => d.exists).map((d) => ({ id: d.id, ...d.data() }));
      maybeReady();
      refreshAll();
      renderAll();
    },
    (e) => subErr(e, "Payment items")
  );

  capCol.onSnapshot((snap) => {
    captures = snap.docs.filter((d) => d.exists).map((d) => ({ id: d.id, ...d.data() }));
    renderPending();
    publishReminders();
  });

  syncAddDate();
  refreshAll();
  renderAll();
};
// The app starts only after the device lock (if one is on) has been passed. With no lock bundle, it starts at once.
const startWhenUnlocked = () => { if (window.expensesConfigReady) window.startExpenseApp(); };
if (window.expenseLock) window.expenseLock.whenUnlocked(startWhenUnlocked);
else startWhenUnlocked();
