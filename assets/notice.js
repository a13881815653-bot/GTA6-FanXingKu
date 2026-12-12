(() => {
  const entries = Array.from(document.getElementById('release-entries').content.children).slice(0, 5);
  const latest = entries[0];
  const version = latest.dataset.version;
  const notice = document.getElementById('release-notice');
  const history = document.getElementById('release-history');
  const historyList = document.getElementById('release-history-list');
  const key = 'fanxing-notice-read';

  document.getElementById('release-version').textContent = version;
  document.getElementById('release-summary').textContent = latest.querySelector('p').textContent;
  historyList.append(...entries.map(entry => entry.cloneNode(true)));
  document.getElementById('notice-open').addEventListener('click', () => {
    if (document.getElementById('sidebar').classList.contains('open')) {
      document.getElementById('nav-shade').click();
    }
    history.showModal();
    historyList.scrollTop = 0;
  });
  notice.addEventListener('close', () => {
    try { localStorage.setItem(key, version); } catch {}
  });
  try { if (localStorage.getItem(key) === version) return; } catch {}
  notice.showModal();
})();
