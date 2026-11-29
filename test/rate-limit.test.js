import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../server/rate-limit.js';

test('accepte une rafale, puis le débit moyen', () => {
  const allow = createRateLimiter(10, 3); // 10 par seconde, rafale de 3
  const t0 = 1_000_000;
  assert.deepEqual([allow(t0), allow(t0), allow(t0), allow(t0)], [true, true, true, false]);
  assert.equal(allow(t0 + 50), false); // un demi-jeton seulement
  assert.equal(allow(t0 + 100), true); // 100 ms = 1 jeton
  assert.equal(allow(t0 + 100), false);
});

test('la réserve ne dépasse jamais la rafale', () => {
  const allow = createRateLimiter(10, 2);
  const t0 = 1_000_000;
  allow(t0);
  const later = t0 + 60_000;
  assert.deepEqual([allow(later), allow(later), allow(later)], [true, true, false]);
});

test('plafond de débit : chaque action coûte sa taille', () => {
  const allow = createRateLimiter(1000, 3000); // 1000 octets par seconde, réserve de 3000
  const t0 = 1_000_000;
  assert.equal(allow(t0, 2500), true);
  assert.equal(allow(t0, 600), false); // il ne reste que 500
  assert.equal(allow(t0, 500), true);
  assert.equal(allow(t0 + 1000, 1000), true); // 1 s = 1000 octets de plus
  assert.equal(allow(t0 + 1000, 1), false);
});
