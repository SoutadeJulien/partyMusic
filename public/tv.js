// Télés de chaînes des box (objets de l'aménagement : LAYOUT_ITEMS tv et tvWall) : chaque télé a sa chaîne, la même
// pour tous ceux qui sont dans le box (le serveur ne garde que les numéros, événement « boxtv »). Chaque navigateur lit
// lui-même les flux HLS (hls.js, ou le lecteur du navigateur s'il sait lire le HLS), seulement ceux des télés allumées
// du box où il se trouve, un lecteur par chaîne (deux télés sur la même chaîne : un seul flux). Les télés des autres
// box, vues à travers les vitres, montrent un carton avec le nom de la chaîne.
// Son : à part, un volume par télé (gardé dans ce navigateur, par box et par rang de télé ; coupé par défaut), chaque
// télé entendue à son volume. Celle qu'on regarde en grand : seule entendue.
// Vue en grand (clic sur une télé, ou bouton du panneau) : la vidéo elle-même, avec la chaîne et le zapping de cette
// télé, en plein écran ou en lecteur détaché, comme la fenêtre « Écrans » des partages (screen.js).
import * as THREE from './vendor/three/three.module.min.js';
import Hls from './vendor/hls/hls.light.min.js';
import { el, setIcon, setModalOpen } from './common.js';
import { TV_OFF } from './shared.js';
import { loadChannels, channelCount, channelName, channelUrl, channelInfo, createGuide } from './tv-guide.js';

const VOLUMES_KEY = 'pm_tvVolumes'; // { 'box:télé': volume }
const OLD_VOLUME_KEY = 'pm_tvVolume'; // l'ancien volume unique : celui des télés pas encore réglées
const FRAME_GAP = 1000 / 30; // ms : image de la télé 3D recopiée 30 fois par seconde au plus (la vidéo n'en a pas plus)
const CARD_W = 640, CARD_H = 360;


/**
 * @param {object} o
 * @param {AudioContext} o.ctx
 * @param {AudioNode} o.output             sortie du son (le volume général)
 * @param {number} o.boxes                 nombre de box
 * @param {() => number} o.myBox           box où l'on est (-1 : ailleurs)
 * @param {(b: number) => {channel: number, u: number, w: number}[]} o.tvsOf  télés de chaînes du box b, dans l'ordre
 * @param {(b: number, n: number, tex: THREE.Texture|null) => void} o.setImage  image de la télé n du box b (null : écran noir)
 * @param {(msg: string) => void} o.notify
 * @param {() => string} o.boxName         nom du box où l'on est (titre de la vue en grand)
 * @param {{ power: (n: number) => void, zap: (n: number, d: number) => void, tune: (n: number, c: number) => void }} o.controls
 *   commandes de la télé n, pour tout le box (boxes.js)
 */
