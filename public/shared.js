// Règles de la salle partagées par le serveur (Node) et le navigateur : une seule source de vérité.
// Ce module doit rester pur : ni DOM, ni Three.js, ni API Node.
//
// Unités : les positions échangées sont en « unités salle » (1 unité = 2 cm). Le club fait
// WORLD x WORLD unités (20 m x 20 m) ; à l'est l'open space (jusqu'à 51,6 m), au sud du hall la cafétéria, et
// tout autour le jardin, jusqu'à BOUNDS (80 m à l'est, 30 m au sud).
// La 3D travaille en mètres, centre du club = (0, 0) : voir toMeters / toUnits.

export const WORLD = 1000;
export const METERS_PER_UNIT = 1 / 50;
export const BOUNDS = { x0: 0, x1: 4500, y0: 0, y1: 2000 }; // x1 = toUnits(80), y1 = toUnits(30) : fond du jardin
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

// ---------- chat (salons créés, renommés, supprimés par n'importe qui) ----------
export const CHAT_TEXT_MAX = 500;         // caractères par message
export const CHAT_CHANNEL_MAX = 32;       // caractères par nom de salon
export const CHAT_CHANNELS_MAX = 20;      // salons au plus
export const CHAT_HISTORY = 100;          // messages par salon envoyés à l'arrivée
export const CHAT_KEEP = 1000;            // messages gardés par salon (les plus anciens sont effacés)
export const CHAT_DEFAULT_CHANNEL = 1;    // « général » : ni renommable ni supprimable
/** Thèmes de décoration des box (public/themes.js) : [clé, libellé]. */
export const BOX_THEMES = [
  ['office', 'Bureau'], ['zen', 'Jungle zen'], ['lounge', 'Lounge'], ['cafe', 'Café'], ['library', 'Bibliothèque'],
  ['neon', 'Gaming néon'], ['space', 'Espace'], ['medieval', 'Médiéval'], ['chalet', 'Chalet'],
];
/** Thème de chaque box tant que personne n'en a choisi un autre. */
export const DEFAULT_BOX_THEMES = ['office', 'zen', 'library', 'lounge', 'cafe', 'neon'];
/** side -1 : au nord du couloir, 1 : au sud. Limites intérieures en unités salle (ux0..ux1, uy0..uy1). */
export const BOXES = [-1, 1].flatMap((side) => BOX_X.slice(0, -1).map((x0, i) => {
  const x1 = BOX_X[i + 1], z0 = side * BOX_CORRIDOR, z1 = side * BOX_BACK;
  return { side, x0, x1, ux0: toUnits(x0), ux1: toUnits(x1), uy0: toUnits(Math.min(z0, z1)), uy1: toUnits(Math.max(z0, z1)) };
}));
/** Numéro du box où se trouve (x, y) en unités salle, ou -1 hors des box. */
export const boxAt = (x, y) => BOXES.findIndex((b) => x > b.ux0 && x < b.ux1 && y > b.uy0 && y < b.uy1);
/** Deux personnes dans le même box ? */
export const sameBox = (a, b) => { const k = boxAt(a.x, a.y); return k >= 0 && k === boxAt(b.x, b.y); };

