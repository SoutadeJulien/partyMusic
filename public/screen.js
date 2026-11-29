// Partage d'écran dans les box, via le serveur (WebSocket /api/screen) : comme pour le son, pas de
// connexion directe entre navigateurs, donc ça marche de partout.
//   - émettre : capture (getDisplayMedia) -> image redimensionnée sur un canvas -> VP8 (WebCodecs),
//     plus le son de l'onglet en Opus s'il est partagé ;
//   - recevoir : un décodeur VP8 et un lecteur Opus par personne qui partage dans notre box ;
//   - afficher : mosaïque sur la télé du box (texture 3D) et vue en grand (fenêtre « Écrans »).
// Le serveur ne relaie qu'aux personnes du box : en sortir coupe la réception (et le partage).
import * as THREE from './vendor/three/three.module.min.js';
import { api } from './api.js';
import { createStream } from './stream.js';
import { createEncoder, createPlayer } from './opus.js';
import { el, setIcon, setModalOpen } from './common.js';
import { SCREEN, SCREEN_VIDEO } from './shared.js';

const TV_W = 1280, TV_H = 720;
const STALE = 10_000; // ms sans image : le partage est considéré comme coupé

export const screenSupported = () => typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined'
  && !!navigator.mediaDevices?.getDisplayMedia;

/**
 * @param {object} o
 * @param {AudioContext} o.ctx
 * @param {{mesh: THREE.Mesh, standby: THREE.Texture}[]} o.tvs  télés des box (office.js)
 * @param {() => number} o.myBox     box où l'on est (-1 : aucun)
 * @param {() => string} o.myId
 * @param {(b: number) => string} o.boxName
 * @param {(msg: string) => void} o.notify
 * @param {() => void} o.onChange    le partage local a commencé ou s'est arrêté
 * @param {AudioNode} [o.output]     sortie du son des partages (le volume général)
 */
