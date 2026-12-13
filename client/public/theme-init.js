// Apply the persisted theme before first paint (no flash). Dark is the
// default. Only the namespaced, non-sensitive theme preference is read;
// authentication data must never live in browser storage.
try {
  var stored = window.localStorage.getItem('edu-platform-theme');
  var resolvedTheme = stored === 'light' || stored === 'dark' ? stored : 'dark';
  document.documentElement.dataset.theme = resolvedTheme;
  var themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', resolvedTheme === 'light' ? '#f7fafb' : '#070a0d');
  }
} catch (e) {
  document.documentElement.dataset.theme = 'dark';
}
