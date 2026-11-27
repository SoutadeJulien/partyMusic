// Calcul du meilleur chemin (A*) sur une grille de navigation.
// Les obstacles sont « gonflés » du rayon du joueur : un chemin trouvé est toujours praticable.
// Le chemin brut (case par case) est ensuite lissé en lignes droites quand rien ne gêne.

export function createNavGrid(obstacles, bounds, radius, cell = 10) {
  const cols = Math.ceil((bounds.x1 - bounds.x0) / cell);
  const rows = Math.ceil((bounds.y1 - bounds.y0) / cell);
  const blocked = new Uint8Array(cols * rows);
  const margin = radius - 1;

  const hit = (x, y) => {
    if (x < bounds.x0 + margin || x > bounds.x1 - margin || y < bounds.y0 + margin || y > bounds.y1 - margin) return true;
    for (const o of obstacles) {
      if (o.r !== undefined) {
        if (Math.hypot(x - o.x, y - o.y) < o.r + margin) return true;
      } else if (x > o.x0 - margin && x < o.x1 + margin && y > o.y0 - margin && y < o.y1 + margin) {
        const cx = Math.min(o.x1, Math.max(o.x0, x)), cy = Math.min(o.y1, Math.max(o.y0, y));
        if (Math.hypot(x - cx, y - cy) < margin) return true;
      }
    }
    return false;
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) blocked[r * cols + c] = hit(bounds.x0 + (c + 0.5) * cell, bounds.y0 + (r + 0.5) * cell) ? 1 : 0;
  }

  const toCell = (x, y) => [
    Math.min(cols - 1, Math.max(0, Math.floor((x - bounds.x0) / cell))),
    Math.min(rows - 1, Math.max(0, Math.floor((y - bounds.y0) / cell))),
  ];
  const center = (c, r) => ({ x: bounds.x0 + (c + 0.5) * cell, y: bounds.y0 + (r + 0.5) * cell });
  const free = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && !blocked[r * cols + c];

  // case libre la plus proche (recherche en anneaux)
  function nearestFree(c, r, maxRing = 40) {
    if (free(c, r)) return [c, r];
    for (let k = 1; k <= maxRing; k++) {
      let best = null, bestD = Infinity;
      for (let dc = -k; dc <= k; dc++) {
        for (const dr of [-k, k]) for (const [a, b] of [[c + dc, r + dr], [c + dr, r + dc]]) {
          if (free(a, b)) { const d = Math.hypot(a - c, b - r); if (d < bestD) { bestD = d; best = [a, b]; } }
        }
      }
      if (best) return best;
    }
    return null;
  }

  // ligne droite praticable ?
  function lineFree(a, b) {
    const d = Math.hypot(b.x - a.x, b.y - a.y), n = Math.ceil(d / (cell / 3));
    for (let i = 1; i < n; i++) {
      const [c, r] = toCell(a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n);
      if (!free(c, r)) return false;
    }
    return true;
  }

  // tas binaire minimal pour A*
  function heap() {
    const a = [];
    return {
      get size() { return a.length; },
      push(n, f) {
        a.push([f, n]);
        let i = a.length - 1;
        while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
      },
      pop() {
        const top = a[0], last = a.pop();
        if (a.length) {
          a[0] = last;
          let i = 0;
          for (;;) {
            const l = 2 * i + 1, r = l + 1;
            let m = i;
            if (l < a.length && a[l][0] < a[m][0]) m = l;
            if (r < a.length && a[r][0] < a[m][0]) m = r;
            if (m === i) break;
            [a[m], a[i]] = [a[i], a[m]];
            i = m;
          }
        }
        return top[1];
      },
    };
  }

  const NEIGH = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

  /**
   * Chemin de (ax, ay) vers (bx, by), en unités salle.
   * @returns {{x:number,y:number}[] | null} points de passage (sans le départ), ou null si inaccessible
   */
  function find(ax, ay, bx, by) {
    const s = nearestFree(...toCell(ax, ay), 6);
    const g0 = nearestFree(...toCell(bx, by));
    if (!s || !g0) return null;
    const start = s[1] * cols + s[0], goal = g0[1] * cols + g0[0];
    const goalPt = free(...toCell(bx, by)) ? { x: bx, y: by } : center(...g0);
    if (start === goal) return [goalPt];
    if (lineFree({ x: ax, y: ay }, goalPt)) return [goalPt];

    const gScore = new Float32Array(cols * rows).fill(Infinity);
    const from = new Int32Array(cols * rows).fill(-1);
    const closed = new Uint8Array(cols * rows);
    const h = (i) => {
      const dx = Math.abs((i % cols) - g0[0]), dy = Math.abs(Math.floor(i / cols) - g0[1]);
      return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
    };
    const open = heap();
    gScore[start] = 0;
    open.push(start, h(start));
    let found = false;
    while (open.size) {
      const cur = open.pop();
      if (cur === goal) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const c = cur % cols, r = Math.floor(cur / cols);
      for (const [dc, dr, cost] of NEIGH) {
        const nc = c + dc, nr = r + dr;
        if (!free(nc, nr)) continue;
        if (dc && dr && (!free(c + dc, r) || !free(c, r + dr))) continue; // pas de coupe en diagonale contre un coin
        const ni = nr * cols + nc, g = gScore[cur] + cost;
        if (g < gScore[ni]) { gScore[ni] = g; from[ni] = cur; open.push(ni, g + h(ni)); }
      }
    }
    if (!found) return null;

    const cells = [];
    for (let i = goal; i !== -1 && i !== start; i = from[i]) cells.push(center(i % cols, Math.floor(i / cols)));
    cells.reverse();
    cells[cells.length - 1] = goalPt;
    // lissage : on saute les points intermédiaires tant que la ligne droite est libre
    const out = [];
    let anchor = { x: ax, y: ay }, k = 0;
    while (k < cells.length) {
      let j = cells.length - 1;
      while (j > k && !lineFree(anchor, cells[j])) j--;
      out.push(cells[j]);
      anchor = cells[j];
      k = j + 1;
    }
    return out;
  }

  return { find, blocked, cols, rows, cell };
}
