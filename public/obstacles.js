// Obstacles du décor, en unités salle : cercles { x, y, r } ou rectangles { x0, y0, x1, y1 }.
// Utilisés pour les collisions du joueur (room.js) et la grille du calcul de chemin (pathfind.js).
// Module pur (sans DOM ni Three.js) : testable sous Node.
import { toUnits, METERS_PER_UNIT } from './shared.js';

/** Collecte d'obstacles décrits en mètres (repère 3D), stockés en unités salle. */
export function createObstacles() {
  const list = [];
  return {
    list,
    circle(x, z, r) { list.push({ x: toUnits(x), y: toUnits(z), r: r / METERS_PER_UNIT }); },
    rect(x0, z0, x1, z1) { list.push({ x0: toUnits(x0), y0: toUnits(z0), x1: toUnits(x1), y1: toUnits(z1) }); },
  };
}

/** Point de l'obstacle le plus proche de (x, y) : le centre pour un cercle, le point projeté pour un rectangle. */
function nearestPoint(o, x, y) {
  if (o.r !== undefined) return [o.x, o.y];
  return [Math.min(o.x1, Math.max(o.x0, x)), Math.min(o.y1, Math.max(o.y0, y))];
}

/** Distance de (x, y) au bord de l'obstacle (0 ou moins : dedans). */
export function distanceTo(o, x, y) {
  const [cx, cy] = nearestPoint(o, x, y);
  return Math.hypot(x - cx, y - cy) - (o.r ?? 0);
}

/**
 * Repousse le point p ({x, y}, modifié sur place) hors de l'obstacle gonflé de `radius`.
 * Un point au centre d'un rectangle sort par le bord le plus proche.
 */
export function pushOut(o, p, radius) {
  const [cx, cy] = nearestPoint(o, p.x, p.y);
  const dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy);
  const min = (o.r ?? 0) + radius;
  if (d >= min) return;
  if (d) {
    p.x = cx + (dx / d) * min;
    p.y = cy + (dy / d) * min;
  } else if (o.r !== undefined) {
    p.y = cy + min;
  } else {
    const exits = [[o.x0 - radius - p.x, 0], [o.x1 + radius - p.x, 0], [0, o.y0 - radius - p.y], [0, o.y1 + radius - p.y]];
    const [ex, ey] = exits.reduce((a, b) => (Math.hypot(...a) <= Math.hypot(...b) ? a : b));
    p.x += ex;
    p.y += ey;
  }
}
