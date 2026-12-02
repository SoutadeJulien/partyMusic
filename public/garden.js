// Jardin en L (GARDEN, shared.js) : à l'est de l'open space (on y entre par le bout du couloir central), et au sud
// des box et de la cafétéria (dont la baie ouvre sur une terrasse en bois).
//   - grande fontaine sur une place ronde, bancs autour ;
//   - bassin aux nénuphars au nord-est ;
//   - aire de pique-nique (deux tables de 6) au sud ;
//   - terrasse de la cafétéria (trois tables de 4) ;
//   - allées en pierre éclairées (lampadaires, guirlandes), bancs le long de l'allée sud ;
//   - une quarantaine d'arbres, massifs de fleurs le long de la façade, haies tout autour.
// Places assises : GARDEN_SEATS. Arbres, fleurs et ampoules sont instanciés : une commande de dessin par sorte.
import * as THREE from './vendor/three/three.module.min.js';
import { prop, propSize } from './props.js';
import { GARDEN, CAFETERIA } from './shared.js';
import { emitters, setAmbientZone, glowAtNight } from './lighting.js';

const GLOW = 0.3;
const { x0: GX0, x1: GX1, z1: GZ1, door: DOOR } = GARDEN;
const PLAZA = { x: 66, z: 0, inner: 3, outer: 4.8, fountain: 2.3 };
const POND = { x: 73.5, z: -5.5, rx: 3.6, rz: 2.6 };
const SOUTH_PATH_Z = (CAFETERIA.gardenDoor[0] + CAFETERIA.gardenDoor[1]) / 2; // allée sud, dans l'axe de la baie
const TERRACE = { x0: CAFETERIA.x1 + 0.15, x1: 37, z0: 11.4, z1: 22.8 };
const PICNIC = [{ x: 57, z: 24.5 }, { x: 62.5, z: 24.5 }];
const PATH_W = 2.4;
const LAMP_H = 2.6;

// ---------- textures et matériaux ----------

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
const grass = canvasTexture(128, (g, s) => {
  g.fillStyle = '#3f7a35';
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = `hsl(${95 + Math.random() * 25},${40 + Math.random() * 20}%,${22 + Math.random() * 18}%)`;
    g.fillRect(Math.random() * s, Math.random() * s, 1.5, 3);
  }
});
const stone = canvasTexture(128, (g, s) => {
  g.fillStyle = '#8d8478';
  g.fillRect(0, 0, s, s);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    g.fillStyle = `hsl(35,${8 + Math.random() * 6}%,${52 + Math.random() * 12}%)`;
    g.fillRect(c * 32 + 2 + (r % 2) * 8, r * 32 + 2, 28, 28);
  }
});
const planks = canvasTexture(128, (g, s) => {
  g.fillStyle = '#7a5232';
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = `hsl(28,${35 + Math.random() * 10}%,${30 + Math.random() * 8}%)`;
    g.fillRect(0, i * 32 + 1, s, 30);
  }
});
/** Sol plat (texture répétée tous les `meters` m), juste au-dessus du sol extérieur ; `y` départage les superpositions. */
function flatMaterial(tex, w, d, meters, brightness) {
  const t = tex.clone();
  t.needsUpdate = true;
  t.repeat.set(w / meters, d / meters);
  return new THREE.MeshLambertMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: brightness,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
}
/** Matériau dont la lueur suit la couleur de chaque instance (arbres, fleurs), comme les objets de props.js. */
function tinted(glow, o = {}) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, ...o });
  m.emissive.setScalar(glow);
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= diffuseColor.rgb;');
  };
  m.customProgramCacheKey = () => 'garden-tinted';
  return m;
}

/**
 * @param {THREE.Scene} scene
 * @param {object} k  { lit(color, k), rect(x0, z0, x1, z1), circle(x, z, r), addSeat(x, z, heading, info) }
 */
