// Chaînes des télés des box : public/tv-channels.json (scripts/build-channels.js), le même fichier que lit le navigateur.
// Le serveur n'en a besoin que pour savoir combien il y en a (validation du numéro de chaîne, validate.js).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'tv-channels.json');

/** Nombre de chaînes (0 si le fichier manque ou est illisible : toute chaîne est alors refusée). */
export const TV_CHANNEL_COUNT = (() => {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')).channels.length; } catch { return 0; }
})();
