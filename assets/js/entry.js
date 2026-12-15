/* Front page: a band under the introduction that leads to the full site, with a small live torus
   (a path winding round it) beside links to the full site's sections. */
(() => {
  const root = document.documentElement;
  if (!('brief' in root.dataset)) return;
  const FULL = location.pathname + '?site';
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
  const about = document.getElementById('about');
  const items = [['About', 'about'], ['Research', 'publications'], ['Projects', 'work'], ['Experience', 'experience']];
  const band = el('nav', 'entry-band'); band.setAttribute('aria-label', 'The full site');
  const fig = el('a', 'entry-fig entry-fig-band'); fig.href = FULL; fig.setAttribute('aria-label', 'Open the full site');
  const c = el('canvas'); fig.appendChild(c); torus(c, 148);
  band.appendChild(fig);
  band.appendChild(el('div', 'entry-band-text', `<a class="entry-band-title" href="${FULL}">The full site <i>→</i></a><p>${items.map(([n, id]) => `<a href="${FULL}#${id}">${n}</a>`).join('')}</p>`));
  if (about) about.insertAdjacentElement('afterend', band);

  // A torus drawn in cells, with a path that winds round it. The surface is drawn once; only the path moves.
  function torus(canvas, width) {
    const ctx = canvas.getContext('2d'), C = 4, W = Math.round((width || 216) / C) * C, H = Math.round(W * 0.76 / C) * C, cols = W / C, rows = H / C;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr; canvas.height = H * dpr; canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cs = getComputedStyle(root), mesh = cs.getPropertyValue('--field-mesh').trim() || '236,235,230', geo = cs.getPropertyValue('--field-geo').trim() || '79,224,138';
    const day = root.dataset.theme === 'day';
    const R = 1, r = 0.4, S = W * 0.305, tilt = 0.82, ct = Math.cos(tilt), st = Math.sin(tilt), spin = 0.5, cp = Math.cos(spin), sp = Math.sin(spin);
    const P = (u, w, o) => {                       // point and normal on the torus, turned and tilted toward the viewer
      const cu = Math.cos(u), su = Math.sin(u), cw = Math.cos(w), sw = Math.sin(w);
      let x = (R + r * cw) * cu, y = (R + r * cw) * su, z = r * sw, nx = cw * cu, ny = cw * su, nz = sw;
      let t = x * cp - y * sp; y = x * sp + y * cp; x = t; t = nx * cp - ny * sp; ny = nx * sp + ny * cp; nx = t;
      o[0] = x; o[1] = y * ct - z * st; o[2] = y * st + z * ct;
      o[3] = nx; o[4] = ny * ct - nz * st; o[5] = ny * st + nz * ct;
    };
    const depth = new Float32Array(cols * rows).fill(-1e9), val = new Float32Array(cols * rows).fill(-1), o = new Float32Array(6);
    const cellOf = () => { const i = Math.floor((W / 2 + o[0] * S) / C), j = Math.floor((H / 2 - o[1] * S) / C); return i < 0 || j < 0 || i >= cols || j >= rows ? -1 : j * cols + i; };
    for (let a = 0; a < 420; a++) for (let b = 0; b < 150; b++) {
      P(a / 420 * 2 * Math.PI, b / 150 * 2 * Math.PI, o);
      const k = cellOf(); if (k < 0 || o[2] <= depth[k]) continue;
      depth[k] = o[2]; val[k] = Math.max(0, Math.min(1, -0.4 * o[3] + 0.55 * o[4] + 0.72 * o[5]));
    }
    const hash = (k) => { let h = Math.imul(k + 1, 0x9E3779B1); h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 12; return ((h >>> 0) % 1000) / 1000; };
    const LV = day ? [0.72, 0.58, 0.45, 0.32] : [0.16, 0.32, 0.55, 0.85];
    const N = 260, trail = [];
    let t = 0, last = 0;
    function draw(now) {
      const dt = last ? Math.min(60, now - last) / 1000 : 0; last = now; t += dt * 1.5;
      ctx.clearRect(0, 0, W, H);
      for (let lv = 0; lv < 4; lv++) {
        ctx.fillStyle = `rgba(${mesh},${LV[lv]})`;
        for (let k = 0; k < val.length; k++) if (val[k] >= 0 && Math.min(3, Math.floor(val[k] * 4)) === lv && hash(k) < 0.8) ctx.fillRect((k % cols) * C + 0.5, Math.floor(k / cols) * C + 0.5, C - 1, C - 1);
      }
      P(t, t * 1.6180339, o);
      const k = cellOf();
      trail.push(k >= 0 && o[2] >= depth[k] - 0.12 ? k : -1); if (trail.length > N) trail.shift();
      for (let i = 0; i < trail.length; i++) {
        if (trail[i] < 0) continue;
        ctx.fillStyle = `rgba(${geo},${(0.25 + 0.75 * i / trail.length).toFixed(2)})`;
        ctx.fillRect((trail[i] % cols) * C + 0.5, Math.floor(trail[i] / cols) * C + 0.5, C - 1, C - 1);
      }
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  }
})();
