// Salle 3D partagée par la page auditeur et la page hôte :
// déplacements, envoi de la position, rendu Three.js, lumières, calcul du volume / panoramique.
// Les positions restent en « unités salle » (0..WORLD), converties en mètres pour la 3D.
import * as THREE from '/vendor/three/three.module.min.js';
import { EffectComposer } from '/vendor/three/postprocessing/EffectComposer.js';
import { RenderPass } from '/vendor/three/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '/vendor/three/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '/vendor/three/postprocessing/OutputPass.js';
import { RoomEnvironment } from '/vendor/three/environments/RoomEnvironment.js';
import { post, volumeAt, WORLD, SPEAKER, R_FULL, BOUNDS } from '/common.js';
import { makeHuman, animate, DANCES, POWERS } from '/humans.js';
import { buildClub } from '/club.js';
import { buildOffice, DOOR } from '/office.js';
import { createBoard, drawBoard } from '/board.js';
import { createBeatTracker } from '/beat.js';
import { createNavGrid } from '/pathfind.js';

const SPEED = 260;     // unités salle par seconde
const ME_RADIUS = 16;  // encombrement du joueur pour les collisions
const M = 1 / 50;          // 1 unité salle = 2 cm -> salle de 20 m x 20 m
const HALF = (WORLD / 2) * M;

// e.code = position physique : ZQSD sur AZERTY = WASD sur QWERTY
const MOVE = {
  ArrowUp: [0, -1], KeyW: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};

export const LIGHT_MODES = [
  ['off', 'Éteint'], ['glow', 'Ambiance'], ['disco', 'Disco'], ['lasers', 'Lasers'], ['rainbow', 'Arc-en-ciel'],
];
export const LIGHT_COLORS = ['#ff7a45', '#ff3d7f', '#b44dff', '#4d7cff', '#2ad4ff', '#2bd97c', '#ffd43b', '#ffffff'];

const COLOR_ME = 0xe02424, COLOR_PEER = 0x7aa5e8, COLOR_DJ = 0x4fc183;

/**
 * @param {object} o
 * @param {HTMLCanvasElement} o.canvas
 * @param {string} o.posUrl          route où envoyer sa position
 * @param {string} o.lightsUrl       route pour changer les lumières (pour tout le monde)
 * @param {string} o.danceUrl        route pour annoncer sa danse
 * @param {string} o.boardUrl        route du tableau blanc
 * @param {string} o.seatUrl         route pour s'installer à un poste / se lever
 * @param {() => boolean} o.isActive salle affichée ?
 * @param {() => number} o.getLevel  niveau de la musique 0..1
 * @param {() => AnalyserNode|null} o.getAnalyser  analyse du son, pour suivre le tempo
 * @param {(vol: number, pan: number) => void} o.onFrame
 */
