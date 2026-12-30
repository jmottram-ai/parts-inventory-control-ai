// Suite bar and ?from= handoff banner. The Worker fills in the banner; this file handles the rest.
(function () {
  var top = document.getElementById("suiteTop");
  if (!top) return;
  var bar = document.getElementById("suiteHandoff");

  if (!bar) return;
  document.getElementById("suiteDismiss").addEventListener("click", function () {
    bar.remove();
    var params = new URLSearchParams(location.search);
    params.delete("from");
    var q = params.toString();
    try { history.replaceState(history.state, "", location.pathname + (q ? "?" + q : "") + location.hash); } catch (e) {}
    var next = top.querySelector("a");
    if (next) next.focus({ preventScroll: true });
  });
})();
