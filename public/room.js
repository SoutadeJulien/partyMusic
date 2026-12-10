// Salle 3D : rendu Three.js, déplacements et collisions, caméra, postes de travail, tableau blanc,
// avatars des autres participants, et calcul du volume / panoramique de la musique selon la position.
// Les positions restent en « unités salle » (voir shared.js), converties en mètres pour la 3D.
import * as THREE from './vendor/three/three.module.min.js';
import { EffectComposer } from './vendor/three/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/three/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './vendor/three/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './vendor/three/postprocessing/OutputPass.js';
import { RoomEnvironment } from './vendor/three/environments/RoomEnvironment.js';
import { api } from './api.js';
import { shortcutsBlocked } from './common.js';
import {
  WORLD, METERS_PER_UNIT, BOUNDS, SPAWN, SPEAKER, MUSIC_FULL, DEFAULT_DANCE, DEFAULT_LIGHTS, DANCES, BOX_NAMES, DEFAULT_BOX_THEMES,
  BOXES, BOX_SEAT_MAX, sameSeat, SAME_SEAT, musicVolumeAt, toMeters, toUnits, boxAt, defaultLayout, channelTvs,
} from './shared.js';
import { buildClub } from './club.js';
import { buildOffice } from './office.js';
import { createBoard, drawBoard } from './board.js';
import { createBeatTracker } from './beat.js';
import { createNavGrid } from './pathfind.js';
import { createLightPool, patchAmbient } from './lighting.js';
import { createDaylight } from './daylight.js';
import { pushOut } from './obstacles.js';
import { createLightShow } from './lightshow.js';
import { createWheel } from './wheel.js';
import { AVATAR_COLORS, createAvatar, disposeAvatar, paintDj, paintSpeaking, playEmote, setLook, setStatus, updateAvatar } from './avatars.js';

const SPEED = 260;      // unités salle par seconde
const ME_RADIUS = 16;   // encombrement du joueur pour les collisions
const SEAT_REACH = 55;  // distance max pour s'installer à un poste
const SAME_SEAT_UNITS = SAME_SEAT / METERS_PER_UNIT; // places comparées en unités salle
const SOFA_REACH = 75;  // canapé ou fauteuil (place front) : souvent derrière une table basse, hors de portée sinon
const SEND_EVERY = 100; // ms entre deux envois de position
/** JSON aux clés triées : deux aménagements égaux donnent le même texte, quel que soit l'ordre de leurs clés. */
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));
const HALF = (WORLD / 2) * METERS_PER_UNIT;

// Caméra orbitale autour du joueur : yaw = rotation autour de lui (0 = vue depuis le sud), pitch = inclinaison.
const CAM_PITCH = Math.atan2(7.5, 9), CAM_DIST = Math.hypot(7.5, 9);
// Vue à la première personne (touche V) : caméra dans les yeux, même yaw (on regarde vers -sin(yaw), -cos(yaw)),
// lookPitch = regard vers le haut (+) ou le bas (-). La souris (pointeur verrouillé) fait regarder autour.
const POV_LOOK = 0.0025;      // radians par pixel de souris, à la sensibilité 1 (réglable : Réglages → Contrôles)
const POV_SENS_KEY = 'pm_pov_sensitivity';
/** Sensibilité de la souris en POV (0,2 à 3), mémorisée. */
export const savedPovSensitivity = () => Math.min(3, Math.max(0.2, Number(localStorage.getItem(POV_SENS_KEY)) || 1));
const POV_PITCH_MAX = 1.35;
const NEAR = 0.5, POV_NEAR = 0.12;

// Qualité graphique (Réglages), mémorisée : définition de l'image (fois la taille de l'écran, plafonnée par l'écran),
// halo des lumières (bloom), images par seconde au plus (0 : au rythme de l'écran), vraies lumières des lampes du décor
// (lights, lighting.js) et leurs ombres (shadows : les deux plus proches). Par défaut 60 i/s : sur un écran
// à 144 Hz, rendre chaque image coûte plus du double pour un gain invisible dans une salle de discussion.
export const GRAPHICS = [
  ['max', 'Maximale', { ratio: 1.5, bloom: true, fps: 0, lights: 12, shadows: true }],
  ['high', 'Haute', { ratio: 1.5, bloom: true, fps: 60, lights: 10, shadows: false }],
  ['balanced', 'Équilibrée', { ratio: 1, bloom: true, fps: 60, lights: 6, shadows: false }],
  ['eco', 'Économie (PC portable)', { ratio: 0.75, bloom: false, fps: 30, lights: 2, shadows: false }],
];
const GRAPHICS_KEY = 'pm_graphics';
export const savedGraphics = () => {
  const k = localStorage.getItem(GRAPHICS_KEY);
  return GRAPHICS.some(([g]) => g === k) ? k : 'high';
}; // plan proche : plus près en POV, pour ne pas couper un mur que l'on longe

// e.code = position physique : ZQSD sur AZERTY = WASD sur QWERTY
const MOVE = {
  ArrowUp: [0, -1], KeyW: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};

