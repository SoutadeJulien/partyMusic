import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCode, cleanName, cleanTitle, validPos, validDance, validEmote, validLights, validSeat, validBoardItem, validLayout,
} from '../server/validate.js';
import { BOUNDS, BOARD_BG, BOARD_ERASER_W, BOARD_LINE_MAX, BOARD_TEXT_MAX, SEAT_COUNT } from '../public/shared.js';

test('code d’accès : casse, tirets et espaces ignorés', () => {
  assert.equal(normalizeCode('abcd-23 45'), 'ABCD2345');
  assert.equal(normalizeCode(undefined), '');
});

test('prénom : caractères de contrôle et chevrons retirés, longueur bornée, « Anonyme » si vide', () => {
  assert.equal(cleanName('  <b>Zoé</b>\u0007 '), 'bZoé/b');
  assert.equal(cleanName(''), 'Anonyme');
  assert.equal(cleanName(null), 'Anonyme');
  assert.equal(cleanName('x'.repeat(100)).length, 24);
});

test('titre en cours : borné et sans retour à la ligne', () => {
  assert.equal(cleanTitle('a\nb'), 'ab');
  assert.equal(cleanTitle('x'.repeat(500)).length, 200);
});

test('position : nombres finis ramenés dans la salle', () => {
  assert.deepEqual(validPos({ x: -50, y: 99999 }), { x: BOUNDS.x0, y: BOUNDS.y1 });
  assert.deepEqual(validPos({ x: '12', y: 3 }), { x: 12, y: 3 });
  assert.equal(validPos({ x: NaN, y: 1 }), null);
  assert.equal(validPos(null), null);
});

test('danse : style et intensité connus seulement', () => {
  assert.deepEqual(validDance({ style: 'robot', power: 2, extra: 1 }), { style: 'robot', power: 2 });
  assert.equal(validDance({ style: 'moonwalk', power: 1 }), null);
  assert.equal(validDance({ style: 'robot', power: '1' }), null);
});

test('émote : clé connue seulement', () => {
  assert.equal(validEmote({ emote: 'wave' }), 'wave');
  assert.equal(validEmote({ emote: 'dab' }), null);
  assert.equal(validEmote({ emote: ['wave'] }), null);
  assert.equal(validEmote(null), null);
});

test('lumières : mode connu et couleur hexadécimale', () => {
  assert.deepEqual(validLights({ mode: 'disco', color: '#FF00AA' }), { mode: 'disco', color: '#ff00aa' });
  assert.equal(validLights({ mode: 'disco', color: 'red' }), null);
  assert.equal(validLights({ mode: 'strobe', color: '#ffffff' }), null);
});

test('poste : entier dans les bornes, ou null pour se lever', () => {
  assert.equal(validSeat({ seat: null }), null);
  assert.equal(validSeat({ seat: 0 }), 0);
  assert.equal(validSeat({ seat: SEAT_COUNT }), undefined);
  assert.equal(validSeat({ seat: 1.5 }), undefined);
  assert.equal(validSeat({}), undefined);
});

test('tableau : traits valides, gomme comprise, coordonnées arrondies', () => {
  assert.deepEqual(validBoardItem({ t: 'line', c: '#111111', w: 6, p: [0.123456, 0.5] }), { t: 'line', c: '#111111', w: 6, p: [0.1235, 0.5] });
  assert.ok(validBoardItem({ t: 'line', c: BOARD_BG, w: BOARD_ERASER_W, p: [0, 0, 1, 1] }));
});

test('tableau : traits refusés (couleur, épaisseur, coordonnées)', () => {
  const line = { t: 'line', c: '#111111', w: 6, p: [0, 0] };
  assert.equal(validBoardItem({ ...line, c: '#123456' }), null);
  assert.equal(validBoardItem({ ...line, w: 7 }), null);
  assert.equal(validBoardItem({ ...line, p: [0, 1.2] }), null);
  assert.equal(validBoardItem({ ...line, p: [0, 0, 1] }), null);
  assert.equal(validBoardItem({ ...line, p: new Array(BOARD_LINE_MAX + 2).fill(0) }), null);
  assert.ok(validBoardItem({ ...line, p: new Array(BOARD_LINE_MAX).fill(0) }));
});

test('tableau : textes nettoyés et bornés', () => {
  const it = validBoardItem({ t: 'text', c: '#e63946', s: 44, x: 0.2, y: 0.3, text: 'Ok\n' + 'x'.repeat(500) });
  assert.equal(it.text.length, BOARD_TEXT_MAX);
  assert.ok(!it.text.includes('\n'));
  assert.equal(validBoardItem({ t: 'text', c: '#e63946', s: 44, x: 0.2, y: 0.3, text: '\n' }), null);
  assert.equal(validBoardItem({ t: 'text', c: '#e63946', s: 50, x: 0.2, y: 0.3, text: 'a' }), null);
  assert.equal(validBoardItem({ t: 'image' }), null);
});

