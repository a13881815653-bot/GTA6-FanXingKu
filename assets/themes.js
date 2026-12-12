(() => {
  const key = 'fanxing-site-theme';
  const root = document.documentElement;
  function apply(value) {
    root.dataset.theme = ['sky', 'ls'].includes(value) ? value : 'vice';
    const picker = document.getElementById('site-theme');
    if (picker) picker.value = root.dataset.theme;
  }

  let saved;
  try { saved = localStorage.getItem(key); } catch {}
  apply(saved);
  document.addEventListener('DOMContentLoaded', () => {
    const picker = document.getElementById('site-theme');
    picker.value = root.dataset.theme;
    picker.addEventListener('change', () => {
      apply(picker.value);
      try { localStorage.setItem(key, picker.value); } catch {}
    });
  });
  window.addEventListener('storage', event => {
    if (event.key === key) apply(event.newValue);
  });
})();