// ---------- aménagement des box (éditeur : box-editor.js ; 3D : furniture.js ; serveur : validBoxLayout) ----------
// Repère d'un box, en mètres : u de la cloison ouest (0) vers l'est (BOX_W), w du mur de la télé (0) vers l'autre
// bout (BOX_D) ; le même pour les box du nord et du sud. Un aménagement : { items, decor, walls } où
//   items : objets posés { k (clé de LAYOUT_ITEMS), u, w, r (huitièmes de tour), c (chaises d'une table), s (graine du désordre) }
//   decor : garder les meubles et les objets du thème (sinon : seulement son sol et son style de table et de chaises)
//   walls : { m (WALL_MODES), c (couleur #rrggbb), p (WALLPAPERS) } : revêtement intérieur des cloisons, façade exceptée
export const BOX_W = 11, BOX_D = 8.35;
export const BOX_SEAT_MAX = 40;    // places assises au plus dans un box
export const LAYOUT_MAX_ITEMS = 80;
export const TABLE_SIZES = [4, 6, 8, 10, 12]; // chaises autour d'une table de réunion (4 : table ronde)
export const LAYOUT_GROUPS = [
  ['work', 'Travail'], ['tv', 'Télés'], ['walls', 'Aux murs'], ['lounge', 'Salon'], ['storage', 'Rangement'], ['deco', 'Lumières et déco'], ['plants', 'Plantes'], ['rugs', 'Tapis'],
];
// seats : places d'un objet, dans son repère (x, z ; tourné vers +Z), pose assise (avatars.js) à la hauteur seatY.
const sofa2 = { seats: [[-0.42, 0.08], [0.42, 0.08]], seatY: 0.45 }, sofa3 = { seats: [[-0.7, 0.08], [0, 0.08], [0.7, 0.08]], seatY: 0.45 };
const armchair = { seats: [[0, 0.08]], seatY: 0.45 };
/** Objets que l'on peut poser : clé -> { label, group, rug (à plat au sol), seats, seatY }. desk, table et chair : furniture.js. */
export const LAYOUT_ITEMS = {
  desk: { label: 'Poste de travail', group: 'work' },
  table: { label: 'Table de réunion', group: 'work' },
  chair: { label: 'Chaise', group: 'work' },
  barTable: { label: 'Mange-debout', group: 'work' },
  highStool: { label: 'Tabouret haut', group: 'work' },
  sofa: { label: 'Canapé', group: 'lounge', ...sofa2 },
  sofaLong: { label: 'Grand canapé', group: 'lounge', ...sofa3 },
  couchPillows: { label: 'Canapé à coussins', group: 'lounge', ...sofa2 },
  sofaDesign: { label: 'Canapé design', group: 'lounge', ...sofa2 },
  armchair: { label: 'Fauteuil', group: 'lounge', ...armchair },
  armchairPillows: { label: 'Fauteuil à coussins', group: 'lounge', ...armchair },
  loungeChair: { label: 'Chauffeuse', group: 'lounge', ...armchair },
  coffeeTable: { label: 'Table basse', group: 'lounge' },
  tableCoffeeWood: { label: 'Table basse bois', group: 'lounge' },
  tableCoffeeGlass: { label: 'Table basse verre', group: 'lounge' },
  sideTable: { label: 'Bout de canapé', group: 'lounge' },
  // Télés (furniture.js) : screen 'channel' = chaînes de télé (tv.js, une chaîne par télé), 'share' = partages d'écran
  // du box (screen.js, la même mosaïque sur toutes) ; wall : accrochée à la cloison la plus proche (wallMount).
  tv: { label: 'Télé sur pied (chaînes)', group: 'tv', screen: 'channel' },
  tvWall: { label: 'Télé murale (chaînes)', group: 'tv', screen: 'channel', wall: true },
  shareTv: { label: 'Écran de partage sur pied', group: 'tv', screen: 'share' },
  shareTvWall: { label: 'Écran de partage mural', group: 'tv', screen: 'share', wall: true },
  // Aux murs (furniture.js) : tableau blanc (board : chacun sa page, n = son emplacement, boxBoardId), cadres, affiches,
  // néons et torche (light : ils éclairent devant eux).
  whiteboard: { label: 'Tableau blanc', group: 'walls', wall: true, board: true },
  painting: { label: 'Tableau', group: 'walls', wall: true },
  paintingSmall: { label: 'Petit tableau', group: 'walls', wall: true },
  frameA: { label: 'Cadre photo', group: 'walls', wall: true },
  frameB: { label: 'Cadre photo (paysage)', group: 'walls', wall: true },
  artWarm: { label: 'Toile abstraite (chaude)', group: 'walls', wall: true },
  artCool: { label: 'Toile abstraite (froide)', group: 'walls', wall: true },
  galaxy: { label: 'Affiche galaxie', group: 'walls', wall: true },
  neonCafe: { label: 'Néon « CAFÉ »', group: 'walls', wall: true },
  neonGame: { label: 'Néon « GAME ON »', group: 'walls', wall: true },
  neonGG: { label: 'Néon « GG »', group: 'walls', wall: true },
  bannerRed: { label: 'Bannière rouge', group: 'walls', wall: true },
  bannerBlue: { label: 'Bannière bleue', group: 'walls', wall: true },
  torch: { label: 'Torche murale', group: 'walls', wall: true },
  bookcase: { label: 'Bibliothèque', group: 'storage' },
  bookcaseWide: { label: 'Grande bibliothèque', group: 'storage' },
  bookshelf: { label: 'Étagère à livres', group: 'storage' },
  shelves: { label: 'Étagères', group: 'storage' },
  cabinet: { label: 'Buffet', group: 'storage' },
  cabinetDeco: { label: 'Commode', group: 'storage' },
  kitchenBar: { label: 'Comptoir', group: 'storage' },
  fridgeLarge: { label: 'Frigo', group: 'storage' },
  floorLamp: { label: 'Lampadaire', group: 'deco' },
  lampStanding: { label: 'Lampadaire à abat-jour', group: 'deco' },
  lampRound: { label: 'Lampe boule', group: 'deco' },
  lampSquare: { label: 'Lampe carrée', group: 'deco' },
  coatRack: { label: 'Portemanteau', group: 'deco' },
  speakerTall: { label: 'Enceinte', group: 'deco' },
  trash: { label: 'Corbeille', group: 'deco' },
  plantTall: { label: 'Grande plante', group: 'plants' },
  plantBig: { label: 'Plante touffue', group: 'plants' },
  plantSlim: { label: 'Plante fine', group: 'plants' },
  plantBush: { label: 'Buisson', group: 'plants' },
  pottedPlant: { label: 'Plante en pot', group: 'plants' },
  plantLeafy: { label: 'Plante feuillue', group: 'plants' },
  plantFern: { label: 'Fougère', group: 'plants' },
  cactusA: { label: 'Cactus', group: 'plants' },
  cactusB: { label: 'Grand cactus', group: 'plants' },
  rugRound: { label: 'Tapis rond', group: 'rugs', rug: true },
  rugRect: { label: 'Tapis', group: 'rugs', rug: true },
  rugOval: { label: 'Tapis ovale', group: 'rugs', rug: true },
  rugPattern: { label: 'Tapis à motifs', group: 'rugs', rug: true },
  rugStripes: { label: 'Tapis rayé', group: 'rugs', rug: true },
  carpetRound: { label: 'Tapis rond épais', group: 'rugs', rug: true },
  carpetRect: { label: 'Grand tapis', group: 'rugs', rug: true },
  carpetHouse: { label: 'Tapis du salon', group: 'rugs', rug: true },
};
export const WALL_MODES = [['glass', 'Verre'], ['frosted', 'Verre dépoli'], ['color', 'Couleur'], ['paper', 'Papier peint']];
export const WALLPAPERS = [
  ['stripes', 'Rayures'], ['damask', 'Damassé'], ['brick', 'Briques'], ['wood', 'Lambris'], ['dots', 'Pois'],
  ['chevron', 'Chevrons'], ['diamond', 'Losanges'], ['leaves', 'Feuillage'], ['subway', 'Carreaux de métro'], ['concrete', 'Béton'],
];
export const DEFAULT_WALL_COLOR = '#d8d4cc';

