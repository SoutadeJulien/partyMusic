// Génère public/icons.js à partir des icônes Lucide (paquet lucide-static, licence ISC).
// Seules les icônes listées ici sont copiées : le site ne charge rien de plus.
// Après avoir ajouté une icône à la liste : npm run icons, puis commiter public/icons.js.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ICONS = [
  'music', 'users', 'mic', 'mic-off', 'person-standing', 'smile', 'lightbulb', 'settings', 'radio', 'log-out', 'x',
  'skip-back', 'play', 'skip-forward', 'square',
  'presentation', 'screen-share', 'screen-share-off', 'maximize', 'pencil', 'shirt', 'shuffle', 'rotate-ccw', 'headphones', 'headphone-off',
  'minimize', 'picture-in-picture-2', 'message-square', 'plus', 'trash-2', 'send', 'hash', 'volume-2', 'gamepad-2', 'monitor', 'keyboard', 'check',
  'layout-grid', 'rotate-cw', 'copy', 'minus', 'circle-minus', 'key-round', 'tv', 'power', 'chevron-left', 'chevron-right',
];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = path.join(root, 'node_modules', 'lucide-static');
const { version } = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8'));

function svg(name) {
  const raw = fs.readFileSync(path.join(pkg, 'icons', `${name}.svg`), 'utf8');
  return raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s*class="[^"]*"/, '')
    .replace(/\s*width="24"\s*height="24"/, '')
    .replace('<svg', '<svg class="icon" aria-hidden="true" focusable="false"')
    .replace(/\s+/g, ' ')
    .replace(/> </g, '><')
    .trim();
}

const body = ICONS.map((n) => `  '${n}': '${svg(n)}',`).join('\n');
const out = `// Généré par scripts/build-icons.js : ne pas modifier à la main (npm run icons).
// Icônes Lucide v${version} — https://lucide.dev — licence ISC, Copyright (c) Lucide Icons and Contributors.

export const ICONS = {
${body}
};
`;
fs.writeFileSync(path.join(root, 'public', 'icons.js'), out);
console.log(`public/icons.js : ${ICONS.length} icônes (Lucide ${version})`);