export function createScreens({ ctx, tvs, myBox, myId, boxName, notify, onChange = () => {}, output = ctx.destination }) {
  /** id -> { name, canvas, g, fig, dec, needKey, lastSeq, player, last, dirty } (nous compris, id = myId()) */
  const tiles = new Map();
  let sharers = []; // [{ id, name }] qui partagent dans notre box, d'après le serveur
  let local = null;  // notre partage en cours
  let shownBox = -1; // télé dont la texture est remplacée par la mosaïque
  let focus = null;  // id affiché seul dans la fenêtre « Écrans » (null : tous)

  const shareGain = ctx.createGain();
  shareGain.connect(output);

  const stream = createStream({
    url: api.screenUrl(),
    maxBuffered: 2 * 1024 * 1024,
    onPacket: receive,
  });

  // ---------- vignettes ----------

  function tileOf(id, name) {
    let t = tiles.get(id);
    if (!t) {
      const canvas = el('canvas', { width: 16, height: 9 });
      const caption = el('figcaption', { textContent: name });
      const fig = el('figure', { className: 'screen-tile', onclick: () => setFocus(focus === id ? null : id) }, canvas, caption);
      t = { id, name, canvas, g: canvas.getContext('2d', { alpha: false }), fig, caption, dec: null, needKey: true, lastSeq: null, player: null, last: performance.now(), dirty: true };
      tiles.set(id, t);
      layoutDirty = true;
    }
    if (t.name !== name) { t.name = name; t.caption.textContent = name; layoutDirty = true; }
    return t;
  }
  function dropTile(id) {
    const t = tiles.get(id);
    if (!t) return;
    if (t.dec && t.dec.state !== 'closed') t.dec.close();
    t.player?.close();
    t.fig.remove();
    tiles.delete(id);
    if (focus === id) focus = null;
    layoutDirty = true;
  }
  /** Dessine une image (VideoFrame, canvas ou vidéo) dans la vignette, à sa taille. */
  function paint(t, src, w, h) {
    if (t.canvas.width !== w || t.canvas.height !== h) { t.canvas.width = w; t.canvas.height = h; }
    t.g.drawImage(src, 0, 0, w, h);
    t.dirty = true;
    t.last = performance.now();
  }

  // ---------- réception ----------

  function receive(kind, id, bytes) {
    const who = sharers.find((s) => s.id === id);
    if (!who) return; // pas (ou plus) dans notre box
    const t = tileOf(id, who.name);
    if (kind === SCREEN.AUDIO) {
      t.player ??= createPlayer(ctx, shareGain, { channels: 2, latency: 0.2 });
      t.player.push(bytes);
      return;
    }
    if (kind !== SCREEN.VIDEO || bytes.length < 6) return;
    const key = (bytes[0] & 1) === 1;
    const seq = new DataView(bytes.buffer, bytes.byteOffset + 1, 4).getUint32(0);
    if (t.lastSeq !== null && seq !== ((t.lastSeq + 1) >>> 0)) t.needKey = true; // image perdue : on attend une image clé
    t.lastSeq = seq;
    if (t.needKey && !key) return;
    if (!t.dec || t.dec.state === 'closed') {
      t.dec = new VideoDecoder({
        output: (frame) => { paint(t, frame, frame.displayWidth, frame.displayHeight); frame.close(); },
        error: (e) => { console.warn('décodeur vidéo', e); t.dec = null; t.needKey = true; },
      });
      t.dec.configure({ codec: SCREEN_VIDEO.codec, optimizeForLatency: true });
    }
    if (t.dec.decodeQueueSize > 8) { t.needKey = true; return; } // machine saturée : on repart d'une image clé
    t.needKey = false;
    t.dec.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: seq * 1000, data: bytes.subarray(5) }));
  }

  // ---------- émission ----------

  async function startShare() {
    if (local) return;
    if (myBox() < 0) { notify('Entre dans un box pour partager ton écran.'); return; }
    let media;
    try {
      media = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { max: SCREEN_VIDEO.maxWidth }, height: { max: SCREEN_VIDEO.maxHeight }, frameRate: { max: SCREEN_VIDEO.fps } },
        audio: true,               // son de l'onglet (case à cocher du navigateur)
        selfBrowserSurface: 'exclude', // pas cet onglet : il se filmerait lui-même
        surfaceSwitching: 'include',
      });
    } catch {
      return; // annulé par l'utilisateur
    }
    const r = await api.screen(true).catch(() => null);
    if (!r?.ok) {
      media.getTracks().forEach((t) => t.stop());
      const why = r && (await r.json().catch(() => ({}))).error;
      notify(why === 'full' ? 'Déjà 4 écrans partagés dans ce box.' : why === 'box' ? 'Entre dans un box pour partager ton écran.' : 'Partage refusé.');
      return;
    }
    local = { media, confirmed: false, stop: [] };
    const me = tileOf(myId(), 'Toi');
    const [track] = media.getVideoTracks();
    track.addEventListener('ended', () => stopShare());
    local.stop.push(startVideo(track, me));
    const audioTrack = media.getAudioTracks()[0];
    if (audioTrack) {
      const src = ctx.createMediaStreamSource(new MediaStream([audioTrack]));
      const enc = await createEncoder(ctx, src, { channels: 2, bitrate: 96000, onPacket: (b) => stream.send(SCREEN.AUDIO, b) });
      if (local?.media === media) local.stop.push(() => { enc.stop(); src.disconnect(); });
      else enc.stop();
    }
    onChange();
  }

  /** Image : redimensionnée sur la vignette, puis encodée en VP8. Renvoie la fonction d'arrêt. */
  function startVideo(track, tile) {
    let encoder = null, cw = 0, ch = 0, seq = 0, lastKey = 0, lastEncode = 0, forceKey = true, running = true;
    const output = (chunk) => {
      const out = new Uint8Array(5 + chunk.byteLength);
      out[0] = chunk.type === 'key' ? 1 : 0;
      new DataView(out.buffer).setUint32(1, seq++ >>> 0);
      chunk.copyTo(out.subarray(5));
      if (!stream.send(SCREEN.VIDEO, out)) forceKey = true; // connexion encombrée : image sautée
    };
    function encode() {
      if (!running) return;
      const w = tile.canvas.width, h = tile.canvas.height;
      if (!encoder || encoder.state === 'closed' || w !== cw || h !== ch) {
        if (!encoder || encoder.state === 'closed') {
          encoder = new VideoEncoder({ output, error: (e) => { console.warn('encodeur vidéo', e); encoder = null; } });
        }
        encoder.configure({ codec: SCREEN_VIDEO.codec, width: w, height: h, bitrate: SCREEN_VIDEO.bitrate, framerate: SCREEN_VIDEO.fps, latencyMode: 'realtime' });
        cw = w; ch = h; forceKey = true;
      }
      if (encoder.encodeQueueSize > 2) { forceKey = true; return; } // machine saturée : on saute
      const now = performance.now();
      const key = forceKey || now - lastKey > SCREEN_VIDEO.keyEvery;
      const frame = new VideoFrame(tile.canvas, { timestamp: Math.round(now * 1000) });
      encoder.encode(frame, { keyFrame: key });
      frame.close();
      lastEncode = now;
      if (key) { lastKey = now; forceKey = false; }
    }
    /** Taille d'envoi : celle de la capture, plafonnée, en nombres pairs (exigé par l'encodeur). */
    const fit = (w, h) => {
      const k = Math.min(1, SCREEN_VIDEO.maxWidth / w, SCREEN_VIDEO.maxHeight / h);
      return [Math.max(2, Math.round((w * k) / 2) * 2), Math.max(2, Math.round((h * k) / 2) * 2)];
    };
    const minGap = 1000 / SCREEN_VIDEO.fps - 5;
    let lastFrame = 0;
    const onSource = (src, w, h) => {
      const now = performance.now();
      if (!w || !h || now - lastFrame < minGap) return;
      lastFrame = now;
      paint(tile, src, ...fit(w, h));
      encode();
    };

    let timer = 0, video = null;
    if (typeof MediaStreamTrackProcessor !== 'undefined') {
      // Chrome, Edge : chaque image capturée arrive ici, même si l'onglet est en arrière-plan
      const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
      (async () => {
        while (running) {
          const { value: f, done } = await reader.read().catch(() => ({ done: true }));
          if (done) break;
          onSource(f, f.displayWidth, f.displayHeight);
          f.close();
        }
        reader.cancel().catch(() => {});
      })();
    } else {
      // Firefox : on lit une balise vidéo à intervalles réguliers
      video = el('video', { muted: true, playsInline: true });
      video.srcObject = new MediaStream([track]);
      video.play().catch(() => {});
      timer = setInterval(() => onSource(video, video.videoWidth, video.videoHeight), 1000 / SCREEN_VIDEO.fps);
    }
    // écran immobile : le navigateur n'envoie plus d'image ; on renvoie régulièrement une image clé
    // pour qu'une personne qui entre dans le box voie tout de suite l'écran
    const refresh = setInterval(() => {
      if (cw && performance.now() - lastEncode > SCREEN_VIDEO.keyEvery) { forceKey = true; encode(); }
    }, 500);

    return () => {
      running = false;
      clearInterval(timer);
      clearInterval(refresh);
      if (video) video.srcObject = null;
      if (encoder && encoder.state !== 'closed') encoder.close();
    };
  }

  function stopShare({ silent = false } = {}) {
    if (!local) return;
    const { media, stop } = local;
    local = null;
    stop.forEach((f) => f());
    media.getTracks().forEach((t) => t.stop()); // le bandeau « partage en cours » du navigateur disparaît
    dropTile(myId());
    if (!silent) api.screen(false).catch(() => {});
    onChange();
  }

  // ---------- télé du box : mosaïque ----------

  const tv = el('canvas', { width: TV_W, height: TV_H });
  const tvg = tv.getContext('2d', { alpha: false });
  const tvTex = new THREE.CanvasTexture(tv);
  tvTex.colorSpace = THREE.SRGBColorSpace;
  tvTex.anisotropy = 4;
  let layoutDirty = true;

  /** Cases de la mosaïque : 1 plein écran, 2 côte à côte, 3-4 en 2 x 2. */
  function cells(n) {
    if (n <= 1) return [[0, 0, TV_W, TV_H]];
    if (n === 2) return [[0, 0, TV_W / 2, TV_H], [TV_W / 2, 0, TV_W / 2, TV_H]];
    return [[0, 0, TV_W / 2, TV_H / 2], [TV_W / 2, 0, TV_W / 2, TV_H / 2], [0, TV_H / 2, TV_W / 2, TV_H / 2], [TV_W / 2, TV_H / 2, TV_W / 2, TV_H / 2]];
  }
  function composeTv() {
    const list = [...tiles.values()];
    const box = list.length ? myBox() : -1;
    if (box !== shownBox) { // la mosaïque change de télé (ou s'éteint)
      if (shownBox >= 0) { tvs[shownBox].mesh.material.map = tvs[shownBox].standby; tvs[shownBox].mesh.material.needsUpdate = true; }
      shownBox = box;
      if (box >= 0) { tvs[box].mesh.material.map = tvTex; tvs[box].mesh.material.needsUpdate = true; }
      layoutDirty = true;
    }
    if (box < 0 || (!layoutDirty && !list.some((t) => t.dirty))) return;
    layoutDirty = false;
    tvg.fillStyle = '#0b0d12';
    tvg.fillRect(0, 0, TV_W, TV_H);
    cells(list.length).forEach(([x, y, w, h], i) => {
      const t = list[i];
      if (!t) return;
      t.dirty = false;
      const k = Math.min(w / t.canvas.width, h / t.canvas.height);
      const dw = t.canvas.width * k, dh = t.canvas.height * k;
      tvg.drawImage(t.canvas, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      tvg.font = '600 22px system-ui, sans-serif';
      const label = t.name, lw = tvg.measureText(label).width + 20;
      tvg.fillStyle = 'rgba(0,0,0,0.6)';
      tvg.fillRect(x + 8, y + h - 40, lw, 32);
      tvg.fillStyle = '#ffffff';
      tvg.textBaseline = 'middle';
      tvg.fillText(label, x + 18, y + h - 24);
    });
    tvTex.needsUpdate = true;
  }

  // ---------- fenêtre « Écrans » (vue en grand) ----------

  const title = el('h2', {});
  const tabs = el('div', { className: 'row screen-tabs' });
  const fullBtn = el('button', { type: 'button', className: 'icon-btn', title: 'Plein écran', onclick: () => overlay.requestFullscreen?.().catch(() => {}) }, el('span', {}));
  setIcon(fullBtn.firstChild, 'maximize');
  const closeBtn = el('button', { type: 'button', className: 'icon-btn', title: 'Fermer (Échap)', onclick: () => close() }, el('span', {}));
  setIcon(closeBtn.firstChild, 'x');
  const grid = el('div', { className: 'screen-grid' });
  const empty = el('p', { className: 'note muted', textContent: 'Personne ne partage son écran dans ce box. Clique sur « Partager mon écran » dans le panneau du box.' });
  const overlay = el('div', { className: 'screen-overlay hidden' },
    el('div', { className: 'screen-panel' }, el('div', { className: 'row screen-head' }, title, tabs, fullBtn, closeBtn), grid, empty));
  document.body.append(overlay);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen() && !document.fullscreenElement) close(); });

  const isOpen = () => !overlay.classList.contains('hidden');
  function open() {
    overlay.classList.remove('hidden');
    setModalOpen(true);
    renderOverlay();
  }
  function close() {
    if (!isOpen()) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    overlay.classList.add('hidden');
    setModalOpen(false);
  }
  function setFocus(id) { focus = id; renderOverlay(); }
  function renderOverlay() {
    if (!isOpen()) return;
    const box = myBox();
    if (box < 0) { close(); return; }
    title.textContent = boxName(box);
    const list = [...tiles.values()];
    if (focus && !tiles.has(focus)) focus = null;
    const tab = (label, id) => el('button', { type: 'button', className: focus === id ? 'on' : '', textContent: label, onclick: () => setFocus(id) });
    tabs.replaceChildren(...(list.length > 1 ? [tab('Tous', null), ...list.map((t) => tab(t.name, t.id))] : []));
    const shown = focus ? list.filter((t) => t.id === focus) : list;
    grid.replaceChildren(...shown.map((t) => t.fig));
    grid.dataset.count = String(shown.length);
    empty.classList.toggle('hidden', list.length > 0);
  }

  setInterval(() => {
    const now = performance.now();
    for (const t of tiles.values()) if (t.id !== myId() && now - t.last > STALE && !sharers.some((s) => s.id === t.id)) dropTile(t.id);
    composeTv();
    if (layoutDirty) renderOverlay();
  }, 100);

  return {
    open,
    close,
    supported: screenSupported,
    isSharing: () => !!local,
    toggle: () => (local ? stopShare() : startShare()),
    setVolume: (v) => shareGain.gain.setTargetAtTime(v, ctx.currentTime, 0.05),
    /** Personnes qui partagent dans notre box (id, nom), pour le panneau du box. */
    sharers: () => [...sharers],
    start: () => stream.start(),
    /** On quitte la salle : tout s'arrête. */
    stop() { stopShare({ silent: true }); close(); stream.stop(); for (const id of [...tiles.keys()]) dropTile(id); sharers = []; },
    /** Liste des participants (événement « peers ») : qui partage dans notre box. */
    update(peers) {
      const box = myBox(), me = myId();
      const mine = peers.find((p) => p.id === me);
      if (local) {
        if (mine?.screen != null) local.confirmed = true;
        else if (local.confirmed) { // le serveur a coupé (on est sorti du box)
          stopShare({ silent: true });
          notify('Partage d’écran arrêté : tu es sorti du box.');
        }
      }
      const next = box < 0 ? [] : peers.filter((p) => p.id !== me && p.screen === box).map(({ id, name }) => ({ id, name }));
      const changed = JSON.stringify(next) !== JSON.stringify(sharers);
      sharers = next;
      for (const id of [...tiles.keys()]) if (id !== me && !sharers.some((s) => s.id === id)) dropTile(id);
      for (const s of sharers) tileOf(s.id, s.name); // vignette noire en attendant la première image
      if (changed) { layoutDirty = true; renderOverlay(); }
      return changed;
    },
  };
}
