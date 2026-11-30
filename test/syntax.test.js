// Vérifie la syntaxe de tous les modules, y compris ceux du navigateur qui ne peuvent pas être importés sous Node
// (ils dépendent de Three.js ou du DOM).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = ['server.js', ...['server', 'public', 'electron'].flatMap((dir) =>
  fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.js')).map((f) => `${dir}/${f}`))];

for (const file of files) {
  test(`syntaxe : ${file}`, () => {
    assert.doesNotThrow(() => execFileSync(process.execPath, ['--check', path.join(root, file)], { stdio: 'pipe' }));
  });
}
