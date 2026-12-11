// Réduction de bruit du micro (Réglages → Son → Anti-bruit) : noiseCanceller, ou aucune.
// noiseCanceller (vendor/noise-canceller/, WebAssembly dans un AudioWorklet, 48 kHz) enchaîne :
//   - DeepFilterNet3 : retire le bruit mêlé à la voix (ventilateur, clavier, aspirateur, rue) ;
//   - une compensation qui rend à la voix le niveau que DFN lui a pris quand le bruit est fort ;
//   - VoiceGuard : un détecteur de voix humaine (Silero VAD) coupe tout ce qui n'est pas de la voix
//     entre les phrases (tasse, verre, chien, chat, porte…), avec 30 ms d'avance pour ne pas manger
//     le début des mots.
// Latence ajoutée : ~70 ms. Le wasm (~18 Mo, ~10 Mo compressé) n'est téléchargé qu'à la première
// ouverture du micro, puis gardé en cache.
// S'il ne peut pas tourner (navigateur trop ancien), voice.js se rabat sur celle du navigateur.
import { createNoiseCanceller } from './vendor/noise-canceller/noise-canceller.js';

const KEY = 'pm_noise';

/** [clé, libellé] ; la première est le choix par défaut. */
export const NOISE_MODES = [
  ['nc', 'IA (voix seulement)'],
  ['off', 'Aucune'],
];

// les anciens choix (rnnoise, gtcrn, browser) reviennent au défaut
export const savedNoiseMode = () => (localStorage.getItem(KEY) === 'off' ? 'off' : NOISE_MODES[0][0]);
export const saveNoiseMode = (m) => localStorage.setItem(KEY, m);

/** Le mode demande-t-il notre filtre (et donc pas celui du navigateur) ? */
export const usesWorklet = (mode) => mode === 'nc';

/**
 * Crée le filtre du mode demandé, ou null si le mode n'en utilise pas.
 * Rejette si le navigateur ne peut pas le faire tourner (l'appelant se rabat sur celui du navigateur).
 * @param {AudioContext} ctx  à 48 kHz
 * @returns {Promise<{node: AudioWorkletNode, destroy: () => void} | null>}
 */
export async function createNoiseFilter(ctx, mode) {
  if (!usesWorklet(mode)) return null;
  const nc = await createNoiseCanceller(ctx);
  return { node: nc.node, destroy: () => nc.destroy() };
}
