// Runs before the page is drawn, so the saved look does not flash.
(function () {
  var saved = null;
  try { saved = localStorage.getItem('patra_theme'); } catch (e) { /* storage is off */ }
  document.documentElement.setAttribute('data-theme', saved === 'dark' ? 'dark' : 'light');
})();
