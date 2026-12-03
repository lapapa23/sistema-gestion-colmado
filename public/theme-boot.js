(function () {
  try {
    var theme = localStorage.getItem('colmado.theme.v1') || 'system';
    var dark =
      theme === 'dark' ||
      (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    if (localStorage.getItem('colmado.motion.v1') === 'reduced') {
      document.documentElement.dataset.motion = 'reduced';
    }
  } catch (error) {
    document.documentElement.dataset.theme = 'light';
  }
})();
