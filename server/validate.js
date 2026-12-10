// Validation des données reçues des navigateurs : tout ce qui entre passe par ici.
// Chaque fonction renvoie une valeur propre, ou null si la donnée est invalide.
import {
  BOUNDS, NAME_MAX, SEAT_COUNT, BOXES, BOX_NAME_MAX, CHAT_TEXT_MAX, CHAT_CHANNEL_MAX, BOX_THEMES, SKINS, HAIRS, CLOTHES, OUTFITS, SCALE_RANGE, DANCES, DANCE_POWERS, EMOTES, LIGHT_MODES,
  BOARD_BG, BOARD_COLORS, BOARD_PEN_SIZES, BOARD_ERASER_W, BOARD_TEXT_SIZES, BOARD_TEXT_MAX, BOARD_LINE_MAX,
  BOX_W, BOX_D, BOX_SEAT_MAX, TV_OFF, TV_SCALES, BOARDS_PER_BOX, LAYOUT_MAX_ITEMS, LAYOUT_ITEMS, TABLE_SIZES, WALL_MODES, WALLPAPERS, DEFAULT_WALL_COLOR, layoutSeats,
} from '../public/shared.js';
import { TV_CHANNEL_COUNT } from './channels.js';

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
const DANCE_STYLES = DANCES.map(([k]) => k);
const POWER_LEVELS = DANCE_POWERS.map(([k]) => k);
const LIGHT_KEYS = LIGHT_MODES.map(([k]) => k);
const EMOTE_KEYS = EMOTES.map(([k]) => k);
const INK = [...BOARD_COLORS, BOARD_BG]; // la gomme trace dans la couleur du fond
const LINE_WIDTHS = [...BOARD_PEN_SIZES.map(([, w]) => w), BOARD_ERASER_W];
const TEXT_SIZES = Object.values(BOARD_TEXT_SIZES);
const TITLE_MAX = 200;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const unit = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
const round4 = (v) => Math.round(v * 10000) / 10000;

/** Code d'accès : majuscules et chiffres seulement (tirets et espaces ignorés). */
export const normalizeCode = (c) => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function cleanName(n) {
  const s = String(n ?? '').replace(CONTROL_CHARS, '').replace(/[<>]/g, '').trim().slice(0, NAME_MAX);
  return s || 'Anonyme';
}

/** Renommage d'un box : { box, name }. Un nom vide rend le nom d'origine (name: ''). null si invalide. */
export function validBoxName(body) {
  const box = body?.box;
  if (!Number.isInteger(box) || box < 0 || box >= BOXES.length || typeof body?.name !== 'string') return null;
  return { box, name: body.name.replace(CONTROL_CHARS, '').replace(/[<>]/g, '').trim().slice(0, BOX_NAME_MAX) };
}

/** Message de chat : { channel, text }. Retours à la ligne gardés (3 au plus d'affilée), autres caractères de contrôle retirés. */
export function validChatMessage(body) {
  const channel = body?.channel;
  if (!Number.isSafeInteger(channel) || channel < 1 || typeof body?.text !== 'string') return null;
  const text = body.text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .replace(/\n{4,}/g, '\n\n\n').trim().slice(0, CHAT_TEXT_MAX);
  return text ? { channel, text } : null;
}

/** Nom de salon : une ligne, sans < >, 1 à CHAT_CHANNEL_MAX caractères. null si vide ou invalide. */
export const cleanChannelName = (n) => (typeof n === 'string' && n.replace(/\s+/g, ' ').replace(CONTROL_CHARS, '').replace(/[<>]/g, '').trim().slice(0, CHAT_CHANNEL_MAX)) || null;