test('personnage : seules les pièces et couleurs proposées passent', async () => {
  const { validLook } = await import('../server/validate.js');
  const ok = { gender: 'men', outfit: 'Suit', head: 'Punk', skin: '#f3cfb3', hair: '#151515', top: '#e63946', bottom: null, scale: 1.01234 };
  assert.deepEqual(validLook(ok), { ...ok, scale: 1.012 });
  assert.equal(validLook(null), null); // personnage tiré du prénom
  for (const bad of [
    undefined, 'Suit', { ...ok, gender: '__proto__' }, { ...ok, gender: 'robots' },
    { ...ok, outfit: 'Witch' },        // tenue de l'autre silhouette
    { ...ok, head: 'Nope' }, { ...ok, skin: '#00ff00' }, { ...ok, hair: 'red' },
    { ...ok, top: '#123456' }, { ...ok, bottom: undefined }, { ...ok, scale: 3 }, { ...ok, scale: '1' },
  ]) assert.equal(validLook(bad), undefined, JSON.stringify(bad));
});

test('chat : message et opérations sur les salons', async () => {
  const { validChatMessage, validChannelOp, cleanChannelName } = await import('../server/validate.js');
  const { CHAT_TEXT_MAX, CHAT_CHANNEL_MAX } = await import('../public/shared.js');
  assert.deepEqual(validChatMessage({ channel: 1, text: ' a\r\nb\u0007 ' }), { channel: 1, text: 'a\nb' });
  assert.equal(validChatMessage({ channel: 1, text: 'x'.repeat(CHAT_TEXT_MAX + 50) }).text.length, CHAT_TEXT_MAX);
  assert.equal(validChatMessage({ channel: 0, text: 'a' }), null);
  assert.equal(validChatMessage({ channel: '1', text: 'a' }), null);
  assert.equal(validChatMessage({ channel: 1, text: 42 }), null);
  assert.equal(cleanChannelName('  <script>a\nb  '), 'scripta b');
  assert.equal(cleanChannelName('x'.repeat(99)).length, CHAT_CHANNEL_MAX);
  assert.equal(cleanChannelName('   '), null);
  assert.deepEqual(validChannelOp({ op: 'create', name: 'déco' }), { op: 'create', name: 'déco' });
  assert.deepEqual(validChannelOp({ op: 'rename', id: 3, name: 'b' }), { op: 'rename', id: 3, name: 'b' });
  assert.deepEqual(validChannelOp({ op: 'delete', id: 3 }), { op: 'delete', id: 3 });
  assert.equal(validChannelOp({ op: 'delete', id: -1 }), null);
  assert.equal(validChannelOp({ op: 'drop', id: 3 }), null);
  assert.equal(validChannelOp({ op: 'create', name: '' }), null);
});

test('aménagement : chaque tableau blanc a son emplacement (0 à 3), sans doublon', () => {
  const board = (n) => ({ k: 'whiteboard', u: 0.04, w: 3, r: 2, n });
  const layout = (...items) => ({ items, decor: true, walls: { m: 'glass' } });
  assert.deepEqual(validLayout(layout(board(0), board(3))).items.map((it) => it.n), [0, 3]);
  assert.equal(validLayout(layout(board(1), board(1))), null); // deux fois la même page
  assert.equal(validLayout(layout(board(4))), null);           // emplacement inexistant
  assert.equal(validLayout(layout({ k: 'whiteboard', u: 0.04, w: 3, r: 2 })), null); // sans emplacement
  assert.equal(validLayout(layout({ k: 'neonGG', u: 5, w: 0.04, r: 0, n: 2 })).items[0].n, undefined); // n : tableaux seulement
});

test('aménagement : une télé a une taille de TV_SCALES (1 : non écrite), les autres objets n’en ont pas', () => {
  const layout = (...items) => ({ items, decor: true, walls: { m: 'glass' } });
  assert.equal(validLayout(layout({ k: 'shareTvWall', u: 2, w: 0.04, r: 0, z: 1.5 })).items[0].z, 1.5);
  assert.equal(validLayout(layout({ k: 'tv', u: 5, w: 4, r: 0, z: 1 })).items[0].z, undefined);
  assert.equal(validLayout(layout({ k: 'tv', u: 5, w: 4, r: 0, z: 3 })), null);          // taille inconnue
  assert.equal(validLayout(layout({ k: 'sofa', u: 5, w: 4, r: 0, z: 2 })).items[0].z, undefined); // pas une télé
});
