// Partage d'écran dans les box, via le serveur (WebSocket /api/screen) : comme pour le son, pas de
// connexion directe entre navigateurs, donc ça marche de partout.
//   - émettre : capture (getDisplayMedia) -> image (redimensionnée si besoin) -> VP8, VP9 ou H.264 (WebCodecs)
//     selon la qualité choisie (SCREEN_QUALITIES), plus le son de l'onglet en Opus s'il est partagé ;
//   - recevoir : un décodeur vidéo et un lecteur Opus par personne qui partage dans notre box ;
//   - afficher : mosaïque sur la télé du box (texture 3D) et vue en grand (fenêtre « Écrans »), où l'on
//     peut zoomer (molette) et se déplacer (glisser) dans chaque écran.
// Le serveur ne relaie qu'aux personnes du box : en sortir coupe la réception (et le partage).
import * as THREE from './vendor/three/three.module.min.js';
import { api } from './api.js';
import { createStream } from './stream.js';
import { createEncoder, createPlayer } from './opus.js';
import { el, setIcon, setModalOpen } from './common.js';
import { SCREEN, SCREEN_CODECS, SCREEN_QUALITIES, DEFAULT_SCREEN_QUALITY, SCREEN_KEY_EVERY, SCREEN_MAX_SIZE } from './shared.js';

const TV_W = 1280, TV_H = 720;
const STALE = 10_000; // ms sans image : le partage est considéré comme coupé
const QUALITY_KEY = 'pm_screenQuality';
const SMALL = { pixels: TV_W * TV_H }; // écran affiché seulement sur la télé : inutile de le dessiner en grand
const ZOOM_MAX = 8;
const KEY_MIN_GAP = 1000; // ms : au plus une image clé forcée par seconde (une image clé pèse 10 à 50 fois une autre)
/**
 * Contrôle de congestion : au-delà de ce qui attend déjà d'être envoyé (0,3 s au débit visé, 256 Ko au moins),
 * on n'encode pas l'image suivante. La cadence s'adapte ainsi au débit réel de la connexion, sans retard qui
 * s'accumule et sans image clé : une image jamais encodée ne casse pas le flux.
 */
const sendBudget = (q) => Math.max(256 * 1024, (q.bitrate / 8) * 0.3);

/** Diagnostic (#stats) : combien de fois un spectateur a dû repartir d'une image clé, et pourquoi. */
export const restarts = { lost: 0, codec: 0, stalled: 0, queue: 0, error: 0 };

const qualityOf = (key) => (SCREEN_QUALITIES.find(([k]) => k === key) ?? SCREEN_QUALITIES.find(([k]) => k === DEFAULT_SCREEN_QUALITY))[2];
/**
 * Taille d'envoi : celle de la capture, ramenée au nombre de pixels de la qualité en gardant sa forme (un écran
 * 5120 x 2160 reste très large), en nombres pairs (exigé par les encodeurs).
 */
function fit(w, h, q) {
  const k = Math.min(1, Math.sqrt(q.pixels / (w * h)), SCREEN_MAX_SIZE.width / w, SCREEN_MAX_SIZE.height / h);
  return [Math.max(2, Math.floor((w * k) / 2) * 2), Math.max(2, Math.floor((h * k) / 2) * 2)];
}
/** Chaîne du codec pour l'encodeur, au niveau qu'exige la taille (H.264 : 5.1 jusqu'à la 4K, 6.0 au-delà). */
function codecString(id, w, h) {
  if (id === 2) return Math.ceil(w / 16) * Math.ceil(h / 16) > 36864 ? 'avc1.64003C' : 'avc1.640033';
  if (id === 1) return w * h > 8_912_896 ? 'vp09.00.61.08' : 'vp09.00.51.08';
  return 'vp8';
}
function encoderConfig(codecId, width, height, q) {
  const codec = codecString(codecId, width, height);
  const c = { codec, width, height, bitrate: q.bitrate, framerate: q.fps, latencyMode: 'realtime' };
  if (codecId === 2) c.avc = { format: 'annexb' }; // décodable sans description à part
  return c;
}
/** Premier codec de la qualité que le navigateur sait encoder à cette taille (VP8 sinon). */
async function pickCodec(q, w, h) {
  for (const id of q.codecs) {
    try { if ((await VideoEncoder.isConfigSupported(encoderConfig(id, w, h, q))).supported) return id; } catch { /* suivant */ }
  }
  return 0;
}
/**
 * La capture elle-même est demandée à la bonne taille : le navigateur la réduit (sur la carte graphique) et les
 * images arrivent prêtes à encoder, sans passer par un canvas. `native` : taille réelle de l'écran partagé.
 */