export function buildGarden(scene, { lit, rect, circle, addSeat }) {
  const add = (m, x, y, z) => { m.position.set(x, y, z); scene.add(m); return m; };
  const box = (w, h, d, material, x, y, z, ry = 0) => { const m = add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material), x, y, z); m.rotation.y = ry; return m; };
  const place = (name, x, z, ry = 0, y = 0) => { const o = prop(name, { glow: GLOW, shadow: y === 0 }); o.rotation.y = ry; return add(o, x, y, z); };
  const ground = (tex, x0, z0, x1, z1, meters, brightness, y) => {
    const m = add(new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), flatMaterial(tex, x1 - x0, z1 - z0, meters, brightness)), (x0 + x1) / 2, y, (z0 + z1) / 2);
    m.rotation.x = -Math.PI / 2;
    return m;
  };
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const zones = []; // endroits sans arbre : allées, place, bassin, terrasse, pique-nique (avec marge)
  const keepClear = (x0, z0, x1, z1) => zones.push([x0, z0, x1, z1]);

  // ---------- pelouse (en L) ----------
  ground(grass, GX0, -10, GX1, GZ1, 2, 0.22, 0.004);                  // à l'est de l'open space
  ground(grass, CAFETERIA.x1, CAFETERIA.z0, GX0, GZ1, 2, 0.22, 0.004); // au sud des box
  ground(grass, CAFETERIA.x0, CAFETERIA.z1, CAFETERIA.x1, GZ1, 2, 0.22, 0.004); // au sud de la cafétéria

  // ---------- allées : de la porte du couloir à la place, de la place à la terrasse ----------
  ground(stone, GX0, -PATH_W / 2, PLAZA.x - PLAZA.outer + 0.3, PATH_W / 2, 1.2, 0.2, 0.008);
  keepClear(GX0, -PATH_W, PLAZA.x, PATH_W);
  ground(stone, PLAZA.x - PATH_W / 2, PLAZA.outer - 0.3, PLAZA.x + PATH_W / 2, SOUTH_PATH_Z + PATH_W / 2, 1.2, 0.2, 0.008);
  ground(stone, TERRACE.x1, SOUTH_PATH_Z - PATH_W / 2, PLAZA.x + PATH_W / 2, SOUTH_PATH_Z + PATH_W / 2, 1.2, 0.2, 0.009);
  keepClear(PLAZA.x - PATH_W, 0, PLAZA.x + PATH_W, SOUTH_PATH_Z + PATH_W);
  keepClear(TERRACE.x0, SOUTH_PATH_Z - PATH_W - 1.4, PLAZA.x + PATH_W, SOUTH_PATH_Z + PATH_W + 1.4);
  // place ronde
  const ringTex = stone.clone();
  ringTex.needsUpdate = true;
  ringTex.repeat.set(5, 5);
  const ring = add(new THREE.Mesh(new THREE.CircleGeometry(PLAZA.outer, 56), new THREE.MeshLambertMaterial({ map: ringTex, emissive: 0xffffff, emissiveMap: ringTex,
    emissiveIntensity: 0.2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })), PLAZA.x, 0.01, PLAZA.z);
  ring.rotation.x = -Math.PI / 2;
  keepClear(PLAZA.x - PLAZA.outer - 3, PLAZA.z - PLAZA.outer - 3, PLAZA.x + PLAZA.outer + 3, PLAZA.z + PLAZA.outer + 3);

  // ---------- fontaine ----------
  const stoneMat = lit('#9a9286', 0.25);
  const water = new THREE.MeshStandardMaterial({ color: 0x3a86c8, emissive: 0x1d4f7a, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.9 });
  const F = PLAZA.fountain;
  add(new THREE.Mesh(new THREE.CylinderGeometry(F, F + 0.1, 0.55, 48), stoneMat), PLAZA.x, 0.27, PLAZA.z);
  add(new THREE.Mesh(new THREE.CylinderGeometry(F - 0.15, F - 0.15, 0.04, 48), water), PLAZA.x, 0.5, PLAZA.z);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 1.3, 16), stoneMat), PLAZA.x, 1.05, PLAZA.z);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.35, 0.24, 28), stoneMat), PLAZA.x, 1.75, PLAZA.z);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.03, 28), water), PLAZA.x, 1.86, PLAZA.z);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.5, 12), stoneMat), PLAZA.x, 2.1, PLAZA.z);
  const jet = new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.45, depthWrite: false });
  add(new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.7, 12, 1, true), jet), PLAZA.x, 2.7, PLAZA.z);
  circle(PLAZA.x, PLAZA.z, F + 0.15);

  // ---------- bassin aux nénuphars ----------
  const pondRim = add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.25, 40), stoneMat), POND.x, 0.12, POND.z);
  pondRim.scale.set(POND.rx + 0.3, 1, POND.rz + 0.3);
  const pondWater = add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.04, 40), water), POND.x, 0.24, POND.z);
  pondWater.scale.set(POND.rx, 1, POND.rz);
  const pads = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 10), lit('#3f8f3a', 0.3), 9);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3();
  for (let i = 0; i < 9; i++) {
    const a = rnd() * Math.PI * 2, r = 0.3 + rnd() * 0.6;
    pads.setMatrixAt(i, m4.compose(new THREE.Vector3(POND.x + Math.cos(a) * r * POND.rx, 0.27, POND.z + Math.sin(a) * r * POND.rz), q.identity(), s.setScalar(0.7 + rnd() * 0.6)));
  }
  scene.add(pads);
  for (let i = 0; i < 5; i++) { // fleurs de nénuphar
    const a = rnd() * Math.PI * 2, r = 0.3 + rnd() * 0.5;
    add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 0), lit('#ffb3d1', 0.45)), POND.x + Math.cos(a) * r * POND.rx, 0.32, POND.z + Math.sin(a) * r * POND.rz);
  }
  circle(POND.x - POND.rx / 2, POND.z, POND.rz + 0.3);
  circle(POND.x + POND.rx / 2, POND.z, POND.rz + 0.3);
  keepClear(POND.x - POND.rx - 2, POND.z - POND.rz - 2, POND.x + POND.rx + 2, POND.z + POND.rz + 2);

  // ---------- bancs (2 places chacun) ----------
  const wood = lit('#8a5a34', 0.25), iron = lit('#2a2c31', 0.1);
  /** Banc tourné vers `heading` (0 = vers +Z), centré en (bx, bz). */
  function bench(bx, bz, heading) {
    const fx = Math.sin(heading), fz = Math.cos(heading); // devant le banc
    const sx = Math.cos(heading), sz = -Math.sin(heading); // le long du banc
    box(1.6, 0.06, 0.45, wood, bx, 0.45, bz, heading);
    box(1.6, 0.35, 0.05, wood, bx - fx * 0.22, 0.75, bz - fz * 0.22, heading);
    for (const d of [-0.65, 0.65]) box(0.06, 0.45, 0.4, iron, bx + sx * d, 0.22, bz + sz * d, heading);
    for (const d of [-0.4, 0.4]) {
      addSeat(bx + sx * d + fx * 0.08, bz + sz * d + fz * 0.08, heading, { place: 'Jardin', pose: 'rest', seatY: 0.47 });
      circle(bx + sx * d - fx * 0.05, bz + sz * d - fz * 0.05, 0.36);
    }
  }
  for (const a of [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4]) { // autour de la fontaine
    const bx = PLAZA.x + Math.cos(a) * (PLAZA.outer + 1.1), bz = PLAZA.z + Math.sin(a) * (PLAZA.outer + 1.1);
    bench(bx, bz, Math.atan2(PLAZA.x - bx, PLAZA.z - bz));
  }
  for (const x of [42, 49]) { // le long de l'allée sud, face à face
    bench(x, SOUTH_PATH_Z - PATH_W / 2 - 0.8, 0);
    bench(x, SOUTH_PATH_Z + PATH_W / 2 + 0.8, Math.PI);
  }

  // ---------- aire de pique-nique : tables de 6 (3 places de chaque côté) ----------
  for (const { x, z } of PICNIC) {
    box(2.0, 0.06, 0.8, wood, x, 0.75, z);
    for (const dx of [-0.8, 0.8]) box(0.08, 0.72, 0.7, wood, x + dx, 0.36, z);
    for (const side of [-1, 1]) {
      box(2.0, 0.05, 0.32, wood, x, 0.45, z + side * 0.72);
      for (const dx of [-0.8, 0.8]) box(0.06, 0.43, 0.06, iron, x + dx, 0.22, z + side * 0.72);
      const heading = side < 0 ? 0 : Math.PI; // vers la table
      for (const dx of [-0.65, 0, 0.65]) addSeat(x + dx, z + side * 0.62, heading, { place: 'Jardin', pose: 'table', seatY: 0.47 });
    }
    rect(x - 1.05, z - 0.42, x + 1.05, z + 0.42);
    place('apple', x - 0.3, z, 0, 0.78);
    place('sodaCan', x + 0.4, z + 0.1, 0, 0.78);
    keepClear(x - 3, z - 3, x + 3, z + 3);
  }

  // ---------- terrasse de la cafétéria : plancher, tables de 4 ----------
  ground(planks, TERRACE.x0, TERRACE.z0, TERRACE.x1, TERRACE.z1, 1.6, 0.22, 0.012);
  keepClear(TERRACE.x0 - 1, TERRACE.z0 - 1, TERRACE.x1 + 1, TERRACE.z1 + 1);
  for (const [x, z] of [[33.0, 13.4], [35.6, 13.4], [34.3, 21.0]]) {
    place('tableRound', x, z);
    circle(x, z, 0.68);
    for (const [dx, dz, heading] of [[0, -0.95, 0], [0, 0.95, Math.PI], [-0.95, 0, Math.PI / 2], [0.95, 0, -Math.PI / 2]]) {
      place('chairWoodA', x + dx, z + dz, heading);
      addSeat(x + dx + Math.sin(heading) * 0.12, z + dz + Math.cos(heading) * 0.12, heading, { place: 'Terrasse', pose: 'table', seatY: 0.5 });
    }
    place('sodaCan', x + 0.1, z, 0, propSize('tableRound').y);
  }

  // ---------- massifs de fleurs le long de la façade, de part et d'autre de la porte ----------
  const soil = lit('#4a3426', 0.15);
  const FLOWER_COLORS = ['#ff4f81', '#ffd43b', '#b44dff', '#ff7a45', '#ffffff', '#4dabff'];
  const beds = [[GX0 + 0.15, -9.3, GX0 + 1.35, -DOOR - 0.9], [GX0 + 0.15, DOOR + 0.9, GX0 + 1.35, 9.3],
    [PLAZA.x - 1.2, -9.3, PLAZA.x + 6, -8.1], [TERRACE.x1 + 1, 25.5, TERRACE.x1 + 9, 26.7]];
  const per = 70;
  const flowers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.075, 0), tinted(0.45), beds.length * per);
  const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.012, 0.012, 0.25, 4), lit('#2f6b2a', 0.2), beds.length * per);
  let n = 0;
  for (const [bx0, bz0, bx1, bz1] of beds) {
    box(bx1 - bx0, 0.18, bz1 - bz0, soil, (bx0 + bx1) / 2, 0.09, (bz0 + bz1) / 2);
    rect(bx0, bz0, bx1, bz1);
    keepClear(bx0 - 1, bz0 - 1, bx1 + 1, bz1 + 1);
    for (let i = 0; i < per; i++, n++) {
      const x = bx0 + 0.15 + rnd() * (bx1 - bx0 - 0.3), z = bz0 + 0.15 + rnd() * (bz1 - bz0 - 0.3), h = 0.3 + rnd() * 0.15;
      stems.setMatrixAt(n, m4.compose(new THREE.Vector3(x, 0.18 + h / 2 - 0.05, z), q.identity(), s.set(1, h / 0.25, 1)));
      flowers.setMatrixAt(n, m4.compose(new THREE.Vector3(x, 0.18 + h, z), q.identity(), s.set(1, 0.8, 1)));
      flowers.setColorAt(n, new THREE.Color(FLOWER_COLORS[Math.floor(rnd() * FLOWER_COLORS.length)]));
    }
  }
  scene.add(flowers, stems);

  // ---------- haies autour ----------
  const hedge = lit('#2f6b2a', 0.2, { flatShading: true });
  const hedgeRun = (x0, z0, x1, z1) => {
    const w = Math.max(0.6, x1 - x0), d = Math.max(0.6, z1 - z0);
    box(w, 1.1, d, hedge, (x0 + x1) / 2, 0.55, (z0 + z1) / 2);
    rect(x0, z0, x0 + w, z0 + d);
  };
  hedgeRun(GX0, -10, GX1, -9.4);                       // nord
  hedgeRun(GX1 - 0.6, -10, GX1, GZ1);                  // est
  hedgeRun(CAFETERIA.x0, GZ1 - 0.6, GX1, GZ1);         // sud
  hedgeRun(CAFETERIA.x0 - 0.3, CAFETERIA.z1, CAFETERIA.x0 + 0.3, GZ1); // ouest, au sud de la cafétéria
  keepClear(CAFETERIA.x0 - 2, 10, CAFETERIA.x1 + 0.5, CAFETERIA.z1 + 0.5); // la cafétéria elle-même
  keepClear(GX0 - 30, -10, GX0 + 0.5, 10.5); // l'open space

  // ---------- lampadaires et guirlandes ----------
  const bulbMat = glowAtNight(new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd59a').multiplyScalar(1.8) }));
  const bulbGeo = new THREE.SphereGeometry(0.14, 14, 10), poleGeo = new THREE.BoxGeometry(0.08, LAMP_H, 0.08);
  const lamps = [
    [54.5, -1.6], [54.5, 1.6], [60, -1.6], [60, 1.6],                                   // allée de la porte
    [PLAZA.x - PLAZA.outer - 0.4, -2.5], [PLAZA.x + PLAZA.outer + 0.4, 0], [PLAZA.x, -PLAZA.outer - 0.4], // place
    [PLAZA.x - 1.6, 9], [PLAZA.x + 1.6, 9],                                             // allée vers le sud
    ...[40, 45.5, 52, 58].map((x, i) => [x, SOUTH_PATH_Z + (i % 2 ? 1.6 : -1.6)]),      // allée sud
    [TERRACE.x0 + 0.5, TERRACE.z0 + 0.4], [TERRACE.x1 - 0.4, TERRACE.z0 + 0.4], [TERRACE.x0 + 0.5, TERRACE.z1 - 0.4], [TERRACE.x1 - 0.4, TERRACE.z1 - 0.4], // terrasse
    [PICNIC[0].x - 2.5, PICNIC[0].z - 1.5], [PICNIC[1].x + 2.5, PICNIC[1].z - 1.5],    // pique-nique
  ];
  for (const [x, z] of lamps) {
    add(new THREE.Mesh(poleGeo, iron), x, LAMP_H / 2, z);
    add(new THREE.Mesh(bulbGeo, bulbMat), x, LAMP_H + 0.08, z);
    circle(x, z, 0.15);
    emitters.add({ x, y: LAMP_H - 0.1, z, color: '#ffd59a', intensity: 14, range: 12, near: 0.2 }, 'garden');
  }
  const strings = [[0, 2], [1, 3], [2, 4], [3, 4], [4, 6], [6, 5], [5, 8], [4, 7], // allée de la porte et place
    [13, 15], [14, 16], [13, 14], [15, 16]]; // terrasse
  const PER = 14;
  const fairy = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 8, 6), glowAtNight(new THREE.MeshBasicMaterial({ color: 0xffffff })), strings.length * PER);
  const warm = ['#ffd59a', '#ff9f6b', '#fff1c1', '#ffb3d1'].map((c) => new THREE.Color(c).multiplyScalar(1.6));
  strings.forEach(([a, b], si) => {
    const [ax, az] = lamps[a], [bx, bz] = lamps[b];
    // la guirlande éclaire un peu sous elle (une source au milieu, chaude)
    emitters.add({ x: (ax + bx) / 2, y: LAMP_H - 0.6, z: (az + bz) / 2, color: '#ffc58a', intensity: 3.5, range: 6, near: 0.1 }, 'garden');
    for (let i = 0; i < PER; i++) {
      const t = (i + 0.5) / PER;
      const y = LAMP_H - 0.05 - Math.sin(t * Math.PI) * 0.55; // le fil pend entre les deux poteaux
      fairy.setMatrixAt(si * PER + i, m4.makeTranslation(ax + (bx - ax) * t, y, az + (bz - az) * t));
      fairy.setColorAt(si * PER + i, warm[i % warm.length]);
    }
  });
  scene.add(fairy);
  // nuit au jardin : la lueur propre et le ciel baissent, les lampadaires et les guirlandes éclairent les allées
  const NIGHT = 0.22;
  setAmbientZone('garden-east', { x0: GX0, z0: -12, x1: GX1 + 30, z1: GZ1 + 30 }, NIGHT);
  setAmbientZone('garden-south', { x0: CAFETERIA.x1, z0: CAFETERIA.z0 + 0.1, x1: GX0, z1: GZ1 + 30 }, NIGHT);
  setAmbientZone('garden-cafe', { x0: CAFETERIA.x0 - 30, z0: CAFETERIA.z1 + 0.1, x1: CAFETERIA.x1, z1: GZ1 + 30 }, NIGHT);

  // ---------- pots à l'entrée ----------
  for (const z of [-2.1, 2.1]) { place('plantTall', GX0 + 0.55, z, z); circle(GX0 + 0.55, z, 0.35); }

  // ---------- arbres : semés au hasard hors des allées et des places, espacés ----------
  const trees = [];
  const free = (x, z) => !zones.some(([a, b, c, d]) => x > a - 1.2 && x < c + 1.2 && z > b - 1.2 && z < d + 1.2)
    && trees.every(([tx, tz]) => Math.hypot(tx - x, tz - z) > 3.2);
  const areas = [[GX0, -10, GX1, GZ1], [CAFETERIA.x1, CAFETERIA.z0, GX0, GZ1], [CAFETERIA.x0, CAFETERIA.z1, CAFETERIA.x1, GZ1]];
  for (let tries = 0; tries < 4000 && trees.length < 46; tries++) {
    const [a, b, c, d] = areas[Math.floor(rnd() * areas.length)];
    const x = a + 1.4 + rnd() * (c - a - 2.8), z = b + 1.4 + rnd() * (d - b - 2.8);
    if (free(x, z)) trees.push([x, z]);
  }
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.13, 0.2, 1.8, 7), lit('#5a3b22', 0.2), trees.length);
  const leaves = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), tinted(0.3, { flatShading: true }), trees.length * 2);
  trees.forEach(([x, z], i) => {
    const h = 0.85 + rnd() * 0.45;
    trunks.setMatrixAt(i, m4.compose(new THREE.Vector3(x, 0.9 * h, z), q.identity(), s.set(1, h, 1)));
    for (let j = 0; j < 2; j++) {
      const r = (j ? 0.85 : 1.25) * h;
      e.set(rnd(), rnd() * 6, rnd());
      leaves.setMatrixAt(i * 2 + j, m4.compose(new THREE.Vector3(x + (j ? 0.35 : 0), (2.3 + j * 0.8) * h, z + (j ? -0.25 : 0)), q.setFromEuler(e), s.set(r, r * 0.9, r)));
      leaves.setColorAt(i * 2 + j, new THREE.Color(j ? '#5fb04a' : rnd() < 0.3 ? '#2f6b2a' : '#3a7f37'));
    }
    circle(x, z, 0.4);
  });
  scene.add(trunks, leaves);
}
