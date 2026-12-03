// Page de la salle (la même pour tout le monde) : connexion, réception de la musique et des voix
// via le serveur, diffusion par n'importe qui, et salle 3D (room.js).
import { $, applyIcons, setIcon, shortcutsBlocked } from './common.js';
import { api } from './api.js';
import { AUDIO, SAMPLE_RATE, WORLD } from './shared.js';
import { createRoom, GRAPHICS, savedGraphics, savedPovSensitivity } from './room.js';
import { SKY_MODES, savedSkyMode } from './daylight.js';
import { initSettings } from './settings.js';
import { initAccess } from './access.js';
import { createChat } from './chat.js';
import { createVoice } from './voice.js';
import { createDj } from './dj.js';
import { createStream } from './stream.js';
import { createPlayer, opusSupported } from './opus.js';
import { initPanels } from './panels.js';
import { createPeople } from './people.js';
import { createBoxPanel } from './boxes.js';
import { restarts } from './screen.js';
import { createLookEditor } from './look-editor.js';

let ctx, musicIn, gainNode, panNode, masterNode, speakerAnalyser, levels;
let speakers = null; // volume général : tout le son de la page passe par là (« couper le son » le met à zéro)
let deaf = false;
let es = null;
let stream = null, music = null, voice = null, dj = null, boxPanel = null;
let currentDj = null; // { id, name } ou null
let nowPlaying = '';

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
    // seulement si ça change : à chaque image, ce serait des centaines d'automatisations audio et de réécritures par seconde
    if (Math.abs(vol - lastAudio.vol) > 0.002 || Math.abs(pan - lastAudio.pan) > 0.002) {
      lastAudio.vol = vol; lastAudio.pan = pan;
      gainNode.gain.setTargetAtTime(vol, ctx.currentTime, 0.06);
      panNode.pan.setTargetAtTime(pan, ctx.currentTime, 0.06);
    }
    const shown = `${Math.round(vol * 100)} %`;
    if (shown !== lastAudio.shown) $('#hudVol').textContent = lastAudio.shown = shown;
  },
  ui: { hintSlot: $('#hintSlot'), lights: $('#lightsSlot'), dance: $('#danceSlot'), danceLabel: $('#danceLabel') },
  onTvClick: () => boxPanel?.openScreens(),
  onChannelTvClick: (box, tv) => boxPanel?.openTv(tv),
});
const lastAudio = { vol: -1, pan: 0, shown: '' }; // derniers volume, placement et texte appliqués (voir onFrame)
// Qualité graphique (Réglages)
$('#graphics').append(...GRAPHICS.map(([k, label]) => Object.assign(document.createElement('option'), { value: k, textContent: label, selected: k === savedGraphics() })));
$('#graphics').onchange = (e) => { room.setGraphics(e.target.value); e.target.blur(); };
$('#skyMode').append(...SKY_MODES.map(([k, label]) => Object.assign(document.createElement('option'), { value: k, textContent: label, selected: k === savedSkyMode() })));
$('#skyMode').onchange = (e) => { room.setSkyMode(e.target.value); e.target.blur(); };
// Sensibilité de la souris en vue à la première personne (Réglages → Contrôles)
const povSens = $('#povSens'), povSensVal = $('#povSensVal');
const showPovSens = () => { povSensVal.textContent = `${Math.round(povSens.value * 100)} %`; };
povSens.value = String(savedPovSensitivity());
showPovSens();
povSens.oninput = () => { room.setPovSensitivity(povSens.value); showPovSens(); };
initSettings();
initAccess({ notify: (t) => toast(t) });
const chat = createChat({
  pod: $('#podChat'), badge: $('#chatBadge'), myId: () => room.me.id, notify: (t) => toast(t),
  // quelqu'un nous mentionne (@prénom ou @tous) : petit « ding », sauf son coupé ; message bref si le chat est ouvert
  // (replié, la bulle d'aperçu au-dessus de la pastille montre déjà le message)
  onMention(m, channel) {
    if ($('#podChat').classList.contains('open')) toast(`${m.author} t’a mentionné dans # ${channel} : ${m.text.length > 80 ? `${m.text.slice(0, 80)}…` : m.text}`);
    ding();
  },
  // autre message (Réglages → Son), au plus un son par seconde et demie quand ça discute vite
  onMessage() {
    const now = performance.now();
    if (!chatSoundBox.checked || now - lastPop < 1500) return;
    lastPop = now;
    pop();
  },
});
let lastPop = -Infinity;
/** Notes brèves et douces ([fréquence, décalage en s]), dans le volume général ; rien si le son est coupé. */
function chime(notes, volume = 0.18) {
  if (!ctx || !speakers || deaf) return;
  const t = ctx.currentTime;
  for (const [f, dt] of notes) {
    const o = new OscillatorNode(ctx, { type: 'sine', frequency: f });
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t + dt);
    g.gain.linearRampToValueAtTime(volume, t + dt + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.25);
    o.connect(g).connect(speakers);
    o.start(t + dt);
    o.stop(t + dt + 0.3);
  }
}
const ding = () => chime([[880, 0], [1320, 0.09]]);               // mention dans le chat : deux notes, montant
const pop = () => chime([[740, 0]], 0.09);                        // autre message : une note, plus douce
const joinSound = () => chime([[523, 0], [659, 0.08], [784, 0.16]], 0.12);  // arrivée : do mi sol, montant
const leaveSound = () => chime([[784, 0], [659, 0.08], [523, 0.16]], 0.12); // départ : sol mi do, descendant

