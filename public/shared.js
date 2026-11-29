// Règles de la salle partagées par le serveur (Node) et le navigateur : une seule source de vérité.
// Ce module doit rester pur : ni DOM, ni Three.js, ni API Node.
//
// Unités : les positions échangées sont en « unités salle » (1 unité = 2 cm). Le club fait
// WORLD x WORLD unités (20 m x 20 m), l'open space s'étend à l'est jusqu'à BOUNDS.x1 (51,6 m).
// La 3D travaille en mètres, centre du club = (0, 0) : voir toMeters / toUnits.

export const WORLD = 1000;
export const METERS_PER_UNIT = 1 / 50;
export const BOUNDS = { x0: 0, x1: 3080, y0: 0, y1: 1000 }; // x1 = toUnits(51.6), fin des box
/** Point d'arrivée : le hall de l'open space (x = 15,5 m, dans l'axe de la porte du club), à ± 1 m près en x. */
export const SPAWN = { x: 1275, y: 500, spread: 100 };

/** Mètres (repère 3D) -> unités salle. */
export const toUnits = (m) => m / METERS_PER_UNIT + WORLD / 2;
/** Unités salle -> mètres (repère 3D). */
export const toMeters = (u) => (u - WORLD / 2) * METERS_PER_UNIT;

// ---------- participants ----------

export const MAX_LISTENERS = 50;
export const NAME_MAX = 24;

// ---------- box de l'open space ----------
// 6 box vitrés (3 de part et d'autre du couloir central), en mètres dans le repère 3D.
// Chacun a 9 postes double écran et une table de réunion de 11 places face à une télé (office.js).
export const BOX_X = [18.6, 29.6, 40.6, 51.6]; // cloisons entre box, d'ouest en est (11 m : on circule à l'aise)
export const BOX_CORRIDOR = 1.6;             // couloir central : z de -1.6 à 1.6
export const BOX_BACK = 9.95;                // mur du fond
export const BOX_NAMES = ['Atlas', 'Boréal', 'Cobalt', 'Delta', 'Écho', 'Fjord'];
export const BOX_NAME_MAX = 24;
/** Thèmes de décoration des box (public/themes.js) : [clé, libellé]. */
export const BOX_THEMES = [
  ['office', 'Bureau'], ['zen', 'Jungle zen'], ['lounge', 'Lounge'], ['cafe', 'Café'], ['library', 'Bibliothèque'],
  ['neon', 'Gaming néon'], ['space', 'Espace'], ['medieval', 'Médiéval'], ['chalet', 'Chalet'],
];
/** Thème de chaque box tant que personne n'en a choisi un autre. */
export const DEFAULT_BOX_THEMES = ['office', 'zen', 'library', 'lounge', 'cafe', 'neon'];
export const BOX_DESKS = 9;
export const BOX_TABLE_SEATS = 11;
/** side -1 : au nord du couloir, 1 : au sud. Limites intérieures en unités salle (ux0..ux1, uy0..uy1). */
export const BOXES = [-1, 1].flatMap((side) => BOX_X.slice(0, -1).map((x0, i) => {
  const x1 = BOX_X[i + 1], z0 = side * BOX_CORRIDOR, z1 = side * BOX_BACK;
  return { side, x0, x1, ux0: toUnits(x0), ux1: toUnits(x1), uy0: toUnits(Math.min(z0, z1)), uy1: toUnits(Math.max(z0, z1)) };
}));
/** Numéro du box où se trouve (x, y) en unités salle, ou -1 hors des box. */
export const boxAt = (x, y) => BOXES.findIndex((b) => x > b.ux0 && x < b.ux1 && y > b.uy0 && y < b.uy1);
/** Deux personnes dans le même box ? */
export const sameBox = (a, b) => { const k = boxAt(a.x, a.y); return k >= 0 && k === boxAt(b.x, b.y); };

export const SEAT_COUNT = BOXES.length * (BOX_DESKS + BOX_TABLE_SEATS); // office.js

// ---------- son ----------

