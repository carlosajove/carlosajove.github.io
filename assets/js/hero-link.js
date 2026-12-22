/* Landing figure: a robot arm and its configuration space, side by side.
   The arm has two turning joints here: the base (θ1) and the elbow (θ2). Every
   pose is one pair of angles, and a pair of angles is one point on a torus:
   θ1 runs around the ring, θ2 around the tube. The bright dot on the torus is
   the arm's current pose; the line it leaves is the arm's motion. Straight
   lines in (θ1, θ2) are geodesics of the flat torus, so the arm's steady drift
   winds around it.
   Point at the torus to choose a pose: the arm goes there by the shortest path.
   On a touch screen, drag a finger along the torus and the arm follows it.
   Both are drawn as square pixels on one fixed screen grid, like an LED panel. */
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
  if (caption) caption.textContent = 'A robot arm and its configuration space. Each point on the torus is one pose of the arm.';

  // Where the torus sits: beside the arm, around it, behind it, or above it (?link=side|behind|around|fat|waist|orbit|frame|ghost).
  const VARIANT = (new URLSearchParams(location.search).get('link') || 'side').toLowerCase();
  let upright = true, roll = 0;
  // Which robot stands next to the torus (?robot=arm|humanoid, and the switch under the figure).
  let mode = 'arm';   // the humanoid figure now lives in hero-geo.js
  // Iterations of "the torus around the arm". size: arm reach as a share of the screen height; ring and tube:
  // torus radii as shares of the reach and of the ring; height: of the ring's centre, in reaches (default: on the floor).
  const AROUND = {
    around: { size: 0.46, ay: 0.66, ring: 0.8, tube: 0.2 },                                  // wide thin ring on the floor
    fat:    { size: 0.5, ay: 0.7, ring: 0.52, tube: 0.42 },                                  // a doughnut the arm stands in
    waist:  { size: 0.52, ay: 0.8, ring: 0.4, tube: 0.36, height: 0.3 },                     // small ring at shoulder height
    orbit:  { size: 0.48, ay: 0.78, ring: 0.74, tube: 0.16, height: 0.55, roll: 0.42 },      // tilted, like a planet's ring
    frame:  { size: 0.36, ay: 0.74, ring: 0.95, tube: 0.2, height: 0.62, upright: true, turn: 0.3 },   // upright, the arm in the hole
    ghost:  { size: 0.46, ay: 0.66, ring: 0.8, tube: 0.3, sparse: true, dim: 0.34 },          // floor ring drawn as a sparse lattice
  };

  // ── Camera: looking down at about 35°. ──
  const EL = 0.62, SY = Math.sin(EL), CZ = Math.cos(EL);
  const V = [0, CZ, SY];                                   // towards the viewer
  const LIGHT = (() => { const l = [-0.55, 0.35, 0.75], n = Math.hypot(...l); return l.map((x) => x / n); })();
  const proj = (p) => [p[0], p[1] * SY - p[2] * CZ];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const add = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
  const TAU = Math.PI * 2;

  let W = 0, H = 0, CELL = 5, cols = 0, rows = 0;
  let arm = null, tor = null, labels = [];
  // Per-cell buffers: the torus is static, so it is rasterised once; the arm every frame.
  let tz = null, tv = null, tu = null, tw = null, te = null, az = null, av = null;

  // ── Arm: base yaw θ1, a fixed raised shoulder, elbow θ2, tool hanging straight down. ──
  const SHOULDER = 1.05;
  function armParts(th1, th2) {
    const u = arm.u, c0 = Math.cos(th1), s0 = Math.sin(th1);
    const r1 = arm.a * Math.cos(SHOULDER), z1 = arm.h0 + arm.a * Math.sin(SHOULDER);
    const r2 = r1 + arm.b * Math.cos(SHOULDER + th2), z2 = z1 + arm.b * Math.sin(SHOULDER + th2);
    const B = [arm.x, arm.y, 0], S = [arm.x, arm.y, arm.h0];
    const E = [arm.x + r1 * c0, arm.y + r1 * s0, z1], Wr = [arm.x + r2 * c0, arm.y + r2 * s0, z2];
    const n = [-s0, c0, 0], up = [0, 0, 1];
    const hub = (C, half, r) => ({ P: add(C, n, -half), Q: add(C, n, half), r1: r, r2: r });
    const F = add(Wr, up, -arm.tool * 0.55), top = add(F, up, -u * 0.35), low = add(F, up, -arm.tool), g = u * 0.55;
    arm.tip = low; arm.E = E; arm.dir = [c0, s0, 0];
    return [
      { P: B, Q: add(B, up, arm.h0 * 0.08), r1: u * 2.7, r2: u * 2.7 },
      { P: add(B, up, arm.h0 * 0.08), Q: add(S, up, -u * 1.5), r1: u * 1.75, r2: u * 1.5 },
      hub(S, u * 1.9, u * 1.75),
      { P: S, Q: E, r1: u * 1.2, r2: u * 0.95 },
      hub(E, u * 1.5, u * 1.3),
      { P: E, Q: Wr, r1: u * 0.9, r2: u * 0.66 },
      hub(Wr, u * 1.0, u * 0.82),
      { P: Wr, Q: F, r1: u * 0.36, r2: u * 0.36 },
      { P: F, Q: top, r1: u * 1.0, r2: u * 1.0 },
      { P: add(top, n, g), Q: add(low, n, g), r1: u * 0.24, r2: u * 0.2 },
      { P: add(top, n, -g), Q: add(low, n, -g), r1: u * 0.24, r2: u * 0.2 },
    ];
  }
  // ── Humanoid: a biped that walks round a circle on the floor. Its steps come from the model that walking
  //    controllers use in place of the whole robot: a point mass on a massless leg, pivoting over the stance
  //    foot (the linear inverted pendulum). With x the mass's position ahead of the foot, x'' = ω²·x.
  const G = { s: 0.21, w: 3.74, slow: 0.6 };          // step length (m), ω = √(g/h) (1/s), playback speed
  G.T = 1.6 / G.w; G.A = -G.s / 2; G.B = (G.s / 2) * (1 + Math.cosh(1.6)) / Math.sinh(1.6);   // the symmetric periodic step
  const gait = { t: 0, stance: 0, th: 2.2, x: 0, v: 0, prints: [], hist: [] };
  function stepGait(dt) {
    gait.t += dt * G.slow;
    if (gait.t >= G.T) { gait.t -= G.T; if (arm.feet) { gait.prints.push(arm.feet[gait.stance]); if (gait.prints.length > 16) gait.prints.shift(); } gait.stance = 1 - gait.stance; }
    const c = Math.cosh(G.w * gait.t), h = Math.sinh(G.w * gait.t);
    gait.x = G.A * c + G.B * h; gait.v = G.w * (G.A * h + G.B * c);
    gait.th += (gait.v * dt * G.slow * human.unit) / human.rho;
    gait.hist.push([gait.x, gait.v]); if (gait.hist.length > 26) gait.hist.shift();
  }
  let human = { unit: 1, rho: 1, R: 1 }, panel = null;
  function humanoidParts() {
    const R = human.R, th = gait.th, hd = th + Math.PI / 2;
    const f = [Math.cos(hd), Math.sin(hd), 0], l = [-Math.sin(hd), Math.cos(hd), 0], up = [0, 0, 1];
    const ox = arm.x + human.rho * Math.cos(th), oy = arm.y + human.rho * Math.sin(th);
    const at = (fw, lat, z) => [ox + f[0] * fw + l[0] * lat, oy + f[1] * fw + l[1] * lat, z];
    const hipH = R * 0.47, L1 = R * 0.25, L2 = R * 0.25, hw = R * 0.105, out = [], S = G.s * human.unit;
    const cyl = (P, Q, r1, r2) => out.push({ P, Q, r1, r2: r2 == null ? r1 : r2 });
    const hub = (C, half, r) => cyl(add(C, l, -half), add(C, l, half), r);
    // Feet relative to the pelvis: the stance foot stays put on the floor, the swing foot travels two half-steps.
    const u = gait.t / G.T, tau = u * u * (3 - 2 * u), stX = -gait.x * human.unit;
    const feet = [[stX, 0], [stX - S * Math.cos(Math.PI * tau), R * 0.09 * Math.sin(Math.PI * u)]];
    arm.feet = [];
    [1, -1].forEach((side, i) => {
      const [fx, fz] = feet[i === gait.stance ? 0 : 1], az0 = fz + R * 0.045;
      const vf = fx, vz = az0 - hipH, n = Math.hypot(vf, vz), d = Math.min(n, (L1 + L2) * 0.999), k = Math.sqrt(Math.max(0, L1 * L1 - d * d / 4));
      const kf = (vf / n) * d / 2 + (-vz / n) * k, kz = hipH + (vz / n) * d / 2 + (vf / n) * k;
      const hip = at(0, side * hw, hipH), knee = at(kf, side * hw, kz), ankle = at(fx, side * hw, az0);
      hub(hip, R * 0.03, R * 0.036); cyl(hip, knee, R * 0.03, R * 0.024);
      hub(knee, R * 0.026, R * 0.028); cyl(knee, ankle, R * 0.022, R * 0.017);
      hub(ankle, R * 0.024, R * 0.024);
      cyl(at(fx - R * 0.04, side * hw, fz + R * 0.016), at(fx + R * 0.085, side * hw, fz + R * 0.016), R * 0.026, R * 0.02);
      arm.feet.push(at(fx, side * hw, 0));
      // Each arm swings against the leg on its own side.
      const sw = 0.5 * fx / S, sh = at(0, side * R * 0.19, R * 0.8);
      const el = add(add(sh, f, -Math.sin(sw) * R * 0.16), up, -Math.cos(sw) * R * 0.16);
      const ha = add(add(el, f, -Math.sin(sw - 0.5) * R * 0.15), up, -Math.cos(sw - 0.5) * R * 0.15);
      hub(sh, R * 0.03, R * 0.04); cyl(sh, el, R * 0.028, R * 0.024); hub(el, R * 0.022, R * 0.026); cyl(el, ha, R * 0.022, R * 0.018);
    });
    cyl(at(0, -hw * 1.25, hipH + R * 0.01), at(0, hw * 1.25, hipH + R * 0.01), R * 0.05);            // pelvis
    cyl(at(0, 0, hipH + R * 0.04), at(0, 0, R * 0.62), R * 0.05, R * 0.075);                        // waist
    cyl(at(0, 0, R * 0.62), at(0, 0, R * 0.84), R * 0.085, R * 0.1);                                // chest
    cyl(at(0, -R * 0.19, R * 0.8), at(0, R * 0.19, R * 0.8), R * 0.032);                            // shoulder bar
    cyl(at(0, 0, R * 0.84), at(0, 0, R * 0.88), R * 0.03);                                          // neck
    cyl(at(-R * 0.01, 0, R * 0.88), at(-R * 0.01, 0, R * 0.96), R * 0.05, R * 0.045);               // head: a sensor block
    arm.com = at(0, 0, hipH + R * 0.08); arm.pivot = at(stX, 0, 0);
    return out;
  }
  function cellOf(p) {
    const q = proj(p), cx = Math.floor(q[0] / CELL), cy = Math.floor(q[1] / CELL);
    return cx < 0 || cy < 0 || cx >= cols || cy >= rows ? -1 : cy * cols + cx;
  }
  function plot(zb, vb, p, n) {
    if (dot(n, V) <= 0) return -1;
    const k = cellOf(p);
    if (k < 0) return -1;
    const d = dot(p, V);
    if (d <= zb[k]) return -1;
    zb[k] = d; const l = Math.max(0, dot(n, LIGHT)); vb[k] = Math.min(1, 0.1 + 0.9 * l * l);
    return k;
  }
  function rasterCylinder(c) {
    const d = norm([c.Q[0] - c.P[0], c.Q[1] - c.P[1], c.Q[2] - c.P[2]]);
    let a = cross(d, [0, 0, 1]); if (Math.hypot(...a) < 1e-4) a = [1, 0, 0]; a = norm(a);
    const b = cross(d, a), len = Math.hypot(c.Q[0] - c.P[0], c.Q[1] - c.P[1], c.Q[2] - c.P[2]);
    const sp = CELL * 0.55, nt = Math.max(1, Math.ceil(len / sp));
    for (let m = 0; m <= nt; m++) {
      const t = m / nt, r = c.r1 + (c.r2 - c.r1) * t, C = add(c.P, d, len * t), nth = Math.max(8, Math.ceil((TAU * r) / sp));
      for (let k = 0; k < nth; k++) {
        const th = (k / nth) * TAU, n = add(add([0, 0, 0], a, Math.cos(th)), b, Math.sin(th));
        plot(az, av, add(C, n, r), n);
      }
    }
    const front = dot(d, V) > 0, C = front ? c.Q : c.P, R0 = front ? c.r2 : c.r1, nrm = front ? d : [-d[0], -d[1], -d[2]];
    for (let r = R0; r > 0; r -= sp) {
      const nth = Math.max(6, Math.ceil((TAU * r) / sp));
      for (let k = 0; k < nth; k++) { const th = (k / nth) * TAU; plot(az, av, add(add(C, a, r * Math.cos(th)), b, r * Math.sin(th)), nrm); }
    }
    plot(az, av, C, nrm);
  }

  // ── Torus: θ1 around the ring, θ2 around the tube. ──
  // It stands upright, turned a little, so that the hole faces the viewer.
  let TURN = 0.75; const LEAN = -0.15, UP = [0, -SY, CZ];
  function stand(q) {
    if (!upright) {                                         // lying flat (its axis is the arm's base axis), perhaps tilted sideways
      const c = Math.cos(roll), n = Math.sin(roll);
      return [q[0] * c - q[2] * n, q[1], q[0] * n + q[2] * c];
    }
    const y1 = q[1] * Math.cos(LEAN) - q[2] * Math.sin(LEAN), z1 = q[1] * Math.sin(LEAN) + q[2] * Math.cos(LEAN);
    const a = q[0] * Math.cos(TURN) + z1 * Math.sin(TURN), c = -q[0] * Math.sin(TURN) + z1 * Math.cos(TURN);
    return [a + y1 * UP[0] + c * V[0], y1 * UP[1] + c * V[1], y1 * UP[2] + c * V[2]];   // right, up and towards the viewer
  }
  function torusPoint(u, v, lift) {
    const cv = Math.cos(v), sv = Math.sin(v), cu = Math.cos(u), su = Math.sin(u), r = tor.r + (lift || 0);
    const p = stand([(tor.R + r * cv) * cu, (tor.R + r * cv) * su, r * sv]);
    return [[tor.x + p[0], tor.y + p[1], tor.z + p[2]], stand([cv * cu, cv * su, sv])];
  }
  function rasterTorus() {
    tz.fill(-1e9); tv.fill(-1); tu.fill(0); tw.fill(0);
    const sp = CELL * 0.5, nv = Math.ceil((TAU * tor.r) / sp);
    for (let j = 0; j < nv; j++) {
      const v = (j / nv) * TAU, nu = Math.ceil((TAU * (tor.R + tor.r * Math.cos(v))) / sp);
      for (let i = 0; i < nu; i++) {
        const u = (i / nu) * TAU, [p, n] = torusPoint(u, v);
        const k = plot(tz, tv, p, n);
        if (k >= 0) { tu[k] = u; tw[k] = v; }
      }
    }
  }

  const START = 0.2;        // "learn" style: the share of the torus's cells that are lit before anything has been seen

  // ── Layout ──
  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const wide = matchMedia('(min-width: 900px)').matches;
    CELL = FIG.cell(wide);
    cols = Math.ceil(W / CELL); rows = Math.ceil(H / CELL);
    const n = cols * rows;
    tz = new Float32Array(n); tv = new Float32Array(n); tu = new Float32Array(n); tw = new Float32Array(n);
    az = new Float32Array(n); av = new Float32Array(n); te = new Float32Array(n);
    // Screen positions for the arm's base and the torus's centre; world y is chosen so that they land there.
    let ax, ay, R;
    upright = true; TURN = 0.75;
    const isHuman = mode === 'humanoid';
    const v = wide && !isHuman ? VARIANT : 'side';   // the humanoid always stands beside its figure
    if (!wide) {
      const text = document.querySelector('.hero-text');
      const free = text ? Math.max(200, text.getBoundingClientRect().top - r.top) : H * 0.5;
      canvas.style.setProperty('--fade', Math.round(free + 30) + 'px');
      R = Math.min(free * 0.5, W * 0.36); ax = W * 0.3; ay = free * 0.9;
      const TR = Math.min(free * 0.2, W * 0.15);
      tor = { x: W * 0.72, y: (free * 0.42) / SY, z: 0, R: TR, r: TR * 0.42 };
      labels = [];
    } else if (AROUND[v]) {               // the torus shares the arm's axis or frames it; see AROUND above
      const o = AROUND[v];
      R = Math.min(H * o.size, W * o.size * 0.42); ax = W * 0.6; ay = H * o.ay; upright = !!o.upright; roll = o.roll || 0;
      if (upright) TURN = o.turn;
      const TR = R * o.ring, tr = TR * o.tube;
      tor = { x: ax, y: ay / SY, z: o.height == null ? tr : R * o.height, R: TR, r: tr, dim: o.dim, sparse: o.sparse };
      labels = [['the arm, inside its configuration space', ax, 0]];
    } else {                              // side by side
      R = Math.min(H * 0.52, W * 0.215); ax = W * 0.455; ay = H * 0.8;
      const TR = Math.min(H * 0.18, W * 0.09), tx = W * 0.69, ty = H * 0.42;
      tor = { x: tx, y: ty / SY, z: 0, R: TR, r: TR * 0.42 };
      labels = [['configuration space', tx, ty + TR + tor.r + 22], ['', ax, ay + R * 0.04 * 4.6 * SY + 22]];
    }
    arm = { x: ax, y: ay / SY, R, u: R * 0.04, a: R * 0.55, b: R * 0.4, h0: R * 0.3, tool: R * 0.16 };
    rasterTorus();
    if (isHuman) {                        // the torus gives way to the pendulum's phase plane, in the same place
      const c = proj([tor.x, tor.y, tor.z]), half = (tor.R + tor.r) * 0.8;
      tv.fill(-1); tz.fill(-1e9);
      panel = { x: c[0] + half * 0.15, y: c[1], w: half, h: half * 0.8 };
      if (wide) { arm.x -= W * 0.035; arm.y -= (H * 0.06) / SY; }
      human = { R: arm.R * 1.12, unit: (arm.R * 1.12) / 1.4, rho: arm.R * 0.27 };
      labels = wide ? [['the pendulum\u2019s state', panel.x, panel.y + panel.h + 30], ['the humanoid, and the pendulum inside it', arm.x, Math.min(H - 84, arm.y * SY + human.rho * SY + human.R * 0.12 + 40)]] : [];
    }
    if (tor.sparse) for (let k = 0; k < tv.length; k++) if (tv[k] >= 0 && ((k % cols) + Math.floor(k / cols)) % 2) { tv[k] = -1; tz[k] = -1e9; }
    if (wide && labels.length === 1 && !isHuman) {    // one caption, under whichever of torus and arm reaches lowest
      let low = 0; for (let k = tv.length - 1; k >= 0; k--) if (tv[k] >= 0) { low = Math.floor(k / cols) * CELL; break; }
      labels[0][2] = Math.min(H - 84, Math.max(low, ay + arm.u * 4.6 * SY) + 22);
    }
    if (FIG.learn) for (let k = 0; k < n; k++) te[k] = START;   // scattered samples to begin with
  }

  // ── State: the pose (θ1, θ2), its history, and the pointer's choice. ──
  let th1 = 0.6, th2 = -0.9, target = null, held = false, hintA = 1, letGo = 0, trail = [], tips = [];
  const RATE = 0.3, SLOPE = 1.618;   // the idle drift is a straight line of irrational slope: it never closes up
  const wrap = (d) => d - TAU * Math.round(d / TAU);
  function step(dt) {
    if (mode === 'humanoid') { stepGait(dt); return; }
    if (held) hintA = Math.max(0, hintA - dt * 2);
    else if (letGo > 0 && (letGo -= dt) <= 0) target = null;      // a moment after the finger lifts, back to the drift
    if (target) {
      const du = wrap(target[0] - th1), dv = wrap(target[1] - th2), dist = Math.hypot(du, dv);
      if (dist > 1e-3) { const s = Math.min(dist, 2.6 * dt + dist * (held ? 12 : 3) * dt); th1 += (du / dist) * s; th2 += (dv / dist) * s; }
    } else { th1 += RATE * dt; th2 += RATE * SLOPE * dt; }
    if (FIG.learn) {                    // the torus is seen only where the pose has been: nearby cells gain samples and keep them
      const R2 = 0.8;
      for (let k = 0; k < tv.length; k++) {
        if (tv[k] < 0) continue;
        const du = wrap(tu[k] - th1), dv = wrap(tw[k] - th2), d2 = du * du + dv * dv;
        if (d2 < R2) te[k] = Math.min(1, te[k] + dt * 0.5 * (1 - d2 / R2));
      }
    }
    const last = trail[trail.length - 1];
    if (!last || Math.hypot(wrap(th1 - last[0]), wrap(th2 - last[1])) > 0.02) {
      trail.push([th1, th2]); if (trail.length > 300) trail.shift();
    }
  }

  // On the day theme the figures are ink on paper: shadows are dark, highlights are left almost blank.
  const DAY = document.documentElement.dataset.theme === 'day';
  const LEVELS = DAY ? [0.85, 0.6, 0.38, 0.2] : [0.2, 0.42, 0.68, 1];
  const cells = (vb, scale, surf) => FIG.cells(ctx, vb, cols, CELL, inkRGB, LEVELS, scale, DAY, surf, te);
  const fillCell = (k) => FIG.rect(ctx, k, cols, CELL);
  const cellAt = (x, y) => { const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); return cx < 0 || cy < 0 || cx >= cols || cy >= rows ? -1 : cy * cols + cx; };
  function line3(P, Q, n, fn) { for (let i = 0; i <= n; i++) { const k = cellOf(add(P, [Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]], i / n)); if (k >= 0) fn(k); } }
  function drawHuman() {
    az.fill(-1e9); av.fill(-1);
    for (const c of humanoidParts()) rasterCylinder(c);
    // Footprints: where it has stepped.
    gait.prints.forEach((p, i) => { ctx.fillStyle = `rgba(${inkRGB}, ${0.12 + 0.4 * (i / 16)})`; for (const o of [-0.5, 0.5]) { const k = cellOf([p[0] + o * CELL, p[1], 0]); if (k >= 0 && av[k] < 0) fillCell(k); } });
    cells(av, 0.8);
    // The pendulum inside the robot: stance foot, massless leg, point mass.
    ctx.fillStyle = `rgb(${inkRGB})`;
    line3(arm.pivot, arm.com, 80, fillCell);
    ctx.fillStyle = `rgb(${liveRGB})`;
    for (const p of [arm.com, arm.pivot]) { const k = cellOf(p); FIG.mark(ctx, k, cols, CELL); }
    // Its phase plane: position ahead of the foot (across) against speed (up).
    if (panel) {
      const X = 0.19, VM = 0.95, px = (x) => panel.x + (x / X) * panel.w, py = (v) => panel.y + panel.h - (v / VM) * 2 * panel.h;
      const dotAt = (x, v) => { const k = cellAt(px(x), py(v)); if (k >= 0) fillCell(k); };
      ctx.fillStyle = `rgba(${inkRGB}, 0.3)`;
      for (let i = 0; i <= 80; i++) { dotAt(-X + (2 * X * i) / 80, 0); dotAt(0, (VM * i) / 80); }
      // Every motion of the pendulum follows one of these curves; the two straight ones separate falling back from tipping over.
      for (const E of [-0.14, 0, 0.3, 0.52]) {
        ctx.fillStyle = `rgba(${inkRGB}, ${E === 0 ? 0.34 : 0.16})`;
        for (let i = 0; i <= 160; i++) { const x = -X + (2 * X * i) / 160, q = E + G.w * G.w * x * x; if (q >= 0 && Math.sqrt(q) <= VM) dotAt(x, Math.sqrt(q)); }
      }
      // One step of the walking gait, and the jump back when the other foot lands.
      const v0 = G.w * G.B, E0 = v0 * v0 - G.w * G.w * G.A * G.A;
      ctx.fillStyle = `rgba(${inkRGB}, 0.95)`;
      for (let i = 0; i <= 120; i++) { const x = G.A + (G.s * i) / 120; dotAt(x, Math.sqrt(E0 + G.w * G.w * x * x)); }
      ctx.fillStyle = `rgba(${inkRGB}, 0.5)`;
      for (let i = 0; i <= 10; i++) dotAt(G.A + (G.s * i) / 10, v0);
      ctx.fillStyle = `rgb(${liveRGB})`;
      const k = cellAt(px(gait.x), py(gait.v)); FIG.mark(ctx, k, cols, CELL);
    }
    ctx.font = `11px ${mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    labels.forEach(([text, x, y], i) => {
      ctx.fillStyle = `rgba(${inkRGB}, 0.5)`;
      ctx.fillText(text.toUpperCase().split('').join('\u200a'), x, y);
      ctx.fillStyle = `rgba(${inkRGB}, 0.8)`;
      const cm = Math.round(gait.x * 100);
      ctx.fillText(i ? `STEP ${(G.s * 100).toFixed(0)} CM   EVERY ${(G.T).toFixed(2)} S` : `AHEAD OF FOOT ${cm < 0 ? '\u2212' : '+'}${String(Math.abs(cm)).padStart(2, '0')} CM   SPEED ${gait.v.toFixed(2)} M/S`, x, y + 16);
    });
  }
  function draw() {
    ctx.clearRect(0, 0, W, H);
    if (mode === 'humanoid') { drawHuman(); return; }
    // The arm goes into its own buffer first; whichever of arm and torus is nearer wins each cell.
    az.fill(-1e9); av.fill(-1);
    for (const c of armParts(th1, th2)) rasterCylinder(c);
    for (let k = 0; k < av.length; k++) if (av[k] >= 0 && tv[k] >= 0 && tz[k] > az[k]) av[k] = -1;
    // Torus, dimmed so the path on it stands out.
    cells(tv, DAY ? 0.55 : tor.dim || 0.42, true);
    // The two circles through the current pose: turning only the base, or only the elbow.
    const onTorus = (u, v, lift) => { const [p] = torusPoint(u, v, lift), k = cellOf(p); return k >= 0 && dot(p, V) >= tz[k] - tor.r * 0.25 && !(av[k] >= 0 && az[k] > dot(p, V)) ? k : -1; };
    ctx.fillStyle = `rgba(${inkRGB}, ${DAY ? 0.95 : 0.5})`;
    for (let i = 0, N = 240 * FIG.dens; i < N; i++) {
      const t = (i / N) * TAU, k1 = onTorus(th1 + t, th2, 0.5), k2 = onTorus(th1, th2 + t, 0.5);
      if (k1 >= 0) fillCell(k1);
      if (k2 >= 0 && k2 !== k1) fillCell(k2);
    }
    // The path so far, where it is on the side facing the viewer.
    const seen = new Set();
    for (let i = trail.length - 1; i >= 0; i--) {
      ctx.fillStyle = `rgba(${liveRGB}, ${Math.pow(i / trail.length, 1.6)})`;   // green in both themes, fading out towards the oldest part
      for (let m = 0; m < FIG.dens; m++) {             // small cells need points between the recorded ones
        const b = trail[Math.max(0, i - 1)], f = m / FIG.dens;
        const k = onTorus(trail[i][0] + (b[0] - trail[i][0]) * f, trail[i][1] + (b[1] - trail[i][1]) * f, 0.5);
        if (k < 0 || seen.has(k)) continue;
        seen.add(k); fillCell(k);
      }
    }
    // The arm.
    cells(av, 1);
    // One dial per joint: a ring on the floor for the base, a ring around the elbow.
    const E = arm.E, d = arm.dir, rb = arm.u * 4.6, re = arm.u * 3.1;
    const basePt = (t) => [arm.x + rb * Math.cos(t), arm.y + rb * Math.sin(t), 0];
    const elbowPt = (t) => [E[0] + d[0] * re * Math.cos(t), E[1] + d[1] * re * Math.cos(t), E[2] + re * Math.sin(t)];
    ctx.fillStyle = `rgba(${inkRGB}, 0.4)`;
    for (let i = 0, N = 120 * FIG.dens; i < N; i++) {
      const t = (i / N) * TAU;
      for (const p of [basePt(t), elbowPt(t)]) { const k = cellOf(p); if (k >= 0 && av[k] < 0 && !(tv[k] >= 0 && tz[k] > dot(p, V))) fillCell(k); }
    }
    // Where the tool has been.
    tips.push(arm.tip); if (tips.length > 140) tips.shift();
    for (let i = 0; i < tips.length; i++) {
      const k = cellOf(tips[i]);
      if (k < 0 || av[k] >= 0) continue;
      ctx.fillStyle = `rgba(${liveRGB}, ${0.15 + 0.75 * (i / tips.length)})`; fillCell(k);   // green, like the path on the torus
    }
    const marks = [basePt(th1), elbowPt(SHOULDER + th2), arm.tip];
    // The current pose: green marks on the torus, on the two joint dials and on the tool.
    ctx.fillStyle = `rgb(${liveRGB})`;
    const mk = onTorus(th1, th2, 1);
    FIG.mark(ctx, mk, cols, CELL);
    for (const p of marks) { const k = cellOf(p); FIG.mark(ctx, k, cols, CELL); }
    if (!reduceMotion) FIG.hint(ctx, ['Drag on the torus', 'to move the arm'], tor.x, tor.y * SY + tor.R + tor.r + (labels.length ? 38 : 16), inkRGB, hintA, mono);
    // Labels and the pose readout.
    ctx.font = `11px ${mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const deg = (a) => String(Math.round((((a % TAU) + TAU) % TAU) * 180 / Math.PI)).padStart(3, '0');
    for (const [text, x, y] of labels) {
      ctx.fillStyle = `rgba(${inkRGB}, 0.5)`;
      ctx.fillText(text.toUpperCase().split('').join('\u200a'), x, y);
      ctx.fillStyle = `rgba(${inkRGB}, 0.8)`;
      // The numbers once, under the arm; under the torus, what to do with it.
      if (!/space/i.test(text)) ctx.fillText(`BASE ${deg(th1)}°   ELBOW ${deg(th2)}°`, x, y);      // the numbers once, under the arm
    }
  }

  // ── Loop, visibility, pointer ──
  let raf = 0, last = 0, visible = true;
  function frame(t) {
    raf = 0;
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
    step(dt); draw();
    if (visible && !document.hidden) raf = requestAnimationFrame(frame);
  }
  const start = () => { if (!raf && !reduceMotion) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  function still() { for (let i = 0; i < 700; i++) step(0.03); tips = []; draw(); }

  hero.addEventListener('pointermove', (e) => {
    if (reduceMotion || e.pointerType === 'touch') return;
    const r = canvas.getBoundingClientRect(), cx = Math.floor((e.clientX - r.left) / CELL), cy = Math.floor((e.clientY - r.top) / CELL);
    const k = cy * cols + cx;
    target = cx >= 0 && cy >= 0 && cx < cols && cy < rows && tv[k] >= 0 ? [tu[k], tw[k]] : null;
    hero.style.cursor = target ? 'crosshair' : '';
  });
  hero.addEventListener('pointerleave', (e) => { if (e.pointerType === 'touch') return; target = null; hero.style.cursor = ''; });
  if (!reduceMotion) FIG.drag(canvas, (x, y) => FIG.nearest(tv, cols, CELL, x, y),
    (k) => { held = true; letGo = 0; target = [tu[k], tw[k]]; },
    () => { held = false; letGo = 1.5; });

  new ResizeObserver(() => { resize(); if (reduceMotion) { trail = []; still(); } }).observe(canvas);
  new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; if (visible) start(); }).observe(canvas);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { resize(); if (reduceMotion) { trail = []; still(); } });
  resize();
  if (reduceMotion) still(); else { for (let i = 0; i < 260; i++) step(0.03); start(); }
})();
