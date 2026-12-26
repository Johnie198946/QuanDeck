// Run before launch styles without allowing inline scripts in the desktop renderer.
if (new URLSearchParams(location.search).has("selection-toolbar")) {
  document.documentElement.dataset.selectionToolbar = "";
}
