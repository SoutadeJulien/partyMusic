// Open space Gear Productions (vide), collé à l'est du club derrière une cloison vitrée avec une porte.
// Coordonnées 3D en mètres : le club va de x = -10 à 10, l'open space de x = 10 à 45.
// Un hall d'accueil (tableau blanc, banque d'accueil) puis 10 petites salles vitrées de part et d'autre
// d'un couloir central ; chaque salle a 5 postes à deux écrans où l'on peut s'installer.
// Les pièces répétées sont instanciées : une seule commande de dessin par type de pièce.
import * as THREE from '/vendor/three/three.module.min.js';
import { WORLD } from '/common.js';
import { BOARD_W, BOARD_H } from '/board.js';

const M = 1 / 50;
const W = (v) => v / M + WORLD / 2; // mètres -> unités salle

export const OFFICE = { x0: 10.15, x1: 45, z0: -10, z1: 10 };
export const DOOR = { z0: -1.4, z1: 1.4 };
export const BOARD = { x: 15.6, y: 1.65, z: -9.95, w: 4, h: (4 * BOARD_H) / BOARD_W };
const BRAND = 'GEAR PRODUCTIONS';

export function buildOffice(scene, env) {
  const obstacles = [];
  const rect = (x0, z0, x1, z1) => obstacles.push({ x0: W(x0), y0: W(z0), x1: W(x1), y1: W(z1) });
  const circle = (x, z, r) => obstacles.push({ x: W(x), y: W(z), r: r / M });

  // matériau « éclairé » : un peu d'émission pour un rendu de bureau clair
  const lit = (color, k = 0.25, o = {}) => {
    const c = new THREE.Color(color);
    return new THREE.MeshStandardMaterial({ color: c, emissive: c.clone().multiplyScalar(k), roughness: 0.8, envMap: env, envMapIntensity: 0.3, ...o });
  };
  function box(w, h, d, material, x, y, z) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    scene.add(m);
    return m;
  }
  function textPlane(text, { w, h, font, color = '#ffffff', bg = null, glow = null, px = 1024 }) {
    const c = document.createElement('canvas');
    c.width = px;
    c.height = Math.round((px * h) / w);
    const g = c.getContext('2d');
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
    g.font = font.replace('{s}', Math.round(c.height * 0.55));
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (glow) { g.shadowColor = glow; g.shadowBlur = c.height * 0.12; }
    g.fillStyle = color;
    g.fillText(text, c.width / 2, c.height * 0.54, c.width * 0.94);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: !bg }));
  }

  const cx = (OFFICE.x0 + OFFICE.x1) / 2, width = OFFICE.x1 - OFFICE.x0;

  // ---------- lumière blanche de bureau (loin du club pour ne pas le délaver) ----------
  for (const x of [18, 28, 38, 44]) {
    const l = new THREE.PointLight(0xf4f6ff, 7, 13, 1);
    l.position.set(x, 4.2, 0);
    scene.add(l);
  }

  // ---------- sol en dalles de moquette ----------
  const tile = document.createElement('canvas');
  tile.width = tile.height = 128;
  const tg = tile.getContext('2d');
  tg.fillStyle = '#5b6170';
  tg.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 900; i++) {
    tg.fillStyle = `rgba(255,255,255,${Math.random() * 0.06})`;
    tg.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }
  tg.strokeStyle = 'rgba(0,0,0,0.25)';
  tg.strokeRect(0.5, 0.5, 127, 127);
  const carpetTex = new THREE.CanvasTexture(tile);
  carpetTex.colorSpace = THREE.SRGBColorSpace;
  carpetTex.wrapS = carpetTex.wrapT = THREE.RepeatWrapping;
  carpetTex.repeat.set(width, 20);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, 20),
    new THREE.MeshStandardMaterial({ map: carpetTex, emissive: 0xffffff, emissiveMap: carpetTex, emissiveIntensity: 0.18, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, 0.004, 0);
  scene.add(floor);
  // allée centrale plus claire, dans l'axe de la porte
  const aisle = new THREE.Mesh(new THREE.PlaneGeometry(width, 3.2),
    lit('#8a8f9c', 0.3, { roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  aisle.rotation.x = -Math.PI / 2;
  aisle.position.set(cx, 0.015, 0); // nettement au-dessus de la moquette : pas de scintillement
  scene.add(aisle);

  // ---------- murs ----------
  const wallMat = lit('#d2d5db', 0.28);
  box(OFFICE.x1 + 0.3 - 10.3, 4.6, 0.3, wallMat, (10.3 + OFFICE.x1 + 0.3) / 2, 2.3, -10.15); // nord : commence où finit le mur du club (pas de chevauchement)
  box(0.3, 0.9, 20.3, wallMat, OFFICE.x1 + 0.15, 0.45, 0);      // est (bas, pour la caméra)
  box(OFFICE.x1 + 0.3 - 10.15, 0.9, 0.3, wallMat, (10.15 + OFFICE.x1 + 0.3) / 2, 0.45, 10.15); // sud (bas)

  // cloison vitrée entre le club et l'open space, avec une porte
  const glass = new THREE.MeshStandardMaterial({ color: 0xbfdcff, transparent: true, opacity: 0.14, roughness: 0.05, metalness: 0.2, envMap: env, depthWrite: false });
  const frame = lit('#8a8f99', 0.2, { metalness: 0.8, roughness: 0.3 });
  for (const [z0, z1] of [[-10, DOOR.z0], [DOOR.z1, 10]]) {
    const len = z1 - z0, zc = (z0 + z1) / 2;
    box(0.04, 2.6, len, glass, 10.0, 1.3, zc);
    box(0.08, 0.08, len, frame, 10.0, 2.6, zc);
    box(0.08, 0.06, len, frame, 10.0, 0.03, zc);
    for (let z = z0; z <= z1 + 0.01; z += len / Math.max(1, Math.round(len / 2))) box(0.06, 2.6, 0.06, frame, 10.0, 1.3, z);
  }
  box(0.08, 0.08, DOOR.z1 - DOOR.z0, frame, 10.0, 2.6, 0);
  rect(9.85, -10, 10.3, DOOR.z0);
  rect(9.85, DOOR.z1, 10.3, 10);

  // ---------- identité Gear Productions ----------
  const signBack = box(13, 2.0, 0.08, lit('#1c1f26', 0.05), 31.8, 3.0, -9.97);
  signBack.material.envMapIntensity = 0.1;
  const sign = textPlane(BRAND, { w: 12, h: 1.4, font: '800 {s}px system-ui, sans-serif', color: '#ffffff', glow: '#ff7a45', px: 2048 });
  sign.material.color.setScalar(1.25); // lettres rétroéclairées (léger halo)
  sign.position.set(31.8, 3.05, -9.89);
  scene.add(sign);
  box(12, 0.05, 0.05, new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff7a45).multiplyScalar(1.4) }), 31.8, 2.08, -9.87);

  // banque d'accueil près de la porte, au nom de la société
  const deskWood = lit('#efeae2', 0.3);
  box(3.2, 1.1, 0.6, deskWood, 12.6, 0.55, 3.6);
  box(3.4, 0.05, 0.8, lit('#2b2f38', 0.1, { roughness: 0.3 }), 12.6, 1.12, 3.6);
  box(0.6, 1.1, 1.6, deskWood, 11.3, 0.55, 4.6);
  const front = textPlane(BRAND, { w: 2.9, h: 0.45, font: '800 {s}px system-ui, sans-serif', color: '#1c1f26', px: 1024 });
  front.position.set(12.6, 0.62, 3.29);
  front.rotation.y = Math.PI; // côté allée
  scene.add(front);
  const back = front.clone();
  back.position.z = 3.91;     // côté caméra
  back.rotation.y = 0;
  scene.add(back);
  rect(10.9, 3.25, 14.25, 5.45);

  // ---------- petites salles vitrées (2 rangées x 5) avec 5 postes double écran chacune ----------
  function codeScreen(seedBase) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 150;
    const g = c.getContext('2d');
    g.fillStyle = seedBase ? '#101826' : '#0d1b2a';
    g.fillRect(0, 0, 256, 150);
    const cols = ['#7aa5e8', '#4fc183', '#e0a64a', '#c792ea', '#9aa4b2'];
    for (let y = 10; y < 145; y += 11) {
      let x = 10 + (Math.floor(Math.random() * 4) * 12);
      while (x < 230 && Math.random() > 0.15) {
        const w = 14 + Math.random() * 40;
        g.fillStyle = cols[Math.floor(Math.random() * cols.length)];
        g.fillRect(x, y, w, 5);
        x += w + 6;
      }
    }
    if (seedBase) { // second écran : un graphique
      g.strokeStyle = '#4fc183';
      g.lineWidth = 3;
      g.beginPath();
      for (let x = 0; x <= 256; x += 16) g.lineTo(x, 110 - Math.random() * 70);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  const parts = {
    top: [new THREE.BoxGeometry(1.4, 0.04, 0.75), lit('#e8e2d6', 0.28)],
    leg: [new THREE.BoxGeometry(0.04, 0.72, 0.7), lit('#9aa0aa', 0.2)],
    monitor: [new THREE.BoxGeometry(0.6, 0.36, 0.03), lit('#1b1d22', 0.05)],
    screenA: [new THREE.PlaneGeometry(0.56, 0.32), new THREE.MeshBasicMaterial({ map: codeScreen(0) })],
    screenB: [new THREE.PlaneGeometry(0.56, 0.32), new THREE.MeshBasicMaterial({ map: codeScreen(1) })],
    stand: [new THREE.BoxGeometry(0.05, 0.2, 0.05), lit('#2a2c31', 0.1)],
    foot: [new THREE.BoxGeometry(0.22, 0.015, 0.16), lit('#2a2c31', 0.1)],
    tower: [new THREE.BoxGeometry(0.2, 0.42, 0.42), lit('#1f2126', 0.08)],
    keyboard: [new THREE.BoxGeometry(0.44, 0.02, 0.14), lit('#2f3238', 0.15)],
    mouse: [new THREE.BoxGeometry(0.06, 0.02, 0.1), lit('#2f3238', 0.15)],
    seat: [new THREE.BoxGeometry(0.48, 0.07, 0.46), lit('#2f3b52', 0.25)],
    back: [new THREE.BoxGeometry(0.46, 0.52, 0.06), lit('#2f3b52', 0.25)],
    post: [new THREE.CylinderGeometry(0.03, 0.03, 0.38, 8), lit('#555a63', 0.15)],
    base: [new THREE.CylinderGeometry(0.3, 0.3, 0.04, 16), lit('#3a3d44', 0.15)],
    mug: [new THREE.CylinderGeometry(0.04, 0.035, 0.1, 10), lit('#e9e4da', 0.35)],
    spine: [new THREE.BoxGeometry(2.9, 0.4, 0.04), lit('#56657a', 0.3, { roughness: 0.95 })],
  };
  const mats = Object.fromEntries(Object.keys(parts).map((k) => [k, []]));
  const deskM = new THREE.Matrix4(), local = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const put = (key, x, y, z, ry = 0) => mats[key].push(deskM.clone().multiply(
    local.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, ry), one)));

  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const seats = []; // postes où l'on peut s'installer (positions en unités salle)

  // Poste : l'utilisateur est côté +Z local, les deux écrans au fond (-Z local).
  function workstation(x, z, ry, room) {
    deskM.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(up, ry), one);
    put('top', 0, 0.74, 0);
    put('leg', -0.67, 0.36, 0);
    put('leg', 0.67, 0.36, 0);
    for (const [mx, ang, scr] of [[-0.31, 0.16, 'screenA'], [0.31, -0.16, 'screenB']]) { // deux écrans
      put('monitor', mx, 1.12, -0.2, ang);
      put(scr, mx + Math.sin(ang) * 0.016, 1.12, -0.2 + Math.cos(ang) * 0.016, ang);
      put('stand', mx, 0.86, -0.23);
      put('foot', mx, 0.765, -0.23);
    }
    put('tower', 0.55, 0.21, -0.12);
    put('keyboard', -0.05, 0.77, 0.1);
    put('mouse', 0.3, 0.77, 0.12);
    const cz = 0.72;
    put('seat', 0, 0.48, cz);
    put('post', 0, 0.27, cz);
    put('base', 0, 0.04, cz);
    put('back', 0, 0.8, cz + 0.24);
    if (rnd() < 0.5) put('mug', -0.55, 0.81, 0.05);
    // place assise : sur la chaise, tourné vers le bureau
    const sx = x + Math.sin(ry) * 0.62, sz = z + Math.cos(ry) * 0.62;
    seats.push({ id: seats.length, x: W(sx), y: W(sz), heading: ry + Math.PI, room });
  }

  const ROOM_X = [18.6, 23.88, 29.16, 34.44, 39.72, 45]; // cloisons entre salles (5,3 m : on fait le tour des bureaux)
  const CORRIDOR = 1.6;     // couloir central : z de -1.6 à 1.6
  const DOOR_W = 1.3;
  const NAMES = ['Atlas', 'Boréal', 'Cobalt', 'Delta', 'Écho', 'Fjord', 'Gamma', 'Horizon', 'Iris', 'Jade'];
  const roomGlass = new THREE.MeshStandardMaterial({ color: 0xcfe6ff, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.2, envMap: env, depthWrite: false });
  const frosted = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.15, depthWrite: false });
  const H = 2.6;
  const glassWall = (x0, z0, x1, z1) => { // segment vitré (axe X ou Z) avec cadre et bande dépolie
    const len = Math.hypot(x1 - x0, z1 - z0), alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    const [w, d] = alongX ? [len, 0.04] : [0.04, len];
    box(w, H, d, roomGlass, mx, H / 2, mz);
    box(alongX ? w : 0.05, 0.3, alongX ? 0.05 : d, frosted, mx, 1.25, mz);
    box(alongX ? w : 0.07, 0.07, alongX ? 0.07 : d, frame, mx, H, mz);
    box(alongX ? w : 0.07, 0.05, alongX ? 0.07 : d, frame, mx, 0.025, mz);
    rect(Math.min(x0, x1) - 0.06, Math.min(z0, z1) - 0.06, Math.max(x0, x1) + 0.06, Math.max(z0, z1) + 0.06);
  };

  let roomIndex = 0;
  for (const side of [-1, 1]) { // -1 : salles au nord du couloir, 1 : au sud
    const front = side * CORRIDOR, backZ = side * 9.95;
    for (let i = 0; i < ROOM_X.length - 1; i++) {
      const x0 = ROOM_X[i], x1 = ROOM_X[i + 1], rx = (x0 + x1) / 2, name = NAMES[roomIndex++];
      // cloisons latérales (la dernière est le mur extérieur est)
      glassWall(x0, front, x0, backZ);
      // façade sur le couloir avec porte au milieu
      glassWall(x0, front, rx - DOOR_W / 2, front);
      glassWall(rx + DOOR_W / 2, front, x1 === OFFICE.x1 ? OFFICE.x1 - 0.05 : x1, front);
      box(0.07, H, 0.07, frame, rx - DOOR_W / 2, H / 2, front);
      box(0.07, H, 0.07, frame, rx + DOOR_W / 2, H / 2, front);
      // plaque au nom de la salle, au-dessus de la porte (lisible depuis le couloir et la caméra)
      const plate = textPlane(name, { w: 1.3, h: 0.32, font: '700 {s}px system-ui, sans-serif', color: '#ffffff', bg: '#2b2f38', px: 512 });
      plate.position.set(rx, 2.35, front - side * 0.04);
      if (side < 0) plate.rotation.y = 0; else plate.rotation.y = Math.PI;
      scene.add(plate);
      const plate2 = plate.clone();
      plate2.rotation.y = plate.rotation.y + Math.PI;
      plate2.position.z = front + side * 0.04;
      scene.add(plate2);
      // îlot de 4 postes face à face + 1 poste contre le mur du fond
      const iz = side * 5.6;
      deskM.identity();
      mats.spine.push(new THREE.Matrix4().makeTranslation(rx, 0.96, iz));
      for (const s of [1, -1]) for (const dx of [-0.72, 0.72]) workstation(rx + dx, iz + s * 0.42, s > 0 ? 0 : Math.PI, name);
      rect(rx - 1.45, iz - 0.82, rx + 1.45, iz + 0.82);
      const bz = side * 9.15;
      workstation(rx, bz, side < 0 ? 0 : Math.PI, name);
      rect(rx - 0.75, Math.min(bz, side * 9.95) - 0.4, rx + 0.75, Math.max(bz, side * 9.95) + 0.4);
    }
  }
  // cloison entre le hall d'accueil et la première salle de chaque côté : déjà posée (x = 18.6)

  for (const [k, [geo, material]] of Object.entries(parts)) {
    if (!mats[k].length) continue;
    const im = new THREE.InstancedMesh(geo, material, mats[k].length);
    mats[k].forEach((m, i) => im.setMatrixAt(i, m));
    scene.add(im);
  }

  // ---------- plantes ----------
  const potMat = lit('#d9d4cc', 0.3), leafMat = lit('#3f8f4e', 0.22, { roughness: 0.9 });
  for (const [x, z] of [[10.9, -9.3], [10.9, 9.3], [18.0, -9.3], [18.0, 9.3], [44.4, 0]]) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.5, 16), potMat);
    pot.position.set(x, 0.25, z);
    scene.add(pot);
    for (let i = 0; i < 4; i++) {
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28 + rnd() * 0.12, 0), leafMat);
      leaf.position.set(x + (rnd() - 0.5) * 0.3, 0.75 + i * 0.22, z + (rnd() - 0.5) * 0.3);
      scene.add(leaf);
    }
    circle(x, z, 0.35);
  }

  // ---------- tableau blanc ----------
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = BOARD_W;
  boardCanvas.height = BOARD_H;
  const boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;
  boardTex.anisotropy = 4;
  const boardMesh = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.w, BOARD.h), new THREE.MeshBasicMaterial({ map: boardTex }));
  boardMesh.material.color.setScalar(0.68); // sous le seuil du halo : le tableau reste lisible
  boardMesh.position.set(BOARD.x, BOARD.y, BOARD.z);
  scene.add(boardMesh);
  box(BOARD.w + 0.12, BOARD.h + 0.12, 0.04, frame, BOARD.x, BOARD.y, BOARD.z - 0.025);
  box(BOARD.w * 0.6, 0.04, 0.1, frame, BOARD.x, BOARD.y - BOARD.h / 2 - 0.08, BOARD.z + 0.05);
  ['#111111', '#e63946', '#1d4ed8', '#15803d'].forEach((c, i) => {
    const mk = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.14, 8), new THREE.MeshBasicMaterial({ color: c }));
    mk.rotation.z = Math.PI / 2;
    mk.position.set(BOARD.x - 0.6 + i * 0.2, BOARD.y - BOARD.h / 2 - 0.05, BOARD.z + 0.06);
    scene.add(mk);
  });
  rect(BOARD.x - 2.2, -10, BOARD.x + 2.2, -9.75);

  return {
    obstacles,
    seats,
    boardMesh,
    boardCanvas,
    boardTexture: boardTex,
    /** Le joueur (en unités salle) est-il assez près du tableau pour écrire ? */
    nearBoard(x, y) {
      const bx = (x - WORLD / 2) * M, bz = (y - WORLD / 2) * M;
      return Math.abs(bx - BOARD.x) < 3 && bz < -6.6;
    },
  };
}
