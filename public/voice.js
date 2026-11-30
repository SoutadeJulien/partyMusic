// Chat vocal de proximité, via le serveur : le micro est compressé en Opus et envoyé au serveur,
// qui ne le relaie qu'aux personnes assez proches. Chaque voix reçue est jouée avec un volume
// et un placement gauche/droite qui dépendent de la distance entre les personnages ;
// dans un même box de l'open space, tout le monde s'entend à plein volume, sans placement.
// Le micro est coupé par défaut ; il n'est demandé au navigateur qu'au premier clic sur « Micro ».
// Réduction de bruit au choix (noise.js) : RNNoise par défaut.
// Les voix reçues passent par un compresseur puis un gain, comme sur Discord : une voix faible
// (micro lointain, peu sensible) remonte, une voix forte est contenue, et le tout n'écrête pas.
import { el, shortcutsBlocked, setIcon } from './common.js';
import { AUDIO, voiceVolumeBetween, sameBox } from './shared.js';
import { createEncoder, createPlayer } from './opus.js';
import { NOISE_MODES, savedNoiseMode, saveNoiseMode, usesWorklet, createNoiseFilter } from './noise.js';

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
  let micStream = null, micSource = null, encoder = null, filter = null;
  let noiseMode = savedNoiseMode();
  // voix reçues : volume (curseur) -> compresseur -> gain de rattrapage -> limiteur -> sortie
  const master = ctx.createGain();
  const comp = new DynamicsCompressorNode(ctx, { threshold: -30, knee: 10, ratio: 6, attack: 0.004, release: 0.25 });
  const makeup = new GainNode(ctx, { gain: 3 }); // ~ +9,5 dB : une voix normale ressort au niveau de Discord
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -2, knee: 0, ratio: 20, attack: 0.001, release: 0.1 });
  master.connect(comp).connect(makeup).connect(limiter).connect(output);
  const micAnalyser = ctx.createAnalyser();
  micAnalyser.fftSize = 256;
  const buf = new Float32Array(256);

  // ---------- interface ----------
  const VOL_KEY = 'pm_voice_volume';
  const vol = el('input', { type: 'range', min: '0', max: '3', step: '0.01', value: localStorage.getItem(VOL_KEY) ?? '1' });
  master.gain.value = +vol.value;
  vol.oninput = () => {
    master.gain.setTargetAtTime(+vol.value, ctx.currentTime, 0.05);
    localStorage.setItem(VOL_KEY, vol.value);
  };
  const noise = el('select', {}, ...NOISE_MODES.map(([k, label]) => el('option', { value: k, selected: k === noiseMode }, label)));
  noise.setAttribute('aria-label', 'Réduction de bruit de mon micro');
  noise.onchange = async () => {
    noiseMode = noise.value;
    saveNoiseMode(noiseMode);
    noise.blur();
    if (encoder) { setMic(false); await setMic(true); } // appliqué tout de suite
  };
  volumeSlot.append(
    el('label', { className: 'slider' }, 'Voix', vol),
    el('label', { className: 'slider', title: 'Filtre les bruits de fond de ton micro (clavier, ventilateur…)' }, 'Anti-bruit', noise),
  );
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

  // une seule ouverture / fermeture à la fois (double appui sur M pendant que le micro s'ouvre)
  let busy = Promise.resolve();
  const setMic = (on) => {
    const done = busy.then(() => switchMic(on));
    busy = done.catch((e) => console.warn('micro', e));
    return done;
  };

  async function switchMic(on) {
    const was = !!encoder;
    if (on && !encoder) {
      // le filtre d'abord : s'il ne peut pas tourner, on garde la réduction de bruit du navigateur
      const wanted = noiseMode;
      try {
        filter = await createNoiseFilter(ctx, wanted);
      } catch (e) {
        console.warn('réduction de bruit', e);
        notify('Réduction de bruit indisponible ici : celle du navigateur prend le relais.');
        filter = null;
      }
      const browserNs = wanted === 'browser' || (usesWorklet(wanted) && !filter);
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: browserNs, autoGainControl: true, channelCount: 1 },
        });
      } catch {
        filter?.destroy();
        filter = null;
        notify('Micro refusé : autorise-le dans le navigateur (icône du cadenas).');
        return;
      }
      await ctx.resume();
      micSource = ctx.createMediaStreamSource(micStream);
      const out = filter ? micSource.connect(filter.node) : micSource;
      out.connect(micAnalyser);
      encoder = await createEncoder(ctx, out, { channels: 1, bitrate: 32000, onPacket: (b) => stream.send(AUDIO.VOICE, b) });
      micStream.getAudioTracks()[0].onended = () => setMic(false);
    } else if (!on && encoder) {
      encoder.stop();
      encoder = null;
      micSource.disconnect();
      filter?.destroy();
      micStream.getTracks().forEach((t) => t.stop()); // le voyant micro du navigateur s'éteint
      micStream = micSource = filter = null;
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
