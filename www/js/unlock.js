// Runs before the first paint. If a device lock was on when the app was last saved, the lock screen covers the app
// until the security bundle checks the PIN or fingerprint. Reading a plain flag keeps this synchronous.
(function () {
  var on = false;
  try { on = localStorage.getItem("expenses.security.hint.v1") === "1"; } catch (_) { on = false; }
  document.documentElement.setAttribute("data-lock-pending", on ? "1" : "0");
})();
