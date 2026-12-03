import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  musicVolumeAt, voiceVolumeAt, toUnits, toMeters, MUSIC_FULL, MUSIC_SILENT, VOICE_FULL, VOICE_SILENT, VOICE_RELAY_RANGE,
  BOARD_PEN_SIZES, BOARD_TEXT_SIZES, DANCES, DEFAULT_DANCE, DEFAULT_LIGHTS, LIGHT_COLORS, LIGHT_MODES,
  BOXES, BOX_NAMES, BOX_SEAT_MAX, SEAT_COUNT, LAYOUT_ITEMS, TABLE_SIZES, defaultLayout, layoutSeats, tableChairs, itemPoint, boxAt, sameBox, voiceVolumeBetween, voiceReaches,
  BOX_THEMES, THEME_SEATING, themeSeats, boxSeatCount, sameSeat,
} from '../public/shared.js';

test('les courbes de volume vont de 1 (près) à 0 (loin), sans jamais remonter', () => {
  for (const [volumeAt, full, silent] of [[musicVolumeAt, MUSIC_FULL, MUSIC_SILENT], [voiceVolumeAt, VOICE_FULL, VOICE_SILENT]]) {
    assert.equal(volumeAt(0), 1);
    assert.equal(volumeAt(full), 1);
    assert.equal(volumeAt(silent), 0);
    assert.equal(volumeAt(silent * 2), 0);
    let prev = 1;
    for (let d = 0; d <= silent; d += 5) {
      const v = volumeAt(d);
      assert.ok(v <= prev && v >= 0, `volume ${v} à ${d}`);
      prev = v;
    }
  }
});

test('le serveur relaie les voix au moins jusqu’à la distance où elles deviennent inaudibles', () => {
  assert.ok(VOICE_RELAY_RANGE >= VOICE_SILENT);
});

test('mètres et unités salle se convertissent dans les deux sens', () => {
  for (const m of [-10, 0, 3.7, 45]) assert.ok(Math.abs(toMeters(toUnits(m)) - m) < 1e-9);
  assert.equal(toUnits(0), 500); // centre du club
});

test('chaque épaisseur de feutre a sa taille de texte', () => {
  for (const [, w] of BOARD_PEN_SIZES) assert.ok(BOARD_TEXT_SIZES[w] > 0, `épaisseur ${w}`);
});

test('les valeurs par défaut font partie des choix possibles', () => {
  assert.ok(DANCES.some(([k]) => k === DEFAULT_DANCE.style));
  assert.ok(LIGHT_MODES.some(([k]) => k === DEFAULT_LIGHTS.mode));
  assert.ok(LIGHT_COLORS.includes(DEFAULT_LIGHTS.color));
});

test('box : chacun a un nom ; aménagement d\'origine : 9 postes, une table de 10 et une chaise en bout', async () => {
  assert.equal(BOX_NAMES.length, BOXES.length);
  const { CAFETERIA_SEATS, GARDEN_SEATS } = await import('../public/shared.js');
  assert.equal(SEAT_COUNT, BOXES.length * BOX_SEAT_MAX + CAFETERIA_SEATS + GARDEN_SEATS); // + cafétéria et jardin
  for (const side of [-1, 1]) {
    const l = defaultLayout(side);
    assert.equal(l.items.filter((it) => it.k === 'desk').length, 9);
    assert.equal(layoutSeats(l).length, 20);
    for (const it of l.items) assert.ok(LAYOUT_ITEMS[it.k]);
  }
});

test('aménagement : une table a autant de places que de chaises, tournées vers elle', () => {
  for (const c of TABLE_SIZES) {
    const chairs = tableChairs(c);
    assert.equal(chairs.length, c);
    for (const ch of chairs) assert.ok(Math.hypot(ch.x + Math.sin(ch.h), ch.z + Math.cos(ch.h)) < Math.hypot(ch.x, ch.z)); // vers le centre
  }
  // un quart de tour : x devient -w
  const [u, w] = itemPoint({ u: 5, w: 4, r: 2 }, 1, 0);
  assert.ok(Math.abs(u - 5) < 1e-9 && Math.abs(w - 3) < 1e-9);
  assert.equal(layoutSeats({ items: [{ k: 'sofa', u: 5, w: 4, r: 0 }, { k: 'plantTall', u: 1, w: 1, r: 0 }] }).length, 2);
});