export function createTv({ ctx, output, boxes, myBox, tvsOf, setImage, notify, boxName, controls }) {
  const clamp = (v) => Math.min(1, Math.max(0, +v || 0));
  const defaultVolume = clamp(localStorage.getItem(OLD_VOLUME_KEY));
  let volumes = {};
  try { volumes = JSON.parse(localStorage.getItem(VOLUMES_KEY)) || {}; } catch { /* illisible : tout au défaut */ }
  const volumeOf = (b, n) => clamp(volumes[`${b}:${n}`] ?? defaultVolume);

  // ---------- lecteurs : un par chaîne regardée dans notre box ----------
  /** @type {Map<number, {video: HTMLVideoElement, tex: THREE.VideoTexture, hls: any, gain: GainNode, source: AudioNode, state: string, shown: number}>} */
  const players = new Map();
  // Les vidéos restent dans la page, en tout petit (hors de la vue en grand) : une vidéo détachée de la page peut ne
  // plus être décodée ni affichée par le navigateur, et la télé 3D resterait figée.
  const host = el('div', { className: 'tv-host', ariaHidden: 'true' });
  document.body.append(host);
  // Image de la télé 3D : recopiée de la vidéo par nous, à chaque image nouvelle (au plus FRAME_GAP). Seule,
  // THREE.VideoTexture attend que le navigateur affiche la vidéo (requestVideoFrameCallback), ce qu'il ne fait pas pour
  // une vidéo invisible : la télé ne bougeait qu'en la regardant en grand.
  let lastCopy = 0;
  function copyFrames(now) {
    requestAnimationFrame(copyFrames);
    if (now - lastCopy < FRAME_GAP) return;
    lastCopy = now;
    for (const p of players.values()) {
      const v = p.video;
      if (p.state !== 'playing' || v.readyState < 2 || v.currentTime === p.shown) continue;
      p.shown = v.currentTime;
      p.tex.needsUpdate = true;
    }
  }
  requestAnimationFrame(copyFrames);

  function startPlayer(channel) {
    const video = document.createElement('video');
    video.playsInline = true;
    video.crossOrigin = 'anonymous'; // image et son lisibles par WebGL et Web Audio
    video.className = 'tv-video';
    // texture vidéo de three.js (lui seul sait téléverser une vidéo), mais recopiée quand nous le décidons (copyFrames)
    const tex = new THREE.VideoTexture(video);
    tex.update = () => {};
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4; // nette même vue de biais, depuis un poste
    host.append(video);
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(output);
    const source = ctx.createMediaElementSource(video); // le son du <video> ne passe plus que par Web Audio
    source.connect(gain);
    const p = { video, tex, hls: null, gain, source, state: 'loading', shown: -1 };
    players.set(channel, p);
    const fail = () => {
      if (players.get(channel) !== p || p.state === 'error') return;
      p.state = 'error';
      p.hls?.destroy();
      p.hls = null;
      notify(`${channelName(channel)} ne passe pas en ce moment : essaie une autre chaîne.`);
      refresh();
    };
    video.addEventListener('playing', () => { if (players.get(channel) === p && p.state !== 'error') { p.state = 'playing'; refresh(); } });
    video.addEventListener('error', fail);
    // Une chaîne est en direct, et la même pour tout le box : pas de pause. Le navigateur en met une en fermant le lecteur
    // détaché (Picture-in-Picture), ou en le déplaçant dans la page : on repart aussitôt, au direct (pas en différé).
    const resume = () => {
      if (players.get(channel) !== p || p.state === 'error' || !video.paused) return;
      const live = p.hls?.liveSyncPosition;
      if (Number.isFinite(live) && live - video.currentTime > 3) video.currentTime = live;
      video.play().catch(() => {});
    };
    video.addEventListener('pause', () => setTimeout(resume, 0));
    video.addEventListener('leavepictureinpicture', () => setTimeout(resume, 0));
    const url = channelUrl(channel);
    if (Hls.isSupported()) {
      // Bon débit d'emblée : estimation de départ à 8 Mbit/s (au lieu de 0,5), pour commencer en haute définition plutôt
      // que de monter palier par palier ; la qualité ne dépend pas de la taille du <video> (minuscule hors vue en grand).
      const hls = p.hls = new Hls({ enableWorker: false, lowLatencyMode: false, maxMaxBufferLength: 30, abrEwmaDefaultEstimate: 8_000_000, capLevelToPlayerSize: false,
        // ni sous-titres ni pistes de métadonnées (inutiles ici, et leur piste data: est refusée par la CSP)
        enableCEA708Captions: false, enableWebVTT: false, enableID3MetadataCues: false, enableDateRangeMetadataCues: false });
      // une coupure réseau passagère : hls.js relance seul ; une erreur fatale : on tente une fois de repartir
      let retried = false;
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (!data.fatal) return;
        if (!retried && data.type === Hls.ErrorTypes.MEDIA_ERROR) { retried = true; hls.recoverMediaError(); return; }
        if (!retried && data.type === Hls.ErrorTypes.NETWORK_ERROR && data.details !== Hls.ErrorDetails.MANIFEST_LOAD_ERROR) { retried = true; hls.startLoad(); return; }
        fail();
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) video.src = url; // Safari
    else { queueMicrotask(fail); return p; }
    video.play().catch(() => {}); // lecture refusée (onglet sans geste) : « playing » ne viendra pas, le carton reste
    return p;
  }
  function stopPlayer(channel) {
    const p = players.get(channel);
    if (!p) return;
    players.delete(channel);
    if (document.pictureInPictureElement === p.video) document.exitPictureInPicture().catch(() => {});
    p.hls?.destroy();
    p.video.pause();
    p.video.removeAttribute('src');
    p.video.load();
    p.video.remove();
    p.source.disconnect();
    p.gain.disconnect();
    p.tex.dispose();
  }

  // ---------- cartons (télés des autres box, chargement, panne) : un par texte, partagé ----------
  const cards = new Map();
  function card(channel, line) {
    const key = `${channel}|${line}`;
    if (cards.has(key)) return cards.get(key);
    const c = document.createElement('canvas');
    c.width = CARD_W; c.height = CARD_H;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, CARD_W, CARD_H);
    grad.addColorStop(0, '#10131a');
    grad.addColorStop(1, '#1d2433');
    g.fillStyle = grad;
    g.fillRect(0, 0, CARD_W, CARD_H);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#8b93a5';
    g.font = '600 34px system-ui, sans-serif';
    g.fillText(channelInfo(channel), CARD_W / 2, CARD_H * 0.28, CARD_W * 0.9);
    g.fillStyle = '#e8ebf2';
    g.font = '700 64px system-ui, sans-serif';
    g.fillText(channelName(channel), CARD_W / 2, CARD_H * 0.5, CARD_W * 0.9);
    g.fillStyle = '#8b93a5';
    g.font = '500 28px system-ui, sans-serif';
    g.fillText(line, CARD_W / 2, CARD_H * 0.72, CARD_W * 0.9);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    cards.set(key, tex);
    return tex;
  }
  /** Image d'une télé allumée de notre box : la vidéo, ou un carton (chargement, panne). */
  function imageOf(channel) {
    const p = players.get(channel);
    if (p?.state === 'playing') return p.tex;
    return card(channel, p?.state === 'error' ? 'Chaîne indisponible' : 'Chargement…');
  }

  // ---------- son : chaque télé à son volume ----------
  function updateSound() {
    const mine = myBox(), level = new Map(); // chaîne -> volume (deux télés sur la même chaîne : la plus forte)
    if (mine >= 0) {
      tvsOf(mine).forEach((t, n) => {
        if (t.channel === TV_OFF || (isOpen() && n !== shown)) return; // en grand : celle-là seule
        level.set(t.channel, Math.max(level.get(t.channel) ?? 0, volumeOf(mine, n)));
      });
    }
    for (const [c, p] of players) p.gain.gain.setTargetAtTime(level.get(c) ?? 0, ctx.currentTime, 0.15);
  }

  /** Met chaque télé à jour (chaînes, box où l'on est) ; lance ou arrête nos lecteurs. */
  function refresh() {
    if (!channelCount()) { loadChannels().then((n) => { if (n) refresh(); }); return; } // liste pas encore là
    const mine = myBox();
    const wanted = new Set(mine >= 0 ? tvsOf(mine).map((t) => t.channel).filter((c) => c !== TV_OFF) : []);
    for (const c of [...players.keys()]) if (!wanted.has(c)) stopPlayer(c);
    for (const c of wanted) if (!players.has(c)) startPlayer(c);
    for (let b = 0; b < boxes; b++) {
      tvsOf(b).forEach(({ channel }, n) => {
        if (channel === TV_OFF) setImage(b, n, null);
        else if (b !== mine) setImage(b, n, card(channel, ''));
        else setImage(b, n, imageOf(channel));
      });
    }
    updateSound();
    renderBig();
  }

  // ---------- vue en grand (d'une télé : shown, son rang dans le box) ----------
  let shown = 0;
  const icon = (name) => { const sp = el('span'); setIcon(sp, name); return sp; };
  const button = (name, title, onclick) => el('button', { type: 'button', className: 'icon-btn', title, onclick: (e) => { e.currentTarget.blur(); onclick(); } }, icon(name));
  const title = el('h2');
  const powerBtn = button('power', '', () => controls.power(shown));
  // chaîne : un bouton qui ouvre le guide (des milliers de chaînes : recherche, pays, langue, thème)
  const guide = createGuide({ onPick: (c) => controls.tune(shown, c) });
  const select = el('button', { type: 'button', className: 'tv-pick', title: 'Choisir la chaîne de cette télé, pour tout le box',
    onclick: (e) => { e.currentTarget.blur(); guide.open(tvsOf(myBox())[shown]?.channel ?? -1, `Chaînes · ${title.textContent}`); } });
  const pipBtn = button('picture-in-picture-2', 'Lecteur détaché : fenêtre flottante, au-dessus des autres applis', async () => {
    const video = screen.querySelector('video');
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (video) await video.requestPictureInPicture();
    } catch { notify('Lecteur détaché impossible ici (Chrome, Edge ou l’appli de bureau).'); }
  });
  pipBtn.hidden = !document.pictureInPictureEnabled;
  const fullBtn = button('maximize', '', () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else overlay.requestFullscreen?.().catch(() => {});
  });
  const closeBtn = button('x', 'Fermer (Échap)', () => close());
  const status = el('p', { className: 'tv-status muted' });
  const screen = el('figure', { className: 'screen-tile tv-screen', title: 'Double-clic : plein écran' }, status);
  const overlay = el('div', { className: 'screen-overlay hidden' },
    el('div', { className: 'screen-panel' },
      el('div', { className: 'row screen-head' }, title,
        el('div', { className: 'row tv-controls' }, powerBtn,
          button('chevron-left', 'Chaîne précédente, pour tout le box', () => controls.zap(shown, -1)), select,
          button('chevron-right', 'Chaîne suivante, pour tout le box', () => controls.zap(shown, 1))),
        pipBtn, fullBtn, closeBtn),
      screen));
  document.body.append(overlay);
  const renderFull = () => {
    const on = document.fullscreenElement === overlay;
    setIcon(fullBtn.firstChild, on ? 'minimize' : 'maximize');
    fullBtn.title = on ? 'Quitter le plein écran (Échap)' : 'Plein écran (ou double-clic sur l’image)';
  };
  document.addEventListener('fullscreenchange', renderFull);
  renderFull();
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen() && !document.fullscreenElement) close(); });
  screen.addEventListener('dblclick', () => fullBtn.click());

  const isOpen = () => !overlay.classList.contains('hidden');
  /** Vue en grand de la télé n du box où l'on est. */
  function open(n) {
    if (myBox() < 0) return;
    shown = n;
    overlay.classList.remove('hidden');
    setModalOpen(true);
    renderBig();
    updateSound();
  }
  function close() {
    if (!isOpen()) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    overlay.classList.add('hidden');
    setModalOpen(false);
    for (const v of screen.querySelectorAll('video')) host.append(v); // en petit : la télé 3D continue de l'afficher
    updateSound();
  }
  /** Vue en grand : titre, boutons et image (ou ce qui l'empêche) à jour. */
  function renderBig() {
    if (!isOpen()) return;
    const box = myBox(), tvs = box >= 0 ? tvsOf(box) : [];
    if (shown >= tvs.length) { close(); return; } // sorti du box, ou cette télé enlevée
    const c = tvs[shown].channel, on = c !== TV_OFF;
    title.textContent = tvs.length > 1 ? `${boxName()} · télé ${shown + 1}` : boxName();
    powerBtn.classList.toggle('on', on);
    powerBtn.title = on ? 'Éteindre cette télé, pour tout le box' : 'Allumer cette télé, pour tout le box';
    select.textContent = on ? channelName(c) : 'Choisir une chaîne';
    const p = on ? players.get(c) : null;
    for (const v of screen.querySelectorAll('video')) if (v !== p?.video) host.append(v);
    if (p && p.video.parentNode !== screen) screen.prepend(p.video);
    const playing = p?.state === 'playing';
    p?.video.classList.toggle('hidden', !playing);
    status.classList.toggle('hidden', playing);
    status.textContent = !on ? 'Cette télé est éteinte : allume-la avec le bouton marche (pour tout le box).'
      : p?.state === 'error' ? `${channelName(c)} ne passe pas en ce moment : essaie une autre chaîne.`
        : `Chargement de ${channelName(c)}…`;
  }

  return {
    refresh,
    open,
    close,
    /** Volume (0..1) de la télé n du box où l'on est, gardé pour la prochaine fois. */
    volume: (n) => volumeOf(myBox(), n),
    setVolume(n, v) {
      const b = myBox();
      if (b < 0) return;
      volumes[`${b}:${n}`] = clamp(v);
      localStorage.setItem(VOLUMES_KEY, JSON.stringify(volumes));
      updateSound();
    },
    /** Arrête tout (sortie de la salle). */
    stop() {
      close();
      for (const c of [...players.keys()]) stopPlayer(c);
      for (let b = 0; b < boxes; b++) tvsOf(b).forEach((_, n) => setImage(b, n, null));
    },
  };
}
