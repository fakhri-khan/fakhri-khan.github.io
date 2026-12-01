(() => {
  const content = document.getElementById('lab-content');
  const sections = [...document.querySelectorAll('[data-lab-section]')];
  const buttons = [...document.querySelectorAll('[data-lab-target]')];
  const groups = [...document.querySelectorAll('[data-lab-group]')];
  const links = [...document.querySelectorAll('.lab-tree-link[href^="#"]')];
  const toolbar = document.getElementById('lab-content-toolbar');
  const frame = document.getElementById('lab-attendance-frame');
  if (!content || !sections.length || !toolbar || !frame) return;

  let activeSection = null;
  let activeTarget = null;
  let returnFocus = null;
  const baseURL = () => location.pathname + location.search;
  const targetFor = id => {
    const target = document.getElementById(id);
    return target && content.contains(target) ? target : null;
  };
  function updateURL(id = '') {
    const hash = id ? '#' + id : '';
    if (location.hash !== hash) history.pushState(null, '', baseURL() + hash);
  }
  function updateControls() {
    buttons.forEach(button => button.setAttribute('aria-expanded', String(button.dataset.labTarget === activeSection?.id)));
    links.forEach(link => {
      if (link.getAttribute('href') === '#' + activeTarget?.id) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }
  function closeContent({writeURL = true, focus = false} = {}) {
    showContent('lab-overview', {writeURL:false, scroll:false});
    if (writeURL) updateURL();
    if (focus && returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
  }
  function showContent(id, {writeURL = true, trigger = null, fragment = '', scroll = true} = {}) {
    const target = targetFor(id);
    const section = target?.closest('[data-lab-section]');
    if (!section) return;
    activeTarget = target;
    activeSection = section;
    if (trigger) returnFocus = trigger;
    const defaultView = section.id === 'lab-overview' || section.id === 'lab-opportunities';
    sections.forEach(item => {
      item.hidden = defaultView ? !['lab-overview','lab-opportunities'].includes(item.id) : item !== section;
    });
    groups.forEach(group => { group.open = group.dataset.labGroup === section.id; });
    toolbar.hidden = defaultView;
    updateControls();
    if (writeURL) updateURL(id);
    if (section.id === 'lab-attendance' && (!frame.hasAttribute('src') || fragment)) {
      frame.src = frame.dataset.src + fragment;
    }
    if (scroll) requestAnimationFrame(() => target.scrollIntoView({block:'start'}));
  }

  buttons.forEach(button => button.addEventListener('click', () => {
    if (activeSection?.id === button.dataset.labTarget) closeContent();
    else showContent(button.dataset.labTarget, {trigger:button});
  }));
  links.forEach(link => link.addEventListener('click', event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const id = link.getAttribute('href').slice(1);
    if (activeTarget?.id === id && activeSection?.id === id) closeContent();
    else showContent(id, {trigger:link});
  }));
  groups.forEach(group => group.addEventListener('toggle', () => {
    if (group.open && activeSection?.id !== group.dataset.labGroup) {
      showContent(group.dataset.labGroup, {trigger:group.querySelector('summary')});
    } else if (!group.open && activeSection?.id === group.dataset.labGroup) closeContent();
  }));
  toolbar.querySelector('[data-lab-close]').addEventListener('click', () => closeContent({focus:true}));

  function revealLocation() {
    const auth = new URLSearchParams(location.hash.slice(1));
    if (auth.has('access_token') || auth.has('error_description')) {
      const fragment = location.hash;
      // Authentication remains in the fragment and never enters a query string.
      history.replaceState(null, '', baseURL() + '#lab-attendance');
      showContent('lab-attendance', {writeURL:false, fragment});
      return;
    }
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { id = ''; }
    if (id && targetFor(id)?.closest('[data-lab-section]')) showContent(id, {writeURL:false});
    else closeContent({writeURL:false});
  }
  window.addEventListener('hashchange', revealLocation);
  window.addEventListener('popstate', revealLocation);
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.source !== frame.contentWindow) return;
    if (event.data?.type !== 'basmir-attendance:height') return;
    const height = Math.ceil(Number(event.data.height));
    if (Number.isFinite(height) && height >= 300 && height <= 12000) frame.style.height = height + 'px';
  });
  revealLocation();
})();
