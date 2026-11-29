// Données gardées d'un redémarrage à l'autre : base SQLite (node:sqlite, intégré à Node 22.13+ : aucun
// paquet à compiler) dans DATA_DIR, dossier exclu du dépôt et du rsync de déploiement.
// Aujourd'hui : les noms et les thèmes de décoration des box, et l'allure choisie par chacun (liée au prénom).
// Les fichiers et liens déposés iront ici aussi (fichiers dans DATA_DIR/files).
//
// Sans node:sqlite (Node trop ancien), le serveur démarre quand même : les données restent en mémoire.
import fs from 'node:fs';
import path from 'node:path';
import { BOXES, BOX_THEMES } from '../public/shared.js';
import { validLook } from './validate.js';

const sqlite = await import('node:sqlite').catch(() => null);

/** Évolutions du schéma, appliquées dans l'ordre (PRAGMA user_version = nombre déjà appliqué). */
const MIGRATIONS = [
  `CREATE TABLE box_names (
     box INTEGER PRIMARY KEY,     -- numéro du box (BOXES, shared.js)
     name TEXT NOT NULL,
     by TEXT NOT NULL,            -- qui l'a renommé
     at INTEGER NOT NULL          -- quand (ms depuis 1970)
   )`,
  `CREATE TABLE looks (
     name TEXT PRIMARY KEY,       -- prénom en minuscules (pas de comptes : le prénom fait office d'identité)
     look TEXT NOT NULL,          -- JSON, voir validLook
     at INTEGER NOT NULL
   )`,
  `CREATE TABLE box_themes (
     box INTEGER PRIMARY KEY,     -- numéro du box
     theme TEXT NOT NULL,         -- clé de BOX_THEMES (shared.js)
     by TEXT NOT NULL,
     at INTEGER NOT NULL
   )`,
];

const THEME_KEYS = new Set(BOX_THEMES.map(([k]) => k));

/** Clé d'un prénom : « Julien », « julien » et « JULIEN » retrouvent le même personnage. */
const nameKey = (name) => String(name).trim().toLocaleLowerCase('fr');
/** Allure relue en base, revalidée (les choix possibles ont pu changer depuis) ; null si absente ou devenue invalide. */
const parseLook = (json) => { try { return validLook(JSON.parse(json)) ?? null; } catch { return null; } };

function migrate(db) {
  const done = db.prepare('PRAGMA user_version').get().user_version;
  for (let v = done; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

/** Stockage en mémoire : même interface, rien n'est gardé (Node sans node:sqlite). */
function memoryStore() {
  const names = new Map(), looks = new Map(), themes = new Map();
  return {
    persistent: false,
    boxNames: () => names,
    setBoxName(box, name, by) { if (name === null) names.delete(box); else names.set(box, { name, by }); },
    boxThemes: () => themes,
    setBoxTheme(box, theme, by) { if (theme === null) themes.delete(box); else themes.set(box, { theme, by }); },
    lookOf: (name) => looks.get(nameKey(name)) ?? null,
    setLook(name, look) { if (look === null) looks.delete(nameKey(name)); else looks.set(nameKey(name), look); },
    close() {},
  };
}

/**
 * @param {string} dir  dossier des données (créé au besoin) ; ':memory:' pour une base jetable (tests)
 */
export function createStore(dir) {
  if (!sqlite) {
    console.warn('node:sqlite indisponible (Node 22.13+ requis) : les noms des box ne survivront pas à un redémarrage.');
    return memoryStore();
  }
  let file = ':memory:';
  if (dir !== ':memory:') {
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, 'partymusic.db');
  }
  const db = new sqlite.DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL'); // écritures sûres même si le serveur est coupé net
  migrate(db);

  const q = {
    names: db.prepare('SELECT box, name, by FROM box_names'),
    setName: db.prepare('INSERT INTO box_names (box, name, by, at) VALUES (?, ?, ?, ?) ON CONFLICT (box) DO UPDATE SET name = excluded.name, by = excluded.by, at = excluded.at'),
    resetName: db.prepare('DELETE FROM box_names WHERE box = ?'),
    look: db.prepare('SELECT look FROM looks WHERE name = ?'),
    setLook: db.prepare('INSERT INTO looks (name, look, at) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET look = excluded.look, at = excluded.at'),
    resetLook: db.prepare('DELETE FROM looks WHERE name = ?'),
    themes: db.prepare('SELECT box, theme, by FROM box_themes'),
    setTheme: db.prepare('INSERT INTO box_themes (box, theme, by, at) VALUES (?, ?, ?, ?) ON CONFLICT (box) DO UPDATE SET theme = excluded.theme, by = excluded.by, at = excluded.at'),
    resetTheme: db.prepare('DELETE FROM box_themes WHERE box = ?'),
  };

  return {
    persistent: file !== ':memory:',
    /** Noms donnés aux box : Map numéro -> { name, by } (les box qui n'existent plus sont ignorés). */
    boxNames() {
      return new Map(q.names.all().filter((r) => r.box >= 0 && r.box < BOXES.length).map((r) => [r.box, { name: r.name, by: r.by }]));
    },
    /** name null : le box reprend son nom d'origine. */
    setBoxName(box, name, by) {
      if (name === null) q.resetName.run(box);
      else q.setName.run(box, name, by, Date.now());
    },
    /** Thèmes choisis : Map numéro -> { theme, by } (box disparus et thèmes retirés ignorés). */
    boxThemes() {
      return new Map(q.themes.all().filter((r) => r.box >= 0 && r.box < BOXES.length && THEME_KEYS.has(r.theme))
        .map((r) => [r.box, { theme: r.theme, by: r.by }]));
    },
    /** theme null : le box reprend son thème d'origine. */
    setBoxTheme(box, theme, by) {
      if (theme === null) q.resetTheme.run(box);
      else q.setTheme.run(box, theme, by, Date.now());
    },
    /** Allure choisie pour ce prénom, ou null (personnage tiré du prénom). */
    lookOf(name) {
      const row = q.look.get(nameKey(name));
      return row ? parseLook(row.look) : null;
    },
    /** look null : on revient au personnage tiré du prénom. */
    setLook(name, look) {
      if (look === null) q.resetLook.run(nameKey(name));
      else q.setLook.run(nameKey(name), JSON.stringify(look), Date.now());
    },
    close: () => db.close(),
  };
}
