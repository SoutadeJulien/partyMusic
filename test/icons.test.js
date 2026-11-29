import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ICONS } from '../public/icons.js';

const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const read = (f) => fs.readFileSync(path.join(pub, f), 'utf8');

test('chaque icône utilisée existe dans icons.js (sinon : l’ajouter à scripts/build-icons.js, puis npm run icons)', () => {
  const used = new Set();
  for (const [, name] of read('index.html').matchAll(/data-icon="([^"]+)"/g)) used.add(name);
  for (const f of fs.readdirSync(pub).filter((f) => f.endsWith('.js') && f !== 'icons.js')) {
    for (const [, name] of read(f).matchAll(/setIcon\([^,]+,\s*'([^']+)'\)/g)) used.add(name);
    for (const [, a, b] of read(f).matchAll(/setIcon\([^,]+,[^?]+\?\s*'([^']+)'\s*:\s*'([^']+)'\)/g)) used.add(a).add(b);
  }
  assert.ok(used.size > 5);
  for (const name of used) assert.ok(ICONS[name], `icône manquante : ${name}`);
});

test('les icônes sont des SVG au trait, de la couleur du texte', () => {
  for (const [name, svg] of Object.entries(ICONS)) {
    assert.match(svg, /^<svg class="icon"/, name);
    assert.match(svg, /stroke="currentColor"/, name);
    assert.doesNotMatch(svg, /<script|style=/, name); // compatible avec la CSP stricte
  }
});