const eighth = (r) => (r * Math.PI) / 4;

/** Épaisseur d'un objet mural (télé, tableau, cadre ; m) : son centre est à cette moitié de la cloison. */
export const WALL_DEPTH = 0.08;
/**
 * Accroche un objet mural à la cloison la plus proche de (u, w), tournée vers la pièce (r : 0 mur de la télé d'origine,
 * 2 cloison ouest, 4 l'autre bout, 6 cloison est). Modifie et renvoie l'objet.
 */
export function wallMount(it) {
  const d = [it.w, BOX_W - it.u, BOX_D - it.w, it.u];
  const i = d.indexOf(Math.min(...d)), half = WALL_DEPTH / 2;
  if (i === 0) { it.w = half; it.r = 0; } else if (i === 1) { it.u = BOX_W - half; it.r = 6; } else if (i === 2) { it.w = BOX_D - half; it.r = 4; } else { it.u = half; it.r = 2; }
  return it;
}
/** Télés de chaînes d'un aménagement, dans l'ordre : leur rang est leur numéro (chaîne propre à chacune, tv.js). */
export const channelTvs = (layout) => (layout?.items ?? []).filter((it) => LAYOUT_ITEMS[it.k]?.screen === 'channel');
/** Point (x, z) du repère d'un objet, dans le repère du box : [u, w]. */
export function itemPoint(it, x, z) {
  const a = eighth(it.r);
  return [it.u + x * Math.cos(a) + z * Math.sin(a), it.w - x * Math.sin(a) + z * Math.cos(a)];
}
/** Chaises d'une table de `c` places, dans le repère de la table : { x, z, h (direction regardée) }. Table en long sur z. */
export function tableChairs(c) {
  if (c === 4) return [0, 1, 2, 3].map((i) => ({ x: Math.sin((i * Math.PI) / 2) * 0.95, z: Math.cos((i * Math.PI) / 2) * 0.95, h: (i * Math.PI) / 2 + Math.PI }));
  const n = c / 2, out = [];
  for (let i = 0; i < n; i++) {
    const z = -(n - 1) * 0.4 + i * 0.8;
    out.push({ x: -1.0, z, h: Math.PI / 2 }, { x: 1.0, z, h: -Math.PI / 2 });
  }
  return out;
}
/** Longueur d'une table rectangulaire de `c` places (m). */
export const tableLength = (c) => (c / 2) * 0.8;

