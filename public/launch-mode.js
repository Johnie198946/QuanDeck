// Run before launch styles without allowing inline scripts in the desktop renderer.
if (new URLSearchParams(location.search).has("selection-toolbar")) {
  document.documentElement.dataset.selectionToolbar = "";
} else if (window.quandeckDesktop && !new URLSearchParams(location.search).get("run")) {
  // The artwork is visible before the entry module or desktop handshake finishes.
  // Keep only the decision to skip. React owns input after the handoff.
  const early = new AbortController();
  let skipped = document.hidden;
  const skip = () => { skipped = true; early.abort(); };
  window.addEventListener("keydown", event => {
    if (event.key === "Escape") skip();
  }, {capture: true, signal: early.signal});
  document.addEventListener("visibilitychange", skip, {signal: early.signal});
  window.addEventListener("quandeck:before-intro", event => {
    early.abort();
    if (skipped) event.preventDefault();
  }, {once: true});
}
