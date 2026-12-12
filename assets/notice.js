(() => {
  const dialog = document.getElementById('release-notice');
  const opener = document.getElementById('notice-open');
  const version = document.getElementById('release-version').textContent.trim();
  const key = 'fanxing-notice-read';
  opener.textContent = '更新公告 · ' + version;
  opener.addEventListener('click', () => {
    if (document.getElementById('sidebar').classList.contains('open')) document.getElementById('nav-shade').click();
    dialog.showModal();
  });
  dialog.addEventListener('close', () => {
    try { localStorage.setItem(key, version); } catch {}
  });
  try { if (localStorage.getItem(key) === version) return; } catch {}
  dialog.showModal();
})();
