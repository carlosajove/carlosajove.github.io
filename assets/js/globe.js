/*
 * Wireframe globe in the style of a vector display.
 *
 * Orthographic projection of a graticule and the Natural Earth coastline
 * (window.COAST, from assets/data/coast.js). Routes between places are great
 * circles (slerp between the two unit vectors), the geodesics of the sphere,
 * lifted a little above the surface; a pulse runs along each in turn.
 *
 * Optional inputs, read once at start:
 *   window.GLOBE_PLACES = [{name, lat, lon, now?}, ...]
 *   window.GLOBE_ROUTES = [[fromName, toName], ...]
 * Plain 2D canvas, no libraries.
 */
(() => {
  const canvas = document.getElementById('globe');
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  canvas.style.touchAction = 'pan-y';
  canvas.style.cursor = 'grab';

  const D2R = Math.PI / 180;
  // Trial (?globe=, for that visit only): pixel = drawn in cells like the other figures; grid = pixel with the
  // graticule; shade = pixel on a shaded, sampled sphere. Anything else is the line drawing.
  const MODE = (new URLSearchParams(location.search).get('globe') || 'land');
  const PIX = /^(pixel|grid|shade|land|dots)$/.test(MODE) && !!window.FIG;
  const GC = +new URLSearchParams(location.search).get('gcell');   // trial: cell size of the globe, 3 to 8 px
  const C = GC >= 3 && GC <= 8 ? GC : 3;
  let cols = 0, rows = 0, meshBuf = new Float32Array(0), geoBuf = meshBuf;
  // Stands in for the canvas while lines are rasterised into a cell buffer.
  const ras = {
    x: 0, y: 0, v: 1, buf: null,
    moveTo(x, y) { this.x = x; this.y = y; },
    lineTo(x, y) {
      const x0 = this.x / C, y0 = this.y / C, dx = x / C - x0, dy = y / C - y0;
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 1.5));
      for (let i = 0; i <= n; i++) {
        const cx_ = Math.floor(x0 + dx * i / n), cy_ = Math.floor(y0 + dy * i / n);
        if (cx_ < 0 || cy_ < 0 || cx_ >= cols || cy_ >= rows) continue;
        const k = cy_ * cols + cx_;
        if (this.buf[k] < this.v) this.buf[k] = this.v;
      }
      this.x = x; this.y = y;
    },
  };
  let g = ctx;
  const hash = (k) => { let h = Math.imul(k + 1, 0x9E3779B1); h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 12; return ((h >>> 0) % 100000) / 100000; };
  const LV = [0.2, 0.4, 0.66, 0.95];
  const LAND = /^(land|dots)/.test(MODE);   // dots = the pixels belong to the globe (rows of latitude) and turn with it, instead of a fixed screen grid
  const DOTS = MODE === 'dots';
  let dots = new Float32Array(0);
  function buildDots() {
    const step = C / R, out = [];
    for (let la = -Math.PI / 2 + step / 2; la < Math.PI / 2; la += step) {
      const n = Math.max(1, Math.round(2 * Math.PI * Math.cos(la) / step)), v = Math.min(MH - 1, Math.floor((0.5 - la / Math.PI) * MH));
      for (let j = 0; j < n; j++) {
        const lo = ((j + 0.5) / n) * 2 * Math.PI - Math.PI;
        if (mask[v * MW + Math.min(MW - 1, Math.floor((lo / Math.PI + 1) * 0.5 * MW))]) out.push(Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la));
      }
    }
    dots = new Float32Array(out);
  }   // land (the default) = continents filled and shaded, empty sea; line = the old line drawing
  // Land mask on a longitude/latitude grid, filled once from the coastline rings.
  const MW = 1440, MH = 720;
  let mask = null;
  function buildMask() {
    const chains = [], rings = [];
    for (const l of (window.COAST || [])) {
      const n = l.length;
      if (n < 6) continue;
      if (Math.abs(l[0] - l[n - 2]) < 1e-6 && Math.abs(l[1] - l[n - 1]) < 1e-6) rings.push(l.slice()); else chains.push(l.slice());
    }
    const same = (a, i, b, j) => Math.abs(a[i] - b[j]) < 1e-6 && Math.abs(a[i + 1] - b[j + 1]) < 1e-6;
    const rev = (l) => { const o = []; for (let i = l.length - 2; i >= 0; i -= 2) o.push(l[i], l[i + 1]); return o; };
    while (chains.length) {                       // join open pieces end to end
      let c = chains.pop(), grew = true;
      while (grew && !same(c, 0, c, c.length - 2)) {
        grew = false;
        for (let k = 0; k < chains.length; k++) {
          const d = chains[k];
          if (same(c, c.length - 2, d, 0)) c = c.concat(d.slice(2));
          else if (same(c, c.length - 2, d, d.length - 2)) c = c.concat(rev(d).slice(2));
          else continue;
          chains.splice(k, 1); grew = true; break;
        }
      }
      const a = c[0], b = c[c.length - 2];
      if (Math.abs(a) > 179.9 && Math.abs(b) > 179.9 && a * b < 0) { const pole = c[1] < 0 ? -90 : 90; c.push(b, pole, a, pole); }   // runs round the globe: close it at the pole
      rings.push(c);
    }
    const m = document.createElement('canvas'); m.width = MW; m.height = MH;
    const mc = m.getContext('2d', { willReadFrequently: true });
    mc.fillStyle = '#fff'; mc.beginPath();
    for (const r of rings) {
      for (let i = 0; i < r.length; i += 2) { const x = (r[i] + 180) / 360 * MW, y = (90 - r[i + 1]) / 180 * MH; i ? mc.lineTo(x, y) : mc.moveTo(x, y); }
      mc.closePath();
    }
    mc.fill('evenodd');
    const d = mc.getImageData(0, 0, MW, MH).data;
    mask = new Uint8Array(MW * MH);
    for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4 + 3] > 127 ? 1 : 0;
  }
  if (PIX && LAND) buildMask();
  let landBuf = new Uint8Array(0);
  // The land is shaded in many small steps, so the light falls off smoothly instead of in bands.
  const NS = 24;
  const shadeA = (day, lv) => { const t = lv / (NS - 1); return (day ? 0.1 + 0.32 * t : 0.14 + 0.56 * t).toFixed(3); };
  const PLACES = (Array.isArray(window.GLOBE_PLACES) && window.GLOBE_PLACES.length ? window.GLOBE_PLACES : [
    { name: 'BARCELONA', lat: 41.39, lon: 2.17 },
    { name: 'AUSTIN', lat: 30.29, lon: -97.74 },
    { name: 'STOCKHOLM', lat: 59.35, lon: 18.07, now: true },
  ]).map((p) => ({
    name: String(p.name).toUpperCase(), lat: +p.lat, lon: +p.lon, now: !!p.now,
    wx: Math.cos(p.lat * D2R) * Math.cos(p.lon * D2R),
    wy: Math.cos(p.lat * D2R) * Math.sin(p.lon * D2R),
    wz: Math.sin(p.lat * D2R),
    sx: 0, sy: 0, z: 0, side: -1, w: 0, flash: 0,
  }));
  const ROUTE_NAMES = Array.isArray(window.GLOBE_ROUTES) ? window.GLOBE_ROUTES
    : [['BARCELONA', 'AUSTIN'], ['AUSTIN', 'BARCELONA'], ['BARCELONA', 'STOCKHOLM']];
  const byName = (n) => PLACES.find((p) => p.name === String(n).toUpperCase());

  // ---- Geometry, built once, stored as unit vectors (x, y, z triples) --------
  const pts = [];      // world coordinates
  const gratRanges = [], coastRanges = [];
  function pushLL(lat, lon) {
    const c = Math.cos(lat * D2R);
    pts.push(c * Math.cos(lon * D2R), c * Math.sin(lon * D2R), Math.sin(lat * D2R));
  }
  const GRAT = 15, GSTEP = 4;
  for (let lon = -180; lon < 180; lon += GRAT) {        // meridians
    const start = pts.length / 3;
    const lim = lon % 90 === 0 ? 90 : 75;               // keep the poles uncluttered
    for (let lat = -lim; lat <= lim + 1e-9; lat += lim === 90 ? 3 : 3.75) pushLL(lat, lon);
    gratRanges.push(start, pts.length / 3 - 1);
  }
  for (let lat = -75; lat <= 75; lat += GRAT) {         // parallels
    const start = pts.length / 3;
    for (let lon = -180; lon <= 180; lon += GSTEP) pushLL(lat, lon);
    gratRanges.push(start, pts.length / 3 - 1);
  }
  const coast = Array.isArray(window.COAST) ? window.COAST : [];
  for (const line of coast) {
    if (!line || line.length < 4) continue;
    const start = pts.length / 3;
    for (let i = 0; i + 1 < line.length; i += 2) pushLL(line[i + 1], line[i]);
    coastRanges.push(start, pts.length / 3 - 1);
  }
  const world = new Float32Array(pts);
  const view = new Float32Array(world.length);

  // Routes: great-circle arcs lifted by alt·sin(πt), with a small sideways
  // offset along a×b. a×b flips with direction, so a return trip takes the
  // other lane and both arcs stay visible.
  const ARC_N = 80;
  const routes = [];
  const pairCount = {};
  for (const r of ROUTE_NAMES) {
    const a = byName(r[0]), b = byName(r[1]);
    if (!a || !b || a === b) continue;
    const key = [a.name, b.name].sort().join('|');
    const k = pairCount[key] = (pairCount[key] || 0) + 1;
    const dot = Math.max(-1, Math.min(1, a.wx * b.wx + a.wy * b.wy + a.wz * b.wz));
    const om = Math.acos(dot), so = Math.sin(om) || 1e-6;
    let nx = a.wy * b.wz - a.wz * b.wy, ny = a.wz * b.wx - a.wx * b.wz, nz = a.wx * b.wy - a.wy * b.wx;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const alt = Math.min(0.15, 0.07 + 0.1 * om / (Math.PI / 2)) + 0.03 * (k - 1);
    const side = 0.03 * Math.min(1, om / 0.6);
    const w = new Float32Array((ARC_N + 1) * 3);
    for (let i = 0; i <= ARC_N; i++) {
      const t = i / ARC_N, s = Math.sin(Math.PI * t);
      const fa = Math.sin((1 - t) * om) / so, fb = Math.sin(t * om) / so;
      const lift = 1 + alt * s;
      w[i * 3] = (fa * a.wx + fb * b.wx) * lift + nx * side * s;
      w[i * 3 + 1] = (fa * a.wy + fb * b.wy) * lift + ny * side * s;
      w[i * 3 + 2] = (fa * a.wz + fb * b.wz) * lift + nz * side * s;
    }
    routes.push({ from: a, to: b, world: w, view: new Float32Array(w.length) });
  }

  // ---- Colours and size --------------------------------------------------
  let meshRGB = '236,235,230', geoRGB = '233,182,92', mono = 'ui-monospace, Menlo, monospace';
  let gratStyle = '', coastGlow = '', coastStyle = '', limbStyle = '', limbGlow = '';
  let arcStyle = '', arcActive = '', pulseStyle = '', pulseGlow = '', pulseTail = '', pulseMid = '', textStyle = '', leaderStyle = '';
  let markStyle = '', font = '';
  function readColours() {
    const cs = getComputedStyle(document.documentElement);
    meshRGB = cs.getPropertyValue('--field-mesh').trim() || '236,235,230';
    geoRGB = cs.getPropertyValue('--field-geo').trim() || '233,182,92';
    mono = cs.getPropertyValue('--mono').trim() || 'ui-monospace, Menlo, monospace';
    gratStyle = `rgba(${meshRGB},0.075)`;
    coastGlow = `rgba(${meshRGB},0.07)`;
    coastStyle = `rgba(${meshRGB},0.5)`;
    limbStyle = `rgba(${meshRGB},0.55)`;
    limbGlow = `rgba(${meshRGB},0.06)`;
    arcStyle = `rgba(${geoRGB},0.62)`;
    arcActive = `rgba(${geoRGB},0.85)`;
    pulseStyle = `rgba(${geoRGB},0.95)`;
    pulseGlow = `rgba(${geoRGB},0.16)`;
    pulseTail = `rgba(${geoRGB},0.45)`;
    pulseMid = `rgba(${geoRGB},0.7)`;
    textStyle = `rgba(${meshRGB},0.86)`;
    leaderStyle = `rgba(${meshRGB},0.4)`;
    markStyle = `rgb(${geoRGB})`;
    measureLabels();
  }

  let W = 0, H = 0, dpr = 1, cx = 0, cy = 0, R = 1, fs = 11;
  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    R = Math.max(10, Math.min(W, H) * 0.44);
    cx = W / 2; cy = H / 2;
    if (PIX) { cols = Math.ceil(W / C); rows = Math.ceil(H / C); meshBuf = new Float32Array(cols * rows); geoBuf = new Float32Array(cols * rows); landBuf = new Uint8Array(cols * rows); if (DOTS && mask) buildDots(); }
    fs = Math.max(10, Math.min(13, Math.round(R * 0.05)));
    measureLabels();
  }
  function measureLabels() {
    font = `${fs}px ${mono}`;
    ctx.font = font;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0.08em';
    for (const p of PLACES) p.w = ctx.measureText(p.name).width;
  }

  // ---- Projection --------------------------------------------------------
  // View centre (lon0, lat0) in degrees; rows of the world→view rotation.
  let m00 = 0, m01 = 0, m10 = 0, m11 = 0, m12 = 0, m20 = 0, m21 = 0, m22 = 0;
  function setView(lon0, lat0) {
    const sl = Math.sin(lon0 * D2R), cl = Math.cos(lon0 * D2R);
    const sp = Math.sin(lat0 * D2R), cp = Math.cos(lat0 * D2R);
    m00 = -sl; m01 = cl;                         // screen x (east)
    m10 = -cl * sp; m11 = -sl * sp; m12 = cp;    // screen y (north)
    m20 = cl * cp; m21 = sl * cp; m22 = sp;      // toward the viewer
  }
  function transform(src, dst) {
    for (let i = 0; i < src.length; i += 3) {
      const x = src[i], y = src[i + 1], z = src[i + 2];
      dst[i] = m00 * x + m01 * y;
      dst[i + 1] = m10 * x + m11 * y + m12 * z;
      dst[i + 2] = m20 * x + m21 * y + m22 * z;
    }
  }
  // A point is hidden when it is behind the sphere: on the far side and inside the disc.
  const visible = (x, y, z) => z >= 0 || x * x + y * y >= 1;

  // Horizon crossing between points i and j of buf, by bisection on the chord.
  let hx = 0, hy = 0;
  function crossing(buf, i, j, vi) {
    const ax = buf[i * 3], ay = buf[i * 3 + 1], az = buf[i * 3 + 2];
    const bx = buf[j * 3], by = buf[j * 3 + 1], bz = buf[j * 3 + 2];
    let lo = 0, hi = 1;
    for (let k = 0; k < 8; k++) {
      const m = (lo + hi) * 0.5;
      const v = visible(ax + (bx - ax) * m, ay + (by - ay) * m, az + (bz - az) * m);
      if (v === vi) lo = m; else hi = m;
    }
    const m = vi ? lo : hi;
    let x = ax + (bx - ax) * m, y = ay + (by - ay) * m;
    // Surface lines end exactly on the limb.
    const r2 = x * x + y * y;
    if (r2 > 0.9 && r2 < 1) { const s = 1 / Math.sqrt(r2); x *= s; y *= s; }
    hx = cx + R * x; hy = cy - R * y;
  }

  // Adds the visible parts of polyline buf[from..to] to the current path.
  function tracePath(buf, from, to) {
    let pv = false;
    for (let i = from; i <= to; i++) {
      const x = buf[i * 3], y = buf[i * 3 + 1], z = buf[i * 3 + 2];
      const v = visible(x, y, z);
      const sx = cx + R * x, sy = cy - R * y;
      if (i === from) { if (v) g.moveTo(sx, sy); }
      else if (v && pv) g.lineTo(sx, sy);
      else if (v) { crossing(buf, i - 1, i, false); g.moveTo(hx, hy); g.lineTo(sx, sy); }
      else if (pv) { crossing(buf, i - 1, i, true); g.lineTo(hx, hy); }
      pv = v;
    }
  }
  function traceRanges(ranges) {
    for (let k = 0; k < ranges.length; k += 2) tracePath(view, ranges[k], ranges[k + 1]);
  }

  // ---- Labels ------------------------------------------------------------
  // Each label sits at one of four diagonal sides of its marker; pick sides so
  // boxes do not overlap each other or other markers. The previous side wins ties.
  const SIDES = [[1, -1], [-1, -1], [1, 1], [-1, 1]];
  const boxes = new Float32Array(PLACES.length * 4);
  const ELB = 13, RUN = 7, GAP = 4;
  function labelBox(p, s, out, o) {
    const dx = SIDES[s][0], dy = SIDES[s][1];
    const ex = p.sx + dx * ELB, ey = p.sy + dy * ELB;
    const x0 = dx > 0 ? ex + RUN + GAP : ex - RUN - GAP - p.w;
    out[o] = x0 - 2; out[o + 1] = ey - fs * 0.65; out[o + 2] = x0 + p.w + 2; out[o + 3] = ey + fs * 0.65;
  }
  const tmpBox = new Float32Array(4);
  function overlap(a, o, b, q) {
    const w = Math.min(a[o + 2], b[q + 2]) - Math.max(a[o], b[q]);
    const h = Math.min(a[o + 3], b[q + 3]) - Math.max(a[o + 1], b[q + 1]);
    return w > 0 && h > 0 ? w * h : 0;
  }
  function placeLabels() {
    for (let i = 0; i < PLACES.length; i++) {
      const p = PLACES[i];
      if (p.z <= 0) { boxes[i * 4] = boxes[i * 4 + 2] = -1e4; continue; }
      let best = 0, bestScore = Infinity;
      for (let s = 0; s < 4; s++) {
        labelBox(p, s, tmpBox, 0);
        let score = s === p.side ? -1 : s * 0.1;
        for (let j = 0; j < i; j++) if (PLACES[j].z > 0) score += overlap(tmpBox, 0, boxes, j * 4) * 4;
        for (let j = 0; j < PLACES.length; j++) {
          const q = PLACES[j];
          if (j === i || q.z <= 0) continue;
          const mx = Math.max(0, Math.min(tmpBox[2], q.sx + 6) - Math.max(tmpBox[0], q.sx - 6));
          const my = Math.max(0, Math.min(tmpBox[3], q.sy + 6) - Math.max(tmpBox[1], q.sy - 6));
          score += mx * my * 4;
        }
        // stay inside the canvas
        score += Math.max(0, -tmpBox[0]) * 40 + Math.max(0, tmpBox[2] - W) * 40;
        score += Math.max(0, -tmpBox[1]) * 40 + Math.max(0, tmpBox[3] - H) * 40;
        if (score < bestScore) { bestScore = score; best = s; }
      }
      p.side = best;
      labelBox(p, best, boxes, i * 4);
    }
  }

  // ---- Drawing -----------------------------------------------------------
  function paint(buf, rgb) {
    for (let lv = 0; lv < 4; lv++) {
      ctx.fillStyle = `rgba(${rgb},${LV[lv]})`;
      for (let k = 0; k < buf.length; k++) {
        const v = buf[k];
        if (v > 0 && Math.min(3, Math.floor(v * 4)) === lv) ctx.fillRect((k % cols) * C + 0.5, Math.floor(k / cols) * C + 0.5, C - 1, C - 1);
      }
    }
  }
  function pixelScene(active, head) {
    meshBuf.fill(0); geoBuf.fill(0);
    g = ras; ras.buf = meshBuf;
    if (MODE === 'grid') { ras.v = 0.2; traceRanges(gratRanges); }
    ras.v = 0.6; ras.moveTo(cx + R, cy);
    for (let i = 1; i <= 240; i++) ras.lineTo(cx + R * Math.cos(i * Math.PI / 120), cy + R * Math.sin(i * Math.PI / 120));
    if (!LAND) { ras.v = 0.9; traceRanges(coastRanges); }
    ras.buf = geoBuf;
    for (let i = 0; i < routes.length; i++) { ras.v = i === active ? 0.6 : 0.45; tracePath(routes[i].view, 0, ARC_N); }
    let hk = -1;
    if (active >= 0) {
      const r = routes[active];
      const hi = Math.min(ARC_N, Math.ceil(head * ARC_N)), lo = Math.max(0, Math.floor((head - PULSE) * ARC_N));
      if (hi > lo) {
        ras.v = 1; tracePath(r.view, lo, hi);
        const v = r.view, h3 = hi * 3;
        if (head < 1 && visible(v[h3], v[h3 + 1], v[h3 + 2])) hk = Math.floor((cy - R * v[h3 + 1]) / C) * cols + Math.floor((cx + R * v[h3]) / C);
      }
    }
    g = ctx;
    if (DOTS) {
      const day = document.documentElement.dataset.theme === 'day';
      const q = C - 1;
      for (let lv = 0; lv < NS; lv++) {
        ctx.fillStyle = `rgba(${meshRGB},${shadeA(day, lv)})`;
        for (let i = 0; i < dots.length; i += 3) {
          const wx = dots[i], wy = dots[i + 1], wz = dots[i + 2];
          const z = m20 * wx + m21 * wy + m22 * wz;
          if (z < 0.06) continue;
          const x = m00 * wx + m01 * wy, y = m10 * wx + m11 * wy + m12 * wz;
          const lam = Math.max(0, Math.min(1, -0.45 * x + 0.55 * y + 0.7 * z));
          const l0 = Math.min(NS - 1, Math.floor(lam * NS));
          if ((day ? NS - 1 - l0 : l0) !== lv) continue;
          const e = q * Math.sqrt(Math.max(0.15, z));   // smaller toward the rim, where the rows crowd together, so it does not get darker there
          ctx.fillRect(cx + R * x - e / 2, cy - R * y - e / 2, e, e);
        }
      }
    } else if (LAND) {                           // continents: every cell of the disc is looked up on the land mask and shaded as a sphere
      const day = document.documentElement.dataset.theme === 'day';
      landBuf.fill(0);
      for (let k = 0; k < landBuf.length; k++) {
        const x = (((k % cols) + 0.5) * C - cx) / R, y = (cy - (Math.floor(k / cols) + 0.5) * C) / R, r2 = x * x + y * y;
        if (r2 >= 0.985) continue;
        const z = Math.sqrt(1 - r2);
        const wx = m00 * x + m10 * y + m20 * z, wy = m01 * x + m11 * y + m21 * z, wz = m12 * y + m22 * z;
        const u = Math.min(MW - 1, Math.floor((Math.atan2(wy, wx) / Math.PI + 1) * 0.5 * MW)), v = Math.min(MH - 1, Math.floor((0.5 - Math.asin(Math.max(-1, Math.min(1, wz))) / Math.PI) * MH));
        if (!mask[v * MW + u]) continue;
        const lam = Math.max(0, Math.min(1, -0.45 * x + 0.55 * y + 0.7 * z));
        const lv = Math.min(NS - 1, Math.floor(lam * NS));
        landBuf[k] = 1 + (day ? NS - 1 - lv : lv);
      }
      for (let lv = 0; lv < NS; lv++) {
        ctx.fillStyle = `rgba(${meshRGB},${shadeA(day, lv)})`;
        for (let k = 0; k < landBuf.length; k++) if (landBuf[k] === lv + 1 && !(geoBuf[k] > 0)) ctx.fillRect((k % cols) * C + 0.5, Math.floor(k / cols) * C + 0.5, C - 1, C - 1);
      }
    }
    if (MODE === 'shade') {                      // the sphere itself, as samples: denser and brighter toward the light
      for (let lv = 0; lv < 3; lv++) {
        ctx.fillStyle = `rgba(${meshRGB},${[0.07, 0.13, 0.2][lv]})`;
        for (let k = 0; k < meshBuf.length; k++) {
          if (meshBuf[k] > 0 || geoBuf[k] > 0 || (LAND && landBuf[k])) continue;
          const x = ((k % cols) + 0.5) * C - cx, y = cy - (Math.floor(k / cols) + 0.5) * C, r2 = (x * x + y * y) / (R * R);
          if (r2 >= 1) continue;
          const lam = Math.max(0, (-0.45 * x + 0.55 * y) / R + 0.7 * Math.sqrt(1 - r2));
          if (Math.min(2, Math.floor(lam * 3)) !== lv || hash(k) > 0.25 + 0.5 * lam) continue;
          ctx.fillRect((k % cols) * C + 0.5, Math.floor(k / cols) * C + 0.5, C - 1, C - 1);
        }
      }
    }
    if (LAND && !DOTS) for (let k = 0; k < meshBuf.length; k++) if (landBuf[k]) meshBuf[k] = 0;
    paint(meshBuf, meshRGB); paint(geoBuf, geoRGB);
    if (hk >= 0) { ctx.fillStyle = pulseStyle; FIG.mark(ctx, hk, cols, C); }
  }
  const TRAVEL = 2600, REST = 600, SLOT = TRAVEL + REST, PULSE = 0.24;
  function draw(t, animate) {
    ctx.clearRect(0, 0, W, H);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    transform(world, view);
    for (const r of routes) transform(r.world, r.view);
    for (const p of PLACES) {
      const x = m00 * p.wx + m01 * p.wy, y = m10 * p.wx + m11 * p.wy + m12 * p.wz;
      p.z = m20 * p.wx + m21 * p.wy + m22 * p.wz;
      p.sx = cx + R * x; p.sy = cy - R * y;
    }

    if (!PIX) {
    // graticule
    ctx.lineWidth = 1; ctx.strokeStyle = gratStyle;
    ctx.beginPath(); traceRanges(gratRanges); ctx.stroke();

    // limb
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.lineWidth = 5; ctx.strokeStyle = limbGlow; ctx.stroke();
    ctx.lineWidth = 1.1; ctx.strokeStyle = limbStyle; ctx.stroke();

    // coastline: a soft wide pass under a thin bright one, for the phosphor glow
    ctx.beginPath(); traceRanges(coastRanges);
    ctx.lineWidth = 3.2; ctx.strokeStyle = coastGlow; ctx.stroke();
    ctx.lineWidth = 0.9; ctx.strokeStyle = coastStyle; ctx.stroke();
    }

    // which route carries the pulse
    let active = -1, head = 0, arrive = -1;
    if (animate && routes.length) {
      const cyc = t % (routes.length * SLOT);
      active = Math.floor(cyc / SLOT);
      const u = Math.min(1, (cyc - active * SLOT) / TRAVEL);
      head = u * (1 + PULSE);
      if (head >= 1) arrive = (cyc - active * SLOT - TRAVEL / (1 + PULSE)) / 900;
    }

    // routes
    if (PIX) pixelScene(active, head);
    ctx.lineWidth = 1.6;
    for (let i = 0; i < routes.length && !PIX; i++) {
      ctx.strokeStyle = i === active ? arcActive : arcStyle;
      ctx.beginPath(); tracePath(routes[i].view, 0, ARC_N); ctx.stroke();
    }
    if (active >= 0) {
      const r = routes[active];
      const hi = Math.min(ARC_N, Math.ceil(head * ARC_N)), lo = Math.max(0, Math.floor((head - PULSE) * ARC_N));
      if (hi > lo && !PIX) {
        ctx.beginPath(); tracePath(r.view, lo, hi);
        ctx.lineWidth = 7; ctx.strokeStyle = pulseGlow; ctx.stroke();
        // tapered trail: dim tail, bright head
        const m1 = lo + Math.round((hi - lo) / 3), m2 = lo + Math.round((hi - lo) * 2 / 3);
        ctx.lineWidth = 1.4; ctx.strokeStyle = pulseTail;
        ctx.beginPath(); tracePath(r.view, lo, m1); ctx.stroke();
        ctx.lineWidth = 1.8; ctx.strokeStyle = pulseMid;
        ctx.beginPath(); tracePath(r.view, m1, m2); ctx.stroke();
        ctx.lineWidth = 2.4; ctx.strokeStyle = pulseStyle;
        ctx.beginPath(); tracePath(r.view, m2, hi); ctx.stroke();
        const v = r.view, h3 = hi * 3;
        if (head < 1 && visible(v[h3], v[h3 + 1], v[h3 + 2])) {
          ctx.fillStyle = pulseStyle;
          ctx.beginPath(); ctx.arc(cx + R * v[h3], cy - R * v[h3 + 1], 2.2, 0, Math.PI * 2); ctx.fill();
        }
      }
      for (const p of PLACES) p.flash = 0;
      if (arrive >= 0 && arrive < 1) r.to.flash = 1 - arrive;
    }

    // markers and labels
    placeLabels();
    ctx.font = font;
    ctx.textBaseline = 'middle';
    for (let i = 0; i < PLACES.length; i++) {
      const p = PLACES[i];
      if (p.z <= 0.02) continue;
      const a = Math.min(1, p.z / 0.18);
      ctx.globalAlpha = a;
      const sx = Math.round(p.sx) + 0.5, sy = Math.round(p.sy) + 0.5;

      if (p.now) {
        const k = animate ? (t % 2000) / 2000 : 0.45;
        ctx.globalAlpha = a * (1 - k) * 0.9;
        ctx.strokeStyle = markStyle; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(sx, sy, 4 + k * 13, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = a;
        const on = !animate || (t % 1000) < 620;
        if (on && !PIX) { ctx.fillStyle = markStyle; ctx.fillRect(sx - 2.5, sy - 2.5, 5, 5); }
      }
      if (p.flash > 0) {
        ctx.globalAlpha = a * p.flash * 0.8;
        ctx.strokeStyle = markStyle; ctx.lineWidth = 1;
        ctx.strokeRect(sx - 4 - (1 - p.flash) * 8, sy - 4 - (1 - p.flash) * 8, 8 + (1 - p.flash) * 16, 8 + (1 - p.flash) * 16);
        ctx.globalAlpha = a;
      }
      ctx.strokeStyle = markStyle; ctx.lineWidth = 1;
      if (PIX) { ctx.fillStyle = markStyle; FIG.mark(ctx, Math.floor(p.sy / C) * cols + Math.floor(p.sx / C), cols, C); }
      else ctx.strokeRect(sx - 3.5, sy - 3.5, 7, 7);

      // leader: diagonal out of the marker, then a short horizontal run
      const dx = SIDES[p.side][0], dy = SIDES[p.side][1];
      const ex = sx + dx * ELB, ey = sy + dy * ELB;
      ctx.strokeStyle = leaderStyle;
      ctx.beginPath();
      ctx.moveTo(sx + dx * 5, sy + dy * 5); ctx.lineTo(ex, ey); ctx.lineTo(ex + dx * RUN, ey);
      ctx.stroke();
      ctx.fillStyle = textStyle;
      ctx.textAlign = dx > 0 ? 'left' : 'right';
      ctx.fillText(p.name, ex + dx * (RUN + GAP), ey + 0.5);
    }
    ctx.globalAlpha = 1;
  }

  // ---- Motion ------------------------------------------------------------
  const STILL_LON = -35, STILL_LAT = 35, IDLE = 4000;
  const autoLon = (t) => -28 + 44 * Math.sin(t * (2 * Math.PI / 70000));
  const autoLat = (t) => 33 + 7 * Math.sin(t * (2 * Math.PI / 41000) + 0.7);
  const wrap = (d) => ((d + 540) % 360) - 180;
  const clampLat = (v) => Math.max(-60, Math.min(60, v));
  // Animation clock that only advances while running, so the auto path resumes where it left off.
  let clock = 0;
  let lon = reduceMotion ? STILL_LON : autoLon(0), lat = reduceMotion ? STILL_LAT : autoLat(0);
  let vLon = 0, vLat = 0, dragging = false, lastInput = -1e9;

  let lastT = 0;
  function step(t) {
    const dt = lastT ? Math.min(100, Math.max(0, t - lastT)) : 16.67;
    lastT = t;
    clock += dt;
    if (dragging) return;
    const now = performance.now();
    if (now - lastInput < IDLE) {
      lon += vLon * dt; lat = clampLat(lat + vLat * dt);
      const f = Math.pow(0.94, dt / 16.67); vLon *= f; vLat *= f;
    } else {
      const k = 1 - Math.pow(1 - 0.012, dt / 16.67);
      lon += wrap(autoLon(clock) - lon) * k;
      lat += (autoLat(clock) - lat) * k;
    }
    lon = wrap(lon);
  }

  let running = false, onScreen = true, raf = 0;
  function frame(t) {
    raf = 0;
    step(t); setView(lon, lat); draw(clock, true);
    if (running) raf = requestAnimationFrame(frame);
  }
  function start() {
    if (!running && onScreen && !document.hidden && !reduceMotion) { running = true; lastT = 0; raf = requestAnimationFrame(frame); }
  }
  function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
  function redraw() { setView(lon, lat); draw(clock, !reduceMotion); }
  let stillRaf = 0;
  function requestStill() {
    if (!stillRaf) stillRaf = requestAnimationFrame(() => { stillRaf = 0; redraw(); });
  }

  // ---- Pointer -----------------------------------------------------------
  let px = 0, py = 0, pt = 0, pid = -1;
  canvas.addEventListener('pointerdown', (e) => {
    if (pid !== -1 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    pid = e.pointerId; dragging = true;
    px = e.clientX; py = e.clientY; pt = e.timeStamp; vLon = vLat = 0;
    try { canvas.setPointerCapture(pid); } catch (_) { /* ignore */ }
    canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pid) return;
    const k = 57.3 / R * 0.9;                  // degrees per pixel
    const dx = e.clientX - px, dy = e.clientY - py, dt = Math.max(1, e.timeStamp - pt);
    lon = wrap(lon - dx * k); lat = clampLat(lat + dy * k);
    // smoothed velocity for the release
    vLon = vLon * 0.6 + (-dx * k / dt) * 0.4; vLat = vLat * 0.6 + (dy * k / dt) * 0.4;
    px = e.clientX; py = e.clientY; pt = e.timeStamp;
    lastInput = performance.now();
    if (!running) requestStill();
  });
  function release(e) {
    if (e.pointerId !== pid) return;
    pid = -1; dragging = false; lastInput = performance.now();
    if (e.timeStamp - pt > 80) vLon = vLat = 0;  // held still before letting go
    canvas.style.cursor = 'grab';
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  // ---- Lifecycle ---------------------------------------------------------
  new ResizeObserver(() => { resize(); redraw(); }).observe(canvas);
  new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; onScreen ? start() : stop(); }).observe(canvas);
  (function watchDensity() {
    matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener('change', () => { resize(); redraw(); watchDensity(); }, { once: true });
  })();
  document.addEventListener('visibilitychange', () => { document.hidden ? stop() : start(); });
  document.addEventListener('themechange', () => { readColours(); if (!running) redraw(); });

  resize(); readColours();
  if (reduceMotion) redraw(); else start();
})();