export const SAMPLE_RATE = 48000;
/** Type des paquets audio sur le WebSocket /api/audio : [type][...]. */
export const AUDIO = { MUSIC: 1, VOICE: 2 };

// Courbe commune : plein volume jusqu'à `full`, silence à partir de `silent`, décroissance quadratique entre les deux.
const falloff = (d, full, silent) => {
  if (d <= full) return 1;
  if (d >= silent) return 0;
  const t = (d - full) / (silent - full);
  return (1 - t) * (1 - t);
};

// Musique : volume selon la distance aux enceintes (centre du club).
export const SPEAKER = { x: WORLD / 2, y: WORLD / 2 };
export const MUSIC_FULL = 175;   // juste devant les enceintes
export const MUSIC_SILENT = 640; // fond du bar et du carré VIP : très bas
export const musicVolumeAt = (d) => falloff(d, MUSIC_FULL, MUSIC_SILENT);

// Voix : pleine à moins de 1,6 m, inaudible au-delà de 12 m.
export const VOICE_FULL = 80;
export const VOICE_SILENT = 600;
export const voiceVolumeAt = (d) => falloff(d, VOICE_FULL, VOICE_SILENT);
/** Au-delà, le serveur ne relaie pas une voix (marge : ses positions ont jusqu'à 100 ms de retard). */
export const VOICE_RELAY_RANGE = VOICE_SILENT + 20;
/** Dans un même box, tout le monde s'entend à plein volume ; ailleurs, selon la distance. */
export const voiceVolumeBetween = (a, b) => (sameBox(a, b) ? 1 : voiceVolumeAt(Math.hypot(a.x - b.x, a.y - b.y)));
/** Le serveur relaie-t-il la voix de a vers b ? */
export const voiceReaches = (a, b) => sameBox(a, b) || Math.hypot(a.x - b.x, a.y - b.y) <= VOICE_RELAY_RANGE;

// ---------- partage d'écran (box seulement) ----------
// WebSocket /api/screen, à part de l'audio pour qu'une grosse image ne retarde pas les voix.
// Client -> serveur : [type][données] ; serveur -> clients : [type][id émetteur sur 8 octets][données].
// Image (VP8) : [drapeaux (1 = image clé)][numéro d'ordre sur 4 octets][VP8]. Son : Opus stéréo.
export const SCREEN = { VIDEO: 1, AUDIO: 2 };
export const SCREEN_MAX_PER_BOX = 4;   // mosaïque 2 x 2 sur la télé
export const SCREEN_PACKET_MAX = 1024 * 1024;
/**
 * Plafond de débit d'un partage (image + son), en octets : 1,5 Mo/s en moyenne, réserve de 4 Mo pour les
 * images clés. Un partage normal tourne autour de 0,25 Mo/s (0,5 Mo/s sur une vidéo qui bouge beaucoup) :
 * le plafond n'arrête qu'un envoi anormal, qui saturerait sinon la bande passante du serveur.
 */
export const SCREEN_BYTES = { rate: 1.5e6, burst: 4e6 };
export const SCREEN_VIDEO = { codec: 'vp8', maxWidth: 1920, maxHeight: 1080, fps: 12, bitrate: 2_000_000, keyEvery: 2000 };

// ---------- personnages ----------
// Pièces et couleurs des personnages (humans.js), et choix possibles dans « Mon personnage ».

export const SKINS = ['#f3cfb3', '#e0ac85', '#c68863', '#8d5a3b', '#5c3a26'];
export const CLOTHES = ['#e63946', '#f4a261', '#2a9d8f', '#457b9d', '#8338ec', '#ff006e', '#fb5607',
  '#3a86ff', '#06d6a0', '#ffbe0b', '#22223b', '#f1faee', '#9d0208', '#4cc9f0', '#b5179e'];
