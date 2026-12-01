import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../server/store.js';
import { createRoom } from '../server/room.js';
import { BOXES, BOX_NAMES } from '../public/shared.js';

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
