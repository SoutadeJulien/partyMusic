// Page de la salle (la même pour tout le monde) : connexion, réception de la musique et des voix
// via le serveur, diffusion par n'importe qui, et salle 3D (room.js).
import { $ } from './common.js';
import { api } from './api.js';
import { AUDIO, SAMPLE_RATE } from './shared.js';
import { createRoom } from './room.js';
import { createVoice } from './voice.js';
import { createDj } from './dj.js';
import { createStream } from './stream.js';
import { createPlayer, opusSupported } from './opus.js';

let ctx, musicIn, gainNode, panNode, masterNode, speakerAnalyser, levels;
let es = null;
let stream = null, music = null, voice = null, dj = null;
let currentDj = null; // { id, name } ou null

const inRoom = () => !$('#room').classList.contains('hidden');

const room = createRoom({
  canvas: $('#canvas'),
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
api.me().then((r) => {
  if (r.ok) $('#codeField').classList.add('hidden'); // session encore valide
}).catch(() => {});

$('#loginForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('#name').value.trim();
  $('#loginError').textContent = '';
  if (!opusSupported()) {
    $('#loginError').textContent = 'Ce navigateur ne sait pas lire le son de la salle : utilise Chrome, Edge ou Firefox récent.';
    return;
  }
  $('#joinBtn').disabled = true;
  try {
    // Le contexte audio doit naître d'un clic, sinon le navigateur le bloque.
    ctx ??= new AudioContext({ latencyHint: 'playback', sampleRate: SAMPLE_RATE });
    ctx.resume();
    if (!$('#codeField').classList.contains('hidden')) {
      const r = await api.join(name, $('#code').value);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Connexion refusée.');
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
  // Fermer le flux avant : sinon sa fermeture par le serveur passe pour une session expirée.
  es?.close();
  es = null;
  await api.leave().catch(() => {});
  leaveRoom();
};

function leaveRoom() {
  es?.close();
  es = null;
  dj?.stop();     // la session est close : inutile de prévenir le serveur
  voice?.mute();  // coupe le micro (et son voyant dans le navigateur)
  stream?.stop();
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
  es = api.events();
  es.addEventListener('welcome', (e) => {
    const w = JSON.parse(e.data);
    Object.assign(room.me, { id: w.id, x: w.x, y: w.y });
    room.setLights(w.lights);
    room.setDance(w.dance);
    room.setBoard(w.board);
    room.setSeat(w.seat);
    setDj(w.dj);
    $('#nowplaying').textContent = w.nowPlaying || '';
    setConn('ok', 'connecté');
    stream.start();
  });
  es.addEventListener('peers', (e) => room.setOthers(JSON.parse(e.data)));
  es.addEventListener('board', (e) => room.boardRemote(JSON.parse(e.data)));
  es.addEventListener('lights', (e) => room.setLights(JSON.parse(e.data)));
  es.addEventListener('dj', (e) => setDj(JSON.parse(e.data)));
  es.addEventListener('nowplaying', (e) => { $('#nowplaying').textContent = JSON.parse(e.data).title || ''; });
  es.onerror = async () => {
    setConn('bad', 'reconnexion…');
    const r = await api.me().catch(() => null);
    if (r && r.status === 401) { leaveRoom(); $('#loginError').textContent = 'Session expirée, reconnectez-vous.'; }
  };
}

// Qui diffuse ? Si quelqu'un d'autre prend la main pendant qu'on diffuse, on s'arrête.
function setDj(info) {
  const changed = currentDj?.id !== info?.id;
  currentDj = info;
  if (changed) { music?.close(); music = null; } // on repart d'un flux propre
  if (info && info.id !== room.me.id) dj?.replacedBy(info.name);
  const mine = info?.id === room.me.id;
  $('#djName').textContent = !info ? 'Personne ne diffuse — clique sur « 🎵 Diffuser »' : mine ? 'Tu diffuses :' : `DJ : ${info.name} —`;
  room.setDj(info?.id ?? null);
}

function setConn(cls, text) {
  $('#conn').innerHTML = `<span class="dot ${cls}"></span>`;
  $('#conn').append(text);
}

function toast(text) {
  const b = $('#banner');
  b.textContent = text;
  b.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => b.classList.add('hidden'), 4000);
}

// ---------- audio ----------

function setupAudio() {
  if (gainNode) return;
  // musique : entrée -> volume selon la distance -> gauche/droite -> volume général
  musicIn = ctx.createGain();
  gainNode = ctx.createGain();
  gainNode.gain.value = 0;
  panNode = ctx.createStereoPanner();
  masterNode = ctx.createGain();
  masterNode.gain.value = +$('#master').value;
  musicIn.connect(gainNode).connect(panNode).connect(masterNode).connect(ctx.destination);
  speakerAnalyser = ctx.createAnalyser();
  speakerAnalyser.fftSize = 512;
  levels = new Float32Array(speakerAnalyser.fftSize);
  musicIn.connect(speakerAnalyser);
  $('#master').oninput = (e) => masterNode.gain.setTargetAtTime(+e.target.value, ctx.currentTime, 0.05);

  stream = createStream({
    onPacket(kind, id, bytes) {
      if (kind === AUDIO.MUSIC) {
        if (id !== currentDj?.id) return; // un ancien DJ qui n'a pas encore coupé
        music ??= createPlayer(ctx, musicIn, { channels: 2, latency: 0.35 });
        music.push(bytes);
      } else if (kind === AUDIO.VOICE) voice.receive(id, bytes);
    },
    onState: (ok) => { if (!ok && es) setConn('warn', 'son : reconnexion…'); else if (es) setConn('ok', 'connecté'); },
  });
  voice = createVoice({
    ctx,
    stream,
    parent: $('#stage'),
    myId: () => room.me.id,
    getMe: () => room.me,
    getPeer: (id) => room.getPeer(id),
    onSpeaking: (ids) => room.setSpeaking(ids),
    getYaw: () => room.getYaw(),
  });
  dj = createDj({ ctx, musicIn, analyser: speakerAnalyser, stream, notify: toast });
}
