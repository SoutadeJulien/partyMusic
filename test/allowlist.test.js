import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAllowlist } from '../server/allowlist.js';

test('liste vide : pas de filtrage', () => {
  assert.equal(parseAllowlist(''), null);
  assert.equal(parseAllowlist(undefined), null);
  assert.equal(parseAllowlist(' , ; '), null);
});

test('adresses et plages IPv4 / IPv6', () => {
  const l = parseAllowlist('82.64.12.34, 10.0.0.0/8; 2a01:e0a:12::/48');
  assert.equal(l.size, 3);
  assert.deepEqual(l.invalid, []);
  assert.ok(l.allows('82.64.12.34'));
  assert.ok(l.allows('::ffff:82.64.12.34'));
  assert.ok(l.allows('10.200.3.4'));
  assert.ok(l.allows('2a01:e0a:12:ffff::1'));
  assert.ok(!l.allows('82.64.12.35'));
  assert.ok(!l.allows('11.0.0.1'));
  assert.ok(!l.allows('2a01:e0a:13::1'));
  assert.ok(!l.allows(''));
  assert.ok(!l.allows('pas une ip'));
});

test('la machine elle-même : admise en local seulement (en hébergé, c’est le proxy)', () => {
  const local = parseAllowlist('1.2.3.4', { allowLoopback: true });
  assert.ok(local.allows('127.0.0.1'));
  assert.ok(local.allows('::1'));
  const hosted = parseAllowlist('1.2.3.4');
  assert.ok(!hosted.allows('127.0.0.1'));
  assert.ok(!hosted.allows('::1'));
});

test('guillemets tolérés', () => {
  const l = parseAllowlist('"2a01:e0a:1078:b0a5::/64"');
  assert.equal(l.size, 1);
  assert.deepEqual(l.invalid, []);
  assert.ok(l.allows('2a01:e0a:1078:b0a5:1234:5678:9abc:def0'));
  assert.ok(!l.allows('2a01:e0a:1078:b0a6::1'));
  assert.equal(parseAllowlist("'82.64.12.34'").size, 1);
});

test('entrées invalides signalées, ignorées', () => {
  const l = parseAllowlist('1.2.3.4, 999.1.1.1, 10.0.0.0/33, abc, 1.2.3.0/24/1');
  assert.equal(l.size, 1);
  assert.deepEqual(l.invalid, ['999.1.1.1', '10.0.0.0/33', 'abc', '1.2.3.0/24/1']);
});