export const HAIRS = ['#151515', '#3b2416', '#7a4a24', '#d8b45a', '#a83232', '#e8e8e8', '#5a3fa0', '#2b9fd6'];
export const GENDERS = [['men', 'Homme'], ['women', 'Femme']];
/** Tenues complètes par silhouette : [clé, libellé, poids dans le tirage au hasard]. Chacune a sa tête. */
export const OUTFITS = {
  men: [['Casual2', 'Décontracté', 4], ['CasualHoodie', 'Sweat à capuche', 4], ['Beach', 'Plage', 2], ['Punk', 'Punk', 2],
    ['Suit', 'Costume', 3], ['Farmer', 'Fermier', 1], ['Worker', 'Ouvrier', 1], ['Adventurer', 'Aventurier', 1],
    ['King', 'Roi', 0.3], ['Spacesuit', 'Astronaute', 0.3], ['Swat', 'Intervention', 0.3]],
  women: [['Casual', 'Décontractée', 5], ['Formal', 'Habillée', 3], ['Punk', 'Punk', 2], ['Suit', 'Tailleur', 3],
    ['Adventurer', 'Aventurière', 1], ['Witch', 'Sorcière', 0.6], ['Medieval', 'Médiévale', 0.6], ['Worker', 'Ouvrière', 1],
    ['SciFi', 'Science-fiction', 0.3], ['Soldier', 'Soldate', 0.3]],
};
/** Têtes sans casque ni chapeau, échangées entre tenues par le tirage au hasard. */
export const FREE_HEADS = {
  men: ['Casual2', 'CasualHoodie', 'Beach', 'Punk', 'Suit', 'Adventurer'],
  women: ['Casual', 'Formal', 'Punk', 'Suit', 'Adventurer'],
};
export const SCALE_RANGE = [0.94, 1.04];
/**
 * Allure choisie : { gender, outfit, head (tenue dont on prend la tête), skin, hair,
 * top, bottom (couleur du haut / du bas, ou null : celle de la tenue), scale }. null : tirée du prénom.
 */

// ---------- danses ----------

export const DANCES = [
  ['none', 'Aucune'], ['bounce', 'Rebond'], ['sway', 'Balancement'], ['handsup', 'Bras en l’air'],
  ['robot', 'Robot'], ['chicken', 'Poulet'], ['disco', 'Disco'], ['helico', 'Hélico'],
];
export const DANCE_POWERS = [[0, 'Doucement'], [1, 'Normal'], [2, 'À fond']];
export const DEFAULT_DANCE = { style: 'bounce', power: 1 };

// ---------- lumières ----------

export const LIGHT_MODES = [
  ['off', 'Éteint'], ['glow', 'Ambiance'], ['disco', 'Disco'], ['lasers', 'Lasers'], ['rainbow', 'Arc-en-ciel'],
];
export const LIGHT_COLORS = ['#ff7a45', '#ff3d7f', '#b44dff', '#4d7cff', '#2ad4ff', '#2bd97c', '#ffd43b', '#ffffff'];
export const DEFAULT_LIGHTS = { mode: 'glow', color: LIGHT_COLORS[0], by: '' };

// ---------- tableau blanc ----------
// Coordonnées normalisées (0..1) ; épaisseurs et tailles de texte en millièmes de la largeur.

export const BOARD_W = 2048;
export const BOARD_H = 922;
export const BOARD_BG = '#fbfbf8';
export const BOARD_COLORS = ['#111111', '#e63946', '#1d4ed8', '#15803d', '#f59e0b'];
export const BOARD_PEN_SIZES = [['Fin', 3], ['Moyen', 6], ['Épais', 12]];
export const BOARD_TEXT_SIZES = { 3: 28, 6: 44, 12: 72 }; // épaisseur du feutre -> taille du texte
export const BOARD_ERASER_W = 40; // la gomme trace dans la couleur du fond
export const BOARD_TEXT_MAX = 120;
export const BOARD_LINE_MAX = 1000; // coordonnées par trait (un trait plus long est envoyé en morceaux)
export const BOARD_MAX_ITEMS = 4000;
export const BOARD_MAX_COORDS = 300_000; // au-delà, les plus anciens éléments disparaissent
