// "What's new" header link. The date and notes live together in the #whatsNew block in index.html.
(function () {
  var root = document.getElementById("whatsNew");
  if (!root) return;
  var btn = document.getElementById("whatsNewBtn");
  var panel = document.getElementById("whatsNewPanel");
  var header = root.closest("header") || root.parentElement;
  var BOTTOM_GAP = 12; // space kept clear at the bottom of a phone screen

  function place() {
    var narrow = getComputedStyle(panel).getPropertyValue("--whats-new-narrow").trim() === "1";
    var vw = document.documentElement.clientWidth || window.innerWidth;
    var vh = window.innerHeight;
    var gap = narrow ? BOTTOM_GAP : 12;
    panel.style.maxHeight = "";
    var h = panel.offsetHeight;
    var b = btn.getBoundingClientRect();
    if (narrow) {
      // Keep the button below the fixed bar and make room for the panel under it.
      var need = b.bottom + 6 + h + gap - vh;
      var shift = Math.min(Math.max(need, 0), b.top - 68);
      if (b.top < 68) shift = b.top - 68;
      if (shift) { window.scrollBy(0, shift); b = btn.getBoundingClientRect(); }
    }
    var host = panel.offsetParent || header;
    var o = host.getBoundingClientRect();
    var top = b.bottom + 6;
    var left = narrow ? 12 : Math.max(12, Math.min(b.left, vw - panel.offsetWidth - 12));
    panel.style.top = top - o.top + "px";
    panel.style.left = left - o.left + "px";
    panel.style.maxHeight = Math.max(160, vh - top - gap) + "px";
  }

  function setOpen(open) {
    panel.hidden = !open;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    header.classList.toggle("whats-new-open", open);
    if (open) place();
  }

  setOpen(false);
  btn.addEventListener("click", function () { setOpen(panel.hidden); });
  // Capture phase, so Escape closes only this panel and leaves other open panels alone.
  window.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !panel.hidden) {
      e.stopImmediatePropagation();
      setOpen(false);
      btn.focus();
    }
  }, true);
  document.addEventListener("click", function (e) {
    if (!panel.hidden && !root.contains(e.target)) setOpen(false);
  }, true);
  root.addEventListener("focusout", function (e) {
    if (!panel.hidden && e.relatedTarget && !root.contains(e.relatedTarget)) setOpen(false);
  });
  var width = window.innerWidth;
  window.addEventListener("resize", function () {
    if (window.innerWidth !== width) { width = window.innerWidth; if (!panel.hidden) setOpen(false); }
  });
})();
