import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sunAt } from '../public/daylight.js';

test('soleil : à l’est le matin, haut au sud à midi, à l’ouest le soir, couché la nuit', () => {
  const morning = sunAt(8), noon = sunAt(13.25), evening = sunAt(18.5), night = sunAt(23), dawn = sunAt(4);
  assert.ok(morning.dir.x > 0.5 && morning.elevation > 0);          // est (+x)
  assert.ok(noon.dir.z > 0.5 && noon.elevation > 0.9 && noon.day === 1 && noon.golden === 0); // sud (+z), haut
  assert.ok(evening.dir.x < -0.5 && evening.elevation > 0);         // ouest (-x)
  for (const n of [night, dawn]) assert.ok(n.elevation < 0 && n.day === 0);
  assert.ok(sunAt(7.3).golden > 0.5);                               // soleil bas : ciel du matin
});
