// Shows one short note on the first open of each day, while the app loads, for 5 seconds.
// It waits until the lock screen is gone, so it never covers the PIN prompt.
(() => {
  const DAY_KEY = "expenses.dailyNote.day";
  const TEXT = "What gets measured gets Monitored";
  const SHOW_MS = 5000;

  // Today's date in Asia/Kolkata, the zone the sheet uses. Read and write errors are ignored.
  const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const alreadyShown = () => {
    try { return localStorage.getItem(DAY_KEY) === today(); } catch (_) { return false; }
  };
  const markShown = () => {
    try { localStorage.setItem(DAY_KEY, today()); } catch (_) { /* no storage: it may show again */ }
  };
  const lockShowing = () => {
    const lock = document.getElementById("authLock");
    return !!lock && getComputedStyle(lock).display !== "none";
  };

  const style = document.createElement("style");
  style.textContent = `
    #dailyNote { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center;
      padding: max(16px, env(safe-area-inset-left, 0px)); background: rgba(10, 14, 12, 0.35);
      opacity: 1; transition: opacity 400ms ease; }
    #dailyNote.fade { opacity: 0; pointer-events: none; }
    #dailyNote .note-card { display: flex; flex-direction: column; align-items: center; gap: 14px; max-width: 360px;
      padding: 24px 22px; border-radius: 18px; background: #ffffff; color: #1b2a24; text-align: center;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.18); }
    #dailyNote img { width: 96px; height: 96px; border-radius: 20px; }
    #dailyNote p { margin: 0; font-size: 1.05rem; font-weight: 600; line-height: 1.4; text-wrap: balance; }
    @media (prefers-color-scheme: dark) {
      #dailyNote .note-card { background: #1c2420; color: #e6f2ec; }
    }
  `;

  const show = () => {
    document.head.appendChild(style);
    const wrap = document.createElement("div");
    wrap.id = "dailyNote";
    wrap.setAttribute("role", "status");
    wrap.setAttribute("aria-live", "polite");
    wrap.innerHTML = '<div class="note-card"><img src="icon-192.png" alt=""><p></p></div>';
    wrap.querySelector("p").textContent = TEXT;
    document.body.appendChild(wrap);
    markShown();

    const close = () => {
      wrap.classList.add("fade");
      setTimeout(() => wrap.remove(), 450);
    };
    wrap.addEventListener("click", close);
    setTimeout(close, SHOW_MS);
  };

  if (alreadyShown()) return;
  // Waits for the lock screen to clear. Gives up after 2 minutes, so it never loops forever.
  const started = Date.now();
  const wait = setInterval(() => {
    if (lockShowing() && Date.now() - started < 120000) return;
    clearInterval(wait);
    if (!lockShowing()) show();
  }, 250);
})();