/**
 * Places assises d'un aménagement, dans le repère du box : { u, w, heading, pose?, seatY?, front? } (numéro = rang).
 * front : canapé ou fauteuil, souvent dos au mur : on se relève en avançant (sinon en reculant, côté allée).
 */
export function layoutSeats(layout) {
  const out = [];
  const seat = (it, x, z, h, extra = {}) => {
    const [u, w] = itemPoint(it, x, z);
    out.push({ u, w, heading: h + eighth(it.r), ...extra });
  };
  for (const it of layout.items) {
    if (it.k === 'desk') seat(it, 0, 0.62, Math.PI); // sur la chaise, tourné vers le bureau
    else if (it.k === 'table') for (const ch of tableChairs(it.c)) seat(it, ch.x + Math.sin(ch.h) * 0.1, ch.z + Math.cos(ch.h) * 0.1, ch.h, { pose: 'table' });
    else if (it.k === 'chair') seat(it, 0, 0.1, 0, { pose: 'rest', seatY: 0.48 });
    else for (const [x, z] of LAYOUT_ITEMS[it.k]?.seats ?? []) seat(it, x, z, 0, { pose: 'rest', seatY: LAYOUT_ITEMS[it.k].seatY, front: true });
  }
  return out;
}

/** Aménagement d'origine : table de 10 et une chaise en bout, 9 postes, l'écran de partage et le tableau blanc aux murs. side : BOXES[b].side. */
export function defaultLayout(side) {
  const items = [{ k: 'table', u: 2.6, w: 3.4, r: 0, c: 10 }, { k: 'chair', u: 2.6, w: 5.95, r: 4 }];
  const islands = side < 0 ? [6.15, 2.35] : [2.2, 6.0]; // deux îlots de 4 postes face à face
  for (const iw of islands) for (const s of [1, -1]) for (const du of [-0.72, 0.72]) items.push({ k: 'desk', u: 7.2 + du, w: iw + s * 0.42, r: s > 0 ? 0 : 4 });
  items.push({ k: 'desk', u: 10.5, w: side < 0 ? 4.25 : 4.1, r: 6 }); // contre la cloison est, face au mur
  items.push({ k: 'shareTvWall', u: 2.45, w: WALL_DEPTH / 2, r: 0 }); // au bout de la table, face à elle
  items.push({ k: 'whiteboard', u: WALL_DEPTH / 2, w: 3.4, r: 2, n: 0 }); // cloison ouest, le long de la table
  items.forEach((it, i) => { it.s = (i * 137) % 1000; });
  return { items, decor: true, walls: { m: 'glass' } };
}

