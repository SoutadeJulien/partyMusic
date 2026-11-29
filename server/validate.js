// Validation des données reçues des navigateurs : tout ce qui entre passe par ici.
// Chaque fonction renvoie une valeur propre, ou null si la donnée est invalide.
import {
  BOUNDS, NAME_MAX, SEAT_COUNT, BOXES, BOX_NAME_MAX, BOX_THEMES, SKINS, HAIRS, CLOTHES, OUTFITS, SCALE_RANGE, DANCES, DANCE_POWERS, LIGHT_MODES,
  BOARD_BG, BOARD_COLORS, BOARD_PEN_SIZES, BOARD_ERASER_W, BOARD_TEXT_SIZES, BOARD_TEXT_MAX, BOARD_LINE_MAX,
} from '../public/shared.js';

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
const DANCE_STYLES = DANCES.map(([k]) => k);
const POWER_LEVELS = DANCE_POWERS.map(([k]) => k);
const LIGHT_KEYS = LIGHT_MODES.map(([k]) => k);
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

export function validLights(body) {
  if (!LIGHT_KEYS.includes(body?.mode) || !/^#[0-9a-f]{6}$/i.test(body?.color ?? '')) return null;
  return { mode: body.mode, color: body.color.toLowerCase() };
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
