(() => {
  const section = document.getElementById('lab-attendance');
  const panel = document.getElementById('lab-attendance-panel');
  const frame = document.getElementById('lab-attendance-frame');
  if (!section || !panel || !frame) return;

  function loadAttendance(fragment = '') {
    if (!frame.hasAttribute('src') || fragment) frame.src = frame.dataset.src + fragment;
  }
  function revealAttendance() {
    const auth = new URLSearchParams(window.location.hash.slice(1));
    const isCallback = auth.has('access_token') || auth.has('error_description');
    if (window.location.hash !== '#lab-attendance' && !isCallback) return;
    const fragment = isCallback ? window.location.hash : '';
    if (isCallback) {
      // Relay authentication only through the frame's URL fragment, never a query string.
      history.replaceState(null, '', location.pathname + location.search + '#lab-attendance');
    }
    panel.open = true;
    loadAttendance(fragment);
    requestAnimationFrame(() => section.scrollIntoView({ block: 'start' }));
  }

  panel.addEventListener('toggle', () => { if (panel.open) loadAttendance(); });
  window.addEventListener('hashchange', revealAttendance);
  document.querySelectorAll('a[href="#lab-attendance"]').forEach(link => {
    link.addEventListener('click', () => { panel.open = true; loadAttendance(); });
  });
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.source !== frame.contentWindow) return;
    if (event.data?.type !== 'basmir-attendance:height') return;
    const height = Math.ceil(Number(event.data.height));
    if (Number.isFinite(height) && height >= 300 && height <= 12000) {
      frame.style.height = height + 'px';
    }
  });
  revealAttendance();
})();
