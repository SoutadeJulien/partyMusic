// Page auditeur : connexion, réception WebRTC, et salle 2D partagée (room.js).
import { $, post, tuneOpus } from '/common.js';
import { createRoom } from '/room.js';
import { createVoice } from '/voice.js';

let ctx, gainNode, panNode, masterNode, speakerAnalyser, levels;
let pc = null;
let chain = Promise.resolve();
let es = null;
let retryTimer = 0;
let sourceNode = null;
let keepAlive = null;

const inRoom = () => !$('#room').classList.contains('hidden');

const room = createRoom({
  canvas: $('#canvas'),
  posUrl: '/api/pos',
  lightsUrl: '/api/lights',
  danceUrl: '/api/dance',
  boardUrl: '/api/board',
  seatUrl: '/api/seat',
  isActive: () => inRoom() && !!es,
  getAnalyser: () => speakerAnalyser ?? null,
  getLevel() {
    if (!speakerAnalyser) return 0;
    speakerAnalyser.getFloatTimeDomainData(levels);
    let sum = 0;
    for (const v of levels) sum += v * v;
    return Math.min(1, Math.sqrt(sum / levels.length) * 4);
  },
  onFrame(vol, pan) {
    if (!gainNode) return;
    gainNode.gain.setTargetAtTime(vol, ctx.currentTime, 0.06);
    panNode.pan.setTargetAtTime(pan, ctx.currentTime, 0.06);
    $('#hudVol').textContent = `${Math.round(vol * 100)} %`;
  },
});

// ---------- connexion ----------

$('#name').value = localStorage.getItem('pm_name') || '';
fetch('/api/me', { credentials: 'same-origin' }).then((r) => {
  if (r.ok) $('#codeField').classList.add('hidden'); // session encore valide
});

$('#loginForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('#name').value.trim();
  $('#loginError').textContent = '';
  $('#joinBtn').disabled = true;
  try {
    // Le contexte audio doit naître d'un clic, sinon le navigateur le bloque.
    ctx ??= new AudioContext({ latencyHint: 'playback' });
    ctx.resume();
    if (!$('#codeField').classList.contains('hidden')) {
      const r = await post('/api/join', { code: $('#code').value, name });
      if (!r.ok) {
        const msg = (await r.json().catch(() => ({}))).error;
        throw new Error(msg || 'Connexion refusée.');
      }
    }
    localStorage.setItem('pm_name', name);
    $('#code').value = '';
    enterRoom();
  } catch (err) {
    $('#loginError').textContent = err.message;
  } finally {
    $('#joinBtn').disabled = false;
  }
};

$('#leaveBtn').onclick = async () => {
  await post('/api/leave', {}).catch(() => {});
  leaveRoom();
};

function leaveRoom() {
  es?.close();
  es = null;
  pc?.close();
  pc = null;
  $('#room').classList.add('hidden');
  $('#login').classList.remove('hidden');
  $('#codeField').classList.remove('hidden');
}

function enterRoom() {
  $('#login').classList.add('hidden');
  $('#room').classList.remove('hidden');
  setupAudio();
  room.resize();
  $('#canvas').focus();

  es?.close();
  es = new EventSource('/api/events');
  es.addEventListener('welcome', (e) => {
    const w = JSON.parse(e.data);
    Object.assign(room.me, { id: w.id, x: w.x, y: w.y });
    room.setLights(w.lights);
    room.setDance(w.dance);
    room.setBoard(w.board);
    room.setSeat(w.seat);
    myIp = w.ip;
    $('#nowplaying').textContent = w.nowPlaying || '—';
    showHost(w.host);
  });
  es.addEventListener('signal', (e) => onSignal(JSON.parse(e.data)));
  es.addEventListener('peers', (e) => {
    const list = JSON.parse(e.data);
    room.setOthers(list);
    voice?.syncPeers(list.map((p) => p.id));
  });
  es.addEventListener('board', (e) => room.boardRemote(JSON.parse(e.data)));
  es.addEventListener('vsignal', (e) => voice?.onSignal(JSON.parse(e.data)));
  es.addEventListener('lights', (e) => room.setLights(JSON.parse(e.data)));
  es.addEventListener('nowplaying', (e) => { $('#nowplaying').textContent = JSON.parse(e.data).title || '—'; });
  es.addEventListener('host', (e) => showHost(JSON.parse(e.data).online));
  es.onerror = async () => {
    setConn('bad', 'reconnexion…');
    const r = await fetch('/api/me', { credentials: 'same-origin' }).catch(() => null);
    if (r && r.status === 401) { leaveRoom(); $('#loginError').textContent = 'Session expirée, reconnectez-vous.'; }
  };
}

