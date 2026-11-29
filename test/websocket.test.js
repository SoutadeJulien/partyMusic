import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeFrame, decodeFrame, MAX_FRAME } from '../server/websocket.js';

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

test('refuse les trames fragmentées, non masquées ou trop grandes', () => {
  assert.ok(decodeFrame(clientFrame(0x2, Buffer.from([1]), { fin: false })).error);
  assert.ok(decodeFrame(Buffer.from([0x82, 0x01, 0x00])).error); // non masquée
  assert.ok(decodeFrame(Buffer.from([0x82, 0xff])).error); // longueur sur 64 bits
  const big = Buffer.from([0x82, 0x80 | 126, (MAX_FRAME + 1) >> 8, (MAX_FRAME + 1) & 255]);
  assert.ok(decodeFrame(big).error);
});

test('encode les trames serveur (non masquées)', () => {
  assert.deepEqual([...encodeFrame(0x2, Buffer.from([9, 8]))], [0x82, 2, 9, 8]);
  const mid = encodeFrame(0x2, Buffer.alloc(200));
  assert.deepEqual([...mid.subarray(0, 4)], [0x82, 126, 0, 200]);
  assert.throws(() => encodeFrame(0x2, Buffer.alloc(70000)));
});
