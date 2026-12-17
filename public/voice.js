// Chat vocal de proximité, via le serveur : le micro est compressé en Opus et envoyé au serveur,
// qui ne le relaie qu'aux personnes assez proches. Chaque voix reçue est jouée avec un volume
// et un placement gauche/droite qui dépendent de la distance entre les personnages ;
// dans un même box de l'open space, tout le monde s'entend à plein volume, sans placement.
// Le micro est coupé par défaut ; il n'est demandé au navigateur qu'au premier clic sur « Micro ».
// Ensuite, se couper ne fait qu'arrêter l'envoi : le micro reste ouvert jusqu'à la sortie de la salle,
// comme sur Discord. Le relâcher ferait basculer un casque Bluetooth en mode « mains libres » et retour,
// et le son se coupait quelques secondes à chaque fois.
// Réduction de bruit au choix (noise.js) : RNNoise par défaut.
// Un micro déjà traité par un logiciel (noiseCanceller…) est reconnu à son nom et envoyé tel quel.
// Les voix reçues passent par un compresseur puis un gain, comme sur Discord : une voix faible
// (micro lointain, peu sensible) remonte, une voix forte est contenue, et le tout n'écrête pas.
import { el, shortcutsBlocked, setIcon } from './common.js';
import { AUDIO, voiceVolumeBetween, sameBox } from './shared.js';
import { createEncoder, createPlayer } from './opus.js';
import { NOISE_MODES, savedNoiseMode, saveNoiseMode, usesWorklet, createNoiseFilter } from './noise.js';
import { deviceMenu, savedDevice, outputSelectable, isProcessedMic } from './devices.js';

