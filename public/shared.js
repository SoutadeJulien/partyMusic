// Règles de la salle partagées par le serveur (Node) et le navigateur : une seule source de vérité.
// Ce module doit rester pur : ni DOM, ni Three.js, ni API Node.
//
// Unités : les positions échangées sont en « unités salle » (1 unité = 2 cm). Le club fait
// WORLD x WORLD unités (20 m x 20 m), l'open space s'étend à l'est jusqu'à BOUNDS.x1.
// La 3D travaille en mètres, centre du club = (0, 0) : voir toMeters / toUnits.

export const WORLD = 1000;
export const METERS_PER_UNIT = 1 / 50;
export const BOUNDS = { x0: 0, x1: 2750, y0: 0, y1: 1000 };
export const SPAWN = { x: WORLD / 2, y: WORLD * 0.85, spread: 300 };

/** Mètres (repère 3D) -> unités salle. */
export const toUnits = (m) => m / METERS_PER_UNIT + WORLD / 2;
/** Unités salle -> mètres (repère 3D). */
export const toMeters = (u) => (u - WORLD / 2) * METERS_PER_UNIT;

// ---------- participants ----------

export const MAX_LISTENERS = 50;
export const NAME_MAX = 24;
export const SEAT_COUNT = 50; // 10 salles x 5 postes (office.js)

// ---------- son ----------

export const SAMPLE_RATE = 48000;
/** Type des paquets audio sur le WebSocket : [type][...]. */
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
