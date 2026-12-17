// Réduction de bruit du micro, au choix dans le panneau Présents :
//   - RNNoise (xiph, réseau de neurones léger) ou GTCRN (plus récent, plus fin, un peu plus gourmand),
//     compilés en WebAssembly et exécutés dans un AudioWorklet (@sapphi-red/web-noise-suppressor, MIT,
//     copié dans vendor/noise-suppressor/) ;
//   - celle du navigateur (noiseSuppression de getUserMedia, comme avant) ;
//   - aucune (l'annulation d'écho et le gain automatique du navigateur restent) ;
//   - micro brut : plus aucun traitement, pour un micro qui passe déjà par un logiciel (isProcessedMic, devices.js).
// Les deux modèles travaillent en 48 kHz, la fréquence du contexte audio de la page (SAMPLE_RATE).
import { RnnoiseWorkletNode, GtcrnWorkletNode, loadRnnoise, loadGtcrn } from './vendor/noise-suppressor/index.js';

const VENDOR = '/vendor/noise-suppressor';
const KEY = 'pm_noise';

/** [clé, libellé] ; la première est le choix par défaut. */
export const NOISE_MODES = [
  ['rnnoise', 'RNNoise (IA)'],
  ['gtcrn', 'GTCRN (IA, plus fine)'],
  ['browser', 'Celle du navigateur'],
  ['off', 'Aucune'],
  ['raw', 'Micro brut (déjà traité)'],
];

export const savedNoiseMode = () => {
  const m = localStorage.getItem(KEY);
  return NOISE_MODES.some(([k]) => k === m) ? m : NOISE_MODES[0][0];
};
export const saveNoiseMode = (m) => localStorage.setItem(KEY, m);

/** Le mode demande-t-il un filtre maison (et donc pas celui du navigateur) ? */
export const usesWorklet = (mode) => mode === 'rnnoise' || mode === 'gtcrn';

const MODELS = {
  rnnoise: {
    worklet: `${VENDOR}/rnnoise-worklet.js`,
    load: () => loadRnnoise({ url: `${VENDOR}/rnnoise.wasm`, simdUrl: `${VENDOR}/rnnoise_simd.wasm` }),
    Node: RnnoiseWorkletNode,
  },
  gtcrn: {
    worklet: `${VENDOR}/gtcrn-worklet.js`,
    load: () => loadGtcrn({ url: `${VENDOR}/gtcrn.wasm` }),
    Node: GtcrnWorkletNode,
  },
};

const wasm = new Map();             // mode -> Promise<ArrayBuffer> (téléchargé une seule fois)
const worklets = new WeakMap();     // ctx -> Map(mode -> Promise)

/**
 * Crée le filtre du mode demandé, ou null si le mode n'en utilise pas.
 * Rejette si le navigateur ne peut pas le faire tourner (l'appelant se rabat sur celui du navigateur).
 * @returns {Promise<{node: AudioWorkletNode, destroy: () => void} | null>}
 */
export async function createNoiseFilter(ctx, mode) {
  const model = MODELS[mode];
  if (!model) return null;
  if (!wasm.has(mode)) wasm.set(mode, model.load().catch((e) => { wasm.delete(mode); throw e; }));
  if (!worklets.has(ctx)) worklets.set(ctx, new Map());
  const loaded = worklets.get(ctx);
  if (!loaded.has(mode)) loaded.set(mode, ctx.audioWorklet.addModule(model.worklet).catch((e) => { loaded.delete(mode); throw e; }));
  const [wasmBinary] = await Promise.all([wasm.get(mode), loaded.get(mode)]);
  // le nœud garde sa copie : le binaire en cache reste réutilisable pour la prochaine ouverture du micro
  const node = new model.Node(ctx, { maxChannels: 1, wasmBinary: wasmBinary.slice(0) });
  return {
    node,
    destroy() {
      node.disconnect();
      node.destroy?.();
    },
  };
}
