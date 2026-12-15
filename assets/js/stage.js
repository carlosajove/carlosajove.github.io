/* Scroll stage: an arm mounted on the right edge lifts each section into place as you scroll.
   The arm is seen from the side, so shoulder, elbow and wrist are always readable and it works
   inside its own lane next to the text. It hangs at rest, reaches down for the next section,
   takes it by the top right corner, lifts it into place, lets go and returns.
   The hand follows its target like a critically damped spring; the joints are solved from the hand,
   within limits that keep the arm off itself. Drawn as square pixels on a fixed grid, like an LED panel.
   Wide screens only; with reduced motion or on phones the page scrolls plainly. */
(() => {
  const main = document.querySelector('main');
  const wide = matchMedia('(min-width: 900px)');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!main || 'brief' in document.documentElement.dataset) return;
  const secs = [...main.querySelectorAll('section.sec')];
  const count = document.getElementById('status-count');
  const bar = document.getElementById('status-progress');

  // ── Geometry. Side view: x runs along the screen, z is up, y comes out towards the viewer. ──
  const CELL = window.FIG ? FIG.cell(true) : 5;
  const V = [0, 1, 0];
  const LIGHT = (() => { const l = [-0.5, 0.62, 0.6], n = Math.hypot(...l); return l.map((x) => x / n); })();
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const add = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };

  // Arm: shoulder fixed at (sx, sz) on a bracket from the screen edge, two equal links, a tool that hangs down.
  // q = [upper-arm angle, forearm angle], both measured from the +x axis.
  function makeArm(sx, sz, L, edge) {
    return { sx, sz, L, edge, u: L * 0.085, tool: L * 0.3, grip: 0.55, q: [3, -1.6] };
  }
  // Joint angles that put the wrist at (x, z). The reach is kept between an elbow angle of about 60° and
  // 150°, so the forearm never folds onto the upper arm and the arm never locks out; the elbow always
  // bends the same way (up and out), so it never flips.
  function ik(arm, x, z) {
    let dx = Math.min(x - arm.sx, -arm.u * 2), dz = z - arm.sz;
    const d = Math.hypot(dx, dz) || 1, lo = 2 * arm.L * Math.sin(0.52), hi = 2 * arm.L * Math.sin(1.31);
    const k = d < lo ? lo / d : d > hi ? hi / d : 1; dx *= k; dz *= k;
    let phi = Math.atan2(dz, dx); if (phi < 0) phi += 2 * Math.PI;
    const g = Math.acos(Math.min(1, Math.hypot(dx, dz) / (2 * arm.L)));
    return [phi - g, phi + g];
  }
  function parts(arm) {
    const q = arm.q, u = arm.u, L = arm.L, S = [arm.sx, 0, arm.sz];
    const E = [S[0] + L * Math.cos(q[0]), 0, S[2] + L * Math.sin(q[0])];
    const Wr = [E[0] + L * Math.cos(q[1]), 0, E[2] + L * Math.sin(q[1])];
    const out = [0, 1, 0], up = [0, 0, 1], side = [1, 0, 0];
    const hub = (C, y0, y1, r) => ({ P: add(C, out, y0), Q: add(C, out, y1), r1: r, r2: r });
    const lift = (P, y) => add(P, out, y);
    const F = add(Wr, up, -arm.tool * 0.5), g = (0.35 + arm.grip) * u, low = add(F, up, -arm.tool * 0.5);
    return [
      { P: [arm.edge + u, -u, S[2]], Q: [arm.edge - u * 0.5, -u, S[2]], r1: u * 3, r2: u * 3 },       // wall plate
      { P: [arm.edge, -u, S[2]], Q: [S[0], -u, S[2]], r1: u * 1.5, r2: u * 1.5 },                     // bracket
      hub(S, -u * 2.2, u * 1.2, u * 2),
      { P: S, Q: E, r1: u * 1.25, r2: u * 1.05 },
      hub(E, -u * 1, u * 2.6, u * 1.6),
      { P: lift(E, u * 1.5), Q: lift(Wr, u * 1.5), r1: u * 0.95, r2: u * 0.75 },
      hub(Wr, u * 0.4, u * 2.6, u * 1.05),
      { P: lift(Wr, u * 1.5), Q: lift(F, u * 1.5), r1: u * 0.42, r2: u * 0.42 },
      { P: add(lift(F, u * 1.5), side, -g - u * 0.3), Q: add(lift(F, u * 1.5), side, g + u * 0.3), r1: u * 0.5, r2: u * 0.5 },
      { P: add(lift(F, u * 1.5), side, g), Q: add(lift(low, u * 1.5), side, g), r1: u * 0.3, r2: u * 0.24 },
      { P: add(lift(F, u * 1.5), side, -g), Q: add(lift(low, u * 1.5), side, -g), r1: u * 0.3, r2: u * 0.24 },
    ];
  }

  // ── Drawing: light the grid cells the arms cover; the nearest surface wins each cell. ──
  const canvas = document.createElement('canvas');
  canvas.className = 'arm-stage is-on';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const inkRGB = (getComputedStyle(document.documentElement).getPropertyValue('--field-mesh') || '227,232,236').trim();
  let W = 0, H = 0, cols = 0, rows = 0, zbuf = null, val = null;

  function plot(p, n) {
    const facing = dot(n, V);
    if (facing <= 0) return;
    const cx = Math.floor(p[0] / CELL), cy = Math.floor((H - p[2]) / CELL);
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) return;
    const k = cy * cols + cx, d = dot(p, V);
    if (d > zbuf[k]) { zbuf[k] = d; const l = Math.max(0, dot(n, LIGHT)); val[k] = Math.min(1, 0.1 + 0.9 * l * l); }
  }
  function raster(c) {
    const d = norm([c.Q[0] - c.P[0], c.Q[1] - c.P[1], c.Q[2] - c.P[2]]);
    let a = cross(d, [0, 0, 1]); if (Math.hypot(...a) < 1e-4) a = [1, 0, 0]; a = norm(a);
    const b = cross(d, a), len = Math.hypot(c.Q[0] - c.P[0], c.Q[1] - c.P[1], c.Q[2] - c.P[2]);
    const sp = CELL * 0.55, nt = Math.max(1, Math.ceil(len / sp));
    for (let m = 0; m <= nt; m++) {                     // side wall
      const t = m / nt, r = c.r1 + (c.r2 - c.r1) * t, C = add(c.P, d, len * t), nth = Math.max(8, Math.ceil((2 * Math.PI * r) / sp));
      for (let k = 0; k < nth; k++) {
        const th = (k / nth) * Math.PI * 2, n = add(add([0, 0, 0], a, Math.cos(th)), b, Math.sin(th));
        plot(add(C, n, r), n);
      }
    }
    const front = dot(d, V) > 0, C = front ? c.Q : c.P, R0 = front ? c.r2 : c.r1, nrm = front ? d : [-d[0], -d[1], -d[2]];
    for (let r = R0; r > 0; r -= sp) {                  // the end face that looks at the viewer
      const nth = Math.max(6, Math.ceil((2 * Math.PI * r) / sp));
      for (let k = 0; k < nth; k++) { const th = (k / nth) * Math.PI * 2; plot(add(add(C, a, r * Math.cos(th)), b, r * Math.sin(th)), nrm); }
    }
    plot(C, nrm);
  }
  // On the day theme the figures are ink on paper: shadows are dark, highlights are left almost blank.
  const DAY = document.documentElement.dataset.theme === 'day';
  const LEVELS = DAY ? [0.85, 0.6, 0.38, 0.2] : [0.2, 0.42, 0.68, 1];
  function draw(alpha) {
    ctx.clearRect(0, 0, W, H);
    if (alpha <= 0) return;
    zbuf.fill(-1e9); val.fill(-1);
    for (const arm of arms) for (const c of parts(arm)) raster(c);
    FIG.cells(ctx, val, cols, CELL, inkRGB, LEVELS, alpha, DAY, false);
  }

  // ── Scroll choreography ──
  let arms = [], tops = [], raf = 0, on = false;
  function measure() {
    on = wide.matches && !reduceMotion;
    document.documentElement.classList.toggle('is-stage', wide.matches);
    secs.forEach((s) => { s.style.transform = ''; s.style.opacity = ''; });
    W = window.innerWidth; H = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    cols = Math.ceil(W / CELL); rows = Math.ceil(H / CELL);
    zbuf = new Float32Array(cols * rows); val = new Float32Array(cols * rows);
    tops = secs.map((s) => { const r = s.getBoundingClientRect(); return { top: r.top + window.scrollY, right: r.right - parseFloat(getComputedStyle(s).paddingRight) }; });   // right: the edge of the text itself
    // A section is in place after rising 72% of the window; a short last section cannot rise that far, so it settles where the page ends.
    const maxY = Math.max(0, document.documentElement.scrollHeight - H);
    tops.forEach((m) => { m.span = Math.max(80, Math.min(H * 0.72, H - (m.top - maxY) - 1)); });
    if (on) {
      // Shoulder two fifths of the way down the right edge; links just long enough to lift a section's
      // corner to where it settles. Heights are measured up from the bottom of the window.
      const edge = document.documentElement.clientWidth, sx = edge - 26, sz = H * 0.42;
      const reach = Math.hypot(sx - (tops[0].right + 6), H * 0.72 - 60 - sz);
      // No longer than its lane allows: at rest the whole arm stays clear of the text.
      const a = makeArm(sx, sz, Math.max(70, Math.min(reach / (2 * Math.sin(1.31)) / 0.95, (sx - tops[0].right - 14) / 1.12)), edge);
      a.home = [sx - a.L * 0.7, sz - a.L * 0.72];            // wrist, at rest: forearm hanging from a raised elbow
      a.target = a.home; a.q = ik(a, a.home[0], a.home[1]); a.hand = a.home.slice(); a.hv = [0, 0]; a.stiff = 60;
      arms = [a];
    } else arms = [];
    kick();
  }
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  let lastY = window.scrollY, dirUp = false;
  function frame() {
    raf = 0;
    if (window.scrollX) window.scrollTo(0, window.scrollY);
    const y = window.scrollY;
    if (y !== lastY) { dirUp = y < lastY; lastY = y; }
    if (bar) bar.style.transform = `scaleX(${Math.min(1, y / Math.max(1, document.documentElement.scrollHeight - H))})`;
    if (!on) return;
    arms.forEach((a) => { a.target = a.home; a.gripTarget = 0.75; a.stiff = 40; a.held = false; });
    secs.forEach((s, i) => {
      const m = tops[i], top = m.top - y;
      const p = Math.max(0, Math.min(1.3, (H - top) / m.span));
      const arm = arms[0], e = ease(Math.min(1, p));
      const dx = 0, dy = (1 - e) * H * 0.12;
      s.style.transform = e < 1 ? `translateY(${dy}px)` : '';
      s.style.opacity = e < 1 ? String(Math.min(1, 0.25 + 1.1 * e)) : '';
      if (p > 0 && p < 1) {
        // The hand holds the section by the top right corner of its text. It does not chase the section
        // off screen: it waits, open, low in its lane, takes the corner as it comes past and lifts it.
        // Once the section is in place the hand opens and goes back to rest on its own.
        const gx = m.right + 6 + dx, gz = H - (top + 60 + dy) + arm.tool;          // where the wrist must be
        const wx = Math.min(gx, arm.sx - arm.L * 0.75), wz = Math.max(gz, arm.sz - arm.L * 0.7), held = wx === gx && wz === gz;
        arm.held = held; arm.target = [wx, held ? wz : wz + arm.u]; arm.gripTarget = held ? 0.1 : 0.9; arm.stiff = held ? 170 : 50;
      }
      else if (dirUp && p >= 1 && (H - top) / (H * 0.72) < 2.4 && !arm.held) {
        // Scrolling back up, the section in place is about to come down past the point where it was let go.
        // The hand goes up there first, open, and takes the corner as it arrives, then lowers it.
        const gx = m.right + 6, gz = H - (H * 0.28 + 60) + arm.tool;
        if (gx <= arm.sx - arm.L * 0.75 && gz >= arm.sz - arm.L * 0.7) { arm.target = [gx, gz + arm.u]; arm.gripTarget = 0.9; arm.stiff = 90; }
      }
    });
    let moving = false;
    for (const arm of arms) {
      // Near the corner the hand locks on in a few frames; from further away it closes in more gently, so it never jumps.
      const near = Math.hypot(arm.target[0] - arm.hand[0], arm.target[1] - arm.hand[1]) < 70;
      const dt = 1 / 60, K = arm.stiff, C = 2 * Math.sqrt(K);
      for (let k = 0; k < 2; k++) {
        arm.hv[k] += (K * (arm.target[k] - arm.hand[k]) - C * arm.hv[k]) * dt;
        arm.hand[k] += arm.hv[k] * dt;
        if (Math.abs(arm.hv[k]) > 0.4 || Math.abs(arm.target[k] - arm.hand[k]) > 0.4) moving = true;
      }
      // While it holds a section the hand is locked to the corner, however fast the page scrolls: a spring
      // would trail behind a fast wheel or trackpad. The lock closes over a few frames so the grab is not a snap.
      arm.lock = arm.held ? Math.min(1, (arm.lock || 0) + (near ? 0.34 : 0.07)) : 0;
      if (arm.lock > 0) for (let k = 0; k < 2; k++) { arm.hand[k] += (arm.target[k] - arm.hand[k]) * arm.lock; arm.hv[k] *= 1 - arm.lock; }
      const qt = ik(arm, arm.hand[0], arm.hand[1]), gain = 0.5 + 0.5 * arm.lock, lim = 0.09 + 0.6 * arm.lock;
      for (let k = 0; k < 2; k++) { const dq = qt[k] - arm.q[k]; arm.q[k] += Math.max(-lim, Math.min(lim, dq * gain)); if (Math.abs(dq) > 2e-3) moving = true; }
      arm.grip += (arm.gripTarget - arm.grip) * 0.15;
    }
    // The landing screen has its own arm; this one comes in as it scrolls away and then stays.
    draw(Math.max(0, Math.min(1, (y - H * 0.25) / (H * 0.35))));
    if (moving && !document.hidden) kick();
  }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }

  // Counter in the status bar: "03 / 07  WORK".
  function label() {
    if (!count) return;
    const tabs = [...document.querySelectorAll('.status-tabs a')];
    const i = Math.max(0, tabs.findIndex((a) => a.classList.contains('is-active')));
    const name = tabs[i] ? tabs[i].textContent.replace(/^\d+/, '') : '';
    count.textContent = `${String(i).padStart(2, '0')} / ${String(tabs.length - 1).padStart(2, '0')}  ${name}`;      // same numbers as the section headings; home is 00
  }
  new MutationObserver(label).observe(document.querySelector('.status-tabs'), { subtree: true, attributes: true, attributeFilter: ['class'] });
  label();

  window.addEventListener('scroll', kick, { passive: true });
  document.addEventListener('visibilitychange', kick);
  window.addEventListener('resize', measure);
  wide.addEventListener('change', measure);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
  window.addEventListener('load', measure);
  measure();
})();