// Fauteuils et canapés posés par le décor d'un thème (themes.js), dans le repère du box : [objet, u, w, orientation].
// Orientation : 'away' (0), 'tv' (vers le mur de la télé), 'west', 'east', ou un angle. On peut s'y asseoir (themeSeats).
export const THEME_SEATING = {
  zen: [['armchairPillows', 1.2, 7.6, 'tv'], ['armchairPillows', 3.0, 7.6, 'tv']],
  lounge: [['sofaDesign', 2.1, 7.85, 'tv'], ['loungeChair', 10.4, 1.0, 'west'], ['loungeChair', 10.4, 2.35, 'west'], ['couchPillows', 10.35, 6.8, 'west']],
  library: [['armchair', 3.1, 7.55, -2.6]],
  neon: [['sofaDesign', 2.1, 7.85, 'tv'], ['loungeChair', 10.3, 6.4, 'west']],
  chalet: [['couchLarge', 2.1, 7.85, 'tv'], ['armchairPillows', 10.3, 1.2, 'west'], ['armchairPillows', 10.3, 2.4, 'west']],
};
export const FACE = { away: 0, tv: Math.PI, west: -Math.PI / 2, east: Math.PI / 2 };
const DECOR_ONLY_SEATS = { couchLarge: sofa3 }; // objets du décor absents de l'éditeur d'aménagement
/**
 * Places assises du décor d'un thème, dans le repère du box : { u, w, heading, pose, seatY, front }. Elles suivent celles de
 * l'aménagement (layoutSeats) dans la numérotation du box, et n'existent que si l'aménagement garde le décor.
 */
export function themeSeats(theme) {
  const out = [];
  for (const [k, u, w, face] of THEME_SEATING[theme] ?? []) {
    const a = typeof face === 'number' ? face : FACE[face];
    const def = LAYOUT_ITEMS[k]?.seats ? LAYOUT_ITEMS[k] : DECOR_ONLY_SEATS[k];
    for (const [x, z] of def.seats) {
      out.push({ u: u + x * Math.cos(a) + z * Math.sin(a), w: w - x * Math.sin(a) + z * Math.cos(a), heading: a, pose: 'rest', seatY: def.seatY, front: true });
    }
  }
  return out;
}
/** Places d'un box, dans l'ordre de leurs numéros : celles de son aménagement, puis celles du décor de son thème s'il le garde. */
export const boxSeats = (layout, theme) => [...layoutSeats(layout), ...(layout.decor ? themeSeats(theme) : [])].slice(0, BOX_SEAT_MAX);
export const boxSeatCount = (layout, theme) => boxSeats(layout, theme).length;
export const SAME_SEAT = 0.05; // m : une place qui n'a pas bougé (arrondis compris)
/**
 * Après un changement d'aménagement ou de thème : numéro (dans le box) de la place qui est au même endroit que l'ancienne
 * place n° i, ou -1 si elle a disparu ou bougé (on se lève). Ceux qui restent assis gardent ainsi leur fauteuil.
 * Places { u, w, heading } (mètres ; tolerance dans la même unité) ; after peut avoir des trous (null).
 */
export function sameSeat(before, after, i, tolerance = SAME_SEAT) {
  const s = before[i];
  if (!s) return -1;
  return after.findIndex((t) => t && Math.abs(t.u - s.u) < tolerance && Math.abs(t.w - s.w) < tolerance
    && Math.abs(Math.atan2(Math.sin(t.heading - s.heading), Math.cos(t.heading - s.heading))) < 0.1);
}

// Places où l'on peut s'asseoir hors des box : tables de la cafétéria (cafeteria.js), bancs, tables de pique-nique
// et terrasse du jardin (garden.js).
export const CAFETERIA_SEATS = 32; // 8 tables rondes de 4
export const GARDEN_SEATS = 40;    // 8 bancs de 2, 2 tables de pique-nique de 6, 3 tables de terrasse de 4
/** Cafétéria (mètres) : pièce au sud du hall, porte depuis le hall (x), baie vers la terrasse du jardin (z). */
export const CAFETERIA = { x0: 10.15, x1: 30.15, z0: 10.15, z1: 24.15, hallDoor: [11.0, 13.0], gardenDoor: [16.0, 18.0] };
/** Jardin (mètres), en L : à l'est de l'open space (porte au bout du couloir), et au sud jusqu'à z1. */
export const GARDEN = { x0: 51.9, x1: 80, z1: 30, door: 1.6 };
// Numéros des places : BOX_SEAT_MAX réservés par box (b * BOX_SEAT_MAX + i, i < boxSeatCount : son aménagement puis son décor),
// puis la cafétéria et le jardin (office.js).
export const SEAT_COUNT = BOXES.length * BOX_SEAT_MAX + CAFETERIA_SEATS + GARDEN_SEATS;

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
// Image : [drapeaux][numéro d'ordre sur 4 octets][image compressée] ; drapeaux : bit 0 = image clé,
// bits 1-2 = codec (SCREEN_CODECS). Son : Opus stéréo.
// Demande d'image clé (un spectateur qui doit repartir de zéro) : spectateur -> serveur [3][id de celui qui partage] ;
// serveur -> celui qui partage [3][id du spectateur].
export const SCREEN = { VIDEO: 1, AUDIO: 2, KEY_REQUEST: 3 };
export const SCREEN_MAX_PER_BOX = 4;   // mosaïque 2 x 2 sur la télé
export const SCREEN_PACKET_MAX = 3 * 1024 * 1024; // une image clé en 4K peut dépasser le Mo
/**
 * Familles de codecs (numéro dans les drapeaux) : VP8 partout ; H.264 (souvent accéléré par la carte graphique)
 * et VP9 sinon. Chaînes données au décodeur : niveaux assez hauts pour les écrans très larges (jusqu'à 8K).
 */
