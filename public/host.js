// Page hôte : mélange la source audio dans un flux unique, l'envoie à chaque auditeur en WebRTC,
// et place l'hôte dans la salle comme les autres.
import { $, post, tuneOpus } from '/common.js';
import { createRoom } from '/room.js';
import { createVoice } from '/voice.js';

// ---------- graphe audio ----------
// source -> mixer -> dest (flux WebRTC vers les collègues)
//                 -> analyser (vumètre, pulsation de l'enceinte)
// source -> localIn -> spatialGain -> pan -> myVol -> haut-parleurs de l'hôte
//   (jamais pour la capture du son système : le son passerait deux fois et serait recapturé)

const ctx = new AudioContext({ latencyHint: 'playback', sampleRate: 48000 });
const mixer = ctx.createGain();
const dest = ctx.createMediaStreamDestination();
dest.channelCount = 2;
const analyser = ctx.createAnalyser();
analyser.fftSize = 512;
mixer.connect(dest);
mixer.connect(analyser);
const outTrack = dest.stream.getAudioTracks()[0];

const localIn = ctx.createGain();
const spatialGain = ctx.createGain();
spatialGain.gain.value = 0;
const pan = ctx.createStereoPanner();
const myVol = ctx.createGain();
myVol.gain.value = +$('#monVol').value;
localIn.connect(spatialGain).connect(pan).connect(myVol).connect(ctx.destination);

const player = new Audio();
const playerNode = ctx.createMediaElementSource(player);
playerNode.connect(mixer);
playerNode.connect(localIn);

let capture = null; // { stream, node, local }
let playlist = [];  // { file, name }
let current = -1;
let lanIPs = [];

document.addEventListener('pointerdown', () => ctx.resume(), { capture: true });

// ---------- salle ----------

const levels = new Float32Array(analyser.fftSize);
function level() {
  analyser.getFloatTimeDomainData(levels);
  let sum = 0;
  for (const v of levels) sum += v * v;
  return Math.sqrt(sum / levels.length);
}

const room = createRoom({
  canvas: $('#canvas'),
  posUrl: '/api/host/pos',
  lightsUrl: '/api/host/lights',
  danceUrl: '/api/host/dance',
  boardUrl: '/api/host/board',
  seatUrl: '/api/host/seat',
  isActive: () => true,
  getLevel: () => Math.min(1, level() * 4),
  getAnalyser: () => analyser,
  onFrame(vol, p) {
    spatialGain.gain.setTargetAtTime(vol, ctx.currentTime, 0.06);
    pan.pan.setTargetAtTime(p, ctx.currentTime, 0.06);
    $('#hudVol').textContent = capture && !capture.local ? 'direct' : `${Math.round(vol * 100)} %`;
  },
});
room.resize();

let hostIp = '';
const voice = createVoice({
  ctx,
  signalUrl: '/api/host/voice',
  parent: $('#stage'),
  myId: () => room.me.id,
  myIp: () => hostIp,
  getMe: () => room.me,
  getPeer: (id) => room.getPeer(id),
  onSpeaking: (ids) => room.setSpeaking(ids),
  getYaw: () => room.getYaw(),
});

// ---------- UI : invitation ----------

fetch('/api/host/info').then((r) => r.json()).then((info) => {
  lanIPs = info.lanIPs;
  $('#code').textContent = info.code;
  $('#fp').textContent = info.fingerprint;
  const urls = $('#urls');
  urls.replaceChildren(...info.urls.map((u) => Object.assign(document.createElement('code'), { textContent: u })));
  if (!info.urls.length) urls.textContent = 'Aucune interface réseau détectée.';
});

// ---------- sources ----------

const HUD_MOVE = 'flèches, ZQSD/WASD ou clic pour se déplacer · clic droit glissé : caméra · molette : zoom · C : recentrer';

function setNowPlaying(title, info) {
  $('#sourceInfo').textContent = info;
  post('/api/host/nowplaying', { title }).catch(() => {});
}

function stopCapture() {
  if (!capture) return;
  capture.node.disconnect();
  capture.stream.getTracks().forEach((t) => t.stop());
  capture = null;
  $('#hudMode').textContent = HUD_MOVE;
}

function stopAll() {
  stopCapture();
  player.pause();
  current = -1;
  renderPlaylist();
  setNowPlaying('', 'Aucune source. Les auditeurs entendent le silence.');
}

