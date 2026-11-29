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

/**
 * Lecteur d'un flux Opus : décode les paquets et les joue à la suite dans `output`,
 * avec une petite réserve (`latency`, en secondes) pour absorber les irrégularités du réseau.
 */
export function createPlayer(ctx, output, { channels, latency }) {
  let next = 0;
  let ts = 0;
  let dec = null;
  const open = () => {
    dec = new AudioDecoder({
      output: (audio) => {
        const n = audio.numberOfFrames;
        const buf = ctx.createBuffer(audio.numberOfChannels, n, audio.sampleRate);
        for (let c = 0; c < audio.numberOfChannels; c++) audio.copyTo(buf.getChannelData(c), { planeIndex: c, format: 'f32-planar' });
        audio.close();
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(output);
        const now = ctx.currentTime;
        // en retard (paquets perdus) ou trop d'avance (accumulation) : on se recale
        if (next < now + 0.01 || next > now + latency * 3) next = now + latency;
        src.start(next);
        next += buf.duration;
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
