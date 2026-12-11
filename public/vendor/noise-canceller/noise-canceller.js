// noiseCanceller : réduction de bruit du micro dans le navigateur (DeepFilterNet3 + VoiceGuard).
// Module autonome, sans dépendance, pensé pour être copié tel quel dans une autre app plus tard.
//
//   const nc = await createNoiseCanceller(ctx);           // ctx : AudioContext à 48 kHz
//   micSource.connect(nc.node).connect(destination);
//   nc.set('threshold', 0.9);
//   nc.onStats = (frames) => { ... };                      // voir FRAME_FIELDS
//   nc.destroy();

const BASE = new URL('.', import.meta.url);

/** Identifiants des réglages (doivent suivre `Param` dans core/src/lib.rs). */
export const PARAMS = {
  dfn: 0, // 1 : DeepFilterNet3 actif
  attenLimDb: 1, // atténuation maximale de DFN (100 : illimitée)
  postFilterBeta: 2, // post-filtre de DFN (0 : aucun ; 0.02 : plus agressif)
  guard: 3, // 1 : VoiceGuard actif
  threshold: 4, // probabilité de voix pour ouvrir (0..1)
  floorDb: 5, // atténuation quand fermé (dB, négatif)
  hangoverMs: 6, // maintien après la voix (ms)
  makeup: 7, // 1 : compense le niveau de voix perdu dans DFN
};

/** Valeurs envoyées pour chaque trame de 10 ms, dans cet ordre. */
export const FRAME_FIELDS = ['lsnr', 'vad', 'gain', 'open', 'inDb', 'outDb', 'latencyMs', 'cpuMs', 'makeupDb'];

let compiled = null;
const workletLoaded = new WeakMap();

/** Télécharge et compile le wasm une seule fois (~10 Mo compressé). */
export function loadNoiseCancellerModule(url = new URL('dist/nc_core.wasm', BASE)) {
  compiled ??= WebAssembly.compileStreaming(fetch(url)).catch((e) => {
    compiled = null;
    throw e;
  });
  return compiled;
}

/**
 * @param {AudioContext} ctx  doit tourner à 48 kHz
 * @param {{ lookahead?: number, params?: Partial<Record<keyof PARAMS, number>> }} [options]
 *   lookahead : avance de VoiceGuard en trames de 10 ms (3 par défaut)
 */
export async function createNoiseCanceller(ctx, { lookahead = 3, params = {} } = {}) {
  if (ctx.sampleRate !== 48000) throw new Error(`le contexte audio doit être à 48 kHz (${ctx.sampleRate})`);
  if (!workletLoaded.has(ctx)) workletLoaded.set(ctx, ctx.audioWorklet.addModule(new URL('nc-worklet.js', BASE)));
  const [module] = await Promise.all([loadNoiseCancellerModule(), workletLoaded.get(ctx)]);
  const node = new AudioWorkletNode(ctx, 'noise-canceller', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    channelCount: 1,
    channelCountMode: 'explicit',
    processorOptions: { module, lookahead, params: Object.entries(params).map(([k, v]) => [PARAMS[k], v]) },
  });
  const nc = {
    node,
    latencyMs: NaN,
    /** @type {(frames: Float32Array, errors: number) => void} */
    onStats: null,
    set(name, value) {
      if (!(name in PARAMS)) throw new Error(`réglage inconnu : ${name}`);
      node.port.postMessage({ type: 'param', id: PARAMS[name], value: +value });
    },
    destroy() {
      node.port.postMessage({ type: 'destroy' });
      node.disconnect();
    },
  };
  await new Promise((resolve, reject) => {
    node.port.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        nc.latencyMs = data.latencyMs;
        resolve();
      } else if (data.type === 'error') reject(new Error(data.message));
      else if (data.type === 'stats') nc.onStats?.(data.frames, data.errors);
    };
    node.onprocessorerror = () => reject(new Error('le worklet a planté'));
  });
  return nc;
}