function showHost(online) {
  $('#banner').classList.toggle('hidden', online);
  $('#banner').textContent = 'L’hôte n’est pas en ligne — la musique reprendra dès son retour.';
  if (!online) setConn('warn', 'en attente de l’hôte');
}

function setConn(cls, text) {
  $('#conn').innerHTML = `<span class="dot ${cls}"></span>`;
  $('#conn').append(text);
}

// ---------- audio ----------

let voice = null;
let myIp = '';

function setupAudio() {
  if (gainNode) return;
  voice = createVoice({
    ctx,
    signalUrl: '/api/voice',
    parent: $('#stage'),
    myId: () => room.me.id,
    myIp: () => myIp,
    getMe: () => room.me,
    getPeer: (id) => room.getPeer(id),
    onSpeaking: (ids) => room.setSpeaking(ids),
    getYaw: () => room.getYaw(),
  });
  gainNode = ctx.createGain();
  gainNode.gain.value = 0;
  panNode = ctx.createStereoPanner();
  masterNode = ctx.createGain();
  masterNode.gain.value = +$('#master').value;
  gainNode.connect(panNode).connect(masterNode).connect(ctx.destination);
  speakerAnalyser = ctx.createAnalyser();
  speakerAnalyser.fftSize = 512;
  levels = new Float32Array(speakerAnalyser.fftSize);
  $('#master').oninput = (e) => masterNode.gain.setTargetAtTime(+e.target.value, ctx.currentTime, 0.05);
}

function attachStream(stream) {
  sourceNode?.disconnect();
  // Chrome ne fait pas circuler l'audio WebRTC dans Web Audio sans un élément <audio> attaché.
  keepAlive ??= new Audio();
  keepAlive.muted = true;
  keepAlive.srcObject = stream;
  keepAlive.play().catch(() => {});
  sourceNode = ctx.createMediaStreamSource(stream);
  sourceNode.connect(gainNode);
  sourceNode.connect(speakerAnalyser);
}

// ---------- WebRTC ----------

function newPeer() {
  const p = new RTCPeerConnection({ iceServers: [] });
  p.ontrack = (e) => attachStream(e.streams[0] || new MediaStream([e.track]));
  p.onicecandidate = (e) => {
    post('/api/signal', { type: 'candidate', candidate: e.candidate ? e.candidate.toJSON() : null }).catch(() => {});
  };
  p.onconnectionstatechange = () => {
    if (p !== pc) return;
    const s = p.connectionState;
    if (s === 'connected') setConn('ok', 'connecté');
    else if (s === 'failed' || s === 'disconnected') {
      setConn('warn', 'connexion perdue, nouvel essai…');
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        if (pc === p && p.connectionState !== 'connected') post('/api/signal', { type: 'ready' }).catch(() => {});
      }, s === 'failed' ? 1000 : 5000);
    } else setConn('warn', 'connexion…');
  };
  return p;
}

function onSignal(data) {
  chain = chain.then(async () => {
    if (data.type === 'offer') {
      pc?.close();
      pc = newPeer();
      await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription({ type: 'answer', sdp: tuneOpus(answer.sdp) });
      await post('/api/signal', { type: 'answer', sdp: pc.localDescription.sdp });
    } else if (data.type === 'candidate' && pc) {
      await pc.addIceCandidate(data.candidate ?? undefined);
    }
  }).catch((err) => console.warn('signal', err));
}
