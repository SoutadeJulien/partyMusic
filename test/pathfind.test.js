import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNavGrid } from '../public/pathfind.js';
import { createObstacles, distanceTo, pushOut } from '../public/obstacles.js';

const BOUNDS = { x0: 0, x1: 1000, y0: 0, y1: 1000 };
const R = 18;

/** Un mur vertical au milieu (x = 500), avec une porte entre y = 450 et y = 550. */
function wallWithDoor() {
  return [{ x0: 490, y0: 0, x1: 510, y1: 450 }, { x0: 490, y0: 550, x1: 510, y1: 1000 }];
}

test('ligne droite quand rien ne gêne', () => {
  const nav = createNavGrid([], BOUNDS, R);
  assert.deepEqual(nav.find(100, 100, 900, 900), [{ x: 900, y: 900 }]);
});

test('contourne un mur en passant par la porte, sans jamais traverser un obstacle', () => {
  const walls = wallWithDoor();
  const nav = createNavGrid(walls, BOUNDS, R);
  const path = nav.find(200, 100, 800, 100);
  assert.ok(path && path.length > 1);
  assert.deepEqual(path.at(-1), { x: 800, y: 100 });
  let prev = { x: 200, y: 100 };
  for (const p of path) {
    for (let k = 0; k <= 20; k++) { // échantillonne chaque segment
      const x = prev.x + ((p.x - prev.x) * k) / 20, y = prev.y + ((p.y - prev.y) * k) / 20;
      for (const w of walls) assert.ok(distanceTo(w, x, y) > 0, `point (${x}, ${y}) dans un mur`);
    }
    prev = p;
  }
  assert.ok(path.some((p) => p.y > 400 && p.y < 600), 'passe par la porte');
});

test('renvoie null quand la destination est inaccessible', () => {
  const closed = [{ x0: 490, y0: 0, x1: 510, y1: 1000 }];
  assert.equal(createNavGrid(closed, BOUNDS, R).find(200, 500, 800, 500), null);
});

test('obstacles décrits en mètres, stockés en unités salle', () => {
  const obs = createObstacles();
  obs.circle(0, 0, 1);
  obs.rect(-1, -1, 1, 1);
  assert.deepEqual(obs.list[0], { x: 500, y: 500, r: 50 });
  assert.deepEqual(obs.list[1], { x0: 450, y0: 450, x1: 550, y1: 550 });
});

test('repousse le joueur hors d’un cercle et d’un rectangle', () => {
  const p = { x: 105, y: 100 };
  pushOut({ x: 100, y: 100, r: 10 }, p, 5);
  assert.ok(Math.abs(Math.hypot(p.x - 100, p.y - 100) - 15) < 1e-9);

  const q = { x: 52, y: 10 }; // au centre du rectangle, plus près du bord droit
  pushOut({ x0: 0, y0: 0, x1: 60, y1: 20 }, q, 5);
  assert.deepEqual(q, { x: 65, y: 10 });

  const far = { x: 500, y: 500 };
  pushOut({ x: 0, y: 0, r: 10 }, far, 5);
  assert.deepEqual(far, { x: 500, y: 500 });
});