$('#btnCapture').onclick = async () => {
  await ctx.resume();
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 2,
        suppressLocalAudioPlayback: true, // onglet partagé : on le rejoue nous-mêmes avec l'effet de distance
      },
      systemAudio: 'include',
      windowAudio: 'system', // Chrome récent : permet de choisir la fenêtre Spotify en gardant le son système
      selfBrowserSurface: 'exclude',
    });
  } catch {
    return; // annulé
  }
  const track = stream.getAudioTracks()[0];
  if (!track) {
    stream.getTracks().forEach((t) => t.stop());
    alert('Aucun son partagé.\n\nPour Spotify Desktop : onglet « Écran entier » et coche « Partager aussi l\'audio du système ».\nPour un onglet (Spotify web, YouTube…) : coche « Partager l\'audio de l\'onglet ».');
    return;
  }
  stopAll();
  const surface = stream.getVideoTracks()[0]?.getSettings().displaySurface;
  // Un onglet muet localement peut être rejoué spatialisé. Le son système, lui, sort déjà
  // des haut-parleurs : le rejouer le doublerait et créerait une boucle.
  const local = surface === 'browser' && track.getSettings().suppressLocalAudioPlayback === true;
  const node = ctx.createMediaStreamSource(new MediaStream([track]));
  node.connect(mixer);
  if (local) node.connect(localIn);
  capture = { stream, node, local };
  track.onended = () => { if (capture?.stream === stream) stopAll(); };
  $('#hudMode').textContent = local
    ? HUD_MOVE
    : 'son du PC : tu l’entends directement, sans effet de distance';
  const what = surface === 'browser' ? 'onglet' : 'son du système (Spotify Desktop…)';
  setNowPlaying('En direct du PC de l’hôte', `Capture : ${what}`);
};

$('#btnFiles').onclick = () => $('#files').click();
$('#files').onchange = (e) => {
  const added = [...e.target.files].map((file) => ({ file, name: file.name.replace(/\.[^.]+$/, '') }));
  e.target.value = '';
  if (!added.length) return;
  playlist.push(...added);
  if (current < 0) playIndex(playlist.length - added.length);
  else renderPlaylist();
};

function playIndex(i) {
  if (!playlist.length) return;
  stopCapture();
  current = (i + playlist.length) % playlist.length;
  if (player.src) URL.revokeObjectURL(player.src);
  player.src = URL.createObjectURL(playlist[current].file);
  ctx.resume();
  player.play().catch(() => {});
  setNowPlaying(playlist[current].name, `Lecture : ${playlist[current].name}`);
  renderPlaylist();
}

player.onended = () => playIndex(current + 1);
$('#btnNext').onclick = () => playIndex(current + 1);
$('#btnPrev').onclick = () => playIndex(current - 1);
$('#btnPlay').onclick = () => {
  if (current < 0) return playIndex(0);
  if (player.paused) { ctx.resume(); player.play(); } else player.pause();
};
$('#btnStop').onclick = stopAll;
$('#sendVol').oninput = (e) => mixer.gain.setTargetAtTime(+e.target.value, ctx.currentTime, 0.05);
$('#monVol').oninput = (e) => myVol.gain.setTargetAtTime(+e.target.value, ctx.currentTime, 0.05);

function renderPlaylist() {
  $('#playlist').replaceChildren(...playlist.map((t, i) => {
    const li = document.createElement('li');
    li.textContent = `${i + 1}. ${t.name}`;
    if (i === current) li.className = 'current';
    li.onclick = () => playIndex(i);
    return li;
  }));
}

setInterval(() => {
  $('#meter div').style.width = `${Math.min(100, level() * 300)}%`;
}, 80);

// ---------- WebRTC ----------

const peers = new Map(); // id -> { pc, name, chain }

// Chrome masque les IP locales derrière des noms « xxx.local » (mDNS) que certains réseaux
// d'entreprise ne résolvent pas. L'hôte connaît ses propres IP : on publie aussi ces variantes.
function expandCandidate(c) {
  const m = c.candidate.match(/^(candidate:\S+ \d+ \S+ \d+ )(\S+\.local)( .*)$/);
  if (!m) return [c];
  return [c, ...lanIPs.map((ip) => ({ ...c, candidate: m[1] + ip + m[3] }))];
}

function signal(to, data) {
  return post('/api/host/signal', { to, data }).catch(() => {});
}

