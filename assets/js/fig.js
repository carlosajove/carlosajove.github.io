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
  return { learn: true, cell: (wide) => (wide ? S.cell : S.narrow), dens: Math.max(1, Math.ceil(5 / S.cell)), rect, mark, cells };
})();