export const SCREEN_CODECS = ['vp8', 'vp09.00.61.08', 'avc1.64003C'];
/** Taille maximale de l'image envoyée, quelle que soit la qualité (écrans très larges compris). */
export const SCREEN_MAX_SIZE = { width: 7680, height: 4320 };
/**
 * Qualités du partage, au choix de celui qui partage : [clé, libellé, réglages].
 * pixels : nombre de pixels maximal de l'image (un écran très large garde sa forme : plus large, moins haut) ;
 * fps : images par seconde ; bitrate : débit visé (bit/s) ; codecs : par ordre de préférence (le premier que le
 * navigateur sait encoder à cette taille).
 */
export const SCREEN_QUALITIES = [
  ['eco', 'Économique (≈ 720p, 15 i/s)', { pixels: 1280 * 720, fps: 15, bitrate: 1_000_000, codecs: [0] }],
  ['std', 'Standard (≈ 1080p, 30 i/s)', { pixels: 1920 * 1080, fps: 30, bitrate: 3_500_000, codecs: [2, 1, 0] }],
  ['high', 'Haute (≈ 1440p, 60 i/s)', { pixels: 2560 * 1440, fps: 60, bitrate: 8_000_000, codecs: [2, 1, 0] }],
  ['max', 'Maximum (natif, même très large, 60 i/s)', { pixels: 7680 * 2160, fps: 60, bitrate: 20_000_000, codecs: [2, 1, 0] }],
];
export const DEFAULT_SCREEN_QUALITY = 'std';
export const SCREEN_KEY_EVERY = 2000; // ms : une image clé au moins toutes les 2 s (pour qui arrive dans le box)
/**
 * Plafond de débit d'un partage (image + son), en octets, selon sa qualité : 2,5 fois le débit visé en moyenne
 * (1,5 Mo/s au moins), et une réserve de 6 fois (4 Mo au moins) pour les images clés. Un partage normal reste
 * loin en dessous : le plafond n'arrête qu'un envoi anormal, qui saturerait sinon la bande passante du serveur.
 */
export const screenBytes = (quality) => {
  const q = (SCREEN_QUALITIES.find(([k]) => k === quality) ?? SCREEN_QUALITIES[1])[2];
  return { rate: Math.max(1.5e6, (q.bitrate / 8) * 2.5), burst: Math.max(4e6, (q.bitrate / 8) * 6) };
};

