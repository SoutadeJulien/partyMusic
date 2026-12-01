// Diffusion : n'importe quel participant peut devenir DJ (le dernier qui lance sa musique prend la main).
// La source (onglet, son du PC, fichiers) est mixée, compressée en Opus et envoyée au serveur.
import { $ } from './common.js';
import { api } from './api.js';
import { AUDIO } from './shared.js';
import { createEncoder } from './opus.js';

/**
 * @param {object} o
 * @param {AudioContext} o.ctx
 * @param {AudioNode} o.musicIn   entrée de la musique dans la salle (avec effet de distance) pour s'écouter soi-même
 * @param {AudioNode} o.analyser  analyse du niveau (pulsation, tempo)
 * @param {{send: Function}} o.stream
 * @param {(msg: string) => void} o.notify
 */
export function createDj({ ctx, musicIn, analyser, stream, notify }) {
  const mixer = ctx.createGain();
  const localIn = ctx.createGain(); // ce que le DJ entend lui-même dans la salle
  mixer.connect(analyser);
  localIn.connect(musicIn);

  const player = new Audio();
  const playerNode = ctx.createMediaElementSource(player);
  playerNode.connect(mixer);
  playerNode.connect(localIn);

  let capture = null;  // { stream, node, local }
  let playlist = [];   // { file, name }
  let current = -1;
  let encoder = null;
  let live = false;

  // ---------- passer à l'antenne / la rendre ----------

  async function goLive() {
    if (live) return;
    live = true;
    api.dj(true);
    encoder ??= await createEncoder(ctx, mixer, { channels: 2, bitrate: 128000, onPacket: (b) => live && stream.send(AUDIO.MUSIC, b) });
    render();
  }

  function stopAll(reason = '', notifyServer = true) {
    stopCapture();
    player.pause();
    current = -1;
    renderPlaylist();
    encoder?.stop();
    encoder = null;
    if (live && notifyServer) api.dj(false);
    live = false;
    setInfo(reason || 'Tu ne diffuses pas.');
    render();
  }

  function setNowPlaying(title, info) {
    setInfo(info);
    api.nowPlaying(title);
  }
  const setInfo = (t) => { $('#djInfo').textContent = t; };

  function render() {
    $('#djBtn').classList.toggle('primary', live);
    $('#djBtnLabel').textContent = live ? 'Tu diffuses : gérer' : 'Diffuser ma musique';
    $('#djStop').disabled = !live;
  }

  // ---------- sources ----------

  function stopCapture() {
    if (!capture) return;
    capture.node.disconnect();
    capture.stream.getTracks().forEach((t) => t.stop());
    capture = null;
  }

  $('#djCapture').onclick = async () => {
    await ctx.resume();
    let media;
    try {
      media = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, suppressLocalAudioPlayback: true },
        systemAudio: 'include',
        windowAudio: 'system',
        selfBrowserSurface: 'exclude',
      });
    } catch {
      return; // annulé
    }
    const track = media.getAudioTracks()[0];
    const desktop = /Electron/.test(navigator.userAgent);
    if (track?.readyState === 'ended') { // appli sur macOS sans l'autorisation : piste muette d'emblée, sans erreur
      media.getTracks().forEach((t) => t.stop());
      alert('Le son du PC n\'a pas pu être capturé.\n\nSur Mac : Réglages Système → Confidentialité et sécurité → Enregistrement audio du système (ou Enregistrement de l\'écran et audio du système) : autorise partyMusic, puis relance l\'appli.');
      return;
    }
    if (!track) {
      media.getTracks().forEach((t) => t.stop());
      alert(desktop
        ? 'Aucun son partagé.\n\nCoche « Partager aussi le son du PC » sous la liste des écrans (Mac : macOS 14.2 ou plus récent).'
        : 'Aucun son partagé.\n\nPour un onglet (Spotify web, YouTube…) : coche « Partager l\'audio de l\'onglet ».\nPour Spotify Desktop : « Écran entier » + « Partager aussi l\'audio du système ».');
      return;
    }
    player.pause();
    current = -1;
    renderPlaylist();
    stopCapture();
    const surface = media.getVideoTracks()[0]?.getSettings().displaySurface;
    // Un onglet coupé localement peut être rejoué avec l'effet de distance. Le son système sort déjà
    // des haut-parleurs : le rejouer le doublerait et créerait une boucle.
    const local = surface === 'browser' && track.getSettings().suppressLocalAudioPlayback === true;
    const node = ctx.createMediaStreamSource(new MediaStream([track]));
    node.connect(mixer);
    if (local) node.connect(localIn);
    capture = { stream: media, node, local };
    track.onended = () => { if (capture?.stream === media) stopAll(); };
    await goLive();
    setNowPlaying('En direct', surface === 'browser' ? 'Tu diffuses un onglet.' : 'Tu diffuses le son de ton PC (Spotify Desktop…). Coupe tes notifications.');
  };

  $('#djFilesBtn').onclick = () => $('#djFiles').click();
  $('#djFiles').onchange = (e) => {
    const added = [...e.target.files].map((file) => ({ file, name: file.name.replace(/\.[^.]+$/, '') }));
    e.target.value = '';
    if (!added.length) return;
    playlist.push(...added);
    if (current < 0) playIndex(playlist.length - added.length);
    else renderPlaylist();
  };

  async function playIndex(i) {
    if (!playlist.length) return;
    stopCapture();
    current = (i + playlist.length) % playlist.length;
    if (player.src) URL.revokeObjectURL(player.src);
    player.src = URL.createObjectURL(playlist[current].file);
    await ctx.resume();
    player.play().catch(() => {});
    await goLive();
    setNowPlaying(playlist[current].name, `Tu diffuses : ${playlist[current].name}`);
    renderPlaylist();
  }

  player.onended = () => playIndex(current + 1);
  $('#djNext').onclick = () => playIndex(current + 1);
  $('#djPrev').onclick = () => playIndex(current - 1);
  $('#djPlay').onclick = () => {
    if (current < 0) return playIndex(0);
    if (player.paused) { ctx.resume(); player.play(); } else player.pause();
  };
  $('#djStop').onclick = () => stopAll();
  $('#djVol').oninput = (e) => mixer.gain.setTargetAtTime(+e.target.value, ctx.currentTime, 0.05);

  function renderPlaylist() {
    $('#djPlaylist').replaceChildren(...playlist.map((t, i) => {
      const li = document.createElement('li');
      li.textContent = `${i + 1}. ${t.name}`;
      if (i === current) li.className = 'current';
      li.onclick = () => playIndex(i);
      return li;
    }));
  }

  $('#djBtn').onclick = () => $('#djPanel').classList.toggle('hidden');
  $('#djClose').onclick = () => $('#djPanel').classList.add('hidden');
  render();

  return {
    /** Je diffuse en ce moment. */
    isLive: () => live,
    /** On quitte la salle : tout s'arrête, sans prévenir le serveur (la session est déjà close). */
    stop() { if (live || capture || current >= 0) stopAll('', false); },
    /** Quelqu'un d'autre a pris la main : on arrête tout, sans prévenir le serveur (c'est déjà fait). */
    replacedBy(name) {
      if (!live) return;
      stopAll(`${name} a pris la main.`, false);
      notify(`${name} a pris la main sur la musique`);
    },
  };
}
