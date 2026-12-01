(() => {
  const query = new URLSearchParams(window.location.search);
  if (query.get('embed') === '1' && window.parent !== window) {
    document.documentElement.classList.add('embedded');
    return;
  }
  // Keep old bookmarks and email callbacks inside the BASMIR Lab page.
  const auth = new URLSearchParams(window.location.hash.slice(1));
  const fragment = auth.has('access_token') || auth.has('error_description')
    ? window.location.hash : '#lab-attendance';
  document.documentElement.dataset.attendanceRedirect = 'true';
  window.location.replace('/basmir/' + fragment);
})();