// Sons d'arrivée et de départ (Réglages → Son), activés par défaut
const PRESENCE_KEY = 'pm_presence_sound';
const presenceBox = $('#presenceSound');
presenceBox.checked = localStorage.getItem(PRESENCE_KEY) !== '0';
presenceBox.onchange = () => localStorage.setItem(PRESENCE_KEY, presenceBox.checked ? '1' : '0');
// Son à chaque message du chat (Réglages → Son), activé par défaut ; les mentions sonnent toujours
const CHAT_SOUND_KEY = 'pm_chat_sound';
const chatSoundBox = $('#chatSound');
chatSoundBox.checked = localStorage.getItem(CHAT_SOUND_KEY) !== '0';
chatSoundBox.onchange = () => localStorage.setItem(CHAT_SOUND_KEY, chatSoundBox.checked ? '1' : '0');
initPanels();
createLookEditor({ button: $('#lookBtn'), room, notify: (t) => toast(t) });
const people = createPeople({ list: $('#peopleList'), count: $('#peopleCount'), boxNameAt: (x, y) => room.boxNameAt(x, y) });

applyIcons();

// Diagnostic (adresse se terminant par #stats) : images par seconde, appels de dessin et triangles.
if (location.hash === '#stats') {
  window.pmRoom = room; // diagnostic et tests de bout en bout (déplacer son personnage : pmRoom.goTo(x, y))
  const box = document.createElement('div');
  box.className = 'stats';
  document.body.append(box);
  let since = performance.now(), from = 0;
  setInterval(() => {
    const now = performance.now(), info = room.stats(), frames = room.rendered() - from; // images dessinées (plafond compris)
    from += frames;
    window.pmStats = { fps: Math.round((frames * 1000) / (now - since)), calls: info?.calls ?? 0, triangles: info?.triangles ?? 0 };
    const r = restarts, n = r.lost + r.codec + r.stalled + r.queue + r.error;
    box.textContent = `${pmStats.fps} i/s · ${pmStats.calls} appels · ${Math.round(pmStats.triangles / 1000)} k triangles`
      + (n ? ` · partage d'écran repris ${n} fois (perte ${r.lost}, codec ${r.codec}, décodeur bloqué ${r.stalled}, file pleine ${r.queue}, erreur ${r.error})` : '');
    window.pmRestarts = { ...r };
    since = now;
  }, 1000);
}

// Danse, lumières et panneau Musique ne servent que dans le club (au-delà de sa cloison vitrée, x = WORLD) : masqués ailleurs.
// Masquées, danse et lumières ont leurs raccourcis (1 à 8, L) ignorés aussi (hud.js, panels.js).
// Le panneau Musique reste visible pour qui diffuse : de l'open space, on doit pouvoir arrêter.
setInterval(() => {
  const outside = room.me.x > WORLD;
  $('#clubControls').classList.toggle('hidden', outside);
  $('#podMusic').classList.toggle('hidden', outside && !dj?.isLive());
}, 250);

// ---------- connexion ----------