test('box : on sait dans quel box on est (et le couloir n’en est pas un)', () => {
  BOXES.forEach((b, i) => assert.equal(boxAt((b.ux0 + b.ux1) / 2, (b.uy0 + b.uy1) / 2), i));
  assert.equal(boxAt(toUnits(30), toUnits(0)), -1);  // couloir
  assert.equal(boxAt(toUnits(0), toUnits(0)), -1);   // club
  assert.equal(boxAt(toUnits(14), toUnits(-5)), -1); // hall d'accueil
});

test('voix : plein volume partout dans un box, proximité ailleurs', () => {
  const b = BOXES[0];
  const corner1 = { x: b.ux0 + 5, y: b.uy0 + 5 }, corner2 = { x: b.ux1 - 5, y: b.uy1 - 5 };
  assert.ok(voiceVolumeAt(Math.hypot(corner1.x - corner2.x, corner1.y - corner2.y)) < 0.1); // à cette distance, on ne s'entendrait presque plus
  assert.ok(sameBox(corner1, corner2));
  assert.equal(voiceVolumeBetween(corner1, corner2), 1);
  assert.ok(voiceReaches(corner1, corner2));
  // juste derrière la vitre, dans le couloir : selon la distance
  const corridor = { x: (b.ux0 + b.ux1) / 2, y: b.uy1 + 20 };
  const inside = { x: corridor.x, y: b.uy1 - 20 };
  assert.ok(!sameBox(inside, corridor));
  assert.equal(voiceVolumeBetween(inside, corridor), voiceVolumeAt(40));
  // deux personnes dans le couloir : rien ne change
  const far = { x: 100, y: 100 }, farther = { x: 100 + VOICE_SILENT, y: 100 };
  assert.equal(voiceVolumeBetween(far, farther), 0);
});

test('thèmes des box : chaque box démarre avec un thème qui existe, tous différents', async () => {
  const { BOX_THEMES, DEFAULT_BOX_THEMES } = await import('../public/shared.js');
  const keys = BOX_THEMES.map(([k]) => k);
  assert.equal(DEFAULT_BOX_THEMES.length, BOXES.length);
  for (const t of DEFAULT_BOX_THEMES) assert.ok(keys.includes(t), t);
  assert.equal(new Set(DEFAULT_BOX_THEMES).size, DEFAULT_BOX_THEMES.length);
  assert.equal(new Set(keys).size, keys.length);
});

test('on arrive dans le hall de l’open space : ni dans le club, ni dans un box', async () => {
  const { SPAWN, WORLD, BOX_X } = await import('../public/shared.js');
  for (const dx of [-SPAWN.spread / 2, 0, SPAWN.spread / 2]) {
    const x = SPAWN.x + dx;
    assert.ok(x > WORLD + 50, 'après la cloison du club');               // 1 m de marge
    assert.ok(toMeters(x) < BOX_X[0] - 1, 'avant les box');
    assert.equal(boxAt(x, SPAWN.y), -1);
  }
});

