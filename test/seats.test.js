import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../server/store.js';
import { createRoom } from '../server/room.js';
import { BOXES, BOX_SEAT_MAX, DEFAULT_BOX_THEMES, defaultLayout, layoutSeats, themeSeats } from '../public/shared.js';

test('on s’assied sur les fauteuils du décor d’un box ; changer de thème fait lever ceux qui y étaient', () => {
  const store = createStore(':memory:');
  const room = createRoom({ store });
  const b = DEFAULT_BOX_THEMES.indexOf('lounge');
  const center = { x: (BOXES[b].ux0 + BOXES[b].ux1) / 2, y: (BOXES[b].uy0 + BOXES[b].uy1) / 2 };
  const n = layoutSeats(defaultLayout(BOXES[b].side)).length, decor = themeSeats('lounge').length;
  const sofa = room.join('Canapé'), desk = room.join('Poste'), deco = room.join('Déco');
  for (const l of [sofa, desk, deco]) room.connectEvents(l, { write() {}, end() {}, writableEnded: false });

  assert.ok(room.takeSeat(sofa, b * BOX_SEAT_MAX + n));                 // premier fauteuil du décor
  assert.ok(room.takeSeat(desk, b * BOX_SEAT_MAX));                     // un poste de l'aménagement
  assert.equal(room.takeSeat(deco, b * BOX_SEAT_MAX + n + decor), false); // au-delà : pas de place

  room.move(deco, center);
  assert.ok(room.setBoxTheme(deco, { box: b, theme: 'office' }));       // pas de fauteuil dans ce décor
  assert.equal(sofa.seat, null);
  assert.equal(desk.seat, b * BOX_SEAT_MAX);                            // les postes, eux, restent
  assert.equal(room.takeSeat(sofa, b * BOX_SEAT_MAX + n), false);
  store.close();
});

test('enregistrer un aménagement : ceux dont la place n’a pas bougé restent assis (son numéro peut changer)', () => {
  const store = createStore(':memory:');
  const room = createRoom({ store });
  const b = 0;
  const center = { x: (BOXES[b].ux0 + BOXES[b].ux1) / 2, y: (BOXES[b].uy0 + BOXES[b].uy1) / 2 };
  const layout = defaultLayout(BOXES[b].side);
  const seats = layoutSeats(layout);
  const firstDesk = layout.items.findIndex((it) => it.k === 'desk');
  const desks = layout.items.filter((it) => it.k === 'desk').length;
  const gone = seats.length - desks, kept = gone + 1; // places des deux premiers postes (après la table et la chaise)
  const a = room.join('Retiré'), c = room.join('Resté'), edit = room.join('Archi');
  for (const l of [a, c, edit]) room.connectEvents(l, { write() {}, end() {}, writableEnded: false });
  assert.ok(room.takeSeat(a, b * BOX_SEAT_MAX + gone));
  assert.ok(room.takeSeat(c, b * BOX_SEAT_MAX + kept));

  room.move(edit, center);
  const next = { ...layout, items: layout.items.filter((_, i) => i !== firstDesk) }; // on enlève le premier poste
  assert.ok(room.setBoxLayout(edit, { box: b, layout: next }));
  assert.equal(a.seat, null);                         // son poste a disparu : il se lève
  assert.equal(c.seat, b * BOX_SEAT_MAX + kept - 1);  // son poste est resté : assis, numéro décalé d'un cran
  store.close();
});
