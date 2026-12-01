// Décor du club : DJ et ceinture d'enceintes au centre, bar, carré VIP, barres de pole dance, foule de PNJ.
// Coordonnées 3D en mètres, centre de la salle = (0, 0), nord = -Z (mur du bar).
// Les obstacles sont renvoyés en « unités salle » pour la gestion des collisions du joueur.
import * as THREE from './vendor/three/three.module.min.js';
import { makeHuman, animate, pick } from './humans.js';
import { prop, propSize } from './props.js';
import { emitters, LAMP_PROPS } from './lighting.js';
import { createClubParticles } from './particles.js';
import { DANCES } from './shared.js';
import { createObstacles } from './obstacles.js';

const viewSphere = new THREE.Sphere(), viewPos = new THREE.Vector3(); // test « dans le champ de la caméra ? »

// Hasard déterministe : tout le monde voit la même foule au même endroit.
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const POLES = [[-6.8, 0.8], [6.8, 0.8], [-6, 6.6], [6, 6.6]];

export function buildClub(scene, env) {
  const rnd = seeded(20261127);
  const { list: obstacles, circle, rect } = createObstacles();

  const leds = [];
  const drivers = [];
  const spinners = [];
  const crowd = [];
  const add = (o) => { scene.add(o); return o; };
  // objet du décor (props.js), à peine lumineux : le club reste sombre
  const place = (name, x, z, ry = 0, y = 0) => {
    const o = prop(name, { glow: 0.06, shadow: y === 0 });
    o.position.set(x, y, z);
    o.rotation.y = ry;
    return add(o);
  };
  function box(w, h, d, material, x, y, z, parent = scene) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }
  function cyl(rt, rb, h, material, x, y, z, parent = scene, seg = 24) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }
  // LED qui suivent la couleur des lumières de la salle (k = intensité, hue = décalage de teinte).
  function led(k = 1, hue = 0) {
    const m = new THREE.MeshBasicMaterial({ color: 0xffffff });
    leds.push({ m, k, hue });
    return m;
  }

  const std = (o) => new THREE.MeshStandardMaterial({ envMap: env, ...o });
  const cabinetMat = std({ color: 0x2b2a31, roughness: 0.8, metalness: 0.1, envMapIntensity: 0.25 });
  const metalMat = std({ color: 0x6d6b73, roughness: 0.3, metalness: 0.9, envMapIntensity: 0.8 });
  const darkMetalMat = std({ color: 0x2a292e, roughness: 0.4, metalness: 0.8, envMapIntensity: 0.5, side: THREE.DoubleSide });
  const chromeMat = std({ color: 0xffffff, roughness: 0.05, metalness: 1, envMapIntensity: 1.2 });
  const coneMat = std({ color: 0x3a3940, roughness: 0.7, metalness: 0.05, side: THREE.DoubleSide, envMapIntensity: 0.35 });
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.6 });
  const capMat = std({ color: 0x3a3940, roughness: 0.35, metalness: 0.5, envMapIntensity: 0.6 });
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x020203 });
  const glossBlack = std({ color: 0x0b0a0e, roughness: 0.15, metalness: 0.6, envMapIntensity: 0.7 });
  const ledMain = led(1.4);
  const ledSoft = led(0.6);
  const ledAlt = led(1.2, 0.5);

  // ---------- enceintes ----------

  function makeDriver(r) {
    const g = new THREE.Group();
    const basket = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.07, 8, 40), metalMat);
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.06, r * 1.12, r * 0.4, 40, 1, true), darkMetalMat);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.z = -r * 0.2;
    const hole = new THREE.Mesh(new THREE.CircleGeometry(r * 1.06, 40), holeMat);
    hole.position.z = -r * 0.39;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.13, r * 0.025, 6, 48), ledMain);
    ring.position.z = -r * 0.37;
    const moving = new THREE.Group();
    const surround = new THREE.Mesh(new THREE.TorusGeometry(r * 0.86, r * 0.07, 8, 40), rubberMat);
    surround.scale.z = 0.6;
    const cone = new THREE.Mesh(new THREE.LatheGeometry(
      [new THREE.Vector2(r * 0.26, -r * 0.34), new THREE.Vector2(r * 0.55, -r * 0.18), new THREE.Vector2(r * 0.8, -r * 0.02)], 40), coneMat);
    cone.rotation.x = Math.PI / 2;
    const dust = new THREE.Mesh(new THREE.SphereGeometry(r * 0.27, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
    dust.rotation.x = Math.PI / 2;
    dust.position.z = -r * 0.34;
    dust.scale.y = 0.55;
    moving.add(surround, cone, dust);
    g.add(basket, bezel, hole, ring, moving);
    drivers.push({ moving, throw: r * 0.09, phase: rnd() * 6 });
    return g;
  }

  function makeHorn() {
    const g = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.3, 0.04), darkMetalMat);
    plate.position.z = -0.16;
    const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.04, 0.18, 4, 1, true), coneMat);
    horn.rotation.x = Math.PI / 2;
    horn.rotation.y = Math.PI / 4;
    horn.position.z = -0.08;
    g.add(plate, horn);
    return g;
  }

  // Caisson orienté vers +Z. parts : [type, rayon ou 0, hauteur]
  function makeCabinet(w, h, d, parts) {
    const g = new THREE.Group();
    box(w, h, d, cabinetMat, 0, h / 2, 0, g);
    for (const x of [-1, 1]) box(0.05, h, 0.05, metalMat, (x * w) / 2, h / 2, d / 2, g);
    box(w - 0.06, 0.025, 0.01, ledMain, 0, 0.04, d / 2 + 0.006, g);
    for (const [type, r, y] of parts) {
      if (type === 'driver') {
        const dr = makeDriver(r);
        dr.position.set(0, y, d / 2 + r * 0.4);
        g.add(dr);
      } else if (type === 'horn') {
        const hn = makeHorn();
        hn.position.set(0, y, d / 2 + 0.18);
        g.add(hn);
      } else if (type === 'port') {
        box(w * 0.6, 0.06, 0.02, holeMat, 0, y, d / 2 + 0.005, g);
      }
    }
    return g;
  }

  // ---------- DJ au centre ----------

  cyl(1.75, 1.85, 0.3, glossBlack, 0, 0.15, 0, scene, 48);
  const riserLed = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.03, 6, 72), ledMain);
  riserLed.rotation.x = Math.PI / 2;
  riserLed.position.y = 0.3;
  add(riserLed);

  const booth = new THREE.Group();
  booth.position.set(0, 0.3, 0.2);
  scene.add(booth);
  box(2.4, 1.0, 0.75, cabinetMat, 0, 0.5, 0, booth);
  box(2.5, 0.05, 0.85, glossBlack, 0, 1.02, 0, booth);
  // vumètre géant sur la façade
  const vu = [];
  const vuGeo = new THREE.BoxGeometry(0.1, 0.8, 0.02).translate(0, 0.4, 0);
  for (let i = 0; i < 15; i++) {
    const bar = new THREE.Mesh(vuGeo, i % 2 ? ledMain : ledAlt);
    bar.position.set(-1.05 + i * 0.15, 0.1, 0.385);
    booth.add(bar);
    vu.push({ bar, v: 0, f: 2 + rnd() * 5, p: rnd() * 6 });
  }
  // platines et table de mixage
  for (const x of [-0.72, 0.72]) {
    box(0.55, 0.06, 0.45, metalMat, x, 1.07, 0, booth);
    const platter = new THREE.Group();
    platter.position.set(x - 0.04, 1.11, 0);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.015, 32), glossBlack);
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.017, 16), ledAlt);
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.018, 0.14), new THREE.MeshBasicMaterial({ color: 0xdddddd }));
    mark.position.z = 0.09;
    platter.add(disc, label, mark);
    booth.add(platter);
    spinners.push(platter);
    const arm = box(0.02, 0.02, 0.3, metalMat, x + 0.2, 1.13, -0.02, booth);
    arm.rotation.y = 0.35;
  }
  box(0.42, 0.07, 0.4, darkMetalMat, 0, 1.08, 0, booth);
  const knobMats = [ledMain, ledAlt, ledSoft];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      const k = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 8), knobMats[(i + j) % 3]);
      k.position.set(-0.12 + i * 0.08, 1.13, -0.1 + j * 0.1);
      booth.add(k);
    }
  }
  // le DJ
  const dj = makeHuman({ rnd, gender: 'men', outfit: 'CasualHoodie', head: 'Casual2', top: '#111111', skin: '#c68863', scale: 1 });
  dj.root.position.set(0, 0.3, -0.45);
  const phones = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 6, 20, Math.PI), darkMetalMat);
  phones.position.y = 0.02;
  dj.head.add(phones);
  for (const x of [-0.17, 0.17]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 12), ledMain);
    cup.rotation.z = Math.PI / 2;
    cup.position.set(x, 0.0, 0);
    dj.head.add(cup);
  }
  add(dj.root);

  // ceinture d'enceintes (côté caméra laissé ouvert pour voir le DJ)
  const RING = 2.8;
  for (const deg of [54, 90, 126, 162, 198, 234, 270, 306]) {
    const a = (deg * Math.PI) / 180;
    const stack = new THREE.Group();
    stack.position.set(Math.sin(a) * RING, 0, Math.cos(a) * RING);
    stack.rotation.y = a;
    stack.add(makeCabinet(1.0, 0.8, 0.8, [['driver', 0.33, 0.42]]));
    const top = makeCabinet(0.72, 1.15, 0.6, [['driver', 0.24, 0.36], ['port', 0, 0.68], ['horn', 0, 0.9]]);
    top.position.y = 0.8;
    stack.add(top);
    add(stack);
  }
  circle(0, 0, 3.3);
  // canons à CO2 au pied de la scène (deux devant, deux derrière), déclenchés sur les montées (particles.js)
  const JETS = [30, -30, 150, -150].map((deg) => [Math.sin(deg * Math.PI / 180) * 3.55, Math.cos(deg * Math.PI / 180) * 3.55]);
  for (const [x, z] of JETS) {
    cyl(0.16, 0.2, 0.4, darkMetalMat, x, 0.2, z, scene, 12);
    cyl(0.07, 0.07, 0.04, ledSoft, x, 0.41, z, scene, 12);
    circle(x, z, 0.25);
  }

  // ---------- mur du fond et enseignes néon ----------

  const wallMat = std({ color: 0x141219, roughness: 0.9, envMapIntensity: 0.1 });
  box(20.6, 4.6, 0.3, wallMat, 0, 2.3, -10.15);

  function neonSign(text, color, x, y, z, width) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 160;
    const g = c.getContext('2d');
    g.font = '700 110px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = color;
    g.shadowBlur = 24;
    g.strokeStyle = color;
    g.lineWidth = 6;
    g.strokeText(text, 256, 84);
    g.fillStyle = '#ffffff';
    g.fillText(text, 256, 84);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    m.color.setScalar(1.5);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, (width * 160) / 512), m);
    plane.position.set(x, y, z);
    scene.add(plane);
    emitters.add({ x, y, z: z + 0.6, color, intensity: 3.5, range: 7, near: 0.1 }, 'club'); // le néon éclaire devant lui
  }

  // ---------- bar (mur nord) ----------

  box(8.4, 2.3, 0.08, std({ color: 0x9aa0b0, roughness: 0.05, metalness: 1, envMapIntensity: 0.6 }), 0, 1.9, -9.97); // miroir
  const glassShelf = std({ color: 0xbfd7ff, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.6 });
  const bottleGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0, 0), new THREE.Vector2(0.045, 0), new THREE.Vector2(0.045, 0.18),
    new THREE.Vector2(0.018, 0.24), new THREE.Vector2(0.016, 0.31), new THREE.Vector2(0, 0.31)], 10);
  const bottleColors = ['#2d6a4f', '#9d4edd', '#e9c46a', '#d62828', '#90e0ef', '#f4a261', '#ffffff', '#6a994e'];
  const bottleSpots = [];
  for (const y of [1.25, 1.8, 2.35]) {
    box(8.2, 0.04, 0.3, glassShelf, 0, y, -9.8);
    box(8.2, 0.02, 0.02, ledSoft, 0, y - 0.035, -9.66);
    for (let x = -3.95; x <= 3.95; x += 0.27) if (rnd() > 0.12) bottleSpots.push([x + (rnd() - 0.5) * 0.06, y + 0.02, -9.8]);
  }
  const bottles = new THREE.InstancedMesh(bottleGeo,
    std({ color: 0xffffff, roughness: 0.1, metalness: 0.1, emissive: 0x222222, envMapIntensity: 0.8 }), bottleSpots.length);
  const tmpM = new THREE.Matrix4();
  const tmpC = new THREE.Color();
  bottleSpots.forEach(([x, y, z], i) => {
    bottles.setMatrixAt(i, tmpM.makeTranslation(x, y, z));
    bottles.setColorAt(i, tmpC.set(pick(bottleColors, rnd())));
  });
  add(bottles);

  const barFront = std({ color: 0x1a1520, roughness: 0.5, metalness: 0.3, envMapIntensity: 0.3 });
  box(8, 1.1, 0.65, barFront, 0, 0.55, -8.12);
  box(8.3, 0.07, 0.85, std({ color: 0x2a2530, roughness: 0.15, metalness: 0.5, envMapIntensity: 0.8 }), 0, 1.135, -8.12);
  box(8, 0.03, 0.02, ledMain, 0, 0.1, -7.785);
  box(8.3, 0.03, 0.02, ledMain, 0, 1.1, -7.69);
  const cocktailMats = ['#ff006e', '#ffbe0b', '#3a86ff', '#06d6a0'].map((c) => new THREE.MeshBasicMaterial({ color: c }));
  for (let i = 0; i < 9; i++) {
    cyl(0.035, 0.025, 0.1, cocktailMats[i % 4], -3.6 + i * 0.9 + rnd() * 0.3, 1.22, -8.0 + rnd() * 0.15);
  }
  const stoolX = [-3, -2, -1, 0, 1, 2, 3];
  for (const x of stoolX) place('barStool', x, -7.3, rnd() * Math.PI);
  neonSign('BAR', '#ff3d7f', 0, 3.55, -9.99, 3.2);
  rect(-4.3, -10, 4.3, -7.05);

  const barmen = [0, 1].map((i) => {
    const h = makeHuman({ rnd, outfit: 'Suit' });
    h.root.position.set(i ? 2 : -2, 0, -9.15);
    add(h.root);
    return { h, x: i ? 2 : -2, target: i ? 2 : -2, wait: 1 + rnd() * 3 };
  });
  for (const i of [0, 2, 3, 5]) {
    const h = makeHuman({ rnd });
    h.root.position.set(stoolX[i], 0, -7.3);
    h.root.rotation.y = Math.PI; // face au bar
    add(h.root);
    crowd.push({ h, mode: 'sit', seatY: 0.82 });
    place(rnd() < 0.5 ? 'milkshake' : 'sodaCan', stoolX[i] + 0.15, -7.95, 0, 1.17); // sa boisson sur le comptoir
  }

  // ---------- carré VIP (coin nord-ouest) ----------

  // tenues habillées, haut dans les tons du carré
  const vip = () => {
    const gender = rnd() < 0.5 ? 'men' : 'women';
    return makeHuman({ rnd, gender, outfit: gender === 'men' ? 'Suit' : pick(['Formal', 'Suit'], rnd()),
      top: pick(['#111111', '#ffffff', '#b5179e', '#d4a73a'], rnd()) });
  };

  const carpet = std({ color: 0x2a0f3d, roughness: 0.95, envMapIntensity: 0.1 });
  box(5.3, 0.14, 5.3, carpet, -7.25, 0.07, -7.25);
  const goldLed = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc24b).multiplyScalar(1.3) });
  box(0.04, 0.03, 5.3, goldLed, -4.6, 0.15, -7.25);
  box(5.3, 0.03, 0.04, goldLed, -7.25, 0.15, -4.6);
  const velvet = std({ color: 0x4b1d6b, roughness: 0.7, envMapIntensity: 0.25 });
  box(0.85, 0.42, 4.1, velvet, -9.35, 0.35, -7.45);
  box(0.25, 0.9, 4.1, velvet, -9.75, 0.6, -7.45);
  box(3.8, 0.42, 0.85, velvet, -7.0, 0.35, -9.35);
  box(3.8, 0.9, 0.25, velvet, -7.0, 0.6, -9.75);
  cyl(0.55, 0.45, 0.48, glossBlack, -7.5, 0.38, -7.5, scene, 32);
  cyl(0.13, 0.1, 0.22, chromeMat, -7.5, 0.73, -7.5, scene, 16);
  const champagne = new THREE.MeshStandardMaterial({ color: 0x1f4d2b, roughness: 0.1, metalness: 0.3 });
  for (const [dx, tilt] of [[-0.04, 0.25], [0.05, -0.2]]) {
    const b = new THREE.Mesh(bottleGeo, champagne);
    b.position.set(-7.5 + dx, 0.66, -7.5);
    b.rotation.z = tilt;
    b.scale.setScalar(1.1);
    add(b);
  }
  // cierge magique sur la bouteille (scintillement doux, pas de flash)
  const sparkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe08a).multiplyScalar(2.2) });
  const spark = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), sparkMat); // cœur du cierge (les étincelles : particles.js)
  spark.position.set(-7.4, 1.08, -7.5);
  add(spark);
  // potelets dorés et cordons
  const goldMat = std({ color: 0xd4a73a, roughness: 0.25, metalness: 1, envMapIntensity: 1 });
  const ropeMat = std({ color: 0x8b0a1e, roughness: 0.6 });
  const posts = [[-4.6, -9.8], [-4.6, -8.5], [-4.6, -7.2], [-4.6, -5.9], [-4.6, -4.6], [-5.9, -4.6], [-7.2, -4.6], null, [-8.6, -4.6], [-9.8, -4.6]];
  posts.forEach((p, i) => {
    if (!p) return;
    cyl(0.035, 0.05, 0.95, goldMat, p[0], 0.62, p[1], scene, 10);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), goldMat);
    ball.position.set(p[0], 1.12, p[1]);
    add(ball);
    const n = posts[i + 1];
    if (!n) return; // trou = entrée du carré VIP
    const len = Math.hypot(n[0] - p[0], n[1] - p[1]);
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, len, 8), ropeMat);
    rope.position.set((p[0] + n[0]) / 2, 0.92, (p[1] + n[1]) / 2);
    rope.rotation.set(Math.PI / 2, Math.atan2(n[0] - p[0], n[1] - p[1]), 0, 'YXZ');
    add(rope);
  });
  neonSign('VIP', '#ffc24b', -7.25, 3.55, -9.99, 2.4);
  rect(-4.75, -10, -4.45, -4.45);
  rect(-10, -4.75, -8.6, -4.45);
  rect(-7.2, -4.75, -4.45, -4.45);
  rect(-10, -10, -8.9, -5.35);
  rect(-8.95, -10, -5.05, -8.9);
  circle(-7.5, -7.5, 0.62);
  // de quoi grignoter sur la table, un lampadaire dans le coin
  place('cake', -7.8, -7.2, 0.4, 0.62); // c'est l'anniversaire de quelqu'un
  for (const [x, z] of [[-7.15, -7.7], [-7.3, -7.1], [-7.85, -7.75]]) place('soda', x, z, 0, 0.62);
  place('floorLamp', -4.95, -9.6, 0, 0.14);
  emitters.add({ x: -4.95, y: 0.14 + propSize('floorLamp').y * LAMP_PROPS.floorLamp[0], z: -9.6, color: LAMP_PROPS.floorLamp[1], intensity: 2.5, range: 5 }, 'club');
  for (const z of [-8.3, -7.2, -6.1]) {
    const h = vip();
    h.root.position.set(-9.25, 0, z);
    h.root.rotation.y = Math.PI / 2;
    add(h.root);
    crowd.push({ h, mode: 'sit', seatY: 0.56 });
  }
  for (const x of [-8.0, -6.7, -5.6]) {
    const h = vip();
    h.root.position.set(x, 0, -9.25);
    add(h.root);
    crowd.push({ h, mode: 'sit', seatY: 0.56 });
  }
  for (const [x, z] of [[-6.0, -6.4], [-5.5, -7.6]]) {
    const h = vip();
    h.root.position.set(x, 0.14, z);
    h.root.rotation.y = Math.atan2(-x, -z); // tourné vers le DJ
    add(h.root);
    crowd.push({ h, mode: 'dance', style: 'sway', power: 1 });
  }

  // ---------- pole dance ----------

  const poleDancers = POLES.map(([x, z], i) => {
    cyl(0.95, 1.0, 0.28, glossBlack, x, 0.14, z, scene, 40);
    const ringMat = led(1.3, 0.12 * (i + 1));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.97, 0.03, 6, 60), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, 0.28, z);
    add(ring);
    cyl(0.035, 0.035, 4.3, chromeMat, x, 0.28 + 2.15, z, scene, 12);
    cyl(0.25, 0.25, 0.08, darkMetalMat, x, 4.62, z);
    const topRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.02, 6, 32), ringMat);
    topRing.rotation.x = Math.PI / 2;
    topRing.position.set(x, 4.57, z);
    add(topRing);
    circle(x, z, 1.0);
    const h = makeHuman({ rnd, gender: 'women', shadow: false, outfit: pick(['Punk', 'Formal', 'Casual'], rnd()),
      top: pick(['#ff006e', '#f72585', '#4cc9f0', '#ffbe0b', '#ffffff'], rnd()) });
    add(h.root);
    return { h, x, z, speed: 0.7 + rnd() * 0.4 };
  });

  // ---------- mange-debout au bord de la piste ----------

  const DRINKS = ['milkshake', 'sodaCan', 'wine', 'soda'];
  for (const [x, z] of [[-9.3, -2.6], [-9.3, 3.6], [9.3, -3.6], [9.3, 3.6]]) {
    cyl(0.25, 0.28, 0.03, chromeMat, x, 0.015, z, scene, 24);   // pied
    cyl(0.035, 0.035, 1.02, chromeMat, x, 0.53, z, scene, 10);  // fût
    cyl(0.36, 0.36, 0.04, glossBlack, x, 1.06, z, scene, 32);   // plateau
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.012, 6, 40), ledSoft);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, 1.04, z);
    add(ring);
    for (let i = 0, n = 2 + Math.floor(rnd() * 2); i < n; i++) {
      const a = rnd() * Math.PI * 2, r = 0.1 + rnd() * 0.15;
      place(DRINKS[Math.floor(rnd() * DRINKS.length)], x + Math.cos(a) * r, z + Math.sin(a) * r, rnd() * 6, 1.08);
    }
    place('menu', x + 0.2, z - 0.12, Math.atan2(-x, -z), 1.08);
    circle(x, z, 0.4);
  }
  place('blender', 1.6, -8.3, 0.3, 1.17); // pour les cocktails
  place('blender', -2.4, -8.3, -0.2, 1.17);

  // ---------- plantes dans les coins ----------

  for (const [x, z, name] of [[5.0, -9.5, 'plantTall'], [9.35, -9.4, 'plantBig'], [9.35, 9.35, 'plantTall'], [-9.35, 9.35, 'plantBig']]) {
    place(name, x, z, rnd() * Math.PI * 2);
    circle(x, z, 0.45);
  }

  // ---------- foule sur la piste ----------

  const POLE_CLEAR = 1.5;
  function validSpot(x, z, others) {
    if (Math.abs(x) > 9.1 || Math.abs(z) > 9.1) return false;
    if (Math.hypot(x, z) < 3.9) return false;                        // DJ + enceintes
    if (z < -6.6 && Math.abs(x) < 4.7) return false;                 // bar
    if (x < -4.1 && z < -4.1) return false;                          // VIP
    if (POLES.some(([px, pz]) => Math.hypot(x - px, z - pz) < POLE_CLEAR)) return false;
    return !others.some((o) => Math.hypot(o.x - x, o.z - z) < 0.7);
  }
  const STYLES = DANCES.map(([k]) => k).filter((k) => k !== 'none');
  const styleWeights = { bounce: 4, sway: 4, handsup: 3, robot: 1, chicken: 1, disco: 2, helico: 0.6 };
  function randomStyle() {
    const total = STYLES.reduce((s, k) => s + styleWeights[k], 0);
    let r = rnd() * total;
    for (const k of STYLES) if ((r -= styleWeights[k]) <= 0) return k;
    return 'bounce';
  }
  const dancers = [];
  for (let tries = 0; dancers.length < 26 && tries < 4000; tries++) {
    const a = rnd() * Math.PI * 2, r = 4 + rnd() * 5.5;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!validSpot(x, z, dancers)) continue;
    const h = makeHuman({ rnd });
    add(h.root);
    const d = { h, x, z, style: randomStyle(), power: rnd() < 0.2 ? 2 : rnd() < 0.3 ? 0 : 1,
      wander: rnd() < 0.3, walking: false, target: null, timer: 4 + rnd() * 10, heading: Math.atan2(-x, -z) };
    dancers.push(d);
  }

  const particles = createClubParticles(scene, { jets: JETS, sparkler: [-7.4, 1.1, -7.5] });

  const turn = (from, to, k) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k;

  // ---------- animation ----------

  // Silence : après un court instant sans musique, plus personne ne danse et les platines s'arrêtent.
  let quietFor = 0, silent = true, spin = 0;
  const ledHsl = { h: 0, s: 0, l: 0 };

  return {
    /** Déclenche une montée (CO2, confettis) tout de suite. */
    drop: () => particles.drop(),
    obstacles,
    /** frustum : champ de la caméra ; les personnages hors champ ne sont pas animés (ils reprennent en revenant). */
    update({ t, dt, beat, lvl, mode, ledColor, frustum = null }) {
      // Hors champ, ni animation ni recalcul des matrices de son squelette (~85 objets par personnage, une soixantaine
      // de personnages : c'était le premier poste de calcul de chaque image).
      const seen = (h) => {
        const on = !frustum || frustum.intersectsSphere(viewSphere.set(h.root.getWorldPosition(viewPos), 1.8));
        h.root.matrixWorldAutoUpdate = on;
        return on;
      };
      quietFor = lvl < 0.03 ? quietFor + dt : 0;
      if (quietFor > 0.6) silent = true;
      if (lvl > 0.05) silent = false;
      const kick = Math.exp(-(beat - Math.floor(beat)) * 5); // impulsion sur chaque temps
      const off = mode === 'off';
      ledColor.getHSL(ledHsl);
      for (const { m, k, hue } of leds) {
        if (mode === 'rainbow') m.color.setHSL((t * 0.08 + hue) % 1, 0.9, 0.5);
        else if (hue) m.color.setHSL((ledHsl.h + hue) % 1, Math.max(0.6, ledHsl.s), 0.55);
        else m.color.copy(ledColor);
        m.color.multiplyScalar(off ? 0.06 * k : (0.45 + lvl * 1.2) * k);
      }
      for (const d of drivers) d.moving.position.z = lvl * d.throw * (0.35 + 0.65 * kick); // les membranes cognent sur le temps
      spin += ((silent ? 0 : 3.5) - spin) * Math.min(1, dt * 2); // les disques ralentissent puis s'arrêtent
      for (const s of spinners) s.rotation.y -= dt * spin;
      for (const v of vu) {
        const target = Math.min(1, lvl * (0.5 + 0.5 * Math.abs(Math.sin(t * v.f + v.p))) * 1.4) + 0.04;
        v.v += (target - v.v) * Math.min(1, dt * (target > v.v ? 25 : 6));
        v.bar.scale.y = v.v;
      }
      spark.scale.setScalar(0.75 + 0.25 * Math.sin(t * 9) * Math.sin(t * 5.3));

      particles.update({ dt, lvl, beat, silent });
      if (seen(dj)) animate(dj, silent ? 'idle' : 'dj', { t, beat, lvl });

      for (const b of barmen) {
        if (b.wait > 0) {
          b.wait -= dt;
          b.h.root.rotation.y = 0;
          if (seen(b.h)) animate(b.h, 'bartender', { t, beat, lvl });
          if (b.wait <= 0) b.target = -3.4 + rnd() * 6.8;
        } else {
          const dx = b.target - b.x;
          b.x += Math.sign(dx) * Math.min(Math.abs(dx), dt * 0.9);
          b.h.root.position.x = b.x;
          b.h.root.rotation.y = dx > 0 ? Math.PI / 2 : -Math.PI / 2;
          if (seen(b.h)) animate(b.h, 'walk', { t, beat, lvl });
          if (Math.abs(dx) < 0.02) b.wait = 1.5 + rnd() * 3;
        }
      }

      for (const p of poleDancers) {
        p.a = (p.a ?? 0) + (silent ? 0 : dt * p.speed);
        const a = silent ? Math.PI / 2 : p.a; // au repos : debout devant la barre, côté salle
        const y = silent ? 0.28 : 0.28 + 0.15 + 0.9 * (0.5 + 0.5 * Math.sin(t * 0.55 + p.speed * 9));
        const pos = p.h.root.position, k = Math.min(1, dt * 3);
        pos.set(pos.x + (p.x + Math.cos(a) * (silent ? 0.45 : 0.3) - pos.x) * k, pos.y + (y - pos.y) * k, pos.z + (p.z + Math.sin(a) * (silent ? 0.45 : 0.3) - pos.z) * k);
        p.h.root.rotation.y = silent ? 0 : -a;
        if (seen(p.h)) animate(p.h, silent ? 'idle' : 'pole', { t, beat, lvl });
      }

      for (const c of crowd) if (seen(c.h)) animate(c.h, silent && c.mode === 'dance' ? 'idle' : c.mode, { t, beat, lvl, style: c.style, power: c.power, seatY: c.seatY });

      for (const d of dancers) {
        if (d.wander) {
          d.timer -= dt;
          if (!d.walking && d.timer <= 0) {
            for (let i = 0; i < 20; i++) {
              const x = d.x + (rnd() - 0.5) * 7, z = d.z + (rnd() - 0.5) * 7;
              if (validSpot(x, z, dancers.filter((o) => o !== d))) { d.target = [x, z]; d.walking = true; break; }
            }
            if (!d.walking) d.timer = 3;
          }
          if (d.walking) {
            const dx = d.target[0] - d.x, dz = d.target[1] - d.z, dist = Math.hypot(dx, dz);
            if (dist < 0.05) {
              d.walking = false;
              d.timer = 6 + rnd() * 10;
              d.style = randomStyle();
            } else {
              const st = Math.min(dist, dt * 0.9);
              d.x += (dx / dist) * st;
              d.z += (dz / dist) * st;
              d.heading = turn(d.heading, Math.atan2(dx, dz), Math.min(1, dt * 8));
            }
          }
        }
        if (!d.walking) d.heading = turn(d.heading, Math.atan2(-d.x, -d.z), Math.min(1, dt * 3)); // face au DJ
        d.h.root.position.set(d.x, 0, d.z);
        d.h.root.rotation.y = d.heading;
        if (seen(d.h)) animate(d.h, d.walking ? 'walk' : silent ? 'idle' : 'dance', { t, beat, lvl, style: d.style, power: d.power });
      }
    },
  };
}
