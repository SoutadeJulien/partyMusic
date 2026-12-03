// Données gardées d'un redémarrage à l'autre : base SQLite (node:sqlite, intégré à Node 22.13+ : aucun
// paquet à compiler) dans DATA_DIR, dossier exclu du dépôt et du rsync de déploiement.
// Aujourd'hui : les noms et les thèmes de décoration des box, l'allure choisie par chacun (liée au prénom),
// les sessions ouvertes (un redémarrage du serveur ne déconnecte personne), les appareils rattachés, les invitations
// et ce qui est dessiné ou écrit sur les tableaux blancs.
// Les fichiers et liens déposés iront ici aussi (fichiers dans DATA_DIR/files).
//
// Sans node:sqlite (Node trop ancien), le serveur démarre quand même : les données restent en mémoire.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BOXES, BOX_THEMES, CHAT_KEEP, CHAT_DEFAULT_CHANNEL, BOARD_COUNT, LAYOUT_MAX_ITEMS, defaultLayout } from '../public/shared.js';
import { validLook, validLayout, validBoardItem } from './validate.js';

const sqlite = await import('node:sqlite').catch(() => null);

/** Évolutions du schéma, appliquées dans l'ordre (PRAGMA user_version = nombre déjà appliqué) : SQL, ou fonction (db). */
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
  `CREATE TABLE chat_channels (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     by TEXT NOT NULL,            -- qui l'a créé (ou renommé en dernier)
     at INTEGER NOT NULL
   );
   CREATE TABLE chat_messages (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     channel INTEGER NOT NULL REFERENCES chat_channels (id) ON DELETE CASCADE,
     author TEXT NOT NULL,        -- prénom affiché
     text TEXT NOT NULL,
     at INTEGER NOT NULL
   );
   CREATE INDEX chat_messages_channel ON chat_messages (channel, id);
   INSERT INTO chat_channels (id, name, by, at) VALUES (${CHAT_DEFAULT_CHANNEL}, 'général', 'partyMusic', 0)`,
  `CREATE TABLE box_layouts (
     box INTEGER PRIMARY KEY,     -- numéro du box
     layout TEXT NOT NULL,        -- JSON, voir validLayout
     by TEXT NOT NULL,
     at INTEGER NOT NULL
   )`,
  `CREATE TABLE sessions (
     token TEXT PRIMARY KEY,      -- empreinte SHA-256 du jeton (le jeton lui-même n'est que dans le cookie)
     id TEXT NOT NULL,            -- identifiant du participant
     name TEXT NOT NULL,
     ip TEXT NOT NULL,            -- adresse à la connexion
     since INTEGER NOT NULL       -- ouverture (ms depuis 1970) : expire après SESSION_MAX_AGE
   )`,
  `CREATE TABLE devices (
     token TEXT PRIMARY KEY,      -- empreinte SHA-256 du jeton d'appareil (le jeton n'est que dans le cookie)
     id TEXT NOT NULL UNIQUE,     -- identifiant public (pour le retirer)
     label TEXT NOT NULL,         -- dernier prénom utilisé depuis cet appareil
     via TEXT NOT NULL,           -- comment il a été rattaché : « IP » ou le prénom de qui l'a invité
     since INTEGER NOT NULL,      -- rattachement (ms depuis 1970)
     seen INTEGER NOT NULL        -- dernière connexion : oublié après DEVICE_MAX_AGE sans visite
   );
   CREATE TABLE device_invites (
     token TEXT PRIMARY KEY,      -- empreinte SHA-256 du jeton du lien
     by TEXT NOT NULL,            -- qui a créé le lien
     until INTEGER NOT NULL       -- expiration (ms depuis 1970)
   )`,
  `CREATE TABLE board_items (
     id INTEGER PRIMARY KEY AUTOINCREMENT, -- ordre de tracé
     board INTEGER NOT NULL,      -- 0 : hall, puis les tableaux des box (boxBoardId, BOARD_COUNT : shared.js)
     item TEXT NOT NULL           -- JSON, voir validBoardItem
   );
   CREATE INDEX board_items_board ON board_items (board, id)`,
  // (étape gardée vide : elle posait une télé de chaînes dans les box réaménagés, avant qu'elles deviennent à la carte ;
  // une base qui l'a déjà passée ne doit pas sauter l'étape suivante)
  () => {},
  // L'écran de partage, fixé au mur jusque-là, est devenu un objet de l'aménagement (celui d'origine l'a) : les box
  // déjà réaménagés le reçoivent, à la même place, une seule fois. Un aménagement plein ou illisible reste tel quel.
  (db) => {
    const save = db.prepare('UPDATE box_layouts SET layout = ? WHERE box = ?');
    for (const { box, layout } of db.prepare('SELECT box, layout FROM box_layouts').all()) {
      let l;
      try { l = JSON.parse(layout); } catch { continue; }
      if (!Array.isArray(l?.items) || l.items.length >= LAYOUT_MAX_ITEMS || l.items.some((it) => it?.k === 'shareTv' || it?.k === 'shareTvWall')) continue;
      l.items.push({ ...defaultLayout(BOXES[box]?.side ?? -1).items.find((it) => it.k === 'shareTvWall') });
      save.run(JSON.stringify(l), box);
    }
  },
  // Le tableau blanc, fixé à la cloison ouest jusque-là, est devenu un objet de l'aménagement (celui d'origine l'a, à
  // l'emplacement 0 : sa page reste la même) : les box déjà réaménagés le reçoivent, à la même place, une seule fois.
  (db) => {
    const save = db.prepare('UPDATE box_layouts SET layout = ? WHERE box = ?');
    for (const { box, layout } of db.prepare('SELECT box, layout FROM box_layouts').all()) {
      let l;
      try { l = JSON.parse(layout); } catch { continue; }
      if (!Array.isArray(l?.items) || l.items.length >= LAYOUT_MAX_ITEMS || l.items.some((it) => it?.k === 'whiteboard')) continue;
      l.items.push({ ...defaultLayout(BOXES[box]?.side ?? -1).items.find((it) => it.k === 'whiteboard') });
      save.run(JSON.stringify(l), box);
    }
  },
];

