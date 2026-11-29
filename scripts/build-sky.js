// Génère public/sky-night.png : le ciel de nuit (« Skyboxes » de Kenney, CC0, dans assets/skyboxes),
// image équirectangulaire réduite de moitié (2048 x 1024) pour alléger le chargement.
// Après un changement : npm run sky, puis commiter public/sky-night.png.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = PNG.sync.read(fs.readFileSync(path.join(root, 'assets/skyboxes/Skyboxes/skybox-night.png')));
const W = src.width / 2, H = src.height / 2;
const out = new PNG({ width: W, height: H, colorType: 2 }); // RVB, sans transparence
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    for (let c = 0; c < 3; c++) { // moyenne de 2 x 2 pixels
      let sum = 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) sum += src.data[((y * 2 + dy) * src.width + x * 2 + dx) * 4 + c];
      out.data[(y * W + x) * 4 + c] = Math.round(sum / 4);
    }
    out.data[(y * W + x) * 4 + 3] = 255;
  }
}
const dest = path.join(root, 'public/sky-night.png');
fs.writeFileSync(dest, PNG.sync.write(out, { colorType: 2 }));
console.log(`${path.relative(root, dest)} : ${W} x ${H}, ${(fs.statSync(dest).size / 1024).toFixed(0)} Ko`);
