/* How the figures are drawn. Every figure lights square cells of a screen grid: 4 px cells on wide screens, 3 px on narrow ones.
   A robot is drawn solid, shaded in four levels. A manifold starts as scattered samples and fills in where the robot's
   motion has been, keeping its shading. */
window.FIG = (() => {
  const S = { cell: 4, narrow: 3 };
  const X = (k, cols, C) => (k % cols) * C, Y = (k, cols, C) => Math.floor(k / cols) * C;
  const gap = (C) => (C >= 7 ? 1.5 : 1);
  // A fixed random number in [0, 1) for a cell.
  const hash = (k, s) => { let h = Math.imul(k + 1, 0x9E3779B1) ^ Math.imul((s | 0) + 7, 0x85EBCA6B); h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 12; return ((h >>> 0) % 100000) / 100000; };
  function rect(ctx, k, cols, C) {                      // one cell of a line, a path or a mark
    if (k < 0) return;
    const g = gap(C);
    ctx.fillRect(X(k, cols, C) + g / 2, Y(k, cols, C) + g / 2, C - g, C - g);
  }
  function mark(ctx, k, cols, C) {                      // the bright marker for "the pose now"
    if (k < 0) return;
    if (C >= 7) { rect(ctx, k, cols, C); return; }
    if (C >= 4) { for (const o of [0, -1, 1, -cols, cols]) rect(ctx, k + o, cols, C); return; }
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) rect(ctx, k + i + j * cols, cols, C);
  }
  // A shaded surface. vb: brightness per cell (−1 = empty). surf: true for a manifold, false for a robot.
  // ev: for a manifold, how much each cell has been seen (0…1); a cell is drawn with that chance.
  function cells(ctx, vb, cols, C, ink, LEVELS, scale, day, surf, ev) {
    const n = vb.length, g = gap(C);
    for (let level = 0; level < 4; level++) {
      ctx.fillStyle = `rgba(${ink}, ${LEVELS[level] * scale})`;
      for (let k = 0; k < n; k++) {
        if (vb[k] < 0 || Math.min(3, Math.floor(vb[k] * 4)) !== level) continue;
        if (surf && hash(k, 0) >= (ev ? ev[k] : 1)) continue;
        ctx.fillRect(X(k, cols, C) + g / 2, Y(k, cols, C) + g / 2, C - g, C - g);
      }
    }
  }
  // The lit cell of vb closest to a point on the canvas, and how far away it is (px).
  function nearest(vb, cols, C, x, y) {
    let best = -1, bd = Infinity;
    for (let k = 0; k < vb.length; k++) {
      if (vb[k] < 0) continue;
      const dx = X(k, cols, C) + C / 2 - x, dy = Y(k, cols, C) + C / 2 - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = k; }
    }
    return [best, Math.sqrt(bd)];
  }
  // Touch: a finger put down on a manifold (or just beside it) holds it until it is lifted, and the page stays still;
  // anywhere else on the figure the page scrolls as usual. pick(x, y) gives [cell, distance]; move(cell) runs for
  // every position of the finger, which may slide off the edge: the closest cell counts. Listeners sit on the canvas,
  // so they go away with it when the figure is switched.
  const REACH = 14;
  function drag(canvas, pick, move, end) {
    let id = null;
    const at = (t) => { const r = canvas.getBoundingClientRect(); return pick(t.clientX - r.left, t.clientY - r.top); };
    const mine = (e) => [...e.changedTouches].find((t) => t.identifier === id);
    canvas.addEventListener('touchstart', (e) => {
      if (id !== null || e.touches.length > 1) return;
      const t = e.changedTouches[0], [k, d] = at(t);
      if (k < 0 || d > REACH) return;
      e.preventDefault(); id = t.identifier; move(k);
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      if (id === null) return;
      e.preventDefault();
      const t = mine(e), k = t ? at(t)[0] : -1;
      if (k >= 0) move(k);
    }, { passive: false });
    const up = (e) => { if (id !== null && mine(e)) { id = null; end(); } };
    canvas.addEventListener('touchend', up); canvas.addEventListener('touchcancel', up);
  }
  // On touch screens, a line or two under the manifold saying what to do with it, until it has been done once.
  const coarse = matchMedia('(pointer: coarse)').matches;
  function hint(ctx, lines, x, y, ink, alpha, mono) {
    if (!coarse || alpha <= 0) return;
    ctx.font = `11px ${mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = `rgba(${ink}, ${0.8 * alpha})`;
    lines.forEach((s, i) => ctx.fillText(s.toUpperCase(), x, y + i * 16));
  }
  return { learn: true, cell: (wide) => (wide ? S.cell : S.narrow), dens: Math.max(1, Math.ceil(5 / S.cell)), rect, mark, cells, nearest, drag, hint };
})();