/** Opération sur les salons : { op: 'create', name } | { op: 'rename', id, name } | { op: 'delete', id }. null si invalide. */
export function validChannelOp(body) {
  const id = body?.id;
  if (body?.op === 'create') { const name = cleanChannelName(body.name); return name && { op: 'create', name }; }
  if (!Number.isSafeInteger(id) || id < 1) return null;
  if (body?.op === 'rename') { const name = cleanChannelName(body.name); return name && { op: 'rename', id, name }; }
  if (body?.op === 'delete') return { op: 'delete', id };
  return null;
}

/** Thème d'un box : { box, theme }. null si invalide. */
export function validBoxTheme(body) {
  const box = body?.box;
  if (!Number.isInteger(box) || box < 0 || box >= BOXES.length || !BOX_THEMES.some(([k]) => k === body?.theme)) return null;
  return { box, theme: body.theme };
}

/**
 * Allure d'un personnage (« Mon personnage », shared.js). null : celle tirée du prénom.
 * undefined si invalide.
 */
export function validLook(look) {
  if (look === null) return null;
  if (!look || typeof look !== 'object' || !Object.hasOwn(OUTFITS, look.gender)) return undefined;
  const { gender, outfit, head, skin, hair, top, bottom, scale } = look;
  const outfits = OUTFITS[gender].map(([k]) => k);
  const cloth = (c) => c === null || CLOTHES.includes(c);
  if (!outfits.includes(outfit) || !outfits.includes(head) || !SKINS.includes(skin) || !HAIRS.includes(hair)) return undefined;
  if (!cloth(top) || !cloth(bottom) || typeof scale !== 'number' || !(scale >= SCALE_RANGE[0] && scale <= SCALE_RANGE[1])) return undefined;
  return { gender, outfit, head, skin, hair, top, bottom, scale: Math.round(scale * 1000) / 1000 };
}

export const cleanTitle = (t) => String(t ?? '').replace(CONTROL_CHARS, '').slice(0, TITLE_MAX);

/** Position ramenée dans les limites de la salle. */
export function validPos(body) {
  const x = Number(body?.x), y = Number(body?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x: clamp(x, BOUNDS.x0, BOUNDS.x1), y: clamp(y, BOUNDS.y0, BOUNDS.y1) };
}

export function validDance(body) {
  if (!DANCE_STYLES.includes(body?.style) || !POWER_LEVELS.includes(body?.power)) return null;
  return { style: body.style, power: body.power };
}

/** Émote jouée (EMOTES) : sa clé, ou null. */
export function validEmote(body) {
  return EMOTE_KEYS.includes(body?.emote) ? body.emote : null;
}

