// Chat vocal de proximité, via le serveur : le micro est compressé en Opus et envoyé au serveur,
// qui ne le relaie qu'aux personnes assez proches. Chaque voix reçue est jouée avec un volume
// et un placement gauche/droite qui dépendent de la distance entre les personnages.
// Le micro est coupé par défaut ; il n'est demandé au navigateur qu'au premier clic sur « Micro ».
import { voiceVolumeAt } from '/common.js';
import { createEncoder, createPlayer } from '/opus.js';
import { VOICE } from '/stream.js';

/**
 * @param {object} o
 * @param {AudioContext} o.ctx
 * @param {{send: Function}} o.stream
 * @param {HTMLElement} o.parent          où placer le bouton micro
 * @param {() => string} o.myId
 * @param {() => {x:number,y:number}} o.getMe
 * @param {(id:string) => {x:number,y:number}|undefined} o.getPeer
 * @param {(speaking:Set<string>) => void} o.onSpeaking
 * @param {() => number} [o.getYaw]   orientation de la caméra (pour le son gauche/droite)
 */
export function createVoice({ ctx, stream, parent, myId, getMe, getPeer, onSpeaking, getYaw = () => 0 }) {
  const voices = new Map(); // id -> { player, gain, pan, analyser, last }
  let micStream = null, micSource = null, encoder = null;
  const master = ctx.createGain();
  master.connect(ctx.destination);
  const micAnalyser = ctx.createAnalyser();
  micAnalyser.fftSize = 256;
  const buf = new Float32Array(256);

  // ---------- interface ----------
  const box = document.createElement('div');
  box.className = 'voicebar';
  const btn = document.createElement('button');
  btn.type = 'button';
  const volLabel = document.createElement('label');
  volLabel.textContent = 'Voix';
  const vol = document.createElement('input');
  vol.type = 'range';
  vol.min = '0'; vol.max = '1.5'; vol.step = '0.01'; vol.value = '1';
  vol.oninput = () => master.gain.setTargetAtTime(+vol.value, ctx.currentTime, 0.05);
  const tip = document.createElement('div');
  tip.className = 'by muted';
  tip.textContent = 'Touche M · casque conseillé';
  volLabel.append(vol);
  box.append(btn, volLabel, tip);
  box.addEventListener('click', () => document.activeElement?.blur());
  parent.append(box);
  const render = (err) => {
    btn.className = encoder ? 'primary' : '';
    btn.textContent = encoder ? '🎤 Micro activé' : '🎤 Micro coupé';
    if (err) tip.textContent = err;
  };
  render();
  btn.onclick = () => setMic(!encoder);
  addEventListener('keydown', (e) => {
    if (e.code !== 'KeyM' || e.repeat || document.body.classList.contains('modal-open')) return;
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    setMic(!encoder);
  });

  async function setMic(on) {
    if (on && !encoder) {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        });
      } catch {
        render('Micro refusé : autorise-le dans le navigateur (icône du cadenas).');
        return;
      }
      await ctx.resume();
      micSource = ctx.createMediaStreamSource(micStream);
      micSource.connect(micAnalyser);
      encoder = await createEncoder(ctx, micSource, { channels: 1, bitrate: 32000, onPacket: (b) => stream.send(VOICE, b) });
      micStream.getAudioTracks()[0].onended = () => setMic(false);
    } else if (!on && encoder) {
      encoder.stop();
      encoder = null;
      micSource.disconnect();
      micStream.getTracks().forEach((t) => t.stop()); // le voyant micro du navigateur s'éteint
      micStream = micSource = null;
    }
    render();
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
      v.gain.gain.setTargetAtTime(voiceVolumeAt(Math.hypot(dx, dy)), ctx.currentTime, 0.08);
      const right = dx * Math.cos(getYaw()) - dy * Math.sin(getYaw()); // vers la droite de l'écran
      v.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, right / 300)) * 0.8, ctx.currentTime, 0.08);
      if (rms(v.analyser) > 0.02) speaking.add(id);
    }
    if (encoder && rms(micAnalyser) > 0.02) speaking.add(myId());
    onSpeaking(speaking);
  }, 80);

  return {
    /** Paquet de voix reçu du serveur. */
    receive(id, bytes) {
      const v = voiceOf(id);
      v.last = performance.now();
      v.player.push(bytes);
    },
  };
}