function closePeer(id) {
  const p = peers.get(id);
  if (!p) return;
  p.pc.close();
  peers.delete(id);
  renderPeers();
}

async function createPeer(id, name) {
  closePeer(id);
  const pc = new RTCPeerConnection({ iceServers: [] });
  const peer = { pc, name, chain: Promise.resolve() };
  peers.set(id, peer);

  const tr = pc.addTransceiver(outTrack, { direction: 'sendonly', streams: [dest.stream] });
  pc.onicecandidate = (e) => {
    if (!e.candidate) return signal(id, { type: 'candidate', candidate: null });
    for (const c of expandCandidate(e.candidate.toJSON())) signal(id, { type: 'candidate', candidate: c });
  };
  pc.onconnectionstatechange = () => {
    renderPeers();
    if (pc.connectionState === 'connected') setBitrate(tr.sender);
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription({ type: 'offer', sdp: tuneOpus(offer.sdp) });
  signal(id, { type: 'offer', sdp: pc.localDescription.sdp });
  renderPeers();
}

async function setBitrate(sender) {
  try {
    const p = sender.getParameters();
    if (!p.encodings?.length) p.encodings = [{}];
    p.encodings[0].maxBitrate = 256_000;
    p.encodings[0].priority = 'high';
    await sender.setParameters(p);
  } catch { /* non bloquant */ }
}

function onSignal({ from, data }) {
  const peer = peers.get(from);
  if (!peer) return;
  // traitement séquentiel par auditeur : la réponse doit être appliquée avant les candidats
  peer.chain = peer.chain.then(async () => {
    if (data.type === 'answer') await peer.pc.setRemoteDescription({ type: 'answer', sdp: tuneOpus(data.sdp) });
    else if (data.type === 'candidate') await peer.pc.addIceCandidate(data.candidate ?? undefined);
  }).catch((err) => console.warn('signal', from, err));
}

const STATE_LABEL = {
  new: ['warn', 'connexion…'], connecting: ['warn', 'connexion…'], connected: ['ok', 'connecté'],
  disconnected: ['warn', 'instable'], failed: ['bad', 'échec'], closed: ['bad', 'fermé'],
};

function renderPeers() {
  const list = [...peers.values()];
  $('#peerCount').textContent = list.length ? `(${list.length})` : '';
  if (!list.length) {
    $('#peers').replaceChildren(Object.assign(document.createElement('li'), { className: 'muted', textContent: 'Personne pour l\'instant.' }));
    return;
  }
  $('#peers').replaceChildren(...list.map(({ pc, name }) => {
    const [cls, label] = STATE_LABEL[pc.connectionState] || ['warn', pc.connectionState];
    const li = document.createElement('li');
    const n = document.createElement('span');
    n.textContent = name;
    const s = document.createElement('span');
    s.className = 'muted';
    s.innerHTML = `<span class="dot ${cls}"></span>`;
    s.append(label);
    li.append(n, s);
    return li;
  }));
}

// ---------- canal de signalisation ----------

function setStatus(cls, text) {
  $('#status').innerHTML = `<span class="dot ${cls}"></span>`;
  $('#status').append(text);
}

const es = new EventSource('/api/host/events');
es.onopen = () => setStatus('ok', 'en ligne');
es.onerror = () => setStatus('bad', 'serveur injoignable…');
es.addEventListener('welcome', (e) => {
  const w = JSON.parse(e.data);
  Object.assign(room.me, { id: w.id, x: w.x, y: w.y });
  room.setLights(w.lights);
  room.setDance(w.dance);
  room.setBoard(w.board);
  room.setSeat(w.seat);
  hostIp = w.ip;
});
es.addEventListener('board', (e) => room.boardRemote(JSON.parse(e.data)));
es.addEventListener('vsignal', (e) => voice.onSignal(JSON.parse(e.data)));
es.addEventListener('lights', (e) => room.setLights(JSON.parse(e.data)));
es.addEventListener('peers', (e) => {
  const list = JSON.parse(e.data);
  room.setOthers(list);
  voice.syncPeers(list.map((p) => p.id));
});
es.addEventListener('join', (e) => { const { id, name } = JSON.parse(e.data); createPeer(id, name); });
es.addEventListener('leave', (e) => closePeer(JSON.parse(e.data).id));
es.addEventListener('signal', (e) => onSignal(JSON.parse(e.data)));
