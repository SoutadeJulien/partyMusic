// Chat vocal de proximité, via le serveur : le micro est compressé en Opus et envoyé au serveur,
// qui ne le relaie qu'aux personnes assez proches. Chaque voix reçue est jouée avec un volume
// et un placement gauche/droite qui dépendent de la distance entre les personnages ;
// dans un même box de l'open space, tout le monde s'entend à plein volume, sans placement.
// Le micro est coupé par défaut ; il n'est demandé au navigateur qu'au premier clic sur « Micro ».
import { el, shortcutsBlocked, setIcon } from './common.js';
import { AUDIO, voiceVolumeBetween, sameBox } from './shared.js';
import { createEncoder, createPlayer } from './opus.js';

const SPEAKING_RMS = 0.02; // au-dessus de ce niveau, quelqu'un parle (anneau vert)

/**
 * @param {object} o
 * @param {AudioContext} o.ctx
 * @param {{send: Function}} o.stream
 * @param {HTMLButtonElement} o.button   bouton micro (toujours visible)
 * @param {HTMLElement} o.volumeSlot      où placer le réglage du volume des voix
 * @param {(msg: string) => void} o.notify message bref (micro refusé…)
 * @param {() => string} o.myId
 * @param {() => {x:number,y:number}} o.getMe
 * @param {(id:string) => {x:number,y:number}|undefined} o.getPeer
 * @param {(speaking:Set<string>) => void} o.onSpeaking
 * @param {() => number} [o.getYaw]   orientation de la caméra (pour le son gauche/droite)
 * @param {AudioNode} [o.output]      sortie des voix (le volume général, que « couper le son » met à zéro)
 * @param {(on: boolean) => void} [o.onMicChange]  micro ouvert ou coupé
 */
export function createVoice({ ctx, stream, button: btn, volumeSlot, notify, myId, getMe, getPeer, onSpeaking, getYaw = () => 0,
  output = ctx.destination, onMicChange = () => {} }) {
  const voices = new Map(); // id -> { player, gain, pan, analyser, last }
  let micStream = null, micSource = null, encoder = null;
  const master = ctx.createGain();
  master.connect(output);
  const micAnalyser = ctx.createAnalyser();
  micAnalyser.fftSize = 256;
  const buf = new Float32Array(256);

  // ---------- interface ----------
  const vol = el('input', { type: 'range', min: '0', max: '1.5', step: '0.01', value: '1' });
  vol.oninput = () => master.gain.setTargetAtTime(+vol.value, ctx.currentTime, 0.05);
  volumeSlot.append(el('label', { className: 'slider' }, 'Voix', vol));
  const render = () => {
    btn.classList.toggle('on', !!encoder);
    setIcon(btn.querySelector('[data-icon]'), encoder ? 'mic' : 'mic-off');
    btn.title = encoder ? 'Micro activé — M pour couper' : 'Micro coupé — M pour parler (casque conseillé)';
    btn.setAttribute('aria-pressed', String(!!encoder));
  };
  render();
  btn.onclick = () => { btn.blur(); setMic(!encoder); };
  addEventListener('keydown', (e) => {
    if (e.code !== 'KeyM' || e.repeat || shortcutsBlocked(e)) return;
    setMic(!encoder);
  });

  async function setMic(on) {
    const was = !!encoder;
    if (on && !encoder) {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        });
      } catch {
        notify('Micro refusé : autorise-le dans le navigateur (icône du cadenas).');
        return;
      }
      await ctx.resume();
      micSource = ctx.createMediaStreamSource(micStream);
      micSource.connect(micAnalyser);
      encoder = await createEncoder(ctx, micSource, { channels: 1, bitrate: 32000, onPacket: (b) => stream.send(AUDIO.VOICE, b) });
      micStream.getAudioTracks()[0].onended = () => setMic(false);
    } else if (!on && encoder) {
      encoder.stop();
      encoder = null;
      micSource.disconnect();
      micStream.getTracks().forEach((t) => t.stop()); // le voyant micro du navigateur s'éteint
      micStream = micSource = null;
    }
    render();
    if (was !== !!encoder) onMicChange(!!encoder);
  }

  // ---------- voix reçues ----------
  function voiceOf(id) {
    let v = voices.get(id);
    if (!v) {
      const gain = ctx.createGain(), pan = ctx.createStereoPanner(), analyser = ctx.createAnalyser();
      gain.gain.value = 0;
      analyser.fftSize = 256;
      gain.connect(pan).connect(master);
      const input = ctx.createGain();
      input.connect(gain);
      input.connect(analyser);
      v = { player: createPlayer(ctx, input, { channels: 1, latency: 0.12 }), input, gain, pan, analyser, last: 0 };
      voices.set(id, v);
    }
    return v;
  }
  function drop(id) {
    const v = voices.get(id);
    if (!v) return;
    v.player.close();
    v.gain.disconnect();
    voices.delete(id);
  }

  // ---------- volume selon la distance + qui parle ----------
  const rms = (an) => {
    an.getFloatTimeDomainData(buf);
    let s = 0;
    for (const x of buf) s += x * x;
    return Math.sqrt(s / buf.length);
  };
  setInterval(() => {
    const me = getMe(), now = performance.now();
    const speaking = new Set();
    for (const [id, v] of voices) {
      const o = getPeer(id);
      if (!o || now - v.last > 30_000) { drop(id); continue; } // parti, ou silencieux depuis longtemps
      const dx = o.x - me.x, dy = o.y - me.y;
      v.gain.gain.setTargetAtTime(voiceVolumeBetween(me, o), ctx.currentTime, 0.08);
      const right = dx * Math.cos(getYaw()) - dy * Math.sin(getYaw()); // vers la droite de l'écran
      const pan = sameBox(me, o) ? 0 : Math.max(-1, Math.min(1, right / 300)) * 0.8;
      v.pan.pan.setTargetAtTime(pan, ctx.currentTime, 0.08);
      if (rms(v.analyser) > SPEAKING_RMS) speaking.add(id);
    }
    if (encoder && rms(micAnalyser) > SPEAKING_RMS) speaking.add(myId());
    onSpeaking(speaking);
  }, 80);

  return {
    /** Coupe le micro (on quitte la salle, ou on coupe le son). */
    mute: () => setMic(false),
    /** Ouvre ou coupe le micro. */
    setMic,
    isOn: () => !!encoder,
    /** Paquet de voix reçu du serveur. */
    receive(id, bytes) {
      const v = voiceOf(id);
      v.last = performance.now();
      v.player.push(bytes);
    },
  };
}
