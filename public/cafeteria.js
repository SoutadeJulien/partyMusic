// Cafétéria : une pièce à part au sud du hall (CAFETERIA, shared.js), qu'on rejoint par une porte du hall.
// Cloisons vitrées côté hall et côté jardin (une baie ouvre sur la terrasse), murets bas au sud et à l'ouest
// (la caméra regarde depuis le sud). Sol en tomettes, long comptoir avec café et frigos contre le mur ouest,
// 8 tables rondes de 4 places où l'on peut s'asseoir (CAFETERIA_SEATS), deux mange-debout, suspensions.
import * as THREE from './vendor/three/three.module.min.js';
import { prop, propSize } from './props.js';
import { CAFETERIA } from './shared.js';
import { emitters, setAmbientZone } from './lighting.js';

const GLOW = 0.3;
const { x0, x1, z0, z1, hallDoor, gardenDoor } = CAFETERIA;
const TABLES = [15.5, 19.2, 22.9, 26.6].flatMap((x) => [14.6, 20.2].map((z) => ({ x, z })));
const HIGH_TABLES = [{ x: 28.4, z: 12.3 }, { x: 28.4, z: 22.2 }];
const COUNTER = { x: 10.75, z0: 12.5, n: 7, y: 0.98 }; // éléments de 1 m le long du mur ouest, plan de travail à 0,98 m