function captureConstraints(q, native) {
  const [w, h] = native ? fit(native.width, native.height, q) : [SCREEN_MAX_SIZE.width, SCREEN_MAX_SIZE.height];
  return { width: { max: w }, height: { max: h }, frameRate: { max: q.fps } };
}

export const screenSupported = () => typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined'
  && !!navigator.mediaDevices?.getDisplayMedia;

/**
 * @param {object} o
 * @param {AudioContext} o.ctx
 * @param {{material: THREE.MeshBasicMaterial, standby: THREE.Texture}[]} o.tvs  écrans de partage des box (office.js), une matière par box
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
  let pip = null;    // lecteur détaché en cours : { t (vignette), video }
  const pipSupported = !!document.pictureInPictureEnabled && 'captureStream' in HTMLCanvasElement.prototype;
  let quality = SCREEN_QUALITIES.some(([k]) => k === localStorage.getItem(QUALITY_KEY)) ? localStorage.getItem(QUALITY_KEY) : DEFAULT_SCREEN_QUALITY;

  const shareGain = ctx.createGain();
  shareGain.connect(output);

  const stream = createStream({
    url: api.screenUrl(),
    maxBuffered: 6 * 1024 * 1024, // une image clé en haute qualité pèse plusieurs centaines de Ko : pas de cercle vicieux de pertes
    onPacket: receive,
  });

  // ---------- vignettes ----------

  function tileOf(id, name) {
    let t = tiles.get(id);
    if (!t) {
      const canvas = el('canvas', { width: 16, height: 9 });
      const caption = el('figcaption', { textContent: name });
      const pipBtn = el('button', { type: 'button', className: 'icon-btn pip-btn', title: 'Lecteur détaché : fenêtre flottante, au-dessus des autres applis' }, el('span', {}));
      setIcon(pipBtn.firstChild, 'picture-in-picture-2');
      pipBtn.hidden = !pipSupported;
      const fig = el('figure', { className: 'screen-tile' }, canvas, caption, pipBtn);
      t = { id, name, canvas, g: canvas.getContext('2d', { alpha: false }), fig, caption, dec: null, codecId: -1, needKey: true, lastSeq: null,
        player: null, last: performance.now(), dirty: true, zoom: { s: 1, x: 0, y: 0 }, pendingSince: null, software: false };
      zoomable(t);
      pipBtn.addEventListener('pointerdown', (e) => e.stopPropagation()); // pas de « cet écran seul » au passage
      pipBtn.onclick = (e) => { e.stopPropagation(); detach(t); };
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
    if (pip?.t === t) document.exitPictureInPicture?.().catch(() => {});
    t.frame?.close();
    t.player?.close();
    t.fig.remove();
    tiles.delete(id);
    if (focus === id) focus = null;
    layoutDirty = true;
  }
  /**
   * Zoom dans un écran (vue en grand) : molette autour du pointeur, glisser pour se déplacer, double-clic
   * pour revenir à l'écran entier. Un clic simple (sans glisser) affiche cet écran seul, ou tous.
   */
  function zoomable(t) {
    const { fig } = t;
    let drag = null;
    fig.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = fig.getBoundingClientRect();
      zoomAt(t, e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    fig.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, moved: false };
      fig.setPointerCapture(e.pointerId);
    });
    fig.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      drag.x = e.clientX; drag.y = e.clientY;
      if (t.zoom.s > 1) { t.zoom.x += dx; t.zoom.y += dy; applyZoom(t); }
    });
    fig.addEventListener('pointerup', () => {
      if (drag && !drag.moved) setFocus(focus === t.id ? null : t.id);
      drag = null;
    });
    fig.addEventListener('dblclick', () => { t.zoom = { s: 1, x: 0, y: 0 }; applyZoom(t); });
  }
  /**
   * Lecteur détaché (à la Discord) : la vignette est filmée (captureStream) dans une vidéo mise en
   * Picture-in-Picture, une fenêtre flottante que le système garde au-dessus des autres applis, redimensionnable.
   * Le son de l'écran continue de passer par la page. Un second clic (ou la croix du lecteur) le ferme.
   */
  async function detach(t) {
    if (pip?.t === t) { document.exitPictureInPicture().catch(() => {}); return; }
    if (document.pictureInPictureElement) await document.exitPictureInPicture().catch(() => {});
    const video = el('video', { muted: true, playsInline: true, className: 'pip-source' });
    video.srcObject = t.canvas.captureStream();
    document.body.append(video);
    const mine = { t, video };
    pip = mine;
    t.fresh = true; // repeindre tout de suite en pleine taille
    video.addEventListener('leavepictureinpicture', () => {
      video.srcObject?.getTracks().forEach((tr) => tr.stop());
      video.remove();
      if (pip === mine) pip = null;
      t.fig.classList.remove('detached');
    }, { once: true });
    try {
      await video.play();
      await video.requestPictureInPicture();
      t.fig.classList.add('detached');
    } catch (e) {
      console.warn('lecteur détaché', e);
      video.srcObject?.getTracks().forEach((tr) => tr.stop());
      video.remove();
      if (pip === mine) pip = null;
      notify('Lecteur détaché impossible ici (Chrome, Edge ou l’appli de bureau).');
    }
  }

  /** Zoome d'un facteur `f` en gardant immobile le point (px, py) de la vignette. */
  function zoomAt(t, f, px, py) {
    const z = t.zoom, s = Math.min(ZOOM_MAX, Math.max(1, z.s * f));
    z.x = px - ((px - z.x) * s) / z.s;
    z.y = py - ((py - z.y) * s) / z.s;
    z.s = s;
    applyZoom(t);
  }
  function applyZoom(t) {
    const z = t.zoom, W = t.fig.clientWidth, H = t.fig.clientHeight;
    z.x = Math.min(0, Math.max(W * (1 - z.s), z.x)); // l'image couvre toujours la vignette
    z.y = Math.min(0, Math.max(H * (1 - z.s), z.y));
    if (z.s === 1) z.x = z.y = 0;
    t.canvas.style.transform = z.s === 1 ? '' : `translate(${z.x}px, ${z.y}px) scale(${z.s})`;
    t.fig.classList.toggle('zoomed', z.s > 1);
    if (zoomTile() === t) zoomLabel.textContent = `${Math.round(z.s * 100)} %`;
  }

  /** Dessine une image (VideoFrame, canvas ou vidéo) dans la vignette, à sa taille. */
  function paint(t, src, w, h) {
    if (t.canvas.width !== w || t.canvas.height !== h) { t.canvas.width = w; t.canvas.height = h; }
    t.g.drawImage(src, 0, 0, w, h);
    t.dirty = true;
    t.last = performance.now();
  }

  // ---------- réception ----------

  /** Demande une image clé à celui qui partage (au plus 2 fois par seconde) : pas besoin d'attendre la suivante. */
  function askKey(t) {
    const now = performance.now();
    if (now - (t.askedKey ?? 0) < KEY_MIN_GAP) return;
    t.askedKey = now;
    const out = new Uint8Array(8);
    for (let i = 0; i < 8; i++) out[i] = parseInt(t.id.slice(i * 2, i * 2 + 2), 16);
    stream.send(SCREEN.KEY_REQUEST, out);
  }

  function receive(kind, id, bytes) {
    if (kind === SCREEN.KEY_REQUEST) { local?.requestKey(); return; } // un spectateur veut repartir d'une image clé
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
    const codecId = (bytes[0] >> 1) & 3;
    if (codecId !== t.codecId) { // l'émetteur a changé de codec (de qualité) : nouveau décodeur
      if (t.dec && t.dec.state !== 'closed') t.dec.close();
      t.dec = null;
      t.codecId = codecId;
      t.needKey = true; restarts.codec++;
    }
    const seq = new DataView(bytes.buffer, bytes.byteOffset + 1, 4).getUint32(0);
    if (t.lastSeq !== null && seq !== ((t.lastSeq + 1) >>> 0)) { t.needKey = true; restarts.lost++; } // image perdue : on attend une image clé
    t.lastSeq = seq;
    if (t.needKey && !key) { askKey(t); return; }
    // Décodeur matériel bloqué (carte graphique saturée par la 3D, l'encodage…) : des images attendent depuis plus
    // d'une seconde sans qu'aucune ne sorte. On passe ce partage en décodage logiciel, plus sûr. (On compte depuis
    // la première image en attente, pas depuis la dernière sortie : un écran immobile n'envoie presque rien, et
    // la reprise du mouvement ne doit pas passer pour un blocage.)
    const now = performance.now();
    if (t.dec && !t.software && t.dec.decodeQueueSize > 3 && t.pendingSince !== null && now - t.pendingSince > 1000) {
      console.warn('décodeur vidéo bloqué : passage en décodage logiciel');
      if (t.dec.state !== 'closed') t.dec.close();
      t.dec = null;
      t.software = true;
      t.needKey = true; restarts.stalled++;
      if (!key) return;
    }
    if (!t.dec || t.dec.state === 'closed') {
      t.dec = new VideoDecoder({
        output: (frame) => { t.frame?.close(); t.frame = frame; t.fresh = true; t.last = performance.now(); t.pendingSince = null; },
        error: (e) => { console.warn('décodeur vidéo', e); t.dec = null; t.needKey = true; restarts.error++; },
      });
      t.dec.configure({ codec: SCREEN_CODECS[codecId] ?? SCREEN_CODECS[0], optimizeForLatency: true,
        hardwareAcceleration: t.software ? 'prefer-software' : 'no-preference' });
      t.pendingSince = null;
    }
    // Machine vraiment saturée (une demi-seconde de retard) : on repart d'une image clé. Un seuil bas ferait
    // tout jeter à la moindre image clé un peu lourde, et l'écran resterait figé jusqu'à la suivante (2 s).
    if (t.dec.decodeQueueSize > 30) {
      // décodeur matériel qui n'avance plus (la file s'est remplie avant même la détection du blocage) : logiciel
      if (!t.software) { t.software = true; if (t.dec.state !== 'closed') t.dec.close(); t.dec = null; }
      t.needKey = true; restarts.queue++; askKey(t); return;
    }
    t.needKey = false;
    try {
      t.pendingSince ??= now;
      t.dec.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: seq * 1000, data: bytes.subarray(5) }));
    } catch (e) { // image illisible (changement de réglage en cours…) : nouveau décodeur, on attend une image clé
      console.warn('décodeur vidéo', e);
      if (t.dec.state !== 'closed') t.dec.close();
      t.dec = null;
      t.needKey = true; restarts.error++;
      askKey(t);
    }
  }

  // ---------- émission ----------

  async function startShare() {
    if (local) return;
    if (myBox() < 0) { notify('Entre dans un box pour partager ton écran.'); return; }
    let media;
    try {
      media = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { max: qualityOf(quality).fps } }, // taille : réglée juste après, d'après l'écran choisi
        audio: true,               // son de l'onglet (case à cocher du navigateur)
        selfBrowserSurface: 'exclude', // pas cet onglet : il se filmerait lui-même
        surfaceSwitching: 'include',
      });
    } catch {
      return; // annulé par l'utilisateur
    }
    const r = await api.screen(true, quality).catch(() => null);
    if (!r?.ok) {
      media.getTracks().forEach((t) => t.stop());
      const why = r && (await r.json().catch(() => ({}))).error;
      notify(why === 'full' ? 'Déjà 4 écrans partagés dans ce box.' : why === 'box' ? 'Entre dans un box pour partager ton écran.' : 'Partage refusé.');
      return;
    }
    const [track] = media.getVideoTracks();
    const settings = track.getSettings();
    const native = settings.width && settings.height ? { width: settings.width, height: settings.height } : null;
    const q = qualityOf(quality);
    await track.applyConstraints(captureConstraints(q, native)).catch(() => {});
    const [tw, th] = native ? fit(native.width, native.height, q) : [1920, 1080];
    local = { media, native, confirmed: false, stop: [], codec: await pickCodec(q, tw, th), restart: () => {}, requestKey: () => {} };
    const me = tileOf(myId(), 'Toi');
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

  /**
   * Image : encodée telle quelle quand elle a déjà la bonne taille (pas de copie), sinon redimensionnée sur la
   * vignette d'abord. Réglages (taille, débit, images par seconde, codec) relus à chaque image : changer de
   * qualité en cours de partage reconfigure l'encodeur. Renvoie la fonction d'arrêt.
   */
  function startVideo(track, tile) {
    let encoder = null, cfgKey = '', encCodec = 0, seq = 0, lastKey = 0, lastEncode = 0, lastFrame = 0, lastPreview = 0, forceKey = true, keyLater = false, running = true;
    let held = null; // dernière image envoyée (écran immobile : on la renvoie en image clé)
    const output = (chunk, meta) => {
      // Après un changement de réglage, l'encodeur finit d'abord les images en cours avec l'ancien : chaque image
      // porte le codec qui l'a vraiment produite (annoncé avec la première image de chaque réglage).
      if (meta?.decoderConfig) encCodec = meta.decoderConfig.codec.startsWith('avc1') ? 2 : meta.decoderConfig.codec.startsWith('vp09') ? 1 : 0;
      const out = new Uint8Array(5 + chunk.byteLength);
      out[0] = (chunk.type === 'key' ? 1 : 0) | (encCodec << 1);
      new DataView(out.buffer).setUint32(1, seq++ >>> 0);
      chunk.copyTo(out.subarray(5));
      if (!stream.send(SCREEN.VIDEO, out)) wantKey(); // image perdue malgré tout (connexion coupée…) : on repart d'une image clé
    };
    /** Image clé avec la prochaine image, mais pas plus d'une par seconde : sinon, sur une connexion encombrée,
     * chaque image perdue en ferait envoyer une grosse, qui encombrerait encore plus (cercle vicieux). */
    function wantKey() {
      if (performance.now() - lastKey >= KEY_MIN_GAP) forceKey = true;
      else keyLater = true;
    }
    function encode(src, w, h) {
      if (!running || !local) return;
      const q0 = qualityOf(quality);
      if (stream.buffered() > sendBudget(q0)) return; // connexion encombrée : on saute cette image
      const q = qualityOf(quality), want = `${local.codec}|${w}x${h}|${quality}`;
      if (!encoder || encoder.state === 'closed' || want !== cfgKey) {
        if (!encoder || encoder.state === 'closed') {
          encoder = new VideoEncoder({
            output,
            error: (e) => { // codec refusé à cette taille, matériel indisponible… : on se replie sur VP8
              console.warn('encodeur vidéo', e);
              encoder = null; cfgKey = '';
              if (local) local.codec = 0;
            },
          });
        }
        try {
          encoder.configure(encoderConfig(local.codec, w, h, q));
        } catch (e) {
          console.warn('encodeur vidéo', e);
          encoder = null; cfgKey = ''; local.codec = 0;
          return;
        }
        cfgKey = want;
        forceKey = true;
      }
      if (encoder.encodeQueueSize > 3) return; // machine saturée : on saute cette image (le flux reste décodable)
      const now = performance.now();
      if (keyLater && now - lastKey >= KEY_MIN_GAP) { forceKey = true; keyLater = false; }
      const key = forceKey || now - lastKey > SCREEN_KEY_EVERY;
      const frame = new VideoFrame(src, { timestamp: Math.round(now * 1000) });
      encoder.encode(frame, { keyFrame: key });
      frame.close();
      lastEncode = now;
      if (key) { lastKey = now; forceKey = false; }
    }
    /** Une image capturée (VideoFrame, ou balise vidéo sous Firefox) de w x h pixels. */
    const onSource = (src, w, h, isFrame) => {
      const now = performance.now(), q = qualityOf(quality);
      // La capture est déjà plafonnée à q.fps, mais ses images arrivent avec du jeu (29 ms, puis 37…) : un filtre
      // strict en jetterait une sur quatre, au hasard, d'où des saccades. On ne coupe que les vrais excès.
      if (!w || !h || now - lastFrame < (1000 / q.fps) * (isFrame ? 0.6 : 1) - 3) return;
      lastFrame = now;
      const [tw, th] = fit(w, h, q);
      if (isFrame && tw <= w && th <= h && w - tw <= 2 && h - th <= 2) {
        // Déjà à la bonne taille (à un ou deux pixels près : on recadre, sans copie) : envoyée sans passer par un
        // canvas, dont la copie à chaque image coûte cher à la machine qui partage.
        const frame = tw === w && th === h ? src : new VideoFrame(src, { visibleRect: { x: 0, y: 0, width: tw, height: th } });
        encode(frame, tw, th);
        held?.close();
        held = frame === src ? src.clone() : frame;
        if (now - lastPreview > 250) { // notre propre écran, sur la télé : 4 fois par seconde suffit
          lastPreview = now;
          paint(tile, src, ...fit(w, h, SMALL));
        }
      } else {
        paint(tile, src, tw, th);
        encode(tile.canvas, tw, th);
        held?.close();
        held = null;
      }
    };

    let timer = 0, video = null;
    if (typeof MediaStreamTrackProcessor !== 'undefined') {
      // Chrome, Edge : chaque image capturée arrive ici, même si l'onglet est en arrière-plan
      const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
      (async () => {
        while (running) {
          const { value: f, done } = await reader.read().catch(() => ({ done: true }));
          if (done) break;
          onSource(f, f.displayWidth, f.displayHeight, true);
          f.close();
        }
        reader.cancel().catch(() => {});
      })();
    } else {
      // Firefox : on lit une balise vidéo à intervalles réguliers
      video = el('video', { muted: true, playsInline: true });
      video.srcObject = new MediaStream([track]);
      video.play().catch(() => {});
      local.restart = () => {
        clearInterval(timer);
        timer = setInterval(() => onSource(video, video.videoWidth, video.videoHeight, false), 1000 / qualityOf(quality).fps);
      };
      local.restart();
    }
    // Écran immobile : le navigateur n'envoie plus d'image ; on renvoie régulièrement une image clé pour qu'une
    // personne qui entre dans le box voie tout de suite l'écran. Un spectateur peut aussi en demander une.
    const resend = () => {
      if (stream.buffered() > sendBudget(qualityOf(quality))) return; // encombré : ce sera pour la prochaine fois
      forceKey = true;
      if (held) encode(held, held.displayWidth, held.displayHeight);
      else if (tile.canvas.width > 16) encode(tile.canvas, tile.canvas.width, tile.canvas.height);
    };
    const refresh = setInterval(() => {
      if (cfgKey && performance.now() - lastEncode > SCREEN_KEY_EVERY) resend();
    }, 500);
    let lastAsked = 0;
    local.requestKey = () => {
      const now = performance.now();
      if (now - lastAsked < 300) return; // plusieurs spectateurs à la fois : une seule demande prise en compte
      lastAsked = now;
      if (now - lastEncode > 100 && now - lastKey >= KEY_MIN_GAP) resend(); // écran immobile : tout de suite
      else wantKey();                                                       // sinon avec une prochaine image
    };

    return () => {
      running = false;
      clearInterval(timer);
      clearInterval(refresh);
      held?.close();
      if (video) video.srcObject = null;
      if (encoder && encoder.state !== 'closed') encoder.close();
    };
  }

  /** Qualité du partage (SCREEN_QUALITIES) : retenue pour la prochaine fois, appliquée tout de suite en cours de partage. */
  async function setQuality(key) {
    if (!SCREEN_QUALITIES.some(([k]) => k === key)) return;
    quality = key;
    localStorage.setItem(QUALITY_KEY, key);
    if (!local) return;
    const q = qualityOf(key);
    const sharing = local;
    sharing.media.getVideoTracks()[0]?.applyConstraints(captureConstraints(q, sharing.native)).catch(() => {});
    const [tw, th] = sharing.native ? fit(sharing.native.width, sharing.native.height, q) : [1920, 1080];
    const codec = await pickCodec(q, tw, th);
    if (local !== sharing) return;
    local.codec = codec;
    local.restart();
    api.screen(true, key).catch(() => {}); // le serveur ajuste son plafond de débit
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
      if (shownBox >= 0) { tvs[shownBox].material.map = tvs[shownBox].standby; tvs[shownBox].material.needsUpdate = true; }
      shownBox = box;
      if (box >= 0) { tvs[box].material.map = tvTex; tvs[box].material.needsUpdate = true; }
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
  // bascule : un second clic (ou Échap) quitte le plein écran
  const fullBtn = el('button', { type: 'button', className: 'icon-btn', onclick: () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else overlay.requestFullscreen?.().catch(() => {});
  } }, el('span', {}));
  const renderFull = () => {
    const on = document.fullscreenElement === overlay;
    setIcon(fullBtn.firstChild, on ? 'minimize' : 'maximize');
    fullBtn.title = on ? 'Quitter le plein écran (Échap)' : 'Plein écran';
  };
  document.addEventListener('fullscreenchange', renderFull);
  const closeBtn = el('button', { type: 'button', className: 'icon-btn', title: 'Fermer (Échap)', onclick: () => close() }, el('span', {}));
  setIcon(closeBtn.firstChild, 'x');
  const zoomBtn = (text, title, onclick) => el('button', { type: 'button', className: 'zoom-btn', textContent: text, title, onclick });
  const zoomLabel = el('span', { className: 'zoom-label muted', textContent: '100 %' });
  /** Écran que les boutons de zoom commandent : celui affiché seul (ou le seul partagé). */
  const zoomTile = () => (focus ? tiles.get(focus) : tiles.size === 1 ? [...tiles.values()][0] : null);
  const zoomCenter = (f) => { const t = zoomTile(); if (t) zoomAt(t, f, t.fig.clientWidth / 2, t.fig.clientHeight / 2); };
  const zoomBar = el('div', { className: 'row zoom-bar' },
    zoomBtn('−', 'Dézoomer', () => zoomCenter(1 / 1.25)), zoomLabel, zoomBtn('+', 'Zoomer (ou molette sur l’écran)', () => zoomCenter(1.25)),
    zoomBtn('Tout voir', 'Revenir à l’écran entier, sans zoom (ou double-clic)', () => { const t = zoomTile(); if (t) { t.zoom = { s: 1, x: 0, y: 0 }; applyZoom(t); } }));
  const grid = el('div', { className: 'screen-grid' });
  const empty = el('p', { className: 'note muted', textContent: 'Personne ne partage son écran dans ce box. Clique sur « Partager mon écran » dans le panneau du box.' });
  const overlay = el('div', { className: 'screen-overlay hidden' },
    el('div', { className: 'screen-panel' }, el('div', { className: 'row screen-head' }, title, tabs, zoomBar, fullBtn, closeBtn), grid, empty));
  document.body.append(overlay);
  renderFull();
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
    const zt = zoomTile();
    zoomBar.classList.toggle('hidden', !zt);
    if (zt) zoomLabel.textContent = `${Math.round(zt.zoom.s * 100)} %`;
  }

  // Images reçues : décodées dès leur arrivée, peintes au rythme de l'écran (la plus récente seulement).
  // En pleine taille seulement si on regarde la vue en grand ; sinon, en petit et 10 fois par seconde pour la télé.
  function paintLoop() {
    requestAnimationFrame(paintLoop);
    const now = performance.now(), big = isOpen();
    for (const t of tiles.values()) {
      if (!t.frame || t.id === myId()) continue;
      const shown = (big && t.fig.isConnected) || pip?.t === t; // détachée : en pleine taille, même vue en grand fermée
      const needsFull = shown && t.small; // vue en grand ouverte sur une vignette dessinée en petit
      if (!t.fresh && !needsFull) continue;
      if (!shown && now - (t.lastPaint ?? 0) < 100) continue;
      const fw = t.frame.displayWidth, fh = t.frame.displayHeight;
      const [w, h] = shown ? [fw, fh] : fit(fw, fh, SMALL);
      paint(t, t.frame, w, h);
      t.small = !shown;
      t.fresh = false;
      t.lastPaint = now;
    }
  }
  requestAnimationFrame(paintLoop);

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
    /** Qualité du partage (clé de SCREEN_QUALITIES) : la nôtre, retenue d'une fois à l'autre. */
    quality: () => quality,
    setQuality,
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
      for (const s of sharers) {
        const known = tiles.has(s.id);
        const t = tileOf(s.id, s.name); // vignette noire en attendant la première image
        if (!known) askKey(t); // partage qui apparaît (on entre dans le box…) : son image tout de suite, même immobile
      }
      if (changed) { layoutDirty = true; renderOverlay(); }
      return changed;
    },
  };
}
