// Runs before the page paints, so it never flashes the wrong theme. A pinned choice
// ("light" or "dark", saved by the theme switch) wins; otherwise the system setting decides.
(() => {
  let saved = null;
  try {
    saved = localStorage.getItem('bd-theme');
  } catch {
    // Storage can be blocked; fall back to the system setting.
  }
  const dark =
    saved === 'dark' || (saved !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
