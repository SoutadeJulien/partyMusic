// Chat vocal de proximité : chaque participant est relié directement à chaque autre (WebRTC, chiffré).
// Le micro est coupé par défaut ; il n'est demandé au navigateur qu'au premier clic sur « Micro ».
// Le volume de chaque voix dépend de la distance entre les deux personnages dans la salle.
import { post, tuneOpus, voiceVolumeAt } from '/common.js';

/**
 * @param {object} o
 * @param {AudioContext} o.ctx
 * @param {string} o.signalUrl            route de relais des messages WebRTC « voix »
 * @param {HTMLElement} o.parent          où placer le bouton micro
 * @param {() => string} o.myId
 * @param {() => string} o.myIp           IP locale vue par le serveur (repli si le mDNS est bloqué)
 * @param {() => {x:number,y:number}} o.getMe
 * @param {(id:string) => {x:number,y:number}|undefined} o.getPeer
 * @param {(speaking:Set<string>) => void} o.onSpeaking
 * @param {() => number} [o.getYaw]   orientation de la caméra (pour le son gauche/droite)
 */
export function createVoice({ ctx, signalUrl, parent, myId, myIp, getMe, getPeer, onSpeaking, getYaw = () => 0 }) {
  const peers = new Map(); // id -> { pc, tr, chain, gain, pan, analyser, el, src }
  let micStream = null;
  let micTrack = null;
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
  function render(err) {
    btn.className = micTrack ? 'primary' : '';
    btn.textContent = micTrack ? '🎤 Micro activé' : '🎤 Micro coupé';
    if (err) tip.textContent = err;
  }
  render();
  btn.onclick = () => setMic(!micTrack);
  addEventListener('keydown', (e) => {
    if (e.code !== 'KeyM' || e.repeat || document.body.classList.contains('modal-open')) return;
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    setMic(!micTrack);
  });

  async function setMic(on) {
    if (on && !micTrack) {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch {
        render('Micro refusé : autorise-le dans le navigateur (icône du cadenas).');
        return;
      }
      micTrack = micStream.getAudioTracks()[0];
      ctx.createMediaStreamSource(micStream).connect(micAnalyser);
      micTrack.onended = () => setMic(false);
    } else if (!on && micTrack) {
      micStream.getTracks().forEach((t) => t.stop()); // le voyant micro du navigateur s'éteint
      micStream = micTrack = null;
    }
    for (const p of peers.values()) p.tr?.sender.replaceTrack(micTrack).catch(() => {});
    render();
  }

  // ---------- connexions ----------

  // Comme pour la musique : si le réseau ne résout pas les noms « .local », on publie aussi l'IP.
  function expand(c) {
    const ip = myIp();
    const m = ip && c.candidate.match(/^(candidate:\S+ \d+ \S+ \d+ )(\S+\.local)( .*)$/);
    return m ? [c, { ...c, candidate: m[1] + ip + m[3] }] : [c];
  }
  const send = (to, data) => post(signalUrl, { to, data }).catch(() => {});

  function makePeer(id) {
    closePeer(id);
    const pc = new RTCPeerConnection({ iceServers: [] });
    const p = { pc, tr: null, chain: Promise.resolve(), gain: ctx.createGain(), pan: ctx.createStereoPanner(), analyser: ctx.createAnalyser(), el: null, src: null };
    p.gain.gain.value = 0;
    p.analyser.fftSize = 256;
    p.gain.connect(p.pan).connect(master);
    pc.onicecandidate = (e) => {
      if (!e.candidate) return send(id, { type: 'candidate', candidate: null });
      for (const c of expand(e.candidate.toJSON())) send(id, { type: 'candidate', candidate: c });
    };
    pc.ontrack = (e) => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      p.el = new Audio(); // nécessaire pour que Chrome fasse circuler l'audio WebRTC dans Web Audio
      p.el.muted = true;
      p.el.srcObject = stream;
      p.el.play().catch(() => {});
      p.src?.disconnect();
      p.src = ctx.createMediaStreamSource(stream);
      p.src.connect(p.gain);
      p.src.connect(p.analyser);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && peers.get(id)?.pc === pc && myId() < id) {
        setTimeout(() => { if (peers.get(id)?.pc === pc) call(id); }, 2000);
      }
    };
    peers.set(id, p);
    return p;
  }

  function closePeer(id) {
    const p = peers.get(id);
    if (!p) return;
    p.pc.close();
    p.src?.disconnect();
    p.gain.disconnect();
    if (p.el) p.el.srcObject = null;
    peers.delete(id);
  }

  async function call(id) {
    const p = makePeer(id);
    p.tr = p.pc.addTransceiver('audio', { direction: 'sendrecv' });
    await p.tr.sender.replaceTrack(micTrack);
    const offer = await p.pc.createOffer();
    await p.pc.setLocalDescription({ type: 'offer', sdp: tuneOpus(offer.sdp) });
    send(id, { type: 'offer', sdp: p.pc.localDescription.sdp });
  }

  function onSignal({ from, data }) {
    let p = peers.get(from);
    if (data.type === 'offer') p = makePeer(from); // nouvelle offre = on repart de zéro
    if (!p) return;
    p.chain = p.chain.then(async () => {
      if (data.type === 'offer') {
        await p.pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
        p.tr = p.pc.getTransceivers()[0];
        p.tr.direction = 'sendrecv';
        await p.tr.sender.replaceTrack(micTrack);
        const answer = await p.pc.createAnswer();
        await p.pc.setLocalDescription({ type: 'answer', sdp: tuneOpus(answer.sdp) });
        send(from, { type: 'answer', sdp: p.pc.localDescription.sdp });
      } else if (data.type === 'answer') {
        await p.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
      } else if (data.type === 'candidate') {
        await p.pc.addIceCandidate(data.candidate ?? undefined);
      }
    }).catch((err) => console.warn('voix', from, err));
  }

  /** Liste des présents (événement « peers ») : on appelle les nouveaux, on raccroche les partis. */
  function syncPeers(ids) {
    const me = myId();
    if (!me) return;
    const set = new Set(ids.filter((id) => id !== me));
    for (const id of peers.keys()) if (!set.has(id)) closePeer(id);
    for (const id of set) if (!peers.has(id) && me < id) call(id).catch(() => {}); // un seul des deux appelle
  }

  // ---------- volume selon la distance + qui parle ----------
  const rms = (an) => {
    an.getFloatTimeDomainData(buf);
    let s = 0;
    for (const v of buf) s += v * v;
    return Math.sqrt(s / buf.length);
  };
  setInterval(() => {
    const me = getMe();
    const speaking = new Set();
    for (const [id, p] of peers) {
      const o = getPeer(id);
      if (!o) { p.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.1); continue; }
      const dx = o.x - me.x, dy = o.y - me.y;
      p.gain.gain.setTargetAtTime(voiceVolumeAt(Math.hypot(dx, dy)), ctx.currentTime, 0.08);
      const right = dx * Math.cos(getYaw()) - dy * Math.sin(getYaw()); // vers la droite de l'écran
      p.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, right / 300)) * 0.8, ctx.currentTime, 0.08);
      if (p.src && rms(p.analyser) > 0.02) speaking.add(id);
    }
    if (micTrack && rms(micAnalyser) > 0.02) speaking.add(myId());
    onSpeaking(speaking);
  }, 80);

  return { syncPeers, onSignal };
}
