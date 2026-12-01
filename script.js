const menuToggle = document.querySelector('.menu-toggle');
const menu = document.querySelector('#main-menu');

// Keep the attendance portal available from the shared navigation on every page.
if (menu && !menu.querySelector('a[href="/attendance/"]')) {
  const attendanceLink = document.createElement('a');
  attendanceLink.href = '/attendance/';
  attendanceLink.textContent = 'Attendance';
  const labLink = menu.querySelector('a[href="/basmir/"]');
  if (labLink) labLink.insertAdjacentElement('afterend', attendanceLink);
  else menu.append(attendanceLink);
}

if (menuToggle && menu) {
  const closeMenu = () => {
    menu.classList.remove('is-open');
    menuToggle.setAttribute('aria-expanded', 'false');
  };

  menuToggle.addEventListener('click', () => {
    const open = menu.classList.toggle('is-open');
    menuToggle.setAttribute('aria-expanded', String(open));
  });

  menu.querySelectorAll('a').forEach((link) => link.addEventListener('click', closeMenu));

  document.addEventListener('pointerdown', (event) => {
    if (menu.classList.contains('is-open')
      && !menu.contains(event.target)
      && !menuToggle.contains(event.target)) {
      closeMenu();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menu.classList.contains('is-open')) {
      closeMenu();
      menuToggle.focus();
    }
  });
}

const normalizePagePath = (value) => {
  const path = new URL(value, window.location.origin).pathname.replace(/\/+$/, '');
  return path || '/';
};
const currentPath = normalizePagePath(window.location.pathname);

// Count each site page load with the Contact-page FlagCounter. The visible counter
// supplies the request on /contact/ so that page is not counted twice.
if (currentPath !== normalizePagePath('/contact/')) {
  const sitewideVisitorBeacon = new Image(1, 1);
  sitewideVisitorBeacon.alt = '';
  sitewideVisitorBeacon.setAttribute('aria-hidden', 'true');
  sitewideVisitorBeacon.referrerPolicy = 'no-referrer';
  sitewideVisitorBeacon.loading = 'eager';
  sitewideVisitorBeacon.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;';
  sitewideVisitorBeacon.src = 'https://flagcounter.me/kHJ';
  document.body.append(sitewideVisitorBeacon);
}
document.querySelectorAll('#main-menu a').forEach((link) => {
  const linkPath = normalizePagePath(link.getAttribute('href'));
  link.classList.toggle('is-active', linkPath === currentPath);
});
const homeLink = document.querySelector('.nav .brand');
if (homeLink) homeLink.classList.toggle('is-active', currentPath === '/');

const year = document.querySelector('#year');
if (year) year.textContent = new Date().getFullYear();

document.querySelectorAll('a.back-to-top, a[href="#top"]').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  });
});

