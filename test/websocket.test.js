import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { encodeFrame, decodeFrame, serveWebSocket, MAX_FRAME } from '../server/websocket.js';

/** Trame telle qu'un navigateur l'envoie : masquée. */
function clientFrame(opcode, payload, { fin = true, mask = [1, 2, 3, 4] } = {}) {
  const len = payload.length;
  const head = len < 126 ? [(fin ? 0x80 : 0) | opcode, 0x80 | len] : [(fin ? 0x80 : 0) | opcode, 0x80 | 126, len >> 8, len & 255];
  const body = Buffer.from(payload.map((b, i) => b ^ mask[i & 3]));
  return Buffer.concat([Buffer.from(head), Buffer.from(mask), body]);
}

test('décode une trame masquée, petite ou moyenne', () => {
  for (const size of [5, 300]) {
    const payload = Buffer.alloc(size, 7);
    const f = decodeFrame(clientFrame(0x2, payload));
    assert.equal(f.opcode, 0x2);
    assert.deepEqual(f.data, payload);
  }
});

test('attend la suite d’une trame incomplète', () => {
  const full = clientFrame(0x2, Buffer.alloc(300, 1));
  assert.equal(decodeFrame(full.subarray(0, 1)), null);
  assert.equal(decodeFrame(full.subarray(0, 3)), null);
  assert.equal(decodeFrame(full.subarray(0, full.length - 1)), null);
});

test('enchaîne deux trames collées dans le même paquet TCP', () => {
  const buf = Buffer.concat([clientFrame(0x2, Buffer.from([1])), clientFrame(0x2, Buffer.from([2, 3]))]);
  const a = decodeFrame(buf);
  const b = decodeFrame(buf.subarray(a.size));
  assert.deepEqual([...a.data, ...b.data], [1, 2, 3]);
});

test('refuse les trames non masquées, trop grandes, ou de contrôle fragmentées', () => {
  assert.equal(decodeFrame(clientFrame(0x2, Buffer.from([1]), { fin: false })).fin, false); // fragment de message : accepté
  assert.ok(decodeFrame(clientFrame(0x9, Buffer.from([1]), { fin: false })).error); // ping fragmenté
  assert.ok(decodeFrame(Buffer.from([0x82, 0x01, 0x00])).error); // non masquée
  assert.ok(decodeFrame(Buffer.from([0x82, 0xff])).error); // longueur sur 64 bits
  const big = Buffer.from([0x82, 0x80 | 126, (MAX_FRAME + 1) >> 8, (MAX_FRAME + 1) & 255]);
  assert.ok(decodeFrame(big).error);
});

test('encode les trames serveur (non masquées)', () => {
  assert.deepEqual([...encodeFrame(0x2, Buffer.from([9, 8]))], [0x82, 2, 9, 8]);
  const mid = encodeFrame(0x2, Buffer.alloc(200));
  assert.deepEqual([...mid.subarray(0, 4)], [0x82, 126, 0, 200]);
  const big = encodeFrame(0x2, Buffer.alloc(70000)); // image du partage d'écran : longueur sur 64 bits
  assert.deepEqual([...big.subarray(0, 10)], [0x82, 127, 0, 0, 0, 0, 0, 1, 0x11, 0x70]);
  assert.equal(big.length, 10 + 70000);
});

test('accepte les grandes trames seulement si on le demande (partage d’écran)', () => {
  const len = 70000, mask = [1, 2, 3, 4];
  const head = Buffer.alloc(10);
  head[0] = 0x82; head[1] = 0x80 | 127;
  head.writeUInt32BE(len, 6);
  const frame = Buffer.concat([head, Buffer.from(mask), Buffer.alloc(len, 0)]);
  assert.ok(decodeFrame(frame).error); // audio : refusée
  const f = decodeFrame(frame, 1024 * 1024);
  assert.equal(f.data.length, len);
  assert.equal(f.data[4], 1); // démasquée (0 ^ 1)
  assert.ok(decodeFrame(frame, 60000).error); // plus grande que la limite donnée
  assert.equal(decodeFrame(frame.subarray(0, 8), 1024 * 1024), null); // en-tête incomplet
});

/** Socket factice : ce que le serveur écrit, et des données « reçues » à volonté. */
function fakeSocket() {
  const s = new EventEmitter();
  s.written = [];
  s.writableLength = 0;
  s.write = (b) => s.written.push(b);
  s.end = (b) => { if (b) s.written.push(b); s.ended = true; };
  s.destroy = () => {};
  return s;
}

test('reconstitue un message découpé en plusieurs trames (comme Chrome pour les gros messages), même avec un ping au milieu', () => {
  const socket = fakeSocket(), got = [];
  serveWebSocket(socket, { onMessage: (m) => got.push(m), onClose: () => {}, maxFrame: 1000 });
  const a = Buffer.alloc(300, 1), b = Buffer.alloc(300, 2), c = Buffer.alloc(100, 3);
  const all = Buffer.concat([
    clientFrame(0x2, a, { fin: false }), clientFrame(0x9, Buffer.from([7])), clientFrame(0x0, b, { fin: false }), clientFrame(0x0, c),
    clientFrame(0x2, Buffer.from([9])),
  ]);
  for (let i = 0; i < all.length; i += 37) socket.emit('data', all.subarray(i, i + 37)); // arrivée par petits bouts
  assert.equal(got.length, 2);
  assert.deepEqual(got[0], Buffer.concat([a, b, c]));
  assert.deepEqual([...got[1]], [9]);
  assert.equal(socket.written.length, 1); // le pong
  assert.ok(!socket.ended);
});

test('un message fragmenté reste limité en taille, et une suite sans début ferme la connexion', () => {
  for (const frames of [
    [clientFrame(0x2, Buffer.alloc(600), { fin: false }), clientFrame(0x0, Buffer.alloc(600))], // 1200 > 1000
    [clientFrame(0x0, Buffer.alloc(10))],
  ]) {
    const socket = fakeSocket();
    let closed = false;
    serveWebSocket(socket, { onMessage: () => assert.fail('message inattendu'), onClose: () => { closed = true; }, maxFrame: 1000 });
    socket.emit('data', Buffer.concat(frames));
    assert.ok(closed && socket.ended);
  }
});