export function createRoom({ canvas, posUrl, lightsUrl, danceUrl, boardUrl, seatUrl, isActive, getLevel, getAnalyser = () => null, onFrame }) {
  const me = { id: '', x: WORLD / 2, y: WORLD * 0.85, dance: { style: 'bounce', power: 1 }, seat: null };
  let others = new Map(); // id -> { name, host, x, y, avatar }
  let target = null;
  const keys = new Set();
  let lastSent = { x: -1, y: -1 };
  let lights = { mode: 'glow', color: '#ff7a45', by: '' };
  let zoom = 1;
  // Caméra orbitale autour du joueur : yaw = rotation autour de lui (0 = vue depuis le sud), pitch = inclinaison.
  const CAM_PITCH = Math.atan2(7.5, 9), CAM_DIST = Math.hypot(7.5, 9);
  let yaw = 0, pitch = CAM_PITCH;

  const bar = buildLightBar(canvas.parentElement, (next) => {
    applyLights({ ...lights, ...next, by: '' });
    post(lightsUrl, { mode: lights.mode, color: lights.color }).catch(() => {});
  });
  const danceBar = buildDanceBar(canvas.parentElement, (next) => {
    Object.assign(me.dance, next);
    danceBar.update(me.dance);
    post(danceUrl, me.dance).catch(() => {});
  });
  danceBar.update(me.dance);

  function applyLights(l) {
    lights = l;
    bar.update(l);
    lightColor.set(l.color);
  }

  // ---------- moteur 3D ----------

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch {
    const msg = document.createElement('div');
    msg.id = 'banner';
    msg.textContent = 'Ce navigateur ne peut pas afficher la 3D (WebGL désactivé). Le son fonctionne quand même.';
    canvas.parentElement.append(msg);
    renderer = null;
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07060a);
  scene.fog = new THREE.FogExp2(0x07060a, 0.028);
  const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 200); // plan proche à 0,5 m : meilleure précision de profondeur
  camera.position.set(0, 8, 18);
  const lightColor = new THREE.Color(lights.color);
  const tmpColor = new THREE.Color();
  const tmpVec = new THREE.Vector3();

  let composer = null, env = null;
  if (renderer) {
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.info.autoReset = false; // compte une image entière (scène + bloom), voir stats()
    const pmrem = new THREE.PMREMGenerator(renderer);
    env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.5, 0.72));
    composer.addPass(new OutputPass());
  }

  // Lumière de base, toujours là pour que la salle reste lisible.
  scene.add(new THREE.HemisphereLight(0x8890ff, 0x0a0a10, 0.35));

  // ----- sol -----
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(130, 80),
    new THREE.MeshStandardMaterial({ color: 0x0a090d, roughness: 0.9 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(12, -0.03, 0);
  scene.add(ground);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2),
    new THREE.MeshStandardMaterial({ color: 0x111017, roughness: 0.3, metalness: 0.4, envMap: env, envMapIntensity: 0.15 }),
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  // Piste de danse : dalles qui s'allument (ajoutées par-dessus le sol, en mode additif).
  const TILES = 20, TILE = (HALF * 2) / TILES;
  const tileGeo = new THREE.PlaneGeometry(TILE * 0.92, TILE * 0.92);
  tileGeo.rotateX(-Math.PI / 2);
  const tiles = new THREE.InstancedMesh(
    tileGeo,
    new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
    TILES * TILES,
  );
  const tileInfo = [];
  {
    const m = new THREE.Matrix4();
    for (let i = 0; i < TILES; i++) {
      for (let j = 0; j < TILES; j++) {
        const x = -HALF + TILE * (i + 0.5), z = -HALF + TILE * (j + 0.5);
        m.makeTranslation(x, 0.012, z);
        const k = i * TILES + j;
        tiles.setMatrixAt(k, m);
        tiles.setColorAt(k, tmpColor.setRGB(0, 0, 0));
        tileInfo.push({ d: Math.hypot(x, z), a: Math.atan2(z, x), seed: (Math.sin(k * 12.9898) * 43758.5453) % 1 });
      }
    }
  }
  scene.add(tiles);

  // ----- bordure lumineuse (basse, pour que la caméra voie toujours par-dessus) -----
  const rimMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const rimBaseMat = new THREE.MeshStandardMaterial({ color: 0x0d0c12, roughness: 0.6, metalness: 0.5, envMap: env, envMapIntensity: 0.3 });
  const rims = [[0, -HALF, HALF * 2 + 0.3, 0.3], [0, HALF, HALF * 2 + 0.3, 0.3], [-HALF, 0, 0.3, HALF * 2],
    [HALF, (-HALF + DOOR.z0) / 2, 0.3, DOOR.z0 + HALF], [HALF, (DOOR.z1 + HALF) / 2, 0.3, HALF - DOOR.z1]]; // porte à l'est
  for (const [x, z, w, d] of rims) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 0.45, d), rimBaseMat);
    base.position.set(x, 0.225, z);
    scene.add(base);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), rimMat);
    strip.position.set(x, 0.47, z);
    scene.add(strip);
  }

  const speakerLight = new THREE.PointLight(0xffffff, 0, 16, 1.2);
  speakerLight.position.set(0, 3.4, 0); // au-dessus du caisson, pas dedans
  scene.add(speakerLight);

  // ----- le club : DJ, enceintes, bar, VIP, pole dance, PNJ -----
  const club = buildClub(scene, env);
  // ----- l'open space et son tableau blanc -----
  const office = buildOffice(scene, env);
  const obstacles = [...club.obstacles, ...office.obstacles];
  const nav = createNavGrid(obstacles, BOUNDS, ME_RADIUS + 2, 10); // grille du calcul de chemin
  let path = []; // points de passage restants après « target »
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.32, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xff7a45, transparent: true, opacity: 0.9 }));
  marker.visible = false;
  scene.add(marker);
  const boardCtx = office.boardCanvas.getContext('2d');
  const board = createBoard({
    postUrl: boardUrl,
    onChange(items) {
      drawBoard(boardCtx, items);
      office.boardTexture.needsUpdate = true;
    },
  });
  board.setAll([]);
  // ----- postes de travail : s'installer / se lever -----
  const seats = office.seats;
  const SEAT_REACH = 55; // distance max (unités salle) pour s'installer
  const seatTaken = (id) => [...others.values()].some((o) => o.seat === id);
  function nearSeat() {
    let best = null, bestD = SEAT_REACH;
    for (const st of seats) {
      const d = Math.hypot(st.x - me.x, st.y - me.y);
      if (d < bestD) { best = st; bestD = d; }
    }
    return best;
  }
  function sitDown(st) {
    me.seat = st.id;
    me.x = st.x; me.y = st.y;
    target = null; path = []; keys.clear();
    meAvatar.heading = st.heading;
    post(seatUrl, { seat: st.id }).then((r) => {
      if (r.status === 409 && me.seat === st.id) { standUp(false); flash('Poste déjà pris'); }
    }).catch(() => {});
  }
  function standUp(notify = true) {
    if (me.seat === null) return;
    const st = seats[me.seat];
    me.seat = null;
    // on se relève en reculant d'un pas, côté allée
    me.x = st.x - Math.sin(st.heading) * 18;
    me.y = st.y - Math.cos(st.heading) * 18;
    if (notify) post(seatUrl, { seat: null }).catch(() => {});
  }
  let flashUntil = 0, flashText = '';
  function flash(text) { flashText = text; flashUntil = performance.now() + 2000; }

  const hint = document.createElement('div');
  hint.className = 'hint hidden';
  hint.textContent = 'E : écrire au tableau';
  canvas.parentElement.append(hint);

  // ----- boule à facettes -----
  const ball = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.6, 2),
    new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.12, flatShading: true, envMap: env, envMapIntensity: 0.55 }),
  );
  ball.position.set(0, 5.2, 0);
  scene.add(ball);
  const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 6), new THREE.MeshBasicMaterial({ color: 0x333333 }));
  wire.position.set(0, 8.4, 0);
  scene.add(wire);

  // ----- projecteurs (disco, arc-en-ciel) avec faisceaux visibles -----
  const SPOTS = 6, SPOT_H = 7;
  const beamGeo = new THREE.ConeGeometry(1, 1, 24, 1, true);
  beamGeo.translate(0, -0.5, 0); // sommet à l'origine, cône vers -Y
  const spots = [];
  for (let i = 0; i < SPOTS; i++) {
    const a = (i / SPOTS) * Math.PI * 2;
    const spot = new THREE.SpotLight(0xffffff, 0, 30, 0.22, 0.6, 1);
    spot.position.set(Math.cos(a) * 7, SPOT_H, Math.sin(a) * 7);
    scene.add(spot, spot.target);
    const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    beam.position.copy(spot.position);
    scene.add(beam);
    spots.push({ spot, beam });
  }

  // ----- lasers -----
  const LASERS = 10;
  const laserGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 6);
  laserGeo.translate(0, 0.5, 0);
  laserGeo.rotateX(Math.PI / 2); // le long de +Z
  const lasers = [];
  for (let i = 0; i < LASERS; i++) {
    const l = new THREE.Mesh(laserGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    l.position.set(0, 2.5, 0);
    l.scale.z = 16;
    scene.add(l);
    lasers.push(l);
  }

  // ----- avatars des joueurs -----
  const ringGeo = new THREE.RingGeometry(0.38, 0.46, 40);
  ringGeo.rotateX(-Math.PI / 2);
  const blobGeo = new THREE.CircleGeometry(0.45, 24);
  blobGeo.rotateX(-Math.PI / 2);
  const blobMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false });

  function makeAvatar(name, color) {
    const group = new THREE.Group();
    const hex = `#${new THREE.Color(color).getHexString()}`;
    const h = makeHuman({ top: hex, bottom: '#22223b', sleeves: true, scale: 1.05 });
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    ring.position.y = 0.012;
    const blob = new THREE.Mesh(blobGeo, blobMat);
    blob.position.y = 0.008;
    const label = makeLabel(name);
    label.position.y = 2.2;
    group.add(blob, ring, h.root, label);
    scene.add(group);
    return { group, h, label, ring, base: new THREE.Color(color), color: new THREE.Color(color), heading: Math.PI };
  }

  function makeLabel(text) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 96;
    const g = c.getContext('2d');
    g.font = '600 44px system-ui, sans-serif';
    const w = Math.min(500, g.measureText(text).width + 48);
    g.fillStyle = 'rgba(10, 9, 14, 0.75)';
    g.beginPath();
    g.roundRect((512 - w) / 2, 12, w, 72, 36);
    g.fill();
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 256, 50, 460);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    // couleur atténuée : les étiquettes restent nettes, sans halo de bloom
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0x8a8a8a, depthWrite: false, fog: false }));
    sprite.scale.set(2.4, 0.45, 1);
    sprite.renderOrder = 10;
    return sprite;
  }

  function disposeAvatar(av) {
    scene.remove(av.group); // géométries et matériaux des personnages sont partagés
    av.label.material.map.dispose();
    av.label.material.dispose();
  }

  const meAvatar = makeAvatar('Vous', COLOR_ME);
  let djId = null;
  function paintDj() {
    const paint = (av, isDj) => {
      av.color.copy(isDj ? new THREE.Color(COLOR_DJ) : av.base);
      av.ring.material.color.copy(av.color);
    };
    paint(meAvatar, !!djId && djId === me.id);
    for (const [id, o] of others) paint(o.avatar, id === djId);
  }
  const to3 = (x, y) => [(x - WORLD / 2) * M, (y - WORLD / 2) * M];

  // ---------- entrées ----------

  const modalOpen = () => document.body.classList.contains('modal-open');
  addEventListener('keydown', (e) => {
    if (!isActive() || modalOpen()) return;
    if (e.code === 'KeyC' && !e.repeat) { yaw = 0; pitch = CAM_PITCH; zoom = 1; return; }
    if (e.code === 'KeyE' && !e.repeat) {
      if (me.seat !== null) { standUp(); return; }
      if (office.nearBoard(me.x, me.y)) { keys.clear(); board.open(); return; }
      const st = nearSeat();
      if (st) { if (seatTaken(st.id)) flash('Poste occupé'); else sitDown(st); }
      return;
    }
    if (!MOVE[e.code]) return;
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    e.preventDefault();
    standUp();
    keys.add(e.code);
    target = null;
    path = [];
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  const raycaster = new THREE.Raycaster();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  // Clic au sol : meilleur chemin (contourne murs et meubles, passe par les portes).
  function goTo(x, y) {
    const route = nav.find(me.x, me.y, x, y);
    path = route ? [...route] : [];
    target = path.shift() ?? null; // inaccessible : on ne bouge pas
    const end = route?.[route.length - 1];
    marker.visible = !!end;
    if (end) marker.position.set((end.x - WORLD / 2) * M, 0.02, (end.y - WORLD / 2) * M);
    return route; // points de passage, ou null si inaccessible
  }
  let orbit = null; // glissé en cours (clic droit)
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointermove', (e) => {
    if (!orbit) return;
    yaw -= (e.clientX - orbit.x) * 0.006;
    pitch = Math.min(1.35, Math.max(0.2, pitch + (e.clientY - orbit.y) * 0.004));
    orbit = { x: e.clientX, y: e.clientY };
  });
  const endOrbit = () => { orbit = null; };
  canvas.addEventListener('pointerup', endOrbit);
  canvas.addEventListener('pointercancel', endOrbit);
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 2 || e.button === 1) { // clic droit (ou molette) maintenu : on tourne la caméra
      e.preventDefault();
      orbit = { x: e.clientX, y: e.clientY };
      try { canvas.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
      return;
    }
    if (e.button !== 0) return;
    const r = canvas.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    if (office.nearBoard(me.x, me.y) && raycaster.intersectObject(office.boardMesh).length) { board.open(); return; }
    if (raycaster.ray.intersectPlane(floorPlane, tmpVec)) standUp(), goTo(tmpVec.x / M + WORLD / 2, tmpVec.z / M + WORLD / 2);
    canvas.focus();
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom = Math.min(1.8, Math.max(0.55, zoom * (e.deltaY > 0 ? 1.08 : 0.93)));
  }, { passive: false });

  // ---------- simulation ----------

  let moving = false;
  let walking = false; // pour l'animation : vrai seulement si le personnage avance réellement
  let stuck = 0; // temps passé à pousser contre un obstacle en allant vers un clic
  function step(dt) {
    if (me.seat !== null) { moving = walking = false; return; }
    const fromX = me.x, fromY = me.y, byClick = !keys.size && !!target;
    let dx = 0, dy = 0;
    {
      let ix = 0, iy = 0;
      for (const k of keys) { ix += MOVE[k][0]; iy += MOVE[k][1]; }
      // « haut » = vers le fond de l'écran, quelle que soit l'orientation de la caméra
      dx = ix * Math.cos(yaw) + iy * Math.sin(yaw);
      dy = -ix * Math.sin(yaw) + iy * Math.cos(yaw);
    }
    if (!dx && !dy && target) {
      dx = target.x - me.x;
      dy = target.y - me.y;
      if (Math.hypot(dx, dy) < 4) { // point de passage atteint : on enchaîne sur le suivant
        target = path.shift() ?? null;
        dx = target ? target.x - me.x : 0;
        dy = target ? target.y - me.y : 0;
      }
    }
    const len = Math.hypot(dx, dy);
    moving = len > 0;
    if (len) {
      me.x += (dx / len) * SPEED * dt;
      me.y += (dy / len) * SPEED * dt;
      meAvatar.wantHeading = Math.atan2(dx, dy);
    }
    me.x = Math.min(BOUNDS.x1 - 15, Math.max(BOUNDS.x0 + 15, me.x));
    me.y = Math.min(BOUNDS.y1 - 15, Math.max(BOUNDS.y0 + 15, me.y));
    // collisions avec le décor : on repousse le joueur hors des obstacles
    for (const o of obstacles) {
      if (o.r !== undefined) {
        const dx = me.x - o.x, dy = me.y - o.y, d = Math.hypot(dx, dy), min = o.r + ME_RADIUS;
        if (d < min) {
          me.x = o.x + (d ? (dx / d) * min : 0);
          me.y = o.y + (d ? (dy / d) * min : min);
        }
      } else {
        const cx = Math.min(o.x1, Math.max(o.x0, me.x)), cy = Math.min(o.y1, Math.max(o.y0, me.y));
        const dx = me.x - cx, dy = me.y - cy, d = Math.hypot(dx, dy);
        if (d < ME_RADIUS) {
          if (d) { me.x = cx + (dx / d) * ME_RADIUS; me.y = cy + (dy / d) * ME_RADIUS; }
          else { // centre dans le rectangle : sortie par le bord le plus proche
            const exits = [[o.x0 - ME_RADIUS - me.x, 0], [o.x1 + ME_RADIUS - me.x, 0], [0, o.y0 - ME_RADIUS - me.y], [0, o.y1 + ME_RADIUS - me.y]];
            exits.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
            me.x += exits[0][0]; me.y += exits[0][1];
          }
        }
      }
    }
    // destination inaccessible : si on n'avance presque plus, on s'arrête au lieu de piétiner
    if (byClick && moving) {
      const moved = Math.hypot(me.x - fromX, me.y - fromY);
      stuck = moved < SPEED * dt * 0.3 ? stuck + dt : 0;
      if (stuck > 0.25) { target = null; path = []; moving = false; stuck = 0; }
    } else stuck = 0;
    walking = moving && Math.hypot(me.x - fromX, me.y - fromY) > SPEED * dt * 0.25;
  }

  setInterval(() => {
    if (!isActive() || Math.hypot(me.x - lastSent.x, me.y - lastSent.y) < 0.5) return;
    lastSent = { x: me.x, y: me.y };
    post(posUrl, { x: Math.round(me.x), y: Math.round(me.y) }).catch(() => {});
  }, 100);

  function audioParams() {
    const d = Math.hypot(me.x - SPEAKER.x, me.y - SPEAKER.y);
    // enceinte à droite de soi (la caméra regarde vers le nord) -> son à droite
    const right = (SPEAKER.x - me.x) * Math.cos(yaw) - (SPEAKER.y - me.y) * Math.sin(yaw); // vers la droite de l'écran
    const pan = Math.max(-1, Math.min(1, right / 250)) * 0.8 * Math.min(1, d / R_FULL);
    return [volumeAt(d), pan];
  }

  // ---------- animation ----------

  function animateAvatar(av, x, y, isMoving, dance, lvl, t, dt, beat, seat = null) {
    const st = seat !== null && seat !== undefined ? seats[seat] : null;
    if (st) {
      const [px, pz] = to3(st.x, st.y);
      av.group.position.set(px, 0, pz);
      av.heading = st.heading;
      av.h.root.rotation.y = st.heading;
      animate(av.h, 'work', { t, beat, lvl, seatY: 0.52 });
      return;
    }
    const [px, pz] = to3(x, y);
    av.group.position.set(px, 0, pz);
    if (av.wantHeading !== undefined && isMoving) {
      let diff = av.wantHeading - av.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      av.heading += diff * Math.min(1, dt * 12);
    }
    av.h.root.rotation.y = av.heading;
    const heard = lvl * volumeAt(Math.hypot(x - SPEAKER.x, y - SPEAKER.y)); // musique perçue à cet endroit
    const mode = isMoving ? 'walk' : heard > 0.03 ? 'dance' : 'idle';
    animate(av.h, mode, { t, beat, lvl: heard, style: dance?.style, power: dance?.power ?? 1 });
  }

  function hsl(h, s, l) { return tmpColor.setHSL(((h % 1) + 1) % 1, s, l); }

  function updateLights(lvl, t, beat) {
    const mode = lights.mode;
    const hsl0 = {};
    lightColor.getHSL(hsl0);

    // bordure et lumière principale
    rimMat.color.copy(lightColor).multiplyScalar(mode === 'off' ? 0.08 : 0.5 + lvl * 0.9);
    if (mode === 'rainbow') rimMat.color.copy(hsl(t * 0.08, 0.9, 0.5)).multiplyScalar(0.4 + lvl * 0.6);
    speakerLight.color.copy(lightColor);
    speakerLight.intensity = mode === 'off' ? 1 : mode === 'glow' ? 5 + lvl * 22 : 1.5 + lvl * 5;
    ball.rotation.y = t * 0.45;

    // projecteurs
    const spotsOn = mode === 'disco' || mode === 'rainbow';
    spots.forEach(({ spot, beam }, i) => {
      spot.visible = beam.visible = spotsOn;
      if (!spotsOn) return;
      const dir = i % 2 ? 1 : -1;
      const r = 2.5 + ((i * 1.7) % 5.5);
      const a = t * (0.35 + (i % 3) * 0.12) * dir + i * 2.1;
      spot.target.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      const c = mode === 'rainbow' ? hsl(t * 0.1 + i / SPOTS, 0.95, 0.55) : hsl(hsl0.h + (i % 3 - 1) * 0.08, Math.max(0.6, hsl0.s), 0.55);
      spot.color.copy(c);
      spot.intensity = 14 + lvl * 36;
      // faisceau visible du projecteur au sol
      tmpVec.subVectors(spot.target.position, spot.position);
      const len = tmpVec.length();
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), tmpVec.normalize());
      const rad = Math.tan(spot.angle) * len;
      beam.scale.set(rad, len, rad);
      beam.material.color.copy(c);
      beam.material.opacity = 0.025 + lvl * 0.035;
    });

    // lasers
    const lasersOn = mode === 'lasers';
    lasers.forEach((l, i) => {
      l.visible = lasersOn;
      if (!lasersOn) return;
      const a = (i / LASERS) * Math.PI * 2 + t * 0.55 * (i % 2 ? 1 : -1);
      l.rotation.set(0.12 + Math.sin(t * 0.9 + i) * 0.08, a, 0, 'YXZ');
      l.material.color.copy(i % 2 ? lightColor : hsl(hsl0.h + 0.5, 0.9, 0.55)).multiplyScalar(0.9 + lvl * 2);
    });

    // dalles de la piste
    const step15 = Math.floor(beat / 2); // la piste change toutes les 2 temps (lent : pas d'effet stroboscopique)
    for (let k = 0; k < tileInfo.length; k++) {
      const { d, a, seed } = tileInfo[k];
      let b = 0;
      let c = lightColor;
      if (mode === 'glow') {
        b = Math.max(0, 1 - d / 9) * (0.08 + lvl * 0.5);
      } else if (mode === 'disco') {
        const on = ((seed * 997 + step15 * 0.618) % 1) > 0.72;
        b = on ? 0.18 + lvl * 0.55 : 0.01;
        c = hsl(hsl0.h + ((seed * 7) % 1 - 0.5) * 0.25, 0.9, 0.5);
      } else if (mode === 'lasers') {
        b = Math.pow(Math.max(0, Math.sin(d * 1.3 - t * 3)), 6) * (0.15 + lvl * 0.6);
      } else if (mode === 'rainbow') {
        b = (0.03 + lvl * 0.2) * (0.6 + 0.4 * Math.sin(d * 0.9 - t * 2));
        c = hsl(a / (Math.PI * 2) + t * 0.06 + d * 0.03, 0.9, 0.5);
      }
      tiles.setColorAt(k, tmpColor.copy(c).multiplyScalar(b));
    }
    tiles.instanceColor.needsUpdate = true;
  }

  function resize() {
    if (!renderer) return;
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height, false);
    composer.setSize(r.width, r.height);
    camera.aspect = r.width / r.height;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  new ResizeObserver(resize).observe(canvas);

  let smoothLevel = 0;
  const tracker = createBeatTracker();
  const camTarget = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (isActive()) {
      step(dt);
      onFrame(...audioParams());
      if (renderer) {
        const t = now / 1000;
        smoothLevel += (getLevel() - smoothLevel) * 0.3;
        const beat = tracker.update(t, getAnalyser());
        updateLights(smoothLevel, t, beat);
        club.update({ t, dt, beat, lvl: smoothLevel, mode: lights.mode, ledColor: lightColor });
        animateAvatar(meAvatar, me.x, me.y, walking, me.dance, smoothLevel, t, dt, beat, me.seat);
        for (const p of others.values()) {
          // interpolation : les positions arrivent 10 fois par seconde
          const k = Math.min(1, dt * 10);
          const nx = p.dx + (p.x - p.dx) * k, ny = p.dy + (p.y - p.dy) * k;
          const mv = Math.hypot(nx - p.dx, ny - p.dy) > 0.3;
          if (mv) p.avatar.wantHeading = Math.atan2(nx - p.dx, ny - p.dy);
          p.dx = nx; p.dy = ny;
          animateAvatar(p.avatar, nx, ny, mv && p.seat == null, p.dance, smoothLevel, t, dt, beat, p.seat);
        }
        // caméra à la troisième personne, derrière (au sud) et au-dessus
        const [mx, mz] = to3(me.x, me.y);
        camTarget.set(mx, 0.6, mz);
        const far = zoom * Math.max(1, 1 / Math.sqrt(camera.aspect)); // écran en portrait : reculer
        const dist = CAM_DIST * far;
        camPos.set(mx + Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, mz + Math.cos(yaw) * Math.cos(pitch) * dist);
        {
          let text = '';
          if (performance.now() < flashUntil) text = flashText;
          else if (me.seat !== null) text = `E ou flèches : se lever (salle ${seats[me.seat].room})`;
          else if (office.nearBoard(me.x, me.y)) text = 'E : écrire au tableau';
          else { const st = nearSeat(); if (st) text = seatTaken(st.id) ? 'Poste occupé' : `E : s’installer au poste (salle ${st.room})`; }
          hint.textContent = text;
          hint.classList.toggle('hidden', !text || board.isOpen());
        }
        if (!target) marker.visible = false;
        marker.scale.setScalar(1 + 0.15 * Math.sin(t * 6));
        camera.position.lerp(camPos, 1 - Math.exp(-dt * 4));
        camera.lookAt(camTarget);
        renderer.info.reset();
        composer.render(dt);
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    me,
    resize,
    setLights: applyLights,
    stats: () => renderer?.info.render, // diagnostic (nombre d'appels de dessin)
    setDance(d) { if (d) { Object.assign(me.dance, d); danceBar.update(me.dance); } },
    /** Poste occupé au retour d'une reconnexion. */
    setSeat(id) { if (Number.isInteger(id) && seats[id]) { me.seat = id; me.x = seats[id].x; me.y = seats[id].y; } else me.seat = null; },
    setBoard: (items) => board.setAll(items),
    goTo,
    getYaw: () => yaw,
    boardRemote: (msg) => board.remote(msg),
    /** Position (unités salle) d'un autre participant, telle qu'affichée. */
    getPeer(id) { const o = others.get(id); return o && { x: o.dx, y: o.dy }; },
    /** Le DJ (n'importe quel participant) a un anneau vert. */
    setDj(id) { djId = id; paintDj(); },
    /** Met en valeur l'anneau des personnes qui parlent. */
    setSpeaking(ids) {
      const mark = (av, on) => {
        av.ring.material.color.set(on ? 0x5cff9d : av.color).multiplyScalar(on ? 1.6 : 1);
        av.ring.scale.setScalar(on ? 1.25 : 1);
      };
      mark(meAvatar, ids.has(me.id));
      for (const [id, o] of others) mark(o.avatar, ids.has(id));
    },
    setOthers(list) {
      const seen = new Set();
      for (const p of list) {
        if (p.id === me.id) continue;
        seen.add(p.id);
        let o = others.get(p.id);
        if (o && o.name !== p.name) { disposeAvatar(o.avatar); o = null; }
        if (!o) {
          o = { name: p.name, dx: p.x, dy: p.y, avatar: makeAvatar(p.name, COLOR_PEER) };
          others.set(p.id, o);
        }
        o.x = p.x; o.y = p.y;
        o.dance = p.dance;
        o.seat = Number.isInteger(p.seat) && seats[p.seat] ? p.seat : null;
      }
      for (const [id, o] of others) if (!seen.has(id)) { disposeAvatar(o.avatar); others.delete(id); }
      paintDj();
    },
  };
}