// ---------- télé des box (tv.js) ----------
// Chaînes gratuites diffusées par leurs éditeurs (sites, Samsung TV Plus, Rakuten TV), lisibles depuis une page web
// (en-têtes CORS) : chaque navigateur lit le flux HLS lui-même, le serveur ne garde que le numéro de la chaîne du box.
// Les flux changent parfois d'adresse : une chaîne qui ne marche plus s'affiche « indisponible », on la remplace ici.
// [nom, thème, adresse du flux]
export const TV_CHANNELS = [
  ['France 24', 'Infos', 'https://live.france24.com/hls/live/2037179/F24_FR_HI_HLS/master_5000.m3u8'],
  ['Euronews', 'Infos', 'https://2f6c5bf4.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmxheHhUVi1ldV9FdXJvbmV3c0ZyYW5jYWlzX0hMUw/playlist.m3u8'],
  ['BFM2', 'Infos', 'https://d1ib1gsg71oarf.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-scp7wda722jph/BFM2_FR.m3u8'],
  ['Africa 24', 'Infos', 'https://africa24.vedge.infomaniak.com/livecast/ik:africa24/manifest.m3u8'],
  ['Arte', 'Culture', 'https://artesimulcast.akamaized.net/hls/live/2031003/artelive_fr/index.m3u8'],
  ['TV Monaco', 'Généraliste', 'https://production-fast-mcrtv.content.okast.tv/channels/2116dc08-1959-465d-857f-3619daefb66b/b702b2b9-aebd-436c-be69-2118f56f3d86/master.m3u8'],
  ["L'Équipe", 'Sport', 'https://dq37unyetkpcz.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-m04j89j7k5gtp/LEquipe_FR.m3u8'],
  ['RMC Découverte', 'Documentaires', 'https://d16zzycxcd0m0r.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-hixvx5kymecr9/RMC_Decouverte_FR.m3u8'],
  ['RMC Story', 'Documentaires', 'https://d15aro46bnpfm8.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-fqkqiax1078up/RMC_Story_FR.m3u8'],
  ['RMC Life', 'Divertissement', 'https://d3dcdjv6dx07iz.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-eaaww2dyp3iih/RMC_Life_FR.m3u8'],
  ['NatureTime', 'Documentaires', 'https://bamusa-naturetime-emea-fra-rakuten.amagi.tv/playlist.m3u8'],
  ['Into Crime', 'Enquêtes', 'https://amg00711-zylo-amg00711c10-rakuten-fr-6731.playouts.now.amagi.tv/playlist.m3u8'],
  ['Ciné Nanar', 'Films', 'https://zylo-cinenanar-rakuten.amagi.tv/playlist.m3u8'],
  ['Ciné Western', 'Films', 'https://amg00711-zylo-amg00711c8-rakuten-uk-2686.playouts.now.amagi.tv/playlist/amg00711-zylofast-cinewestern-rakutenuk/playlist.m3u8'],
  ["Émotion'L", 'Films', 'https://rakutenaa-zylo-emotional-rakuten-r1zkm.amagi.tv/playlist/rakutenAA-zylo-emotional-rakuten/playlist.m3u8'],
  ['ScreamIN', 'Films', 'https://rakutenaa-zylo-screamin-rakuten-p11ej.amagi.tv/playlist/rakutenAA-zylo-screamin-rakuten/playlist.m3u8'],
  ['Fréquence Novelas', 'Séries', 'https://d20oth1416y9a1.cloudfront.net/playlist/amg00711-zylofast-frequencenovelas-rakutenus/playlist.m3u8'],
  ['Mr Bean', 'Jeunesse', 'https://amg00627-amg00627c31-rakuten-fr-3991.playouts.now.amagi.tv/playlist/amg00627-banijayfast-mrbeanfrcc-rakutenfr/playlist.m3u8'],
  ['Trace Urban', 'Musique', 'https://channels.trace.plus/Traceprod/URBAN_FR_hd/index.m3u8'],
  ['Trace Latina', 'Musique', 'https://channels.trace.plus/Traceprod/LATINA_hd/index.m3u8'],
  ['FashionTV', 'Mode', 'https://edge-fast3.evrideo.tv/bfdbb576-83f7-11f0-9f89-0200170e3e04_1000028043_HLS/manifest.m3u8'],
];
export const TV_OFF = -1; // télé éteinte (sinon : rang dans TV_CHANNELS)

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

// Tableaux blancs : 0 = celui du hall, puis ceux des box, posés dans l'aménagement (LAYOUT_ITEMS whiteboard), chacun
// à un emplacement n (0..BOARDS_PER_BOX-1) qui fixe son numéro : boxBoardId. L'emplacement 0 garde le numéro 1 + b de
// l'ancien tableau fixe du box : son contenu (en base) reste à sa place.
export const BOARDS_PER_BOX = 4;
export const BOARD_COUNT = 1 + BOXES.length * BOARDS_PER_BOX;
export const boxBoardId = (b, n) => 1 + b + n * BOXES.length;
/** Emplacements des tableaux blancs d'un aménagement (Set des n). */
export const boardSlots = (layout) => new Set((layout?.items ?? []).filter((it) => LAYOUT_ITEMS[it.k]?.board).map((it) => it.n));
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
