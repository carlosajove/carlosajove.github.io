/* Landing figure: a walking humanoid, the pendulum it walks as, and the energy of that pendulum.

   While a foot is on the ground the robot is a linear inverted pendulum over it: a ball (the body's mass) that
   stays at one height, on a rod to the standing foot. This is the model footstep planners use. Its state is two
   numbers: how far the body is ahead of that foot (x) and how fast it moves (v). The orbital energy
   E = v²/2 − ω²x²/2 over that plane is a saddle, and it does not change while the foot is down: the state slides
   along a level line, from one edge of the surface to the other. Then the other foot lands, x is measured from
   that foot, and the state starts again at the first edge. Where and when the foot lands sets the next energy.
     E > 0: the body passes over the foot every step: walking (forwards on one side, backwards on the other).
     E < 0: it falls back before passing over the foot and steps back: rocking.
     E = 0: the two diagonal lines. Landing a foot exactly there brings the body to rest over it (the capture point).
   Left alone the robot runs through a plan that visits all of this. Pointing at the surface picks the level line
   under the cursor: the robot keeps walking and gets to that energy with its next footsteps.
   On a touch screen, dragging a finger over the surface does the same.

   Everything is drawn as square pixels on one fixed screen grid, like an LED panel. */
(() => {
  const canvas = document.getElementById('field');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const hero = canvas.closest('.hero') || canvas.parentElement;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const css = getComputedStyle(document.documentElement);
  const inkRGB = (css.getPropertyValue('--field-mesh') || '227,232,236').trim();
  const liveRGB = (css.getPropertyValue('--field-geo') || '79,224,138').trim();
  const mono = (css.getPropertyValue('--mono') || 'monospace').trim();
  const caption = document.getElementById('field-caption-text');
  if (caption) caption.textContent = 'A walking humanoid, the pendulum it walks as, and the energy of that pendulum: each line on the saddle is one energy.';

  const TAU = Math.PI * 2;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const add = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const norm = (a) => { const n = len(a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };

  // World: x to the viewer's right, y up, z towards the viewer. The camera is turned a little and looks down.
  const YAW = 0.6, TILT = 0.42, cyw = Math.cos(YAW), syw = Math.sin(YAW), ct = Math.cos(TILT), st = Math.sin(TILT);
  const cam = (p) => { const x = p[0] * cyw + p[2] * syw, z = -p[0] * syw + p[2] * cyw; return [x, p[1] * ct - z * st, p[1] * st + z * ct]; };
  const LIGHT = norm([-0.5, 0.7, 0.6]);

  let W = 0, H = 0, CELL = 5, cols = 0, rows = 0, wide = true;
  let Rh = 300, rob = [0, 0], sph = [0, 0], RS = 100;     // robot height and feet, surface centre and half-width
  let rz = null, rv = null, sz = null, sv = null, pidx = null;

  // ── Cells ──
  const cellAt = (x, y) => { const i = Math.floor(x / CELL), j = Math.floor(y / CELL); return i < 0 || j < 0 || i >= cols || j >= rows ? -1 : j * cols + i; };
  const fillCell = (k) => FIG.rect(ctx, k, cols, CELL);
  const mark = (k) => FIG.mark(ctx, k, cols, CELL);
  // On the day theme the figures are ink on paper: shadows are dark, highlights are left almost blank.
  const DAY = document.documentElement.dataset.theme === 'day';
  const SURFK = DAY ? 0.55 : 1;      // surfaces are kept lighter than the lines drawn on them
  const LEVELS = DAY ? [0.85, 0.6, 0.38, 0.2] : [0.2, 0.42, 0.68, 1];
  const cells = (vb, scale) => FIG.cells(ctx, vb, cols, CELL, inkRGB, LEVELS, scale, DAY, vb === sv);
  function plot(zb, vb, org, v, n) {        // v, n already in camera space, relative to the screen point org
    if (n[2] <= 0) return -1;
    const k = cellAt(org[0] + v[0], org[1] - v[1]);
    if (k < 0 || v[2] <= zb[k]) return -1;
    const l = Math.max(0, dot(n, LIGHT));
    zb[k] = v[2]; vb[k] = Math.min(1, 0.12 + 0.88 * l * l);
    return k;
  }
  function rasterCylinder(c) {
    const d = norm(sub(c.Q, c.P));
    let a = cross(d, [0, 0, 1]); if (len(a) < 1e-4) a = [1, 0, 0]; a = norm(a);
    const b = cross(d, a), L = len(sub(c.Q, c.P)), sp = CELL * 0.55, nt = Math.max(1, Math.ceil(L / sp));
    for (let m = 0; m <= nt; m++) {
      const t = m / nt, r = c.r1 + (c.r2 - c.r1) * t, C = add(c.P, d, L * t), nth = Math.max(8, Math.ceil((TAU * r) / sp));
      for (let k = 0; k < nth; k++) { const th = (k / nth) * TAU, n = add(add([0, 0, 0], a, Math.cos(th)), b, Math.sin(th)); plot(rz, rv, rob, add(C, n, r), n); }
    }
    const front = d[2] > 0, C = front ? c.Q : c.P, R0 = front ? c.r2 : c.r1, nrm = front ? d : [-d[0], -d[1], -d[2]];
    for (let r = R0; r > 0; r -= sp) { const nth = Math.max(6, Math.ceil((TAU * r) / sp)); for (let k = 0; k < nth; k++) { const th = (k / nth) * TAU; plot(rz, rv, rob, add(add(C, a, r * Math.cos(th)), b, r * Math.sin(th)), nrm); } }
  }

  // ── The humanoid. feet: [left, right], each [forward, height] from the body; psi: the way it faces ──
  const STEP = 0.21, OMEGA = 3.74, STRIDE = 1.3;      // step length the arms swing to (m), the pendulum's rate (1/s), steps drawn this much longer
  function humanoid(feet, psi) {
    const R = Rh, out = [], cp = Math.cos(psi), sp = Math.sin(psi);
    const at = (fw, lat, up) => cam([fw * sp + lat * cp, up, fw * cp - lat * sp]);
    const side3 = cam([cp, 0, -sp]);
    const hipH = R * 0.47, L1 = R * 0.25, hw = R * 0.105, S = STEP * (R / 1.4);
    const cyl = (P, Q, r1, r2) => out.push({ P, Q, r1, r2: r2 == null ? r1 : r2 });
    const hub = (C, half, r) => cyl(add(C, side3, -half), add(C, side3, half), r);
    [1, -1].forEach((side, i) => {
      const [fx, fz] = feet[i], az0 = fz + R * 0.045;
      const vf = fx, vz = az0 - hipH, m = Math.hypot(vf, vz), d = Math.min(m, 2 * L1 * 0.999), k = Math.sqrt(Math.max(0, L1 * L1 - d * d / 4));
      const kf = (vf / m) * d / 2 + (-vz / m) * k, kz = hipH + (vz / m) * d / 2 + (vf / m) * k;
      const hip = at(0, side * hw, hipH), knee = at(kf, side * hw, kz), ankle = at(fx, side * hw, az0);
      hub(hip, R * 0.03, R * 0.036); cyl(hip, knee, R * 0.03, R * 0.024);
      hub(knee, R * 0.026, R * 0.028); cyl(knee, ankle, R * 0.022, R * 0.017);
      cyl(at(fx - R * 0.04, side * hw, fz + R * 0.016), at(fx + R * 0.085, side * hw, fz + R * 0.016), R * 0.026, R * 0.02);
      const sh = at(0, side * R * 0.19, R * 0.8);
      hub(sh, R * 0.03, R * 0.04);
      const sw = 0.5 * fx / S, el = at(-Math.sin(sw) * R * 0.16, side * R * 0.2, R * 0.8 - Math.cos(sw) * R * 0.16);
      const ha = at(-Math.sin(sw) * R * 0.16 - Math.sin(sw - 0.4) * R * 0.15, side * R * 0.2, R * 0.8 - Math.cos(sw) * R * 0.16 - Math.cos(sw - 0.4) * R * 0.15);
      cyl(sh, el, R * 0.028, R * 0.024); cyl(el, ha, R * 0.022, R * 0.018);
    });
    cyl(at(0, -hw * 1.25, hipH + R * 0.01), at(0, hw * 1.25, hipH + R * 0.01), R * 0.05);
    cyl(at(0, 0, hipH + R * 0.04), at(0, 0, R * 0.62), R * 0.05, R * 0.075);
    cyl(at(0, 0, R * 0.62), at(0, 0, R * 0.84), R * 0.085, R * 0.1);
    cyl(at(0, -R * 0.19, R * 0.8), at(0, R * 0.19, R * 0.8), R * 0.032);
    cyl(at(0, 0, R * 0.84), at(0, 0, R * 0.88), R * 0.03);
    cyl(at(0.01 * R, 0, R * 0.88), at(0.01 * R, 0, R * 0.96), R * 0.05, R * 0.045);
    return out;
  }
  const robCell = (v) => cellAt(rob[0] + v[0], rob[1] - v[1]);

  function text(lines, x, y) {
    ctx.font = `11px ${mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    lines.forEach((s, i) => { ctx.fillStyle = `rgba(${inkRGB}, ${i ? 0.8 : 0.5})`; ctx.fillText(i ? s : s.toUpperCase().split('').join(' '), x, y + i * 16); });
  }
  const pointer = { on: false, x: 0, y: 0 };
  let held = false, hintA = 1;

  // ── The surface: height is the orbital energy, over body positions up to SPAN from the foot (m) and speeds up to TOP (m/s) ──
  const SPAN = 0.16, TOP = 0.8, RATIO = (OMEGA * SPAN / TOP) ** 2, SPIN = 1.35, LEAN = 0.47;
  const height = (a, b) => 0.4 * (b * b - RATIO * a * a);
  const sheet = (a, b) => [RS * a, RS * height(a, b), RS * b];
  const c3 = Math.cos(LEAN), s3 = Math.sin(LEAN), cys = Math.cos(SPIN), sys = Math.sin(SPIN);
  const sheetView = (q) => { const x = q[0] * cys + q[2] * sys, z = -q[0] * sys + q[2] * cys; return [x, q[1] * c3 - z * s3, q[1] * s3 + z * c3]; };
  let grid = null;
  function buildSheet() {
    const N = 170, ab = [], pts = [], shade = [], e = 1e-3;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const a = -1 + 2 * i / N, b = -1 + 2 * j / N;
      const n = sheetView(norm([-(height(a + e, b) - height(a - e, b)) / (2 * e), 1, -(height(a, b + e) - height(a, b - e)) / (2 * e)]));
      const l = Math.max(0, n[2] < 0 ? -dot(n, LIGHT) : dot(n, LIGHT));   // lit on whichever side faces the viewer
      ab.push(a, b); pts.push(sheetView(sheet(a, b))); shade.push(0.05 + 0.62 * l * l);
    }
    grid = { ab, pts, shade };
  }
  const onSheet = (v) => cellAt(sph[0] + v[0], sph[1] - v[1]);
  function drawSheet() {
    sz.fill(-1e9); sv.fill(-1);
    for (let i = 0; i < grid.pts.length; i++) {
      const v = grid.pts[i], c = onSheet(v);
      if (c < 0) continue;
      if (v[2] > sz[c]) { sz[c] = v[2]; sv[c] = grid.shade[i]; pidx[c] = i; }
    }
    cells(sv, SURFK);
    ctx.fillStyle = `rgba(${inkRGB}, 0.4)`;                            // the edge of the surface, where it is not hidden
    for (let i = 0; i < 520; i++) {
      const t = i / 520, q = t * 4, e = q < 1 ? [2 * q - 1, -1] : q < 2 ? [1, 2 * (q - 1) - 1] : q < 3 ? [1 - 2 * (q - 2), 1] : [-1, 1 - 2 * (q - 3)];
      const v = sheetView(sheet(e[0], e[1])), c = onSheet(v);
      if (c >= 0 && v[2] >= sz[c] - CELL * 1.5) fillCell(c);
    }
  }
  // The floor moves under the robot: a lattice of dots and its last footprints.
  function drawWalker(pos, prints, feet, psi) {
    const g = Rh * 0.34, ox = ((pos[0] % g) + g) % g, oz = ((pos[1] % g) + g) % g, far = Rh * 1.25;
    for (let i = -4; i <= 5; i++) for (let j = -4; j <= 5; j++) {
      const x = i * g - ox, z = j * g - oz, r = Math.hypot(x, z);
      if (r > far) continue;
      const c = robCell(cam([x, 0, z])); if (c >= 0) { ctx.fillStyle = `rgba(${inkRGB}, ${0.22 * (1 - r / far)})`; fillCell(c); }
    }
    prints.forEach((p, i) => { const c = robCell(cam([p[0] - pos[0], 0, p[1] - pos[1]])); if (c >= 0) { ctx.fillStyle = `rgba(${inkRGB}, ${0.15 + 0.45 * (i / 16)})`; fillCell(c); fillCell(c + 1); } });
    rz.fill(-1e9); rv.fill(-1);
    for (const c of humanoid(feet, psi)) rasterCylinder(c);
    cells(rv, 0.8);                                      // a little dimmed, so that the pendulum reads in front of it
  }

  // ── The walk ──
  const XT = SPAN;                                  // a full step: the body goes from this far behind the standing foot to this far ahead (m)
  const hy = { x: -XT, v: 0, left: true, psi: 0.95, foot: null, pos: [0, 0], prints: [], trail: [], jump: 0, jA: [0, 0], jB: [0, 0], plan: 0, steps: 0, hold: 0, want: null, keep: 0, swap: 0, old: null };
  const hyE = (x, v) => 0.5 * v * v - 0.5 * OMEGA * OMEGA * x * x;
  hy.v = Math.sqrt(2 * 0.06 + OMEGA * OMEGA * XT * XT);
  const PLAN = [                                    // target energy, direction, footsteps to keep it (0: stop, then stand)
    [0.06, 1, 3], [0.12, 1, 4], [0.02, 1, 3], [0, 1, 0], [0.06, 1, 2], [-0.02, 1, 2], [-0.07, 1, 3], [0.05, -1, 3], [0.11, -1, 3], [0, -1, 0], [-0.03, 1, 2], [0.09, 1, 3],
  ];
  const goal = () => hy.want || PLAN[hy.plan];
  const nextPlan = () => { hy.plan = (hy.plan + 1) % PLAN.length; hy.steps = 0; hy.hold = 0; };
  const aim = (v) => { const [Et, dir] = goal(); return Et > 0 && Math.sign(v) !== dir ? -0.02 : Et; };     // to turn round, first fall back
  // When the other foot lands (the body td past the standing one) and how far ahead of the body, to get to the energy
  // wanted. To speed up, a full step with the foot placed closer in; to brake, the foot lands early, a full step ahead.
  const landAt = (E, want) => (want >= E - 1e-4 ? XT : Math.max(0.03, Math.sqrt(Math.max(0, 0.95 * XT * XT - 2 * (E - want) / (OMEGA * OMEGA)))));
  const placeFor = (v, want) => Math.max(0.03, Math.min(XT, Math.sqrt(Math.max(0, v * v - 2 * want)) / OMEGA));
  const lipm = (x, v, h) => { const w = OMEGA, ch = Math.cosh(w * h), sh = Math.sinh(w * h); return [x * ch + v / w * sh, x * w * sh + v * ch]; };
  function stand(unit) {                            // the body on the floor, x ahead of the standing foot
    const fx = Math.sin(hy.psi) * unit, fz = Math.cos(hy.psi) * unit;
    if (!hy.foot) hy.foot = [-hy.x * fx, -hy.x * fz];
    hy.pos = [hy.foot[0] + hy.x * fx, hy.foot[1] + hy.x * fz];
  }
  function step(dt) {
    const w = OMEGA, unit = (Rh / 1.4) * STRIDE;
    hy.jump = Math.max(0, hy.jump - dt * 2.5); hy.swap = Math.max(0, hy.swap - dt * 3.5);
    if (held) hintA = Math.max(0, hintA - dt * 2);
    const pk = pointer.on ? cellAt(pointer.x, pointer.y) : -1;
    if (pk >= 0 && sv[pk] >= 0) {                    // the level under the cursor, within what the robot can walk at
      const b = grid.ab[pidx[pk] * 2 + 1], e = Math.max(-0.1, Math.min(0.13, hyE(grid.ab[pidx[pk] * 2] * SPAN, b * TOP)));
      hy.want = [Math.abs(e) < 0.008 ? 0 : e, b < 0 ? -1 : 1, 0]; hy.keep = 4;
    } else if (hy.want && (hy.keep -= dt) <= 0) { hy.want = null; hy.plan = hy.steps = hy.hold = 0; }      // a while after the cursor leaves, back to the plan
    const [Et, dir] = goal();
    if (Math.abs(hy.v) < 0.03 && Math.abs(hy.x) < 0.012) {           // at rest over the foot
      if (Et === 0) { hy.x *= 0.9; hy.v *= 0.9; if (!hy.want && (hy.hold += dt) > 2.5) nextPlan(); }
      else { hy.x = (Et > 0 ? dir : 1) * 0.016; hy.v = 0; }   // lean the way it should go
    }
    const n4 = 4, h = dt * 0.8 / n4;
    for (let i = 0; i < n4; i++) {
      [hy.x, hy.v] = lipm(hy.x, hy.v, h);
      stand(unit);
      if (hy.x * hy.v > 0 && Math.abs(hy.x) >= landAt(hyE(hy.x, hy.v), aim(hy.v))) {                 // the other foot lands
        const n2 = goal()[2], s = placeFor(hy.v, aim(hy.v));
        const E0 = hyE(hy.x, hy.v); hy.jA = [hy.x / SPAN, hy.v / TOP]; hy.x = -Math.sign(hy.x) * s; hy.jB = [hy.x / SPAN, hy.v / TOP]; hy.jump = Math.abs(hyE(hy.x, hy.v) - E0) > 0.004 ? 1 : 0;   // the leap is drawn only when the step changes the energy
        hy.old = hy.foot; hy.swap = 1; hy.left = !hy.left;
        hy.foot = [hy.pos[0] - hy.x * unit * Math.sin(hy.psi), hy.pos[1] - hy.x * unit * Math.cos(hy.psi)];
        hy.prints.push(hy.foot.slice()); if (hy.prints.length > 16) hy.prints.shift();
        if (n2 > 0 && ++hy.steps >= n2) nextPlan();
      }
    }
    hy.trail.push([hy.x / SPAN, hy.v / TOP]); if (hy.trail.length > 150) hy.trail.shift();
  }
  function drawSaddle() {
    drawSheet();
    const { x, v, trail, jump, jA, jB, want } = hy, w = OMEGA, E = hyE(x, v);
    const pt = (a, b, lift) => { const q = sheet(a, b); if (lift) q[1] += lift; const p = sheetView(q); return [onSheet(p), p[2]]; };
    const vis = (a, b) => { const [c, z] = pt(a, b); return c >= 0 && z >= sz[c] - CELL * 1.5 ? c : -1; };
    function level(e, alpha, vs, xs, dash) {         // the level line E = e (vs, xs: only the half with that sign of v, of x)
      ctx.fillStyle = `rgba(${inkRGB}, ${alpha})`;
      for (const sb of vs ? [vs] : [-1, 1]) for (let i = 0; i <= 160; i++) {
        const a = -1 + 2 * i / 160; if (xs && a * xs < 0 || dash && i % 6 > 2) continue;
        const v2 = 2 * e + w * w * a * a * SPAN * SPAN; if (v2 < 0) continue;
        const b = sb * Math.sqrt(v2) / TOP; if (Math.abs(b) > 1) continue;
        const c = vis(a, b); if (c >= 0) fillCell(c);
      }
    }
    for (const e of [-0.12, -0.07, -0.03, 0.03, 0.07, 0.12]) level(e, 0.16);   // contour lines: the shape of the saddle
    level(0, 0.42);                                                        // the two lines of rest (capture point)
    level(E, 0.55, E > 0 ? Math.sign(v) || 1 : 0, E < 0 ? Math.sign(x) || 1 : 0);   // the orbit the state is on
    if (want) level(want[0], 1, want[0] > 0 ? want[1] : 0, 0, true);          // the level asked for
    if (jump > 0) for (let i = 1; i < 60; i++) if (i % 4 < 2) {           // the footstep: a leap above the surface
      const t = i / 60, c = pt(jA[0] + (jB[0] - jA[0]) * t, jA[1] + (jB[1] - jA[1]) * t, RS * 0.2 * Math.sin(Math.PI * t))[0];
      if (c >= 0) { ctx.fillStyle = `rgba(${inkRGB}, ${jump})`; fillCell(c); }
    }
    trail.forEach((p, i) => { const c = pt(p[0], p[1])[0]; if (c >= 0) { ctx.fillStyle = `rgba(${liveRGB}, ${0.1 + 0.8 * (i / trail.length)})`; fillCell(c); } });
    ctx.fillStyle = `rgb(${liveRGB})`; mark(pt(x / SPAN, v / TOP)[0]);
    if (!reduceMotion) FIG.hint(ctx, ['Drag on the surface', 'to change the walk'], sph[0], sph[1] + RS * 0.95 + (wide ? 46 : 16), inkRGB, hintA, mono);
    if (wide) text(['orbital energy'], sph[0], sph[1] + RS * 0.95 + 30);
  }
  function drawWalk() {
    const w = OMEGA, E = hyE(hy.x, hy.v);
    drawSaddle();
    // The robot: the stance foot is x behind the body; the swing foot heads for where the next foot will land.
    const want = aim(hy.v), td = landAt(E, want), sp = placeFor(Math.sqrt(Math.max(0, 2 * E + w * w * td * td)), want), q = Math.max(-1, Math.min(1, hy.x / td));
    const unit = (Rh / 1.4) * STRIDE;
    const st0 = [-hy.x * unit, 0];
    const sw = [q * sp * unit, Rh * 0.07 * Math.min(1, Math.abs(hy.v) / 0.2) * (1 - q * q)];
    drawWalker(hy.pos, hy.prints, hy.left ? [st0, sw] : [sw, st0], hy.psi);
    // The pendulum itself, over the robot: a rod from the standing foot to the body's mass, a ball that stays at one height.
    const sp1 = Math.sin(hy.psi), cp1 = Math.cos(hy.psi), side = (hy.left ? 1 : -1) * Rh * 0.105;
    const spot = (fw, lat, y) => { const v = cam([fw * sp1 + lat * cp1, y, fw * cp1 - lat * sp1]); return [Math.floor((rob[0] + v[0]) / CELL), Math.floor((rob[1] - v[1]) / CELL)]; };
    const [bx, by] = spot(0, 0, Rh * 0.54), [gx, gy] = spot(-hy.x * unit, side, Rh * 0.02), br = Math.max(2.3, Rh * 0.05 / CELL), bn = Math.ceil(br);
    const cut = (i, j) => ctx.clearRect(i * CELL, j * CELL, CELL, CELL), put = (i, j) => { if (i >= 0 && j >= 0 && i < cols && j < rows) fillCell(j * cols + i); };
    const rod = []; for (let j = by; j <= gy; j++) rod.push([Math.round(bx + (gx - bx) * (j - by) / Math.max(1, gy - by)), j]);     // one cell per row: an even line
    if (hy.swap > 0 && hy.old) {               // the rod of the last step, fading as the new one takes over
      const f = (hy.old[0] - hy.pos[0]) * sp1 + (hy.old[1] - hy.pos[1]) * cp1, [ox, oy] = spot(f, -side, Rh * 0.02);
      ctx.fillStyle = `rgba(${liveRGB}, ${0.5 * hy.swap})`;
      for (let j = by; j <= oy; j++) { const i = Math.round(bx + (ox - bx) * (j - by) / Math.max(1, oy - by)); cut(i, j); put(i, j); }
    }
    for (const [i, j] of rod) cut(i, j);
    ctx.fillStyle = `rgba(${liveRGB}, 0.8)`;
    for (const [i, j] of rod) put(i, j);
    for (let j = -bn; j <= bn; j++) for (let i = -bn; i <= bn; i++) {
      if (i * i + j * j > br * br) continue;
      cut(bx + i, by + j);
      const l = Math.max(0, Math.min(1, (-i - j) / br * 0.5 + 0.6));                               // lit from the upper left
      ctx.fillStyle = `rgba(${DAY ? liveRGB : inkRGB}, ${DAY ? 1 - 0.4 * l : 0.55 + 0.45 * l})`;       // white; green on the day theme, where ink would be lost against the robot
      put(bx + i, by + j);
    }
    if (!wide) return;
    const regime = E > 0.004 ? (hy.v < 0 ? 'WALKING BACKWARDS' : 'WALKING') : E < -0.004 ? 'ROCKING' : Math.abs(hy.v) < 0.03 ? 'AT REST OVER THE FOOT' : 'STOPPING';
    text(['', regime], rob[0], H - 96);
  }

  // ── Layout and loop ──
  function resize() {
    const r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    wide = matchMedia('(min-width: 900px)').matches;
    CELL = FIG.cell(wide); cols = Math.ceil(W / CELL); rows = Math.ceil(H / CELL);
    const n = cols * rows;
    rz = new Float32Array(n); rv = new Float32Array(n); sz = new Float32Array(n); sv = new Float32Array(n); pidx = new Int32Array(n);
    if (wide) {
      Rh = Math.min(H * 0.4, W * 0.19); rob = [W * 0.44, H * 0.7];
      RS = Math.min(H * 0.22, W * 0.105); sph = [W * 0.69, H * 0.36];
    } else {
      const t = document.querySelector('.hero-text'), free = t ? Math.max(220, t.getBoundingClientRect().top - r.top) : H * 0.5;
      canvas.style.setProperty('--fade', Math.round(free + 30) + 'px');
      Rh = Math.min(free * 0.62, W * 0.5); rob = [W * 0.3, free * 0.9];
      RS = Math.min(free * 0.24, W * 0.2); sph = [W * 0.72, free * 0.42];
    }
    buildSheet();
  }
  function draw() { ctx.clearRect(0, 0, W, H); drawWalk(); }
  let raf = 0, last = 0, visible = true;
  function frame(t) {
    raf = 0;
    const dt = Math.max(0, Math.min(0.05, (t - last) / 1000 || 0.016)); last = t;
    step(dt); draw();
    if (visible && !document.hidden) raf = requestAnimationFrame(frame);
  }
  const start = () => { if (!raf && !reduceMotion) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const still = () => { for (let i = 0; i < 40; i++) step(0.03); draw(); };

  const place = (e) => { const r = canvas.getBoundingClientRect(); pointer.x = e.clientX - r.left; pointer.y = e.clientY - r.top; };
  hero.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    place(e); pointer.on = true;
    { const k = cellAt(pointer.x, pointer.y); hero.style.cursor = k >= 0 && sv[k] >= 0 ? 'crosshair' : ''; }
  });
  hero.addEventListener('pointerleave', (e) => { if (e.pointerType === 'touch') return; pointer.on = false; hero.style.cursor = ''; });
  if (!reduceMotion) FIG.drag(canvas, (x, y) => FIG.nearest(sv, cols, CELL, x, y),
    (k) => { held = pointer.on = true; pointer.x = (k % cols + 0.5) * CELL; pointer.y = (Math.floor(k / cols) + 0.5) * CELL; },
    () => { held = pointer.on = false; });

  new ResizeObserver(() => { resize(); if (reduceMotion) still(); }).observe(canvas);
  new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; if (visible) start(); }).observe(canvas);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { resize(); if (reduceMotion) still(); });
  resize();
  if (reduceMotion) still(); else start();
})();