test('fauteuils et canapés du décor des thèmes : des places, après celles de l’aménagement', () => {
  const keys = new Set(BOX_THEMES.map(([k]) => k));
  for (const t of Object.keys(THEME_SEATING)) assert.ok(keys.has(t), t);
  assert.equal(themeSeats('office').length, 0); // pas de fauteuil dans le décor du bureau
  assert.equal(themeSeats('zen').length, 2);    // deux fauteuils à coussins
  assert.equal(themeSeats('lounge').length, 6); // canapé (2), deux chauffeuses, canapé à coussins (2)
  assert.equal(themeSeats('chalet').length, 5); // grand canapé (3), deux fauteuils
  for (const t of keys) for (const s of themeSeats(t)) {
    assert.ok(s.u > 0 && s.u < 11 && s.w > 0 && s.w < 8.3, `${t} : place dans le box`);
    assert.equal(s.pose, 'rest');
    assert.equal(s.front, true);
  }
  // fauteuil tourné vers l'ouest : on s'assied un peu devant son centre, côté ouest
  const [lc] = themeSeats('lounge').slice(2);
  assert.ok(Math.abs(lc.u - (10.4 - 0.08)) < 1e-9 && Math.abs(lc.w - 1.0) < 1e-9 && lc.heading === -Math.PI / 2);

  const layout = defaultLayout(-1), n = layoutSeats(layout).length;
  assert.equal(boxSeatCount(layout, 'lounge'), n + 6);
  assert.equal(boxSeatCount({ ...layout, decor: false }, 'lounge'), n); // sans les meubles du thème : pas ses fauteuils
  assert.equal(boxSeatCount(layout, 'office'), n);
});

test('sameSeat : la place au même endroit et dans le même sens, sinon -1', () => {
  const before = [{ u: 1, w: 2, heading: 0 }, { u: 3, w: 4, heading: Math.PI }];
  assert.equal(sameSeat(before, [null, { u: 3.01, w: 4, heading: -Math.PI }, { u: 1, w: 2, heading: 0 }], 0), 2);
  assert.equal(sameSeat(before, [null, { u: 3.01, w: 4, heading: -Math.PI }], 1), 1); // π et -π : même sens
  assert.equal(sameSeat(before, [{ u: 1.3, w: 2, heading: 0 }], 0), -1);              // déplacée
  assert.equal(sameSeat(before, [{ u: 1, w: 2, heading: Math.PI / 2 }], 0), -1);      // tournée
  assert.equal(sameSeat(before, [], 5), -1);
});

test('télé : chaînes (tv-channels.json) nommées, en HTTPS (page en HTTPS), sans flux en double ; télés de l’aménagement d’origine, accroche au mur', async () => {
  const { readFileSync } = await import('node:fs');
  const { channels } = JSON.parse(readFileSync(new URL('../public/tv-channels.json', import.meta.url), 'utf8'));
  assert.ok(channels.length > 100);
  for (const ch of channels) {
    assert.equal(ch.length, 5);
    const [name, country, langs, cats, url] = ch;
    assert.ok(name, url);
    assert.ok([country, langs, cats].every((v) => typeof v === 'string'), name);
    assert.match(url, /^https:\/\/\S+$/, name);
  }
  assert.equal(new Set(channels.map((ch) => ch[4])).size, channels.length);
  assert.ok(channels.some(([n]) => n === 'France 24')); // chaîne mise à l'allumage (tv-guide.js : defaultChannel)
  for (const side of [-1, 1]) {
    const l = defaultLayout(side);
    assert.equal(l.items.filter((it) => LAYOUT_ITEMS[it.k].screen === 'channel').length, 0); // à ajouter soi-même
    assert.equal(l.items.filter((it) => it.k === 'shareTvWall').length, 1);
  }
  const { wallMount, WALL_DEPTH, BOX_W, BOX_D } = await import('../public/shared.js');
  const h = WALL_DEPTH / 2;
  assert.deepEqual(wallMount({ u: 5, w: 0.7 }), { u: 5, w: h, r: 0 });
  assert.deepEqual(wallMount({ u: 10.2, w: 4 }), { u: BOX_W - h, w: 4, r: 6 });
  assert.deepEqual(wallMount({ u: 5, w: 8 }), { u: 5, w: BOX_D - h, r: 4 });
  assert.deepEqual(wallMount({ u: 0.3, w: 4 }), { u: h, w: 4, r: 2 });
});
