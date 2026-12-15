/* Page behaviours: screen-effect toggle, typed prompt, status bar, clock,
   scroll reveal, media loading, copy email. */
(() => {
  const root = document.documentElement;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // CRT toggle: scanlines, vignette and colour fringe on headings.
  const crtBtn = document.getElementById('crt-toggle');
  const crtState = document.getElementById('crt-state');
  const syncCrt = () => {
    const on = root.dataset.crt !== 'off';
    if (crtState) crtState.textContent = on ? 'on' : 'off';
    if (crtBtn) crtBtn.setAttribute('aria-pressed', String(on));
  };
  syncCrt();
  if (crtBtn) {
    crtBtn.addEventListener('click', () => {
      root.dataset.crt = root.dataset.crt === 'off' ? 'on' : 'off';
      try { localStorage.setItem('crt', root.dataset.crt); } catch (e) {}
      syncCrt();
    });
  }

  // Day and night themes. The figures read their colours when they start, so the page reloads to redraw them.
  // On the full site the name in the top bar leads back to the front page (the brief one).
  const nameLink = document.querySelector('.top-name');
  if (nameLink && !('brief' in root.dataset)) { nameLink.href = location.pathname; nameLink.title = 'Front page'; }
  const themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) {
    
    themeBtn.addEventListener('click', () => {
      try { localStorage.setItem('theme', root.dataset.theme === 'day' ? 'night' : 'day'); } catch (e) {}
      location.reload();
    });
  }

  // Typed shell prompt in the hero.
  const typed = document.getElementById('typed');
  if (typed && !reduceMotion) {
    const text = typed.dataset.text || typed.textContent;
    typed.textContent = '';
    let i = 0;
    const tick = () => {
      typed.textContent = text.slice(0, ++i);
      if (i < text.length) setTimeout(tick, 70 + Math.random() * 90);
    };
    setTimeout(tick, 500);
  }

  // Top bar gets a background once the page has scrolled.
  const top = document.getElementById('top-bar');
  const onScroll = () => { if (top) top.classList.toggle('is-stuck', window.scrollY > 24); };
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  // Status bar: highlight the section in view and keep its tab visible.
  const tabs = new Map();
  document.querySelectorAll('.status-tabs a').forEach((a) => tabs.set(a.dataset.sec, a));
  const sections = [...document.querySelectorAll('main section[id]')];
  let active = null;
  const setActive = (id) => {
    if (id === active) return;
    active = id;
    tabs.forEach((a, key) => {
      const on = key === id;
      a.classList.toggle('is-active', on);
      if (on) { a.setAttribute('aria-current', 'location'); a.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
      else a.removeAttribute('aria-current');
    });
  };
  const mark = () => {
    const mid = window.innerHeight * 0.45;
    let current = 'top';
    // Sections can be reordered (see arm.js), so go by position, not by source order.
    let best = -Infinity, lowest = null, lowestTop = -Infinity;
    for (const s of sections) {
      const t = s.getBoundingClientRect().top;
      if (t <= mid && t > best) { best = t; current = s.id; }
      if (t > lowestTop) { lowestTop = t; lowest = s.id; }
    }
    const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    if (atEnd && lowest) current = lowest;
    setActive(current);
  };
  mark();
  window.addEventListener('scroll', mark, { passive: true });
  window.addEventListener('resize', mark);

  // Number keys 0–6 jump to the matching status-bar tab.
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.defaultPrevented) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|IFRAME|VIDEO|AUDIO)$/.test(t.tagName))) return;
    if (!/^[0-9]$/.test(e.key)) return;
    const link = document.querySelectorAll('.status-tabs a')[Number(e.key)];
    if (link) link.click();
  });

  // Stockholm local time.
  const clock = document.getElementById('clock');
  if (clock) {
    let fmt = null;
    try { fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit', hour12: false }); } catch (e) {}
    const tickClock = () => { if (fmt) clock.textContent = 'STO ' + fmt.format(new Date()); };
    tickClock();
    setTimeout(() => { tickClock(); setInterval(tickClock, 60000); }, 60000 - (Date.now() % 60000) + 50);
  }

  // Reveal blocks as they enter the viewport.
  const targets = document.querySelectorAll('.sec-head, .sec-body > *, .themes > li, .work > li, .pubs > li, .timeline > li');
  if ('IntersectionObserver' in window && !reduceMotion) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -6% 0px' });
    targets.forEach((el) => { el.classList.add('reveal'); io.observe(el); });
    // Anything reached by keyboard must be visible straight away.
    document.addEventListener('focusin', (e) => { const r = e.target.closest && e.target.closest('.reveal'); if (r) r.classList.add('is-in'); });
  }

  // Local video: play only while on screen, with a pause button. With reduced motion, show controls instead.
  document.querySelectorAll('.work-media video').forEach((v) => {
    const btn = v.parentElement.querySelector('.work-toggle');
    if (reduceMotion || !('IntersectionObserver' in window)) { v.controls = true; if (btn) btn.remove(); return; }
    let userPaused = false, onScreen = false;
    const label = () => { if (btn) { btn.textContent = userPaused ? '▶' : '❚❚'; btn.setAttribute('aria-label', userPaused ? 'Play video' : 'Pause video'); } };
    const sync = () => {
      if (onScreen && !userPaused) { const p = v.play(); if (p && p.catch) p.catch(() => { v.controls = true; if (btn) btn.remove(); }); }
      else v.pause();
    };
    if (btn) btn.addEventListener('click', () => { userPaused = !userPaused; label(); sync(); });
    new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; sync(); }, { threshold: 0.35 }).observe(v);
  });

  // YouTube: the player loads, muted and looping, when it scrolls into view (the sound is in YouTube's own controls).
  // Pressing the picture before that starts it with sound. With reduced motion, nothing loads until the visitor presses play.
  document.querySelectorAll('[data-youtube]').forEach((btn) => {
    const id = encodeURIComponent(btn.dataset.youtube);
    let io = null;
    const embed = (muted) => {
      if (io) io.disconnect();
      const frame = document.createElement('iframe');
      frame.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0&playsinline=1&start=20' + (muted ? '&mute=1&loop=1&playlist=' + id : '');
      frame.title = btn.dataset.title || 'Video';
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
      frame.allowFullscreen = true;
      const box = document.createElement('div');
      box.className = 'work-media';
      box.appendChild(frame);
      btn.replaceWith(box);
      if (!muted) frame.addEventListener('load', () => frame.focus(), { once: true });
    };
    btn.addEventListener('click', () => embed(false), { once: true });
    if (!reduceMotion && 'IntersectionObserver' in window) {
      io = new IntersectionObserver((es) => { if (es[es.length - 1].isIntersecting) embed(true); }, { threshold: 0.35 });
      io.observe(btn);
    }
  });

  // Copy the email address.
  const copy = document.getElementById('copy-mail');
  const copyStatus = document.getElementById('copy-status');
  if (copy) {
    copy.addEventListener('click', async () => {
      const text = copy.dataset.copy;
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = 'Copied';
        if (copyStatus) copyStatus.textContent = 'Email address copied';
      } catch (e) {
        copy.textContent = /Mac|iP(hone|ad)/.test(navigator.platform) ? 'Press ⌘C' : 'Press Ctrl+C';
        const r = document.createRange();
        r.selectNodeContents(document.getElementById('mail-link'));
        const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      }
      copy.classList.add('is-done');
      clearTimeout(copy._t);
      copy._t = setTimeout(() => { copy.textContent = 'Copy'; copy.classList.remove('is-done'); if (copyStatus) copyStatus.textContent = ''; }, 1800);
    });
  }
})();