function tiles() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    g.fillStyle = `hsl(${16 + Math.random() * 6},${45 + Math.random() * 10}%,${44 + Math.random() * 8}%)`;
    g.fillRect(x * 64 + 1, y * 64 + 1, 62, 62);
  }
  g.strokeStyle = '#e8ddd0';
  g.lineWidth = 2;
  for (const v of [0, 64, 128]) { g.beginPath(); g.moveTo(v, 0); g.lineTo(v, 128); g.moveTo(0, v); g.lineTo(128, v); g.stroke(); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Enseigne « Cafétéria » : texte clair sur fond sombre, liseré chaud. */
function sign(w, h) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = Math.round((1024 * h) / w);
  const g = c.getContext('2d');
  g.fillStyle = '#2a1d16';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#ffb347';
  g.lineWidth = c.height * 0.06;
  g.strokeRect(c.height * 0.08, c.height * 0.08, c.width - c.height * 0.16, c.height - c.height * 0.16);
  g.fillStyle = '#fff3e0';
  g.font = `700 ${Math.round(c.height * 0.5)}px Georgia, serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('Cafétéria', c.width / 2, c.height * 0.54, c.width * 0.86);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
  m.material.color.setScalar(0.8); // sous le seuil du halo
  return m;
}

/**
 * @param {THREE.Scene} scene
 * @param {object} k  { lit(color, k), rect(x0, z0, x1, z1), circle(x, z, r), addSeat(x, z, heading, info),
 *                    glassWall(x0, z0, x1, z1) (cloison vitrée avec son obstacle), wallMat (muret) }
 */
export function buildCafeteria(scene, { lit, rect, circle, addSeat, glassWall, wallMat }) {
  const place = (name, x, z, ry = 0, y = 0) => {
    const o = prop(name, { glow: GLOW, shadow: y === 0 });
    o.position.set(x, y, z);
    o.rotation.y = ry;
    scene.add(o);
    return o;
  };
  const box = (w, h, d, material, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    scene.add(m);
    return m;
  };

  // ---------- murs : vitres côté hall (porte) et côté jardin (baie), murets bas au sud et à l'ouest ----------
  glassWall(x0, z0, hallDoor[0], z0);
  glassWall(hallDoor[1], z0, x1, z0);
  glassWall(x1, z0, x1, gardenDoor[0]);
  glassWall(x1, gardenDoor[1], x1, z1);
  box(0.3, 0.9, z1 - z0, wallMat, x0, 0.45, (z0 + z1) / 2);
  rect(x0 - 0.15, z0, x0 + 0.15, z1);
  box(x1 - x0 + 0.3, 0.9, 0.3, wallMat, (x0 + x1) / 2, 0.45, z1);
  rect(x0, z1 - 0.15, x1, z1 + 0.15);

  // enseigne au-dessus de la porte du hall, lisible des deux côtés
  const s = sign(2.6, 0.5);
  s.position.set((hallDoor[0] + hallDoor[1]) / 2, 2.25, z0 - 0.04);
  s.rotation.y = Math.PI;
  const back = s.clone();
  back.position.z = z0 + 0.04;
  back.rotation.y = 0;
  scene.add(s, back);

  // ---------- sol en tomettes ----------
  const tex = tiles();
  const W = x1 - x0 - 0.3, D = z1 - z0 - 0.3;
  tex.repeat.set(W / 1.2, D / 1.2);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshLambertMaterial({
    map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((x0 + x1) / 2, 0.006, (z0 + z1) / 2);
  scene.add(floor);

  // ---------- comptoir le long du mur ouest, tourné vers la salle : cafés, micro-ondes, viennoiseries ; frigos ----------
  for (let i = 0; i < COUNTER.n; i++) place('kitchenBar', COUNTER.x, COUNTER.z0 + i, Math.PI / 2);
  const on = (name, dz, ry = Math.PI / 2, dx = 0) => place(name, COUNTER.x + dx, COUNTER.z0 + dz, ry, COUNTER.y);
  on('coffeeMachine', 0); on('coffeeJar', 0.35, 0); on('coffeeMachine', 1.2); on('microwave', 2.5);
  for (const [name, dz, ry] of [['croissant', 3.6, 0.4], ['donuts', 3.95, 0], ['cupcakeCherry', 4.3, 0], ['croissant', 4.5, 2.2],
    ['cake', 5.3, 0], ['donuts', 5.9, 0.6], ['cookie', 6.2, 1]]) on(name, dz, ry);
  place('fridgeLarge', 10.75, COUNTER.z0 + COUNTER.n + 0.15, Math.PI / 2);
  place('fridgeLarge', 10.75, COUNTER.z0 + COUNTER.n + 1.25, Math.PI / 2);
  rect(x0, COUNTER.z0 - 0.55, 11.3, COUNTER.z0 + COUNTER.n + 1.8);

  // ---------- mange-debout et tabourets hauts ----------
  for (const t of HIGH_TABLES) {
    place('barTable', t.x, t.z);
    for (const [dx, dz] of [[-0.55, 0], [0.55, 0], [0, -0.62], [0, 0.62]]) place('highStool', t.x + dx, t.z + dz, dx * 3 + dz);
    place('sodaCan', t.x + 0.15, t.z, 0, 1.0);
    place('milkshake', t.x - 0.12, t.z + 0.05, 0, 1.0);
    circle(t.x, t.z, 0.55);
  }

  // ---------- tables rondes de 4 places (on s'assied face à la table) ----------
  const tableTop = propSize('tableRound').y;
  const snacks = ['croissant', 'donuts', 'sodaCan', 'apple', 'cookie', 'milkshake', 'cupcakeCherry'];
  TABLES.forEach(({ x, z }, i) => {
    place('tableRound', x, z);
    circle(x, z, 0.68);
    for (const [dx, dz, heading] of [[0, -0.95, 0], [0, 0.95, Math.PI], [-0.95, 0, Math.PI / 2], [0.95, 0, -Math.PI / 2]]) {
      place('chairRounded', x + dx, z + dz, heading);
      addSeat(x + dx + Math.sin(heading) * 0.12, z + dz + Math.cos(heading) * 0.12, heading, { place: 'Cafétéria', pose: 'table', seatY: 0.5 });
    }
    for (let j = 0; j < 2; j++) place(snacks[(i * 2 + j) % snacks.length], x + (j ? 0.18 : -0.2), z + (j ? -0.1 : 0.15), i + j, tableTop);
  });

  // ---------- suspensions : fil, abat-jour, ampoule (lumineuse, avec halo) ----------
  const shade = lit('#1f2226', 0.08), cord = lit('#111111', 0);
  shade.side = THREE.DoubleSide;
  const bulb = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffcf8a').multiplyScalar(1.8) });
  const shadeGeo = new THREE.ConeGeometry(0.28, 0.22, 20, 1, true), bulbGeo = new THREE.SphereGeometry(0.07, 12, 8);
  for (const { x, z } of [...TABLES, ...HIGH_TABLES]) {
    box(0.015, 1.6, 0.015, cord, x, 3.25, z);
    const cone = new THREE.Mesh(shadeGeo, shade);
    cone.position.set(x, 2.38, z);
    const b = new THREE.Mesh(bulbGeo, bulb);
    b.position.set(x, 2.27, z);
    scene.add(cone, b);
    emitters.add({ x, y: 2.2, z, color: '#ffcf8a', intensity: 4, range: 5.5, near: 0.12 }, 'cafeteria');
  }
  // ambiance tamisée : ce sont les suspensions qui éclairent les tables
  setAmbientZone('cafeteria', { x0: CAFETERIA.x0, z0: CAFETERIA.z0, x1: CAFETERIA.x1, z1: CAFETERIA.z1 }, 0.45);

  // ---------- plantes ----------
  for (const [name, x, z] of [['plantTall', 29.5, 23.5], ['plantBig', 29.5, 10.9], ['plantBush', 10.9, 23.4], ['plantTall', 21.0, 23.5], ['plantBush', 13.8, 10.9]]) {
    place(name, x, z, x + z);
    circle(x, z, 0.4);
  }
}