// ---------- barre des lumières ----------

function buildLightBar(parent, onChange) {
  const el = document.createElement('div');
  el.className = 'lightbar';
  const modes = document.createElement('div');
  modes.className = 'row';
  const modeBtns = LIGHT_MODES.map(([mode, label]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => onChange({ mode });
    modes.append(b);
    return [mode, b];
  });
  const swatches = document.createElement('div');
  swatches.className = 'row swatches';
  const colorBtns = LIGHT_COLORS.map((color) => {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.title = color;
    b.style.background = color;
    b.onclick = () => onChange({ color });
    swatches.append(b);
    return [color, b];
  });
  const by = document.createElement('div');
  by.className = 'by muted';
  el.append(modes, swatches, by);
  // les flèches restent pour se déplacer, pas pour naviguer entre les boutons
  el.addEventListener('click', () => document.activeElement?.blur());
  parent.append(el);
  return {
    update(l) {
      for (const [m, b] of modeBtns) b.classList.toggle('on', m === l.mode);
      for (const [c, b] of colorBtns) b.classList.toggle('on', c === l.color);
      by.textContent = l.by ? `Lumières réglées par ${l.by}` : '';
    },
  };
}

// ---------- barre « Ma danse » ----------

function buildDanceBar(parent, onChange) {
  const el = document.createElement('div');
  el.className = 'lightbar dancebar';
  const title = document.createElement('div');
  title.className = 'by muted';
  title.textContent = 'Ma danse (touches 1 à 8)';
  const styles = document.createElement('div');
  styles.className = 'row';
  const styleBtns = DANCES.map(([style, label], i) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.title = `Touche ${i + 1}`;
    b.onclick = () => onChange({ style });
    styles.append(b);
    return [style, b];
  });
  const powers = document.createElement('div');
  powers.className = 'row';
  const powerBtns = POWERS.map(([p, label]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => onChange({ power: +p });
    powers.append(b);
    return [+p, b];
  });
  el.append(title, styles, powers);
  el.addEventListener('click', () => document.activeElement?.blur());
  addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    if (document.body.classList.contains('modal-open')) return;
    const n = /^Digit([1-8])$/.exec(e.code);
    if (n && el.offsetParent) onChange({ style: DANCES[+n[1] - 1][0] });
  });
  parent.append(el);
  return {
    update(d) {
      for (const [st, b] of styleBtns) b.classList.toggle('on', st === d.style);
      for (const [p, b] of powerBtns) b.classList.toggle('on', p === d.power);
    },
  };
}
