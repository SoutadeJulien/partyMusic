import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../server/store.js';
import { createRoom } from '../server/room.js';
import { BOXES, BOX_NAMES, BOARD_COUNT, BOARD_COLORS, BOARD_PEN_SIZES, BOARD_TEXT_SIZES } from '../public/shared.js';
import { SESSION_MAX_AGE } from '../server/config.js';

test('les noms des box survivent à un redémarrage (base sur disque)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-store-'));
  try {
    let store = createStore(dir);
    assert.equal(store.persistent, true);
    store.setBoxName(2, 'Salle du café', 'Alice');
    store.setBoxName(4, 'Provisoire', 'Bob');
    store.setBoxName(4, null, 'Bob'); // retour au nom d'origine
    store.close();

    store = createStore(dir); // « redémarrage » : nouvelle connexion, schéma déjà en place
    assert.deepEqual([...store.boxNames()], [[2, { name: 'Salle du café', by: 'Alice' }]]);
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('la salle repart des noms gardés, et enregistre les renommages', () => {
  const store = createStore(':memory:');
  store.setBoxName(1, 'Gardé', 'Alice');
  store.setBoxName(BOXES.length + 3, 'Box disparu', 'Alice'); // ignoré
  const room = createRoom({ store });
  const l = room.join('Bob');
  const res = { write() {}, end() {}, writableEnded: false };
  const events = [];
  res.write = (chunk) => events.push(String(chunk));
  room.connectEvents(l, res);
  const welcome = JSON.parse(/data: (.*)/.exec(events[0])[1]);
  assert.deepEqual(welcome.boxNames, BOX_NAMES.map((n, b) => (b === 1 ? 'Gardé' : n)));

  room.move(l, { x: (BOXES[0].ux0 + BOXES[0].ux1) / 2, y: (BOXES[0].uy0 + BOXES[0].uy1) / 2 });
  assert.ok(room.renameBox(l, { box: 0, name: 'Nouveau' }));
  assert.deepEqual(store.boxNames().get(0), { name: 'Nouveau', by: 'Bob' });
  assert.ok(room.renameBox(l, { box: 0, name: BOX_NAMES[0] })); // nom d'origine : rien à garder
  assert.equal(store.boxNames().has(0), false);
  store.close();
});

test('le personnage choisi est retrouvé avec le même prénom, majuscules ou non', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-store-'));
  const look = { gender: 'women', outfit: 'Punk', head: 'Casual', skin: '#c68863', hair: '#2b9fd6', top: null, bottom: '#22223b', scale: 1 };
  try {
    let store = createStore(dir);
    store.setLook('Julien', look);
    store.close();
    store = createStore(dir);
    assert.deepEqual(store.lookOf('  julien '), look);
    assert.equal(store.lookOf('Alice'), null);
    store.setLook('JULIEN', null); // retour au personnage tiré du prénom
    assert.equal(store.lookOf('Julien'), null);
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('le thème d’un box survit à un redémarrage ; un thème retiré est ignoré', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-store-'));
  try {
    let store = createStore(dir);
    store.setBoxTheme(1, 'medieval', 'Alice');
    store.setBoxTheme(2, 'disco-1970', 'Bob'); // n'existe pas (ou plus)
    store.close();
    store = createStore(dir);
    assert.deepEqual([...store.boxThemes()], [[1, { theme: 'medieval', by: 'Alice' }]]);
    store.setBoxTheme(1, null, 'Alice');
    assert.equal(store.boxThemes().size, 0);
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('l’aménagement d’un box survit à un redémarrage ; un aménagement devenu invalide est ignoré', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-store-'));
  try {
    let store = createStore(dir);
    const layout = { items: [{ k: 'sofa', u: 2, w: 3, r: 1, s: 0 }], decor: true, walls: { m: 'color', c: '#123456' } };
    store.setBoxLayout(0, layout, 'Alice');
    store.setBoxLayout(1, { items: [{ k: 'objet-retire', u: 1, w: 1, r: 0 }], decor: true, walls: { m: 'glass' } }, 'Bob');
    store.close();
    store = createStore(dir);
    assert.deepEqual([...store.boxLayouts()], [[0, { layout, by: 'Alice' }]]);
    store.setBoxLayout(0, null, 'Alice');
    assert.equal(store.boxLayouts().size, 0);
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('migration : les box réaménagés avant l’écran de partage à la carte le reçoivent, une seule fois', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-store-'));
  try {
    let store = createStore(dir);
    const layout = { items: [{ k: 'sofa', u: 2, w: 3, r: 1, s: 0 }], decor: true, walls: { m: 'glass' } };
    store.setBoxLayout(0, layout, 'Alice');
    store.setBoxLayout(1, { ...layout, items: [...layout.items, { k: 'shareTv', u: 5, w: 5, r: 2, s: 0 }] }, 'Bob');
    store.close();
    // base d'avant les télés à la carte : on rejoue les deux dernières étapes
    const db = new DatabaseSync(path.join(dir, 'partymusic.db'));
    const v = db.prepare('PRAGMA user_version').get().user_version;
    db.exec(`PRAGMA user_version = ${v - 2}`);
    db.close();
    store = createStore(dir);
    const screens = (b) => store.boxLayouts().get(b).layout.items.filter((it) => it.k.startsWith('shareTv'));
    assert.deepEqual(screens(0).map(({ k, u, r }) => [k, u, r]), [['shareTvWall', 2.45, 0]]); // à la place de l'ancienne télé fixe
    assert.deepEqual(screens(1).map(({ k }) => k), ['shareTv']);                            // déjà un écran : rien de plus
    store.setBoxLayout(0, layout, 'Alice'); // enlevé ensuite
    store.close();
    store = createStore(dir);
    assert.equal(screens(0).length, 0); // il ne revient pas
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('migration : les box réaménagés avant les tableaux à la carte reçoivent le leur, à l’emplacement 0', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-store-'));
  try {
    let store = createStore(dir);
    const layout = { items: [{ k: 'sofa', u: 2, w: 3, r: 1, s: 0 }], decor: true, walls: { m: 'glass' } };
    store.setBoxLayout(4, layout, 'Alice');
    store.setBoxLayout(5, { ...layout, items: [...layout.items, { k: 'whiteboard', u: 10.96, w: 4, r: 6, s: 0, n: 1 }] }, 'Bob');
    store.close();
    const db = new DatabaseSync(path.join(dir, 'partymusic.db'));
    const v = db.prepare('PRAGMA user_version').get().user_version;
    db.exec(`PRAGMA user_version = ${v - 1}`); // on rejoue la dernière étape
    db.close();
    store = createStore(dir);
    const boards = (b) => store.boxLayouts().get(b).layout.items.filter((it) => it.k === 'whiteboard').map(({ u, w, r, n }) => [u, w, r, n]);
    assert.deepEqual(boards(4), [[0.04, 3.4, 2, 0]]); // cloison ouest, comme l'ancien tableau fixe
    assert.deepEqual(boards(5), [[10.96, 4, 6, 1]]);  // il en avait déjà un : rien de plus
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('onglet fermé depuis longtemps : on quitte la salle, mais on revient sans le code (arrivée annoncée)', () => {
  const store = createStore(':memory:');
  const room = createRoom({ store });
  const sse = () => { const ev = []; return { ev, write: (c) => ev.push(String(c)), end() {}, writableEnded: false }; };
  const alice = room.join('Alice', '1.2.3.4'), bob = room.join('Bob', '5.6.7.8');
  const bobSse = sse();
  room.connectEvents(alice, sse());
  room.connectEvents(bob, bobSse);
  room.disconnectEvents(alice, alice.sse); // onglet fermé
  room.sweep(Date.now() + 3 * 60_000);    // au-delà du délai de grâce
  assert.ok(bobSse.ev.some((e) => e.includes('presence') && e.includes('"leave"')), 'départ annoncé');
  bobSse.ev.length = 0;
  const back = room.byToken(alice.token); // 10 min plus tard : même cookie
  assert.ok(back, 'session retrouvée, pas de code à ressaisir');
  assert.equal(back.id, alice.id);
  room.connectEvents(back, sse());
  assert.ok(bobSse.ev.some((e) => e.includes('presence') && e.includes('"join"')), 'retour annoncé');
  room.remove(back); // « Quitter la salle » : la session est oubliée
  assert.equal(room.byToken(alice.token), undefined);
  store.close();
});

test('un redémarrage du serveur ne déconnecte personne : la session est relue en base', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-store-'));
  try {
    let store = createStore(dir);
    let room = createRoom({ store });
    const alice = room.join('Alice', '1.2.3.4');
    const bob = room.join('Bob', '5.6.7.8');
    room.remove(bob); // parti : sa session ne revient pas
    store.close();

    store = createStore(dir); // « redémarrage » : plus rien en mémoire
    room = createRoom({ store });
    const back = room.byToken(alice.token);
    assert.ok(back, 'session d’Alice retrouvée');
    assert.deepEqual([back.id, back.name, back.ip, back.since], [alice.id, 'Alice', '1.2.3.4', alice.since]);
    assert.equal(room.byToken(alice.token), back, 'une seule fois en mémoire');
    assert.equal(room.byToken(bob.token), undefined);
    assert.equal(room.byToken('inconnu'), undefined);
    assert.equal(room.byToken(undefined), undefined);
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('session gardée : expirée ou prénom repris entre-temps, il faut se reconnecter', () => {
  const store = createStore(':memory:');
  let room = createRoom({ store });
  const alice = room.join('Alice');
  const old = room.join('Vieux');
  room = createRoom({ store }); // redémarrage (même base)
  assert.equal(room.byToken(old.token, old.since + SESSION_MAX_AGE * 1000 + 1), undefined);
  assert.equal(store.session(old.token), undefined, 'session expirée effacée');

  const other = room.join('alice'); // quelqu'un d'autre a pris le prénom
  room.connectEvents(other, { write() {}, end() {}, writableEnded: false });
  assert.equal(room.byToken(alice.token), undefined);
  assert.equal(store.session(alice.token), undefined);
  store.close();
});

test('les tableaux blancs survivent à un redémarrage (rognés comme en mémoire, effacés pour de bon)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-store-'));
  const line = (x) => ({ t: 'line', c: BOARD_COLORS[0], w: BOARD_PEN_SIZES[0][1], p: [x, 0.5, x, 0.6] });
  const text = { t: 'text', c: BOARD_COLORS[1], s: Object.values(BOARD_TEXT_SIZES)[0], x: 0.1, y: 0.2, text: 'Ordre du jour' };
  try {
    let store = createStore(dir);
    let room = createRoom({ store });
    const l = room.join('Alice');
    room.boardOp(l, { op: 'add', b: 0, item: text });
    room.boardOp(l, { op: 'add', b: 2, item: line(0.1) });
    room.boardOp(l, { op: 'add', b: 2, item: line(0.2) });
    room.boardOp(l, { op: 'clear', b: 2 });
    room.boardOp(l, { op: 'add', b: 2, item: line(0.3) });
    store.close();

    store = createStore(dir); // « redémarrage »
    const boards = store.boardItems();
    assert.equal(boards.length, BOARD_COUNT);
    assert.deepEqual(boards[0], [text]);
    assert.deepEqual(boards[2], [line(0.3)]);
    store.dropBoardItems(0, 1); // le plus ancien disparaît (tableau trop plein)
    assert.deepEqual(store.boardItems()[0], []);
    room = createRoom({ store });
    const events = [];
    const res = { write: (c) => events.push(String(c)), end() {}, writableEnded: false };
    room.connectEvents(room.join('Bob'), res);
    assert.deepEqual(JSON.parse(/data: (.*)/.exec(events[0])[1]).boards[2], [line(0.3)]);
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('tableaux : une ligne devenue invalide est effacée au chargement (le rognage reste aligné sur la salle)', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-store-'));
  const line = (x) => ({ t: 'line', c: BOARD_COLORS[0], w: BOARD_PEN_SIZES[0][1], p: [x, 0.5, x, 0.6] });
  try {
    let store = createStore(dir);
    store.addBoardItem(1, line(0.1));
    store.addBoardItem(1, line(0.2));
    store.close();
    const db = new DatabaseSync(path.join(dir, 'partymusic.db'));
    db.prepare("UPDATE board_items SET item = '{\"t\":\"line\",\"c\":\"#bada55\"}' WHERE id = 1").run(); // couleur retirée depuis
    db.close();
    store = createStore(dir);
    assert.deepEqual(store.boardItems()[1], [line(0.2)]);
    store.dropBoardItems(1, 1); // la salle retire son plus ancien élément : c'est bien line(0.2)
    assert.deepEqual(store.boardItems()[1], []);
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