const SPEAKING_RMS = 0.02; // au-dessus de ce niveau, quelqu'un parle (anneau vert)
// Seuil du micro (comme la sensibilité d'entrée de Discord) : sous ce niveau, rien n'est envoyé.
const GATE_KEY = 'pm_mic_gate';
const GATE_MIN = -70, GATE_MAX = -10, GATE_DEFAULT = -50; // en dB
const GATE_HOLD = 400;   // ms : le micro reste ouvert un peu après la fin d'un mot (pas de syllabe coupée)
const GATE_PREROLL = 4;  // paquets de 20 ms gardés et envoyés à l'ouverture : le début du mot passe
// Il faut dépasser le seuil sur 2 paquets de suite (40 ms) pour ouvrir : une pointe de bruit de fond
// (ventilo, souffle) ne suffit plus, alors que la moindre syllabe dure bien plus.
const GATE_PACKETS = GATE_HOLD / 20; // paquets pendant le maintien
const toDb = (x) => 20 * Math.log10(Math.max(x, 1e-6));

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
  let sending = false; // micro ouvert ET pas coupé : les paquets partent
  let noiseMode = savedNoiseMode();
  // voix reçues : volume (curseur) -> compresseur -> gain de rattrapage -> limiteur -> sortie
  const master = ctx.createGain();
  const comp = new DynamicsCompressorNode(ctx, { threshold: -24, knee: 12, ratio: 3, attack: 0.005, release: 0.25 });
  const makeup = new GainNode(ctx, { gain: 3 }); // ~ +9,5 dB : une voix normale ressort au niveau de Discord
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -2, knee: 0, ratio: 20, attack: 0.001, release: 0.1 });
  master.connect(comp).connect(makeup).connect(limiter).connect(output);
  const micAnalyser = ctx.createAnalyser();
  micAnalyser.fftSize = 2048; // ~43 ms : niveau plus stable qu'un seul paquet, le bruit de fond fluctue moins
  let gateDb = Math.min(GATE_MAX, Math.max(GATE_MIN, +(localStorage.getItem(GATE_KEY) ?? GATE_DEFAULT) || GATE_DEFAULT));
  let openUntil = 0, preroll = [], lastDb = -Infinity;
  // niveau tenu sur 2 paquets, pour chacun des derniers paquets (la durée du maintien) : la barre en montre
  // le plus fort, donc le micro est ouvert (vert) exactement quand la barre atteint le trait
  let held = [];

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
    reopen(); // appliqué tout de suite
  };
  // Au casque, rien ne revient dans le micro : sans annulation d'écho, la musique de la salle n'abîme plus la voix.
  const HEADSET_KEY = 'pm_headset';
  const headset = el('input', { type: 'checkbox', checked: localStorage.getItem(HEADSET_KEY) === '1' });
  headset.onchange = () => {
    localStorage.setItem(HEADSET_KEY, headset.checked ? '1' : '0');
    headset.blur();
    reopen(); // appliqué tout de suite
  };
  const rawNote = el('p', { className: 'note muted', hidden: true }, 'Micro déjà traité par un logiciel : envoyé tel quel, sans anti-bruit ni annulation d’écho.');
  const gate = el('input', { type: 'range', min: String(GATE_MIN), max: String(GATE_MAX), step: '1', value: String(gateDb) });
  gate.setAttribute('aria-label', 'Seuil de détection de mon micro');
  const levelBar = el('div');
  const gateMark = el('i');
  const showGate = () => {
    const pct = (db) => `${Math.min(100, Math.max(0, ((db - GATE_MIN) / (GATE_MAX - GATE_MIN)) * 100))}%`;
    gateMark.style.left = pct(gateDb);
    gate.title = `Seuil : ${gateDb} dB — sous ce niveau, ton micro n'envoie rien`;
    return pct;
  };
  const pct = showGate();
  gate.oninput = () => {
    gateDb = +gate.value;
    localStorage.setItem(GATE_KEY, gate.value);
    showGate();
  };
  gate.onchange = () => gate.blur();
  // ---------- périphériques (devices.js) ----------
  const micSelect = el('select', { ariaLabel: 'Micro utilisé' });
  const outSelect = el('select', { ariaLabel: 'Sortie du son' });
  const mics = deviceMenu(micSelect, 'audioinput', () => reopen()); // appliqué tout de suite
  /** Envoie tout le son de la page vers la sortie choisie ('' : celle du système). */
  async function applyOutput(id) {
    try { await ctx.setSinkId(id); } catch (e) {
      console.warn('sortie du son', e);
      notify('Sortie indisponible (débranchée ?) : le son reste sur celle du système.');
      await ctx.setSinkId('').catch(() => {});
    }
  }
  if (outputSelectable()) {
    deviceMenu(outSelect, 'audiooutput', applyOutput);
    if (savedDevice('audiooutput')) applyOutput(savedDevice('audiooutput'));
  }
  // ---------- volume de chaque personne (mémorisé par nom : l'id change à chaque visite) ----------
  const PEER_KEY = 'pm_peer_volumes';
  const peerVol = (() => { try { return JSON.parse(localStorage.getItem(PEER_KEY)) || {}; } catch { return {}; } })();
  const nameOf = new Map(); // id -> nom
  const peerVolume = (id) => peerVol[nameOf.get(id)] ?? 1;
  const peersBox = el('div', { className: 'peer-volumes' });
  let peersKey = '';
  function renderPeers(list) {
    const key = list.map((p) => `${p.id} ${p.name}`).join('|');
    if (key === peersKey) return; // la liste arrive à chaque déplacement : on ne refait rien pendant un réglage
    peersKey = key;
    peersBox.replaceChildren(list.length ? el('p', { className: 'note muted' }, 'Voix de chacun (double-clic : 100 %)')
      : el('p', { className: 'note muted' }, "Personne d'autre ici : le volume de chacun se règle ici."));
    for (const { name } of list) {
      const out = el('output');
      const r = el('input', { type: 'range', min: '0', max: '2', step: '0.05', value: String(peerVol[name] ?? 1) });
      r.setAttribute('aria-label', `Volume de la voix de ${name}`);
      const show = () => { out.textContent = `${Math.round(+r.value * 100)} %`; };
      const save = () => {
        if (+r.value === 1) delete peerVol[name]; else peerVol[name] = +r.value;
        localStorage.setItem(PEER_KEY, JSON.stringify(peerVol));
        show();
      };
      r.oninput = save;
      r.onchange = () => r.blur();
      r.ondblclick = () => { r.value = '1'; save(); };
      show();
      peersBox.append(el('label', { className: 'slider', title: `Volume de ${name}, rien que pour toi` }, el('span', { className: 'peer-name' }, name), r, out));
    }
  }
  renderPeers([]);
  volumeSlot.append(
    el('label', { className: 'slider', title: 'Le micro utilisé pour parler' }, 'Micro', micSelect),
    ...(outputSelectable() ? [el('label', { className: 'slider', title: 'Casque ou haut-parleurs : musique, voix et écrans' }, 'Sortie', outSelect)] : []),
    el('label', { className: 'slider' }, 'Voix', vol),
    el('label', { className: 'slider', title: 'Monte-le si ton micro capte le bruit de fond. La barre montre ton niveau ; elle passe au vert quand elle atteint le trait : ton micro envoie' }, 'Seuil',
      el('span', { className: 'mic-gate' }, gate, el('span', { className: 'mic-level' }, levelBar, gateMark))),
    el('label', { className: 'slider', title: 'Filtre les bruits de fond de ton micro (clavier, ventilateur…)' }, 'Anti-bruit', noise),
    el('label', { className: 'check', title: "Coupe l'annulation d'écho, qui abîme ta voix quand la musique joue. Sur haut-parleurs, laisse décoché : les autres s'entendraient en écho" }, headset, ' Je suis au casque (voix plus nette)'),
    rawNote,
    peersBox,
  );
  const render = () => {
    btn.classList.toggle('on', sending);
    setIcon(btn.querySelector('[data-icon]'), sending ? 'mic' : 'mic-off');
    btn.title = sending ? 'Micro activé — M pour couper' : 'Micro coupé — M pour parler (casque conseillé)';
    btn.setAttribute('aria-pressed', String(sending));
  };
  render();
  btn.onclick = () => { btn.blur(); setMic(!sending); };
  addEventListener('keydown', (e) => {
    if (e.code !== 'KeyM' || e.repeat || shortcutsBlocked(e)) return;
    setMic(!sending);
  });

  // une seule opération sur le micro à la fois (double appui sur M pendant que le micro s'ouvre)
  let busy = Promise.resolve();
  const queue = (job) => {
    const done = busy.then(job);
    busy = done.catch((e) => console.warn('micro', e));
    return done;
  };
  const setSending = (on) => {
    const was = sending;
    sending = on && !!encoder;
    openUntil = 0;
    lastDb = -Infinity;
    held = [];
    preroll = [];
    render();
    if (was !== sending) onMicChange(sending);
  };
  /** Parle (true) ou se coupe (false) : le micro est ouvert la première fois, puis gardé ouvert. */
  const setMic = (on) => queue(async () => {
    if (on && !encoder) await openMic();
    setSending(on);
  });
  /** Relâche vraiment le micro (sortie de la salle) : le voyant du navigateur s'éteint. */
  const release = () => queue(() => { setSending(false); closeMic(); });
  /** Autre micro ou autre anti-bruit : on rouvre le micro s'il l'était, sans changer « coupé / pas coupé ». */
  const reopen = () => queue(async () => {
    if (!encoder) return;
    const was = sending;
    closeMic();
    await openMic();
    setSending(was);
  });

  async function openMic() {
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
    const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
    const audio = wanted === 'raw' ? raw : { echoCancellation: !headset.checked, noiseSuppression: browserNs, autoGainControl: true, channelCount: 1 };
    const device = savedDevice('audioinput');
    rawNote.hidden = true;
    try {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: device ? { ...audio, deviceId: { exact: device } } : audio });
      } catch (e) {
        if (!device || e?.name === 'NotAllowedError') throw e;
        // micro choisi débranché : celui du système
        micStream = await navigator.mediaDevices.getUserMedia({ audio });
        notify('Micro choisi introuvable : celui du système prend le relais.');
      }
      // le nom du micro n'est sûr qu'une fois ouvert : déjà traité, on le rouvre sans aucun traitement
      const [track] = micStream.getAudioTracks();
      if (isProcessedMic(track.label)) {
        if (wanted !== 'raw') {
          const { deviceId } = track.getSettings();
          track.stop();
          micStream = await navigator.mediaDevices.getUserMedia({ audio: { ...raw, deviceId: { exact: deviceId } } });
        }
        filter?.destroy();
        filter = null;
        rawNote.hidden = false;
      }
      mics.refresh(); // micro autorisé : les vrais noms des appareils sont maintenant connus
    } catch {
      filter?.destroy();
      filter = null;
      notify('Micro refusé : autorise-le dans le navigateur (icône du cadenas).');
      return;
    }
    await ctx.resume();
    micSource = ctx.createMediaStreamSource(micStream);
    const out = filter ? micSource.connect(filter.node) : micSource;
    // le seuil se règle sur le son brut : après l'anti-bruit, le bruit de fond est déjà quasi nul
    // et le curseur ne changeait presque rien (voix vers -35 à -15 dB, le reste sous -70)
    micSource.connect(micAnalyser);
    encoder = await createEncoder(ctx, out, { channels: 1, bitrate: 64000, onPacket: sendGated });
    micStream.getAudioTracks()[0].onended = () => release(); // micro débranché
  }

  function closeMic() {
    if (!encoder) return;
    encoder.stop();
    encoder = null;
    micSource.disconnect();
    filter?.destroy();
    micStream.getTracks().forEach((t) => t.stop()); // le voyant micro du navigateur s'éteint
    micStream = micSource = filter = null;
  }

  // Paquet du micro : envoyé si le niveau dépasse le seuil (ou vient de le dépasser), gardé en réserve sinon.
  function sendGated(bytes) {
    if (!sending) return; // micro coupé : ouvert, mais rien ne part
    const now = performance.now();
    const db = toDb(rms(micAnalyser));
    const sustained = Math.min(db, lastDb); // dépassé sur ce paquet ET le précédent
    lastDb = db;
    held.push(sustained);
    if (held.length > GATE_PACKETS) held.shift();
    if (sustained >= gateDb) openUntil = now + GATE_HOLD;
    if (now < openUntil) {
      for (const p of preroll) stream.send(AUDIO.VOICE, p);
      preroll = [];
      stream.send(AUDIO.VOICE, bytes);
    } else {
      preroll.push(bytes);
      if (preroll.length > GATE_PREROLL) preroll.shift();
    }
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
  const bufs = new Map(); // taille -> tampon
  const rms = (an) => {
    if (!bufs.has(an.fftSize)) bufs.set(an.fftSize, new Float32Array(an.fftSize));
    const buf = bufs.get(an.fftSize);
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
      v.gain.gain.setTargetAtTime(voiceVolumeBetween(me, o) * peerVolume(id), ctx.currentTime, 0.08);
      const right = dx * Math.cos(getYaw()) - dy * Math.sin(getYaw()); // vers la droite de l'écran
      const pan = sameBox(me, o) ? 0 : Math.max(-1, Math.min(1, right / 300)) * 0.8;
      v.pan.pan.setTargetAtTime(pan, ctx.currentTime, 0.08);
      if (rms(v.analyser) > SPEAKING_RMS) speaking.add(id);
    }
    const open = sending && now < openUntil; // ce qui part vraiment
    if (open) speaking.add(myId());
    levelBar.style.width = sending ? pct(Math.max(...held)) : '0%'; // max(...[]) : -Infinity, barre vide
    levelBar.classList.toggle('open', open);
    onSpeaking(speaking);
  }, 80);

  return {
    /** Coupe le micro (on coupe le son) : il reste ouvert, rien ne part. */
    mute: () => setMic(false),
    /** Relâche le micro (on quitte la salle). */
    release,
    /** Parle ou se coupe. */
    setMic,
    isOn: () => sending,
    /** Personnes présentes (événement peers) : un réglage de volume pour chacune des autres. */
    setPeople(list) {
      const others = list.filter((p) => p.id !== myId()).sort((a, b) => a.name.localeCompare(b.name));
      nameOf.clear();
      for (const p of others) nameOf.set(p.id, p.name);
      renderPeers(others);
    },
    /** Paquet de voix reçu du serveur. */
    receive(id, bytes) {
      const v = voiceOf(id);
      v.last = performance.now();
      v.player.push(bytes);
    },
  };
}