if (!$('#name').value) $('#name').value = localStorage.getItem('pm_name') || ''; // sans écraser un prénom déjà tapé pendant le chargement
let devServer = false; // serveur de dev (npm run dev) : le prénom suffit, jamais de code
api.me().then(async (r) => {
  devServer = !r.ok && (await r.json().catch(() => ({}))).codeRequired === false;
  if (r.ok || devServer) $('#codeField').classList.add('hidden'); // session encore valide, ou pas de code à taper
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
    if (devServer || !$('#codeField').classList.contains('hidden')) {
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

// Page prête : on peut entrer (le bouton était désactivé pendant le chargement, voir index.html).
$('#joinBtn').textContent = 'Entrer dans la salle';
$('#joinBtn').disabled = false;
// Reste d'un ancien envoi du formulaire par le navigateur (« /? ») : on nettoie l'adresse.
if (location.href.endsWith('?')) history.replaceState(null, '', location.pathname);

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
  voice?.release(); // relâche le micro (et son voyant dans le navigateur)
  boxPanel?.stop(); // coupe le partage d'écran
  stream?.stop();
  $('#room').classList.add('hidden');
  $('#login').classList.remove('hidden');
  $('#codeField').classList.toggle('hidden', devServer);
}

function enterRoom() {
  $('#login').classList.add('hidden');
  $('#room').classList.remove('hidden');
  setupAudio();
  room.resize();
  $('#canvas').focus();

  es?.close();
  setConn('Connexion…');
  es = api.events();
  es.addEventListener('welcome', (e) => {
    const w = JSON.parse(e.data);
    Object.assign(room.me, { id: w.id, x: w.x, y: w.y });
    room.setLights(w.lights);
    room.setDance(w.dance);
    room.setBoards(w.boards);
    room.setPeerLook(w.id, w.look ?? null);
    for (const [id, look] of Object.entries(w.looks || {})) room.setPeerLook(id, look);
    (w.boxNames || []).forEach((name, b) => room.setBoxName(b, name));
    (w.boxThemes || []).forEach((theme, b) => room.setBoxTheme(b, theme));
    (w.boxLayouts || []).forEach((layout, b) => room.setBoxLayout(b, layout));
    (w.boxDnd || []).forEach((on, b) => room.setBoxDnd(b, on));
    (w.boxTv || []).forEach((channels, b) => room.setBoxTv(b, channels));
    room.setSeat(w.seat); // après les aménagements : les places des box en dépendent
    chat.setAll(w.chat);
    nowPlaying = w.nowPlaying || '';
    setDj(w.dj);
    setConn(null);
    reportVoice(); // micro et son : l'état d'avant une reconnexion
    stream.start();
    boxPanel.start();
  });
  es.addEventListener('peers', (e) => {
    const list = JSON.parse(e.data);
    room.setOthers(list);
    people.update(list, room.me.id);
    chat.setPeople(list);
    voice?.setPeople(list);
    boxPanel.update(list);
  });
  es.addEventListener('look', (e) => { const { id, look } = JSON.parse(e.data); room.setPeerLook(id, look); });
  es.addEventListener('boxtheme', (e) => {
    const { box, theme, by, byId } = JSON.parse(e.data);
    room.setBoxTheme(box, theme);
    boxPanel.themed(box, theme, by, byId);
  });
  es.addEventListener('boxdnd', (e) => {
    const { box, on, by, byId } = JSON.parse(e.data);
    room.setBoxDnd(box, on);
    boxPanel.dnd(box, on, by, byId);
  });
  es.addEventListener('boxtv', (e) => {
    const { box, channels, tv, channel, by, byId } = JSON.parse(e.data);
    room.setBoxTv(box, channels);
    boxPanel.tuned(box, tv, channel, by, byId);
  });
  es.addEventListener('boxlayout', (e) => {
    const { box, layout, by, byId } = JSON.parse(e.data);
    room.setBoxLayout(box, layout);
    boxPanel.layouted(box, by, byId);
  });
  es.addEventListener('boxname', (e) => {
    const { box, name, by, byId } = JSON.parse(e.data);
    room.setBoxName(box, name);
    boxPanel.renamed(box, name, by, byId);
  });
  es.addEventListener('board', (e) => room.boardRemote(JSON.parse(e.data)));
  es.addEventListener('chat', (e) => chat.receive(JSON.parse(e.data)));
  // quelqu'un entre dans la salle ou la quitte (pas une simple reconnexion : le serveur ne l'annonce pas)
  es.addEventListener('presence', (e) => {
    const { op, name } = JSON.parse(e.data);
    if (!presenceBox.checked) return;
    if (op === 'join') { joinSound(); toast(`${name} a rejoint la salle`); } else { leaveSound(); toast(`${name} a quitté la salle`); }
  });
  es.addEventListener('channels', (e) => chat.setChannels(JSON.parse(e.data)));
  es.addEventListener('lights', (e) => room.setLights(JSON.parse(e.data)));
  es.addEventListener('dj', (e) => setDj(JSON.parse(e.data)));
  es.addEventListener('nowplaying', (e) => { nowPlaying = JSON.parse(e.data).title || ''; renderMusic(); });
  es.onerror = async () => {
    setConn('Connexion perdue, reconnexion…');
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
  renderMusic();
  room.setDj(info?.id ?? null);
}

/** Panneau « Musique » : titre et DJ (visibles même replié). */
function renderMusic() {
  const mine = currentDj?.id === room.me.id;
  const who = !currentDj ? '' : mine ? 'toi' : currentDj.name;
  $('#nowplaying').textContent = !currentDj ? 'Personne ne diffuse' : `${nowPlaying || 'En direct'} · ${who}`;
  $('#djName').textContent = !currentDj ? 'Lance ta musique : toute la salle l’entendra.'
    : mine ? 'C’est toi qui diffuses.' : `DJ : ${currentDj.name}`;
}

/** L'état de la connexion ne s'affiche qu'en cas de problème (null : tout va bien). */
function setConn(problem) {
  $('#conn').textContent = problem ?? '';
  $('#conn').classList.toggle('hidden', !problem);
}

// ---------- couper le son (casque) ----------
// Comme sur Discord : couper le son coupe aussi le micro (on ne parle pas à des gens qu'on n'entend pas),
// et le remettre rouvre le micro s'il l'était.
let micBeforeDeaf = false;
const reportVoice = () => { if (voice) api.voiceState(voice.isOn(), deaf); };
function renderSound() {
  const b = $('#soundBtn');
  b.classList.toggle('muted', deaf);
  setIcon(b.querySelector('[data-icon]'), deaf ? 'headphone-off' : 'headphones');
  b.title = deaf ? 'Son coupé — H pour le remettre' : 'Couper tout le son (H)';
  b.setAttribute('aria-pressed', String(deaf));
}
async function setDeaf(on) {
  if (on === deaf || !speakers) return;
  deaf = on;
  speakers.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.02);
  renderSound();
  if (on) { micBeforeDeaf = voice.isOn(); if (micBeforeDeaf) await voice.mute(); }
  else if (micBeforeDeaf) await voice.setMic(true);
  reportVoice();
}
$('#soundBtn').onclick = (e) => { e.currentTarget.blur(); setDeaf(!deaf); };
addEventListener('keydown', (e) => {
  if (e.code !== 'KeyH' || e.repeat || shortcutsBlocked(e) || !inRoom()) return;
  setDeaf(!deaf);
});
renderSound();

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
  speakers = ctx.createGain();
  speakers.connect(ctx.destination);
  musicIn.connect(gainNode).connect(panNode).connect(masterNode).connect(speakers);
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
    onState: (ok) => { if (es) setConn(ok ? null : 'Son coupé, reconnexion…'); },
  });
  voice = createVoice({
    ctx,
    stream,
    button: $('#micBtn'),
    volumeSlot: $('#voiceSlot'),
    notify: toast,
    myId: () => room.me.id,
    getMe: () => room.me,
    getPeer: (id) => room.getPeer(id),
    onSpeaking: (ids) => { room.setSpeaking(ids); people.setSpeaking(ids); },
    getYaw: () => room.getYaw(),
    output: speakers,
    onMicChange(on) {
      if (on && deaf) setDeaf(false); // parler, c'est vouloir entendre la réponse
      reportVoice();
    },
  });
  dj = createDj({ ctx, musicIn, analyser: speakerAnalyser, stream, notify: toast });
  boxPanel = createBoxPanel({ ctx, room, notify: toast, output: speakers });
}