const THEME_KEYS = new Set(BOX_THEMES.map(([k]) => k));

/** Clé d'un prénom : « Julien », « julien » et « JULIEN » retrouvent le même personnage. */
const nameKey = (name) => String(name).trim().toLocaleLowerCase('fr');
/** Allure relue en base, revalidée (les choix possibles ont pu changer depuis) ; null si absente ou devenue invalide. */
const parseLook = (json) => { try { return validLook(JSON.parse(json)) ?? null; } catch { return null; } };
/** Aménagement relu en base, revalidé (objets retirés depuis, etc.) ; null s'il est devenu invalide. */
const parseLayout = (json) => { try { return validLayout(JSON.parse(json)); } catch { return null; } };
/** Élément de tableau relu en base, revalidé (couleurs, tailles ont pu changer) ; null s'il est devenu invalide. */
const parseBoardItem = (json) => { try { return validBoardItem(JSON.parse(json)); } catch { return null; } };
/** Empreinte d'un jeton de session : une copie de la base ne permet pas de se faire passer pour quelqu'un. */
const tokenKey = (token) => crypto.createHash('sha256').update(String(token)).digest('base64url');

function migrate(db) {
  const done = db.prepare('PRAGMA user_version').get().user_version;
  for (let v = done; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      if (typeof MIGRATIONS[v] === 'function') MIGRATIONS[v](db);
      else db.exec(MIGRATIONS[v]);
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
  const names = new Map(), looks = new Map(), themes = new Map(), layouts = new Map(), sessions = new Map();
  const devices = new Map(), invites = new Map(); // empreinte -> ligne
  const channels = new Map([[CHAT_DEFAULT_CHANNEL, { id: CHAT_DEFAULT_CHANNEL, name: 'général' }]]);
  const messages = []; // { id, channel, author, text, at }
  let nextChannel = CHAT_DEFAULT_CHANNEL + 1, nextMessage = 1;
  const boards = Array.from({ length: BOARD_COUNT }, () => []);
  return {
    boardItems: () => boards.map((items) => [...items]),
    addBoardItem(b, item) { boards[b].push(item); },
    dropBoardItems(b, n) { boards[b].splice(0, n); },
    clearBoard(b) { boards[b] = []; },
    chatChannels: () => [...channels.values()].map((c) => ({ ...c })),
    addChannel(name) { const c = { id: nextChannel++, name }; channels.set(c.id, c); return { ...c }; },
    renameChannel(id, name) { const c = channels.get(id); if (c) c.name = name; return !!c; },
    deleteChannel(id) {
      if (!channels.delete(id)) return false;
      for (let i = messages.length - 1; i >= 0; i--) if (messages[i].channel === id) messages.splice(i, 1);
      return true;
    },
    addMessage(channel, author, text, at) {
      const m = { id: nextMessage++, channel, author, text, at };
      messages.push(m);
      const mine = messages.filter((x) => x.channel === channel);
      if (mine.length > CHAT_KEEP) messages.splice(messages.indexOf(mine[0]), 1);
      return { ...m };
    },
    chatHistory: (channel, limit) => messages.filter((m) => m.channel === channel).slice(-limit).map((m) => ({ ...m })),
    persistent: false,
    boxNames: () => names,
    setBoxName(box, name, by) { if (name === null) names.delete(box); else names.set(box, { name, by }); },
    boxThemes: () => themes,
    setBoxTheme(box, theme, by) { if (theme === null) themes.delete(box); else themes.set(box, { theme, by }); },
    boxLayouts: () => layouts,
    setBoxLayout(box, layout, by) { if (layout === null) layouts.delete(box); else layouts.set(box, { layout, by }); },
    lookOf: (name) => looks.get(nameKey(name)) ?? null,
    setLook(name, look) { if (look === null) looks.delete(nameKey(name)); else looks.set(nameKey(name), look); },
    session: (token) => { const s = sessions.get(tokenKey(token)); return s ? { ...s } : undefined; },
    saveSession(token, s) { sessions.set(tokenKey(token), { id: s.id, name: s.name, ip: s.ip, since: s.since }); },
    deleteSession(token) { sessions.delete(tokenKey(token)); },
    deleteSessionsBefore(since) { for (const [k, s] of sessions) if (s.since < since) sessions.delete(k); },
    device: (token) => { const d = devices.get(tokenKey(token)); return d ? { ...d } : undefined; },
    addDevice(token, d) { devices.set(tokenKey(token), { ...d }); },
    touchDevice(token, label, seen) { const d = devices.get(tokenKey(token)); if (d) Object.assign(d, { label, seen }); },
    devices: () => [...devices.values()].sort((a, b) => a.since - b.since).map((d) => ({ ...d })),
    deleteDevice(id) { for (const [k, d] of devices) if (d.id === id) return devices.delete(k); return false; },
    deleteDevicesSeenBefore(seen) { for (const [k, d] of devices) if (d.seen < seen) devices.delete(k); },
    addInvite(token, by, until) { invites.set(tokenKey(token), { by, until }); },
    takeInvite(token, now) {
      const k = tokenKey(token), i = invites.get(k);
      invites.delete(k);
      return i && i.until > now ? { ...i } : undefined;
    },
    countInvites: (now) => [...invites.values()].filter((i) => i.until > now).length,
    deleteInvitesBefore(until) { for (const [k, i] of invites) if (i.until < until) invites.delete(k); },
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
    layouts: db.prepare('SELECT box, layout, by FROM box_layouts'),
    setLayout: db.prepare('INSERT INTO box_layouts (box, layout, by, at) VALUES (?, ?, ?, ?) ON CONFLICT (box) DO UPDATE SET layout = excluded.layout, by = excluded.by, at = excluded.at'),
    resetLayout: db.prepare('DELETE FROM box_layouts WHERE box = ?'),
    channels: db.prepare('SELECT id, name FROM chat_channels ORDER BY id'),
    addChannel: db.prepare('INSERT INTO chat_channels (name, by, at) VALUES (?, ?, ?) RETURNING id, name'),
    renameChannel: db.prepare('UPDATE chat_channels SET name = ?, by = ?, at = ? WHERE id = ?'),
    deleteChannel: db.prepare('DELETE FROM chat_channels WHERE id = ?'),
    deleteChannelMessages: db.prepare('DELETE FROM chat_messages WHERE channel = ?'),
    addMessage: db.prepare('INSERT INTO chat_messages (channel, author, text, at) VALUES (?, ?, ?, ?) RETURNING id, channel, author, text, at'),
    trimMessages: db.prepare(`DELETE FROM chat_messages WHERE channel = ? AND id <= (
      SELECT id FROM chat_messages WHERE channel = ? ORDER BY id DESC LIMIT 1 OFFSET ${CHAT_KEEP})`),
    session: db.prepare('SELECT id, name, ip, since FROM sessions WHERE token = ?'),
    saveSession: db.prepare('INSERT OR REPLACE INTO sessions (token, id, name, ip, since) VALUES (?, ?, ?, ?, ?)'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
    deleteSessionsBefore: db.prepare('DELETE FROM sessions WHERE since < ?'),
    device: db.prepare('SELECT id, label, via, since, seen FROM devices WHERE token = ?'),
    addDevice: db.prepare('INSERT INTO devices (token, id, label, via, since, seen) VALUES (?, ?, ?, ?, ?, ?)'),
    touchDevice: db.prepare('UPDATE devices SET label = ?, seen = ? WHERE token = ?'),
    devices: db.prepare('SELECT id, label, via, since, seen FROM devices ORDER BY since'),
    deleteDevice: db.prepare('DELETE FROM devices WHERE id = ?'),
    deleteDevicesSeenBefore: db.prepare('DELETE FROM devices WHERE seen < ?'),
    addInvite: db.prepare('INSERT INTO device_invites (token, by, until) VALUES (?, ?, ?)'),
    takeInvite: db.prepare('DELETE FROM device_invites WHERE token = ? RETURNING by, until'),
    countInvites: db.prepare('SELECT COUNT(*) AS n FROM device_invites WHERE until > ?'),
    deleteInvitesBefore: db.prepare('DELETE FROM device_invites WHERE until < ?'),
    history: db.prepare('SELECT id, channel, author, text, at FROM (SELECT * FROM chat_messages WHERE channel = ? ORDER BY id DESC LIMIT ?) ORDER BY id'),
    boardItems: db.prepare('SELECT id, board, item FROM board_items ORDER BY id'),
    deleteBoardItem: db.prepare('DELETE FROM board_items WHERE id = ?'),
    addBoardItem: db.prepare('INSERT INTO board_items (board, item) VALUES (?, ?)'),
    dropBoardItems: db.prepare('DELETE FROM board_items WHERE id IN (SELECT id FROM board_items WHERE board = ? ORDER BY id LIMIT ?)'),
    clearBoard: db.prepare('DELETE FROM board_items WHERE board = ?'),
  };
  const row = (r) => (r ? { ...r } : r); // objets sans prototype de node:sqlite -> objets ordinaires (JSON, tests)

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
    /** Aménagements : Map numéro -> { layout, by } (box disparus et aménagements devenus invalides ignorés). */
    boxLayouts() {
      const out = new Map();
      for (const r of q.layouts.all()) {
        const layout = r.box >= 0 && r.box < BOXES.length ? parseLayout(r.layout) : null;
        if (layout) out.set(r.box, { layout, by: r.by });
      }
      return out;
    },
    /** layout null : le box reprend son aménagement d'origine. */
    setBoxLayout(box, layout, by) {
      if (layout === null) q.resetLayout.run(box);
      else q.setLayout.run(box, JSON.stringify(layout), by, Date.now());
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
    /** Salons du chat, dans l'ordre de création : [{ id, name }]. */
    chatChannels: () => q.channels.all().map(row),
    addChannel: (name, by) => row(q.addChannel.get(name, by, Date.now())),
    renameChannel: (id, name, by) => q.renameChannel.run(name, by, Date.now(), id).changes > 0,
    /** Supprime le salon et ses messages. */
    deleteChannel(id) {
      q.deleteChannelMessages.run(id);
      return q.deleteChannel.run(id).changes > 0;
    },
    /** Ajoute un message (les plus anciens au-delà de CHAT_KEEP sont effacés) ; renvoie le message enregistré. */
    addMessage(channel, author, text, at) {
      const m = row(q.addMessage.get(channel, author, text, at));
      q.trimMessages.run(channel, channel);
      return m;
    },
    /** Derniers messages d'un salon, du plus ancien au plus récent. */
    chatHistory: (channel, limit) => q.history.all(channel, limit).map(row),
    /** Session gardée pour ce jeton : { id, name, ip, since }, ou undefined. */
    session: (token) => row(q.session.get(tokenKey(token))),
    saveSession: (token, s) => { q.saveSession.run(tokenKey(token), s.id, s.name, s.ip, s.since); },
    deleteSession: (token) => { q.deleteSession.run(tokenKey(token)); },
    /** Oublie les sessions ouvertes avant cette date (expirées). */
    deleteSessionsBefore: (since) => { q.deleteSessionsBefore.run(since); },
    /** Appareil rattaché à ce jeton : { id, label, via, since, seen }, ou undefined. */
    device: (token) => row(q.device.get(tokenKey(token))),
    addDevice: (token, d) => { q.addDevice.run(tokenKey(token), d.id, d.label, d.via, d.since, d.seen); },
    /** Dernière connexion depuis cet appareil (prénom utilisé, date). */
    touchDevice: (token, label, seen) => { q.touchDevice.run(label, seen, tokenKey(token)); },
    /** Appareils rattachés, du plus ancien au plus récent (sans les jetons). */
    devices: () => q.devices.all().map(row),
    deleteDevice: (id) => q.deleteDevice.run(id).changes > 0,
    /** Oublie les appareils qui ne sont pas revenus depuis cette date. */
    deleteDevicesSeenBefore: (seen) => { q.deleteDevicesSeenBefore.run(seen); },
    addInvite: (token, by, until) => { q.addInvite.run(tokenKey(token), by, until); },
    /** Consomme une invitation (usage unique) : { by, until } si elle existait et n'avait pas expiré, sinon undefined. */
    takeInvite(token, now) {
      const i = row(q.takeInvite.get(tokenKey(token)));
      return i && i.until > now ? i : undefined;
    },
    /** Invitations encore valables. */
    countInvites: (now) => q.countInvites.get(now).n,
    deleteInvitesBefore: (until) => { q.deleteInvitesBefore.run(until); },
    /**
     * Contenu des tableaux, dans l'ordre de tracé : un tableau d'éléments par tableau blanc (BOARD_COUNT). Les lignes
     * devenues invalides (tableau disparu, couleur retirée…) sont effacées : la base garde exactement ce que voit la salle
     * (dropBoardItems retire les n plus anciennes lignes, celles que la salle retire de son côté).
     */
    boardItems() {
      const out = Array.from({ length: BOARD_COUNT }, () => []);
      for (const r of q.boardItems.all()) {
        const item = r.board >= 0 && r.board < BOARD_COUNT ? parseBoardItem(r.item) : null;
        if (item) out[r.board].push(item);
        else q.deleteBoardItem.run(r.id);
      }
      return out;
    },
    addBoardItem: (b, item) => { q.addBoardItem.run(b, JSON.stringify(item)); },
    /** Efface les n plus anciens éléments du tableau b (tableau trop plein). */
    dropBoardItems: (b, n) => { q.dropBoardItems.run(b, n); },
    clearBoard: (b) => { q.clearBoard.run(b); },
    close: () => db.close(),
  };
}