/**
 * @param {object} o
 * @param {HTMLCanvasElement} o.canvas
 * @param {() => boolean} o.isActive salle affichée ?
 * @param {() => number} o.getLevel  niveau de la musique 0..1
 * @param {() => AnalyserNode|null} o.getAnalyser  analyse du son, pour suivre le tempo
 * @param {(vol: number, pan: number) => void} o.onFrame  volume et panoramique de la musique à appliquer
 * @param {{wheel: HTMLButtonElement, hintSlot?: HTMLElement}} o.ui  bouton de la roue (danses, émotes, lumières : wheel.js),
 *        hintSlot : où se range l'indication tant qu'on est assis, au-dessus du chat
 * @param {(box: number) => void} [o.onTvClick]  clic sur la télé du box où l'on est
 * @param {(box: number, tv: number) => void} [o.onChannelTvClick]  clic sur une télé de chaînes (tv : son rang) du box où l'on est
 */
export function createRoom({ canvas, isActive, getLevel, getAnalyser = () => null, onFrame, ui, onTvClick = () => {}, onChannelTvClick = () => {} }) {
  const stage = canvas.parentElement;
  const me = { id: '', x: SPAWN.x, y: SPAWN.y, dance: { ...DEFAULT_DANCE }, seat: null };
  const others = new Map(); // id -> { name, x, y (reçues), dx, dy (affichées), dance, seat, avatar }
  const keys = new Set();
  let target = null;  // prochain point de passage
  let path = [];      // points de passage restants après « target »
  let lights = { ...DEFAULT_LIGHTS };
  let djId = null;
  let zoom = 1, yaw = 0, pitch = CAM_PITCH;
  let pov = false, lookPitch = 0, eyeY = 1.6, povSens = savedPovSensitivity();
  const boxNames = [...BOX_NAMES];
  const boxThemes = [...DEFAULT_BOX_THEMES];
  const boxDnd = BOX_NAMES.map(() => false); // « ne pas déranger »
  const boxTv = BOX_NAMES.map(() => []); // chaîne de chaque télé de chaînes du box (rang dans tv-channels.json ; -1 : éteinte)
  const looks = new Map(); // id -> allure choisie (« Mon personnage »), absente : tirée du prénom
  let myName = '';
  let boxMusic = 0; // volume de la musique du club dans les box (réglage de chacun)
  // Éditeur d'aménagement (box-editor.js) : { b, down, move, up } ; la caméra survole le box, le personnage ne bouge plus.
  let edit = null;

  // ---------- panneaux ----------

  // Roue (touche F) : danses et lumières dans le club, émotes partout.
  const inClub = () => me.x <= WORLD;
  const wheel = createWheel(stage, ui.wheel, {
    isActive: () => isActive() && !edit,
    inClub,
    state: () => ({ dance: me.dance, lights }),
    onDance(next) {
      Object.assign(me.dance, next);
      wheel.update();
      api.dance(me.dance);
      if (next.style) flash(`Danse : ${DANCES.find(([k]) => k === me.dance.style)[1]}`); // roue refermée : on confirme
    },
    onEmote(k) {
      playEmote(meAvatar, k); // tout de suite chez soi ; les autres le reçoivent du serveur (événement emote)
      api.emote(k);
    },
    onLights(next) {
      applyLights({ ...lights, ...next, by: '' });
      api.lights(lights.mode, lights.color);
    },
  });
  let wasInClub = null;

  // Indication au-dessus du personnage (« E : s'installer »…), ou message bref (flash).
  const hint = document.createElement('div');
  hint.className = 'hint hidden';
  stage.append(hint);
  let flashUntil = 0, flashText = '';
  function flash(text) { flashText = text; flashUntil = performance.now() + 1500; }

  // ---------- moteur 3D ----------

  let renderer = null;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch {
    const msg = document.createElement('div');
    msg.id = 'banner';
    msg.textContent = 'Ce navigateur ne peut pas afficher la 3D (WebGL désactivé). Le son fonctionne quand même.';
    stage.append(msg);
  }

  const scene = new THREE.Scene();
  patchAmbient(scene); // zones d'ambiance de chaque matériau éclairé, avant son premier rendu
  scene.background = new THREE.Color(0x0b0f22);
  // Brouillard de la couleur de l'horizon du ciel : au loin, le sol se fond dans le ciel, sans bande noire entre
  // les deux. Le ciel (nuit, matin, jour selon l'heure) et le soleil : daylight.js.
  scene.fog = new THREE.Fog(0x29355f, 10, 80); // début et fin réglés selon l'heure (daylight.js)
  const camera = new THREE.PerspectiveCamera(48, 1, NEAR, 200); // plan proche à 0,5 m : meilleure précision de profondeur
  camera.position.set(0, 8, 18);
  camera.rotation.order = 'YXZ'; // POV : tourner (yaw) puis lever les yeux (pitch), sans roulis
  const daylight = createDaylight({ scene, camera });

  let composer = null, env = null;
  if (renderer) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.info.autoReset = false; // compte une image entière (scène + bloom), voir stats()
    env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    // anticrénelage dans le rendu avec halo aussi (le tampon par défaut n'en a pas) : sinon tout ce qui est petit et
    // lumineux (ampoules, guirlandes, reflets) scintille quand la caméra bouge
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(scene, camera));
    // seuil haut : seuls les néons et les lumières du club ont un halo, pas les murs blancs ni les textes du bureau
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.5, 0.88));
    composer.addPass(new OutputPass());
  }
  let graphics = GRAPHICS.find(([k]) => k === savedGraphics())[2];
  const lightPool = createLightPool(scene, renderer);
  let poolKey = '';
  /** Applique une qualité graphique (clé de GRAPHICS). */
  function setGraphics(key) {
    const g = GRAPHICS.find(([k]) => k === key);
    if (!g) return;
    graphics = g[2];
    const pk = `${graphics.lights}|${graphics.shadows}`;
    if (pk !== poolKey) { poolKey = pk; lightPool.configure(graphics.lights, graphics.shadows); daylight.setShadows(graphics.shadows); }
    localStorage.setItem(GRAPHICS_KEY, key);
    if (!renderer) return;
    const ratio = Math.min(devicePixelRatio || 1, graphics.ratio);
    renderer.setPixelRatio(ratio);
    composer.setPixelRatio(ratio);
    resize();
  }

  // Lumière de base, toujours là pour que la salle reste lisible.
  scene.add(new THREE.HemisphereLight(0x8890ff, 0x0a0a10, 0.35));

  // sol extérieur, puis sol du club
  // sol extérieur : une grande plaine sombre jusqu'à l'horizon (voir le brouillard)
  const ground = new THREE.Mesh(new THREE.CircleGeometry(260, 64), new THREE.MeshLambertMaterial({ color: 0x1b2a22 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(35, -0.03, 10);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2),
    new THREE.MeshStandardMaterial({ color: 0x111017, roughness: 0.3, metalness: 0.4, envMap: env, envMapIntensity: 0.15 }),
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(ground, floor);
  daylight.setGround(ground.material);

  const lightShow = createLightShow(scene, env);
  const club = buildClub(scene, env);
  const office = buildOffice(scene, env);
  let obstacles, nav;
  /** Obstacles et grille des chemins : refaits quand le décor d'un box change. */
  function rebuildNav() {
    obstacles = [...club.obstacles, ...office.obstacles()];
    nav = createNavGrid(obstacles, BOUNDS, ME_RADIUS + 2, 10);
  }
  rebuildNav();

  const marker = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.32, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: AVATAR_COLORS.me, transparent: true, opacity: 0.9 }));
  marker.visible = false;
  scene.add(marker);

  const board = createBoard({
    // la page d'un tableau qui n'est pas (encore) posé n'est créée que s'il y a quelque chose dessus (office.boardPage)
    onChange(b, items) {
      if (!items.length && !office.hasBoardPage(b)) return;
      const page = office.boardPage(b);
      drawBoard(page.canvas.getContext('2d'), items);
      page.texture.needsUpdate = true;
    },
  });
  board.setAll([]);
  /** Tableau à ouvrir avec E : le plus proche, sauf si une place libre est plus près (les chaises longent le tableau des box). */
  function boardForKey() {
    const near = office.boardNear(me.x, me.y);
    if (!near) return null;
    const st = nearSeat();
    if (st && !seatTaken(st.id) && Math.hypot(st.x - me.x, st.y - me.y) * METERS_PER_UNIT < near.d) return null;
    return near.i;
  }

  const meAvatar = createAvatar(scene, 'Vous', AVATAR_COLORS.me);

  // ---------- vue à la première personne ----------

  // viseur au centre de l'écran, pendant que la souris est capturée
  const crosshair = document.createElement('div');
  crosshair.className = 'crosshair hidden';
  stage.append(crosshair);
  const locked = () => document.pointerLockElement === canvas;
  const releasePointer = () => { if (locked()) document.exitPointerLock(); };
  const showCrosshair = () => crosshair.classList.toggle('hidden', !(pov && locked()));
  document.addEventListener('pointerlockchange', showCrosshair);
  function setPov(on) {
    if (pov === on) return;
    pov = on;
    meAvatar.group.visible = !on; // on ne voit pas l'intérieur de sa propre tête
    camera.near = on ? POV_NEAR : NEAR;
    camera.updateProjectionMatrix();
    if (on) {
      lookPitch = 0;
      if (me.seat !== null) yaw = seats[me.seat].heading + Math.PI; // assis : face à son bureau
      flash('Vue à la 1re personne : clic pour regarder à la souris, ZQSD pour avancer, V pour revenir');
    } else {
      releasePointer();
      flash('Vue normale');
    }
    showCrosshair();
  }

  function applyLights(l) {
    lights = l;
    wheel.update();
    lightShow.color.set(l.color);
  }
  function repaintDj() {
    paintDj(meAvatar, !!djId && djId === me.id);
    for (const [id, o] of others) paintDj(o.avatar, id === djId);
  }

  // ---------- postes de travail : s'installer / se lever ----------

  const seats = office.seats;
  const seatTaken = (id) => [...others.values()].some((o) => o.seat === id);
  function nearSeat() {
    let best = null, bestD = Infinity;
    for (const st of seats) {
      if (!st) continue; // numéro sans place dans l'aménagement de son box
      const d = Math.hypot(st.x - me.x, st.y - me.y);
      if (d < bestD && d < (st.front ? SOFA_REACH : SEAT_REACH)) { best = st; bestD = d; }
    }
    return best;
  }
  /**
   * Les places du box b changent (change : nouvel aménagement ou thème). Ceux qui y sont assis restent sur la place qui
   * est au même endroit (son numéro peut changer) ; les autres se lèvent. Même règle que le serveur (sameSeat, shared.js).
   */
  function keepSeated(b, change) {
    const first = b * BOX_SEAT_MAX;
    const inBox = (id) => id !== null && id >= first && id < first + BOX_SEAT_MAX;
    const before = new Map([me, ...others.values()].filter((p) => inBox(p.seat) && seats[p.seat]).map((p) => [p, seats[p.seat]]));
    change();
    const place = (st) => st && { u: st.x, w: st.y, heading: st.heading };
    const after = seats.slice(first, first + BOX_SEAT_MAX).map(place);
    for (const [p, st] of before) {
      const j = sameSeat([place(st)], after, 0, SAME_SEAT_UNITS);
      if (j >= 0) p.seat = first + j;
      else if (p === me) standUp(false, st); // le serveur l'a fait aussi
      else p.seat = null;
    }
  }
  function stopMoving() { target = null; path = []; }
  function sitDown(st) {
    me.seat = st.id;
    me.x = st.x; me.y = st.y;
    stopMoving();
    keys.clear();
    meAvatar.heading = st.heading;
    api.seat(st.id).then((r) => {
      if (r.status === 409 && me.seat === st.id) { standUp(false); flash('Poste déjà pris'); }
    }).catch(() => {});
  }
  /** st : la place quittée (par défaut, la nôtre ; ou celle d'avant un changement d'aménagement, disparue depuis). */
  function standUp(notify = true, st = seats[me.seat]) {
    if (me.seat === null) return;
    me.seat = null;
    // on se relève en reculant d'un pas, côté allée ; d'un canapé ou d'un fauteuil (souvent dos au mur), en avançant
    const step = st.front ? -18 : 18;
    me.x = st.x - Math.sin(st.heading) * step;
    me.y = st.y - Math.cos(st.heading) * step;
    if (notify) api.seat(null).catch(() => {});
  }

  // ---------- entrées ----------

  addEventListener('keydown', (e) => {
    if (!isActive() || shortcutsBlocked(e) || edit) return; // pas pendant une saisie (nom du box…) ni dans l'éditeur
    if (e.code === 'KeyC' && !e.repeat) { if (pov) lookPitch = 0; else { yaw = 0; pitch = CAM_PITCH; zoom = 1; } return; }
    if (e.code === 'KeyV' && !e.repeat) { setPov(!pov); return; }
    if (e.code === 'KeyE' && !e.repeat) {
      if (me.seat !== null) { standUp(); return; }
      const bi = boardForKey();
      if (bi !== null) { keys.clear(); releasePointer(); board.open(bi); return; }
      const st = nearSeat();
      if (st) { if (seatTaken(st.id)) flash('Poste occupé'); else sitDown(st); }
      return;
    }
    if (!MOVE[e.code]) return;
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    e.preventDefault();
    if (me.seat !== null) return; // assis : on ne se relève qu'avec E
    keys.add(e.code);
    stopMoving();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hitPoint = new THREE.Vector3();

  /** Clic au sol : meilleur chemin (contourne murs et meubles, passe par les portes). Renvoie le chemin, ou null. */
  function goTo(x, y) {
    const route = nav.find(me.x, me.y, x, y);
    path = route ? [...route] : [];
    target = path.shift() ?? null; // inaccessible : on ne bouge pas
    const end = route?.[route.length - 1];
    marker.visible = !!end;
    if (end) marker.position.set(toMeters(end.x), 0.02, toMeters(end.y));
    return route;
  }

  /** Point du sol sous le pointeur, en mètres : [x, z], ou null. */
  const levelPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  /** Point visé à la hauteur h (0 : le sol), en mètres : [x, z]. */
  function floorAt(e, h = 0) {
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    levelPlane.constant = -h;
    return raycaster.ray.intersectPlane(levelPlane, hitPoint) ? [hitPoint.x, hitPoint.z] : null;
  }
  /**
   * Transmet un geste à l'éditeur, en mètres dans le repère du box. Une télé ou un objet mural est en hauteur : visé, on
   * prend le point sur sa face (au sol, il tomberait derrière la cloison) ; l'éditeur garde cette hauteur pendant le glissé
   * (edit.height), pour que l'objet suive le pointeur.
   */
  function toEditor(kind, e) {
    let h = edit.height?.() ?? 0, p;
    if (kind === 'down') {
      floorAt(e);
      const hit = raycaster.intersectObjects(office.pickables(edit.b))[0]; // télés et objets muraux, par leur face
      h = hit?.point.y ?? 0;
      p = hit && [hit.point.x, hit.point.z]; // le point touché sur sa face
    }
    p ??= floorAt(e, h);
    if (p) edit[kind](...office.toBox(edit.b, p[0], p[1]), e, h);
  }

  let orbit = null; // glissé en cours (clic droit)
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  const look = (mx, my) => {
    yaw -= mx * POV_LOOK * povSens;
    lookPitch = Math.min(POV_PITCH_MAX, Math.max(-POV_PITCH_MAX, lookPitch - my * POV_LOOK * povSens));
  };
  canvas.addEventListener('pointermove', (e) => {
    if (pov && locked()) { if (!wheel.isOpen()) look(e.movementX, e.movementY); return; } // roue ouverte : la souris vise un choix
    if (!orbit) { if (edit) toEditor('move', e); return; }
    if (pov) look((e.clientX - orbit.x) * 2.4, (e.clientY - orbit.y) * 2.4); // clic droit glissé, sans capture
    else {
      yaw -= (e.clientX - orbit.x) * 0.006;
      pitch = Math.min(1.35, Math.max(0.2, pitch + (e.clientY - orbit.y) * 0.004));
    }
    orbit = { x: e.clientX, y: e.clientY };
  });
  const endOrbit = () => { orbit = null; };
  canvas.addEventListener('pointerup', (e) => { if (edit && !orbit && e.button === 0) toEditor('up', e); endOrbit(); });
  canvas.addEventListener('pointercancel', (e) => { if (edit && !orbit) toEditor('up', e); endOrbit(); });
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 2 || e.button === 1) { // clic droit (ou molette) maintenu : on tourne la caméra
      e.preventDefault();
      orbit = { x: e.clientX, y: e.clientY };
      try { canvas.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
      return;
    }
    if (e.button !== 0) return;
    if (edit) {
      try { canvas.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
      toEditor('down', e);
      return;
    }
    if (pov && !locked()) { // premier clic en POV : la souris fait regarder autour (Échap pour la libérer)
      canvas.requestPointerLock()?.catch?.(() => {});
      return;
    }
    const r = canvas.getBoundingClientRect();
    if (pov) pointer.set(0, 0); // souris capturée : on vise le centre de l'écran
    else pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const box = boxAt(me.x, me.y);
    // tableau : un de ceux du box où l'on est (même assis à la table), ou celui du hall si l'on est devant
    const boardHit = box >= 0 ? raycaster.intersectObjects(office.boardMeshes(box))[0]
      : office.boardNear(me.x, me.y)?.i === 0 && raycaster.intersectObject(office.hallBoard.mesh)[0];
    if (boardHit) { releasePointer(); board.open(boardHit.object.userData.board ?? 0); return; }
    if (box >= 0 && raycaster.intersectObjects(office.shareScreens(box)).length) { releasePointer(); onTvClick(box); return; }
    const tvHit = box >= 0 && raycaster.intersectObjects(office.channelScreens(box))[0];
    if (tvHit) { releasePointer(); onChannelTvClick(box, tvHit.object.userData.n); return; }
    // clic au sol : on y va, sauf en POV (la souris sert à regarder) et assis (on ne se relève qu'avec E)
    if (!pov && me.seat === null && raycaster.ray.intersectPlane(floorPlane, hitPoint)) goTo(toUnits(hitPoint.x), toUnits(hitPoint.z));
    canvas.focus();
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (pov) return;
    zoom = Math.min(1.8, Math.max(0.55, zoom * (e.deltaY > 0 ? 1.08 : 0.93)));
  }, { passive: false });

  // ---------- simulation ----------

  let walking = false; // pour l'animation : vrai seulement si le personnage avance réellement
  let stuck = 0;       // temps passé à pousser contre un obstacle en allant vers un clic

  /** Direction voulue : clavier (relatif à la caméra) sinon prochain point de passage. */
  function wantedDirection() {
    if (keys.size) {
      let ix = 0, iy = 0;
      for (const k of keys) { ix += MOVE[k][0]; iy += MOVE[k][1]; }
      // « haut » = vers le fond de l'écran, quelle que soit l'orientation de la caméra
      return [ix * Math.cos(yaw) + iy * Math.sin(yaw), -ix * Math.sin(yaw) + iy * Math.cos(yaw)];
    }
    if (target && Math.hypot(target.x - me.x, target.y - me.y) < 4) target = path.shift() ?? null; // point atteint : on enchaîne
    return target ? [target.x - me.x, target.y - me.y] : [0, 0];
  }

  function step(dt) {
    if (me.seat !== null || edit) { walking = false; return; }
    const fromX = me.x, fromY = me.y, byClick = !keys.size && !!target;
    const [dx, dy] = wantedDirection();
    const len = Math.hypot(dx, dy);
    if (len) {
      me.x += (dx / len) * SPEED * dt;
      me.y += (dy / len) * SPEED * dt;
      meAvatar.wantHeading = Math.atan2(dx, dy);
    }
    me.x = Math.min(BOUNDS.x1 - 15, Math.max(BOUNDS.x0 + 15, me.x));
    me.y = Math.min(BOUNDS.y1 - 15, Math.max(BOUNDS.y0 + 15, me.y));
    for (const o of obstacles) pushOut(o, me, ME_RADIUS); // collisions avec le décor
    const moved = Math.hypot(me.x - fromX, me.y - fromY);
    // destination inaccessible : si on n'avance presque plus, on s'arrête au lieu de piétiner
    if (byClick && len) {
      stuck = moved < SPEED * dt * 0.3 ? stuck + dt : 0;
      if (stuck > 0.25) { stopMoving(); stuck = 0; }
    } else stuck = 0;
    walking = len > 0 && moved > SPEED * dt * 0.25;
  }

  let lastSent = { x: -1, y: -1 };
  setInterval(() => {
    if (!isActive() || Math.hypot(me.x - lastSent.x, me.y - lastSent.y) < 0.5) return;
    lastSent = { x: me.x, y: me.y };
    api.pos(me.x, me.y);
  }, SEND_EVERY);

  /** Volume et panoramique de la musique à l'endroit où l'on est. Dans un box : le réglage du box, sans placement. */
  function audioParams() {
    if (boxAt(me.x, me.y) >= 0) return [boxMusic, 0];
    const d = Math.hypot(me.x - SPEAKER.x, me.y - SPEAKER.y);
    const right = (SPEAKER.x - me.x) * Math.cos(yaw) - (SPEAKER.y - me.y) * Math.sin(yaw); // vers la droite de l'écran
    const pan = Math.max(-1, Math.min(1, right / 250)) * 0.8 * Math.min(1, d / MUSIC_FULL);
    return [musicVolumeAt(d), pan];
  }

  /** Où est une place : nom du box, ou « Cafétéria », « Jardin ». */
  const placeOf = (st) => (st.box >= 0 ? boxNames[st.box] : st.place);

  function updateHint() {
    let text = '', seated = false;
    if (performance.now() < flashUntil) text = flashText;
    else if (me.seat !== null) { text = `E : se lever (${placeOf(seats[me.seat])})`; seated = true; }
    else if (boardForKey() !== null) text = 'E : écrire au tableau';
    else {
      const st = nearSeat();
      if (st) text = seatTaken(st.id) ? 'Place occupée' : `E : s’asseoir (${placeOf(st)})`;
    }
    if (hint.textContent !== text) hint.textContent = text; // appelé à chaque image : on n'écrit que si ça change
    hint.classList.toggle('hidden', !text || board.isOpen() || !!edit);
    hint.classList.toggle('seated', seated); // reste affichée tant qu'on est assis : en bas, discrète, au-dessus du chat
    const home = seated && ui.hintSlot ? ui.hintSlot : stage;
    if (hint.parentNode !== home) home.append(hint);
  }

  // ---------- rendu ----------

  function resize() {
    if (!renderer) return;
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height, false);
    composer.setSize(r.width, r.height);
    camera.aspect = r.width / r.height;
    camera.updateProjectionMatrix();
  }
  setGraphics(savedGraphics());
  addEventListener('resize', resize);
  new ResizeObserver(resize).observe(canvas);

  let smoothLevel = 0;
  const tracker = createBeatTracker();
  const camTarget = new THREE.Vector3();
  const frustum = new THREE.Frustum(), projView = new THREE.Matrix4();
  const camPos = new THREE.Vector3();
  let last = performance.now(), nextAt = 0, rendered = 0;

  function render(t, dt) {
    smoothLevel += (getLevel() - smoothLevel) * 0.3;
    const lvl = smoothLevel;
    const beat = tracker.update(t, getAnalyser());
    lightShow.update(lights.mode, lvl, t, beat);
    frustum.setFromProjectionMatrix(projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); // caméra de l'image précédente
    club.update({ t, dt, beat, lvl, mode: lights.mode, ledColor: lightShow.color, frustum });
    updateAvatar(meAvatar, { x: me.x, y: me.y, moving: walking, dance: me.dance, seat: seats[me.seat] ?? null, lvl, t, dt, beat });
    const k = Math.min(1, dt * 10); // interpolation : les positions arrivent 10 fois par seconde
    for (const p of others.values()) {
      const nx = p.dx + (p.x - p.dx) * k, ny = p.dy + (p.y - p.dy) * k;
      const moving = Math.hypot(nx - p.dx, ny - p.dy) > 0.3;
      if (moving) p.avatar.wantHeading = Math.atan2(nx - p.dx, ny - p.dy);
      p.dx = nx; p.dy = ny;
      updateAvatar(p.avatar, { x: nx, y: ny, moving: moving && p.seat === null, dance: p.dance, seat: seats[p.seat] ?? null, lvl, t, dt, beat });
    }
    updateHint();
    if (inClub() !== wasInClub) { wasInClub = inClub(); wheel.update(); } // bouton de la roue : danse en cours, ou émotes
    if (!target) marker.visible = false;
    marker.scale.setScalar(1 + 0.15 * Math.sin(t * 6));

    if (pov) {
      // dans les yeux : hauteur de la tête (assis, debout, taille du personnage), lissée pour ne pas tanguer en dansant
      const head = meAvatar.h.head.getWorldPosition(camPos).y + 0.04;
      eyeY += (head - eyeY) * Math.min(1, dt * 8);
      const g = meAvatar.group.position; // position affichée (la place, si l'on est assis)
      camera.position.set(g.x - Math.sin(yaw) * 0.1, eyeY, g.z - Math.cos(yaw) * 0.1);
      camera.rotation.set(lookPitch, yaw, 0);
    } else {
      // caméra à la troisième personne, derrière et au-dessus du joueur (éditeur : au-dessus du box entier)
      const c = edit && office.boxCenter(edit.b);
      const mx = c ? c.x : toMeters(me.x), mz = c ? c.z : toMeters(me.y);
      camTarget.set(mx, c ? 0 : 0.6, mz);
      const dist = (c ? 12 : CAM_DIST) * zoom * Math.max(1, 1 / Math.sqrt(camera.aspect)); // écran en portrait : reculer
      camPos.set(mx + Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, mz + Math.cos(yaw) * Math.cos(pitch) * dist);
      camera.position.lerp(camPos, 1 - Math.exp(-dt * 4));
      camera.lookAt(camTarget);
    }
    // vraies lumières : sur les lampes les plus proches de ce qu'on regarde (le personnage, ou le box en édition)
    const focus = edit ? office.boxCenter(edit.b) : { x: toMeters(me.x), z: toMeters(me.y) };
    lightPool.update(dt, focus.x, focus.z, edit ? edit.b : boxAt(me.x, me.y));
    daylight.update(dt, focus.x, focus.z);
    renderer.info.reset();
    if (graphics.bloom) composer.render(dt);
    else renderer.render(scene, camera); // sans halo : une seule passe, tons et couleurs appliqués par le moteur
    rendered++;
  }

  function frame(now) {
    if (graphics.fps) { // plafond : on saute les images en trop, en gardant la moyenne (écran à 144 Hz -> 60 i/s)
      const every = 1000 / graphics.fps;
      if (now < nextAt - 2) { requestAnimationFrame(frame); return; }
      nextAt = now - nextAt > every ? now + every : nextAt + every; // après une pause, on repart de maintenant
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (isActive()) {
      step(dt);
      onFrame(...audioParams());
      if (renderer) render(now / 1000, dt);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    me,
    resize,
    goTo,
    setLights: applyLights,
    stats: () => renderer?.info.render, // diagnostic (nombre d'appels de dessin)
    lightStats: () => lightPool.stats(), // diagnostic (lumières réattribuées)
    /** Diagnostic : nombre de vraies lumières et ombres, sans toucher au réglage enregistré. */
    setLightPool(n, withShadows) { poolKey = `${n}|${withShadows}`; lightPool.configure(n, withShadows); },
    /** Diagnostic : halo des lumières (bloom) forcé. */
    setBloom(on) { graphics = { ...graphics, bloom: on }; },
    /** Images dessinées depuis le début (diagnostic : images par seconde réelles, plafond compris). */
    rendered: () => rendered,
    setGraphics,
    /** Ciel dehors : 'auto' (heure du PC), 'day' ou 'night' (daylight.js). */
    setSkyMode: (m) => daylight.setMode(m),
    getYaw: () => yaw,
    /** Vue à la première personne (touche V). */
    setPov,
    isPov: () => pov,
    /** Sensibilité de la souris en POV (0,2 à 3). */
    setPovSensitivity(v) {
      povSens = Math.min(3, Math.max(0.2, +v || 1));
      localStorage.setItem(POV_SENS_KEY, String(povSens));
    },
    setDance(d) { if (d) { Object.assign(me.dance, d); wheel.update(); } },
    /** Émote jouée par quelqu'un (événement emote) ; la sienne est déjà partie au clic. */
    emote(id, k) { if (id !== me.id) { const o = others.get(id); if (o) playEmote(o.avatar, k); } },
    /** Poste occupé au retour d'une reconnexion. */
    setSeat(id) {
      const st = seats[id];
      me.seat = st ? id : null;
      if (st) { me.x = st.x; me.y = st.y; }
    },
    setBoards: (all) => board.setAll(all),
    /** Box où l'on est (-1 : aucun). */
    myBox: () => boxAt(me.x, me.y),
    /** Nom du box à cette position (unités salle), '' hors des box. */
    boxNameAt: (x, y) => boxNames[boxAt(x, y)] ?? '',
    boxName: (b) => boxNames[b] ?? '',
    /** Noms des box (arrivée dans la salle, ou un box renommé). */
    setBoxName(b, name) {
      if (b < 0 || b >= boxNames.length || boxNames[b] === name) return;
      boxNames[b] = name;
      office.setBoxName(b, name);
    },
    /** « Ne pas déranger » d'un box : voyants rouges à sa porte. */
    boxDnd: (b) => boxDnd[b] ?? false,
    setBoxDnd(b, on) {
      if (b < 0 || b >= boxDnd.length) return;
      boxDnd[b] = !!on;
      office.setBoxDnd(b, !!on);
    },
    /**
     * Télés de chaînes d'un box, dans l'ordre (rang = numéro) : { channel (rang dans tv-channels.json ; -1 : éteinte), u, w } (u, w :
     * place dans le repère du box). Une télé que le serveur ne connaît pas encore est éteinte.
     */
    channelTvs: (b) => (b < 0 ? [] : channelTvs(office.boxLayout(b)).map((it, n) => ({ channel: boxTv[b]?.[n] ?? -1, u: it.u, w: it.w }))),
    setBoxTv(b, channels) { if (b >= 0 && b < boxTv.length && Array.isArray(channels)) boxTv[b] = channels; },
    /** Notre place dans le repère du box b : [u, w] (mètres). */
    myBoxPoint: (b) => office.toBox(b, toMeters(me.x), toMeters(me.y)),
    /** Thème de décoration d'un box (BOX_THEMES) ; ses fauteuils et canapés sont des places (themeSeats). */
    boxTheme: (b) => boxThemes[b] ?? '',
    setBoxTheme(b, key) {
      if (b < 0 || b >= boxThemes.length || boxThemes[b] === key) return;
      boxThemes[b] = key;
      keepSeated(b, () => office.setBoxTheme(b, key)); // les fauteuils du décor changent ; les postes et la table restent
      rebuildNav();
      target = null; path = []; // le chemin en cours peut traverser un nouveau meuble
    },
    /**
     * Aménagement d'un box (shared.js) ; null : celui d'origine. Ceux qui y sont assis gardent leur place si elle
     * n'a pas bougé (keepSeated, comme le serveur) ; à l'arrivée, setSeat et l'événement peers corrigent ensuite.
     */
    boxLayout: (b) => office.boxLayout(b),
    setBoxLayout(b, layout) {
      if (b < 0 || b >= BOXES.length) return;
      const next = layout ?? defaultLayout(BOXES[b].side);
      if (canon(next) === canon(office.boxLayout(b))) return; // déjà appliqué (le nôtre, revenu du serveur)
      keepSeated(b, () => office.setBoxLayout(b, next));
      rebuildNav();
      target = null; path = [];
    },
    /**
     * Éditeur d'aménagement : caméra au-dessus du box b, gestes du bouton gauche transmis (u, w en mètres, événement).
     * handlers : { down, move, up } ; null pour quitter.
     */
    setEditor(b, handlers) {
      if (handlers) {
        setPov(false);
        stopMoving();
        keys.clear();
        edit = { b, ...handlers };
        yaw = 0; pitch = 1.1; zoom = 1;
      } else if (edit) {
        office.previewBoxLayout(edit.b, null);
        office.highlight(edit.b, null);
        edit = null;
        yaw = 0; pitch = CAM_PITCH; zoom = 1;
      }
    },
    previewBoxLayout: (b, layout) => office.previewBoxLayout(b, layout),
    highlight: (b, it) => office.highlight(b, it),
    /** Télés des box (texture remplacée par screen.js pendant un partage). */
    tvs: office.tvs,
    /** Télés sur pied (chaînes, tv.js) : image du box b (texture, ou null : écran noir). */
    setChannelImage: (b, n, tex) => office.setChannelImage(b, n, tex),
    /** Allure d'un participant (nous compris) : null pour revenir au personnage tiré du prénom. */
    setPeerLook(id, look) {
      if (look) looks.set(id, look); else looks.delete(id);
      if (id === me.id) { if (myName) setLook(meAvatar, myName, look); return; }
      const o = others.get(id);
      if (o) setLook(o.avatar, o.name, look);
    },
    /** Notre allure telle qu'affichée (choisie, ou tirée du prénom) : point de départ de « Mon personnage ». */
    myLook: () => ({ ...meAvatar.h.look }),
    /** Notre allure est-elle choisie (et non tirée du prénom) ? */
    hasOwnLook: () => looks.has(me.id),
    /** Prénom affiché (pour l'aperçu de « Mon personnage »). */
    myName: () => myName,
    /** Volume de la musique du club dans les box (0..1). */
    setBoxMusic(v) { boxMusic = v; },
    boardRemote: (msg) => board.remote(msg),
    /** Position (unités salle) d'un autre participant, telle qu'affichée. */
    getPeer(id) { const o = others.get(id); return o && { x: o.dx, y: o.dy }; },
    /** Le DJ (n'importe quel participant) a un anneau vert. */
    setDj(id) { djId = id; repaintDj(); },
    /** Met en valeur l'anneau des personnes qui parlent. */
    setSpeaking(ids) {
      paintSpeaking(meAvatar, ids.has(me.id));
      for (const [id, o] of others) paintSpeaking(o.avatar, ids.has(id));
    },
    /** Liste des participants envoyée par le serveur (10 fois par seconde au plus). */
    setOthers(list) {
      const seen = new Set();
      for (const p of list) {
        if (p.id === me.id) { // même allure et mêmes icônes que chez les autres
          myName = p.name;
          setLook(meAvatar, p.name, looks.get(me.id));
          setStatus(meAvatar, p);
          continue;
        }
        seen.add(p.id);
        let o = others.get(p.id);
        if (o && o.name !== p.name) { disposeAvatar(scene, o.avatar); o = null; }
        if (!o) {
          o = { name: p.name, dx: p.x, dy: p.y, avatar: createAvatar(scene, p.name, AVATAR_COLORS.peer, p.name, looks.get(p.id)) };
          others.set(p.id, o);
        }
        setLook(o.avatar, p.name, looks.get(p.id));
        setStatus(o.avatar, p);
        o.x = p.x; o.y = p.y;
        o.dance = p.dance;
        o.seat = Number.isInteger(p.seat) && seats[p.seat] ? p.seat : null;
      }
      for (const [id, o] of others) if (!seen.has(id)) { disposeAvatar(scene, o.avatar); others.delete(id); }
      repaintDj();
    },
  };
}