export function validLights(body) {
  if (!LIGHT_KEYS.includes(body?.mode) || !/^#[0-9a-f]{6}$/i.test(body?.color ?? '')) return null;
  return { mode: body.mode, color: body.color.toLowerCase() };
}

const WALL_KEYS = WALL_MODES.map(([k]) => k), PAPER_KEYS = WALLPAPERS.map(([k]) => k);
const inRange = (v, max) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const cm = (v) => Math.round(v * 100) / 100;

/**
 * Aménagement d'un box (voir shared.js) : { items, decor, walls }, nettoyé (positions au centimètre).
 * null si invalide : objet inconnu, hors du box, trop d'objets ou de places assises.
 */
export function validLayout(l) {
  if (!l || typeof l !== 'object' || !Array.isArray(l.items) || l.items.length > LAYOUT_MAX_ITEMS) return null;
  const items = [];
  for (const it of l.items) {
    if (!it || !Object.hasOwn(LAYOUT_ITEMS, it.k) || !inRange(it.u, BOX_W) || !inRange(it.w, BOX_D)) return null;
    if (!Number.isInteger(it.r) || it.r < 0 || it.r > 7) return null;
    const out = { k: it.k, u: cm(it.u), w: cm(it.w), r: it.r, s: Number.isInteger(it.s) && it.s >= 0 && it.s < 1000 ? it.s : 0 };
    if (it.k === 'table') {
      if (!TABLE_SIZES.includes(it.c)) return null;
      out.c = it.c;
    }
    if (LAYOUT_ITEMS[it.k].screen && it.z !== undefined && it.z !== 1) { // télé agrandie ou réduite
      if (!TV_SCALES.includes(it.z)) return null;
      out.z = it.z;
    }
    if (LAYOUT_ITEMS[it.k].board) { // tableau blanc : un emplacement libre (sa page)
      if (!Number.isInteger(it.n) || it.n < 0 || it.n >= BOARDS_PER_BOX || items.some((o) => LAYOUT_ITEMS[o.k].board && o.n === it.n)) return null;
      out.n = it.n;
    }
    items.push(out);
  }
  const w = l.walls ?? {};
  if (!WALL_KEYS.includes(w.m)) return null;
  const walls = { m: w.m };
  if (w.m === 'color') walls.c = /^#[0-9a-f]{6}$/i.test(w.c ?? '') ? w.c.toLowerCase() : DEFAULT_WALL_COLOR;
  if (w.m === 'paper') { if (!PAPER_KEYS.includes(w.p)) return null; walls.p = w.p; }
  const layout = { items, decor: l.decor !== false, walls };
  return layoutSeats(layout).length <= BOX_SEAT_MAX ? layout : null;
}

/** « Ne pas déranger » d'un box : { box, on }. null si invalide. */
export function validBoxDnd(body) {
  const box = body?.box;
  if (!Number.isInteger(box) || box < 0 || box >= BOXES.length || typeof body?.on !== 'boolean') return null;
  return { box, on: body.on };
}

/** Chaîne d'une télé d'un box : { box, tv (rang parmi ses télés de chaînes), channel } (TV_OFF : éteinte). null si invalide. */
export function validBoxTv(body) {
  const box = body?.box, tv = body?.tv, channel = body?.channel;
  if (!Number.isInteger(box) || box < 0 || box >= BOXES.length) return null;
  if (!Number.isInteger(tv) || tv < 0 || tv >= LAYOUT_MAX_ITEMS) return null;
  if (!Number.isInteger(channel) || channel < TV_OFF || channel >= TV_CHANNEL_COUNT) return null;
  return { box, tv, channel };
}

/** Aménagement envoyé pour un box : { box, layout } (layout null : celui d'origine). null si invalide. */
export function validBoxLayout(body) {
  const box = body?.box;
  if (!Number.isInteger(box) || box < 0 || box >= BOXES.length) return null;
  if (body.layout === null) return { box, layout: null };
  const layout = validLayout(body.layout);
  return layout && { box, layout };
}

/** Numéro de poste, ou null pour se lever. undefined si invalide. */
export function validSeat(body) {
  const seat = body?.seat;
  if (seat === null) return null;
  return Number.isInteger(seat) && seat >= 0 && seat < SEAT_COUNT ? seat : undefined;
}

/** Élément du tableau blanc : trait { t: 'line', c, w, p: [x, y, ...] } ou texte { t: 'text', c, s, x, y, text }. */
export function validBoardItem(it) {
  if (!it || typeof it !== 'object' || !INK.includes(it.c)) return null;
  if (it.t === 'line') {
    const p = it.p;
    if (!LINE_WIDTHS.includes(it.w) || !Array.isArray(p) || p.length < 2 || p.length > BOARD_LINE_MAX || p.length % 2) return null;
    if (!p.every(unit)) return null;
    return { t: 'line', c: it.c, w: it.w, p: p.map(round4) };
  }
  if (it.t === 'text') {
    if (!TEXT_SIZES.includes(it.s) || !unit(it.x) || !unit(it.y) || typeof it.text !== 'string') return null;
    const text = it.text.replace(CONTROL_CHARS, '').slice(0, BOARD_TEXT_MAX);
    return text ? { t: 'text', c: it.c, s: it.s, x: it.x, y: it.y, text } : null;
  }
  return null;
}
