// Compression / décompression Opus dans le navigateur (WebCodecs), pour faire passer
// la musique et les voix par le serveur.
import { SAMPLE_RATE } from './shared.js';

export const opusSupported = () => typeof AudioEncoder !== 'undefined' && typeof AudioDecoder !== 'undefined';

const worklets = new WeakMap();
const loadWorklet = (ctx) => {
  if (!worklets.has(ctx)) worklets.set(ctx, ctx.audioWorklet.addModule('/pcm-worklet.js'));
  return worklets.get(ctx);
};

/**
 * Encode en continu ce qui entre dans `source` (un nœud Web Audio).
 * @returns {Promise<{stop: () => void}>}
 */
export async function createEncoder(ctx, source, { channels, bitrate, onPacket }) {
  await loadWorklet(ctx);
  const tap = new AudioWorkletNode(ctx, 'pcm-tap', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
    channelCount: channels, channelCountMode: 'explicit', processorOptions: { channels },
  });
  const sink = ctx.createGain(); // sortie muette : garantit que le navigateur fait tourner le nœud
  sink.gain.value = 0;
  tap.connect(sink).connect(ctx.destination);
  source.connect(tap);

  const enc = new AudioEncoder({
    output: (chunk) => {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      onPacket(bytes);
    },
    error: (e) => console.warn('encodeur', e),
  });
  enc.configure({ codec: 'opus', sampleRate: ctx.sampleRate, numberOfChannels: channels, bitrate });
  let ts = 0;
  tap.port.onmessage = ({ data: { frames, data } }) => {
    if (enc.state !== 'configured' || enc.encodeQueueSize > 20) return; // machine saturée : on saute
    const audio = new AudioData({ format: 'f32-planar', sampleRate: ctx.sampleRate, numberOfFrames: frames, numberOfChannels: channels, timestamp: ts, data });
    ts += (frames / ctx.sampleRate) * 1e6;
    enc.encode(audio);
    audio.close();
  };
  return {
    stop() {
      try { source.disconnect(tap); } catch { /* déjà déconnecté */ }
      tap.port.onmessage = null;
      tap.disconnect();
      if (enc.state !== 'closed') enc.close();
    },
  };
}

const QUIET = 0.003;      // crête (-50 dB) sous laquelle un paquet peut être sauté sans que ça s'entende
const LOUD = 0.02;        // crête (-34 dB) au-dessus de laquelle un flux qui s'arrête a été coupé en plein son
const MAX_EXTRA = 0.25;   // s : réserve ajoutée au plus quand le réseau est irrégulier
const MAX_AHEAD = 0.6;    // s : avance tolérée au-delà de la réserve avant de jeter des paquets

/**
 * Quand jouer chaque paquet reçu. Le réseau (TCP) livre parfois tout d'un coup après un blocage :
 *   - réserve vide en plein son : on repart avec une réserve un peu plus grande (elle redescend ensuite) ;
 *   - trop d'avance : on la rattrape en sautant des paquets silencieux, jamais en jouant par-dessus
 *     ce qui est déjà programmé (deux morceaux de voix superposés).
 */
export function createSchedule(latency) {
  let next = -Infinity, reserve = latency, lastPeak = 0;
  return {
    /** @returns {{at: number, fresh: boolean} | null} heure de lecture (fresh : après un trou), ou null : paquet à sauter. */
    place(now, duration, peak) {
      const ahead = next - now;
      const fresh = ahead < 0.005;
      if (fresh) {
        if (-ahead < 0.5 && lastPeak > LOUD) reserve = Math.min(reserve + 0.06, latency + MAX_EXTRA);
        next = now + reserve;
      } else if (ahead > reserve + MAX_AHEAD || (ahead > reserve + 0.04 && peak < QUIET)) return null;
      reserve = Math.max(latency, reserve - duration * 0.0025);
      lastPeak = peak;
      const at = next;
      next += duration;
      return { at, fresh };
    },
  };
}

/**
 * Lecteur d'un flux Opus : décode les paquets et les joue à la suite dans `output`,
 * avec une petite réserve (`latency`, en secondes) pour absorber les irrégularités du réseau.
 */
export function createPlayer(ctx, output, { channels, latency }) {
  const schedule = createSchedule(latency);
  let ts = 0;
  let dec = null;
  const open = () => {
    dec = new AudioDecoder({
      output: (audio) => {
        const n = audio.numberOfFrames;
        const buf = ctx.createBuffer(audio.numberOfChannels, n, audio.sampleRate);
        for (let c = 0; c < audio.numberOfChannels; c++) audio.copyTo(buf.getChannelData(c), { planeIndex: c, format: 'f32-planar' });
        audio.close();
        let peak = 0;
        for (const x of buf.getChannelData(0)) peak = Math.max(peak, Math.abs(x));
        const slot = schedule.place(ctx.currentTime, buf.duration, peak);
        if (!slot) return;
        if (slot.fresh) { // reprise après un trou : montée de 5 ms, pas de clic
          const ramp = Math.min(240, n);
          for (let c = 0; c < buf.numberOfChannels; c++) {
            const d = buf.getChannelData(c);
            for (let i = 0; i < ramp; i++) d[i] *= i / ramp;
          }
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(output);
        src.start(slot.at);
      },
      error: (e) => { console.warn('décodeur', e); dec = null; },
    });
    dec.configure({ codec: 'opus', sampleRate: SAMPLE_RATE, numberOfChannels: channels });
  };
  return {
    push(bytes) {
      if (!dec || dec.state === 'closed') open();
      if (dec.decodeQueueSize > 50) return;
      dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: ts, data: bytes }));
      ts += 20000;
    },
    close() { if (dec && dec.state !== 'closed') dec.close(); dec = null; },
  };
}
