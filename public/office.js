// Open space Gear Productions (vide), collé à l'est du club derrière une cloison vitrée avec une porte.
// Coordonnées 3D en mètres : le club va de x = -10 à 10, l'open space de x = 10 à 51,6.
// Un hall d'accueil (tableau blanc, banque d'accueil) puis 6 box vitrés de part et d'autre d'un couloir
// central (BOXES, shared.js). Chaque box a 9 postes à deux écrans et une table de réunion de 11 places
// face à une télé murale, qui affiche les partages d'écran du box ; on peut s'installer à chaque place.
// Chaque box a aussi son tableau blanc, sur la cloison ouest, le long de la table.
// Les pièces répétées sont instanciées : une seule commande de dessin par type de pièce.
import * as THREE from './vendor/three/three.module.min.js';
import {
  BOARD_W, BOARD_H, SEAT_COUNT, BOXES, BOX_X, BOX_CORRIDOR, BOX_BACK, BOX_NAMES, DEFAULT_BOX_THEMES, GARDEN, CAFETERIA, toUnits, toMeters, boxAt,
} from './shared.js';
import { createObstacles } from './obstacles.js';
import { prop, instanced, propSize } from './props.js';
import { buildTheme, disposeTheme } from './themes.js';
import { buildCafeteria } from './cafeteria.js';
import { buildGarden } from './garden.js';

const OFFICE = { x0: 10.15, x1: BOX_X[BOX_X.length - 1], z0: -10, z1: 10 };
export const DOOR = { z0: -1.4, z1: 1.4 };
const BOARD = { x: 15.6, y: 1.65, z: -9.95, w: 4, h: (4 * BOARD_H) / BOARD_W }; // tableau du hall
// tableau d'un box, sur la cloison ouest (u = 0), centré sur la table (w : distance au mur de la télé)
const BOX_BOARD = { w: 3.4, y: 1.45, width: 4, h: (4 * BOARD_H) / BOARD_W };
const BRAND = 'GEAR PRODUCTIONS';

export function buildOffice(scene, env) {
  const { list: obstacles, circle, rect } = createObstacles();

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
    if (glow) { g.shadowColor = glow; g.shadowBlur = c.height * 0.07; } // halo dessiné, discret
    g.fillStyle = color;
    g.fillText(text, c.width / 2, c.height * 0.54, c.width * 0.94);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: !bg }));
  }

  const cx = (OFFICE.x0 + OFFICE.x1) / 2, width = OFFICE.x1 - OFFICE.x0;

  // ---------- lumière blanche de bureau (loin du club pour ne pas le délaver) ----------
  for (const x of [18, 26, 34, 42, 50]) {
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
  // est (bas, pour la caméra), ouvert au bout du couloir sur le jardin (garden.js)
  for (const [z0, z1] of [[-10.15, -GARDEN.door], [GARDEN.door, 10.15]]) {
    box(0.3, 0.9, z1 - z0, wallMat, OFFICE.x1 + 0.15, 0.45, (z0 + z1) / 2);
    rect(OFFICE.x1, z0, OFFICE.x1 + 0.3, z1);
  }
  // sud (bas, pour la caméra) : entre la cafétéria (sa cloison vitrée, cafeteria.js) et le bout de l'open space
  box(OFFICE.x1 + 0.3 - CAFETERIA.x1, 0.9, 0.3, wallMat, (CAFETERIA.x1 + OFFICE.x1 + 0.3) / 2, 0.45, 10.15);
  rect(CAFETERIA.x1, 10, OFFICE.x1 + 0.3, 10.3);
  // bordure sud du club : le monde continue au sud (jardin), on ne sort pas du club par là
  box(20.3, 0.9, 0.3, lit('#1c1a22', 0.05), 0, 0.45, 10.15);
  rect(-10, 10, CAFETERIA.x0, 10.3);

  // cloison vitrée entre le club et l'open space, avec une porte
  const glass = new THREE.MeshStandardMaterial({ color: 0xbfdcff, transparent: true, opacity: 0.14, roughness: 0.05, metalness: 0.2, envMap: env, depthWrite: false });
  const frame = lit('#8a8f99', 0.2, { metalness: 0.8, roughness: 0.3 });
  for (const z of [-GARDEN.door, GARDEN.door]) box(0.12, 2.6, 0.12, frame, OFFICE.x1 + 0.15, 1.3, z); // montants du passage vers le jardin
  box(0.12, 0.1, GARDEN.door * 2 + 0.12, frame, OFFICE.x1 + 0.15, 2.6, 0);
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
  // En haut du mur nord, au-dessus des cloisons vitrées (2,6 m) et des télés des box : rien ne passe devant.
  // Couleurs sous le seuil du halo (bloom) : un rétroéclairage discret, pas un néon qui bave sur le mur.
  const SIGN = { x: (OFFICE.x0 + OFFICE.x1) / 2, y: 3.72, w: 10, h: 1.2 };
  const signBack = box(SIGN.w, SIGN.h, 0.08, lit('#1c1f26', 0.05), SIGN.x, SIGN.y, -9.97);
  signBack.material.envMapIntensity = 0.1;
  const sign = textPlane(BRAND, { w: SIGN.w - 0.8, h: SIGN.h * 0.75, font: '800 {s}px system-ui, sans-serif', color: '#ffffff', glow: '#ff7a45', px: 2048 });
  sign.material.color.setScalar(0.72); // sous le seuil du halo
  sign.position.set(SIGN.x, SIGN.y + 0.03, -9.89);
  scene.add(sign);
  box(SIGN.w - 1, 0.04, 0.04, new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff7a45).multiplyScalar(0.75) }), SIGN.x, SIGN.y - SIGN.h / 2 + 0.1, -9.89);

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

  // Pièces dessinées ici (écrans doubles, avec leurs écrans de code) ; le reste vient de props.js (PROPS ci-dessous).
  const parts = {
    monitor: [new THREE.BoxGeometry(0.6, 0.36, 0.03), lit('#1b1d22', 0.05)],
    screenA: [new THREE.PlaneGeometry(0.56, 0.32), new THREE.MeshBasicMaterial({ map: codeScreen(0) })],
    screenB: [new THREE.PlaneGeometry(0.56, 0.32), new THREE.MeshBasicMaterial({ map: codeScreen(1) })],
    stand: [new THREE.BoxGeometry(0.05, 0.2, 0.05), lit('#2a2c31', 0.1)],
    foot: [new THREE.BoxGeometry(0.22, 0.015, 0.16), lit('#2a2c31', 0.1)],
    mug: [new THREE.CylinderGeometry(0.04, 0.035, 0.1, 10), lit('#e9e4da', 0.35)],
    spine: [new THREE.BoxGeometry(2.9, 0.4, 0.04), lit('#56657a', 0.3, { roughness: 0.95 })],
  };
  const PROPS = ['desk', 'officeChair', 'pcCase', 'keyboard', 'mouse', 'mousePad', 'books', 'books2', 'cactus', 'cactus2', 'deskLamp', 'notepad', 'sodaCan', 'cupcakeCherry', 'hotdog', 'plantDesk', 'stickyNote'];
  const GLOW = 0.3; // même clarté que les matériaux `lit`
  const mats = Object.fromEntries([...Object.keys(parts), ...PROPS].map((k) => [k, []]));
  const deskM = new THREE.Matrix4(), local = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const put = (key, x, y, z, ry = 0) => mats[key].push(deskM.clone().multiply(
    local.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, ry), one)));

  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const seats = []; // postes où l'on peut s'installer (positions en unités salle)

  // Poste : l'utilisateur est côté +Z local, les deux écrans au fond (-Z local).
  function workstation(x, z, ry, box) {
    deskM.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(up, ry), one);
    put('desk', 0, 0, 0);
    for (const [mx, ang, scr] of [[-0.31, 0.16, 'screenA'], [0.31, -0.16, 'screenB']]) { // deux écrans
      put('monitor', mx, 1.12, -0.2, ang);
      put(scr, mx + Math.sin(ang) * 0.016, 1.12, -0.2 + Math.cos(ang) * 0.016, ang);
      put('stand', mx, 0.86, -0.23);
      put('foot', mx, 0.765, -0.23);
    }
    put('pcCase', 0.5, 0, -0.12, Math.PI / 2);
    put('keyboard', -0.05, 0.76, 0.1);
    put('mousePad', 0.32, 0.76, 0.1);
    put('mouse', 0.32, 0.765, 0.1);
    put('officeChair', 0, 0, 0.72, Math.PI); // dossier côté allée, assise vers le bureau
    // un peu de vie sur le bureau
    const r = rnd();
    if (r < 0.35) put('mug', -0.5, 0.81, 0.05);
    else if (r < 0.55) put(rnd() < 0.5 ? 'books' : 'books2', -0.45, 0.76, 0.0, rnd() * 0.6 - 0.3);
    else if (r < 0.7) put(rnd() < 0.5 ? 'cactus' : 'cactus2', -0.52, 0.76, -0.1);
    else if (r < 0.8) put('notepad', -0.45, 0.76, 0.12, rnd() * 0.5);
    else if (r < 0.88) put('deskLamp', -0.52, 0.76, -0.18, 0.5);
    else if (r < 0.92) put('plantDesk', -0.52, 0.76, -0.12);
    else if (r < 0.96) put('sodaCan', -0.5, 0.76, 0.05);
    else if (r < 0.98) put('cupcakeCherry', -0.5, 0.76, 0.08);
    else put('hotdog', -0.45, 0.76, 0.1, 0.4);
    if (rnd() < 0.3) put('stickyNote', -0.52, 1.17, -0.18, 0.16); // post-it sur l'écran de gauche
    // place assise : sur la chaise, tourné vers le bureau
    const sx = x + Math.sin(ry) * 0.62, sz = z + Math.cos(ry) * 0.62;
    seats.push({ id: seats.length, x: toUnits(sx), y: toUnits(sz), heading: ry + Math.PI, box });
  }
  /** Place hors des box (cafétéria, jardin) : `info` = { place (nom affiché), pose ('sit'), seatY }. */
  function addSeat(x, z, heading, info) {
    seats.push({ id: seats.length, x: toUnits(x), y: toUnits(z), heading, box: -1, ...info });
  }
  /** Place à la table de réunion, tournée vers `heading` (0 = vers +Z) ; la chaise vient du thème (themes.js). */
  function meetingChair(x, z, heading, box) {
    seats.push({ id: seats.length, x: toUnits(x + Math.sin(heading) * 0.1), y: toUnits(z + Math.cos(heading) * 0.1), heading, box });
  }

  const CORRIDOR = BOX_CORRIDOR; // couloir central : z de -1.6 à 1.6
  const DOOR_W = 1.3;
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

  // Plaques au nom du box (au-dessus de la porte, des deux côtés) : redessinées quand on renomme.
  function drawPlate(g, name) {
    const { width: w, height: h } = g.canvas;
    g.fillStyle = '#2b2f38';
    g.fillRect(0, 0, w, h);
    g.font = `700 ${Math.round(h * 0.55)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillText(name, w / 2, h * 0.54, w * 0.94);
  }
  // Télé éteinte : le nom du box et une invitation à partager son écran.
  function drawStandby(g, name) {
    const { width: w, height: h } = g.canvas;
    const grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#141821');
    grad.addColorStop(1, '#232a38');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#e8ebf2';
    g.font = `700 ${Math.round(h * 0.16)}px system-ui, sans-serif`;
    g.fillText(name, w / 2, h * 0.42, w * 0.9);
    g.fillStyle = '#8b93a5';
    g.font = `500 ${Math.round(h * 0.06)}px system-ui, sans-serif`;
    g.fillText('Partage ton écran depuis le panneau du box', w / 2, h * 0.62, w * 0.9);
  }
  const canvasTexture = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return { g: c.getContext('2d'), tex };
  };

  // ---------- tableaux blancs (celui du hall, puis un par box : même ordre que BOARD_COUNT) ----------
  const markerGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.14, 8);
  const markerMats = ['#111111', '#e63946', '#1d4ed8', '#15803d'].map((c) => new THREE.MeshBasicMaterial({ color: c }));
  /** Tableau de w x h mètres centré en (x, y, z), tourné de ry autour de la verticale (0 : face à +Z). */
  function whiteboard({ x, y, z, w, h, ry = 0, px = BOARD_W }) {
    const canvas = document.createElement('canvas');
    canvas.width = px;
    canvas.height = Math.round((px * BOARD_H) / BOARD_W);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const g = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture }));
    mesh.material.color.setScalar(0.68); // sous le seuil du halo : le tableau reste lisible
    g.add(mesh);
    const part = (geo, material, px_, py, pz) => { const m = new THREE.Mesh(geo, material); m.position.set(px_, py, pz); g.add(m); return m; };
    part(new THREE.BoxGeometry(w + 0.12, h + 0.12, 0.04), frame, 0, 0, -0.025);
    part(new THREE.BoxGeometry(w * 0.6, 0.04, 0.1), frame, 0, -h / 2 - 0.08, 0.05); // rebord à feutres
    markerMats.forEach((mat, i) => { part(markerGeo, mat, -0.6 + i * 0.2, -h / 2 - 0.05, 0.06).rotation.z = Math.PI / 2; });
    g.position.set(x, y, z);
    g.rotation.y = ry;
    scene.add(g);
    return { mesh, canvas, texture };
  }
  const boards = [whiteboard(BOARD)];
  rect(BOARD.x - 2.2, -10, BOARD.x + 2.2, -9.75);

  // 16:9 ; un peu à l'ouest de la table : côté sud, la télé est sur la façade et doit laisser la place à la porte
  const TV = { w: 3.2, h: 1.8, y: 1.5, u: 2.45 };
  const tvBody = lit('#111216', 0.02, { roughness: 0.3, metalness: 0.4 });
  const boxes = []; // par box : plaques, télé, points pour l'habillage

  BOXES.forEach(({ x0, x1, side }, b) => {
    const front = side * CORRIDOR, backZ = side * BOX_BACK;
    const MX = x0 + 2.6;  // table de réunion, côté ouest
    const WX = x0 + 7.2;  // îlots de postes, côté est
    const doorX = x0 + 4.8; // entre les deux : l'allée d'entrée
    // cloisons latérales (la dernière est le mur extérieur est)
    glassWall(x0, front, x0, backZ);
    // façade sur le couloir, avec la porte entre la table et les postes
    glassWall(x0, front, doorX - DOOR_W / 2, front);
    glassWall(doorX + DOOR_W / 2, front, x1 === BOX_X[BOX_X.length - 1] ? x1 - 0.05 : x1, front);
    box(0.07, H, 0.07, frame, doorX - DOOR_W / 2, H / 2, front);
    box(0.07, H, 0.07, frame, doorX + DOOR_W / 2, H / 2, front);

    const plate = canvasTexture(512, 128);
    drawPlate(plate.g, BOX_NAMES[b]);
    const plateMat = new THREE.MeshBasicMaterial({ map: plate.tex });
    plateMat.color.setScalar(0.8); // texte sous le seuil du halo
    for (const face of [-1, 1]) { // côté couloir et côté box
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.32), plateMat);
      m.position.set(doorX, 2.35, front + face * 0.04);
      m.rotation.y = face > 0 ? 0 : Math.PI;
      scene.add(m);
    }

    // Télé murale, toujours tournée vers +Z (face à la caméra par défaut) : au mur du fond pour les box
    // du nord, contre la façade vitrée pour ceux du sud. La table part de la télé vers +Z.
    const wallZ = side < 0 ? -BOX_BACK : CORRIDOR;
    const TX = x0 + TV.u;
    box(TV.w + 0.1, TV.h + 0.1, 0.06, tvBody, TX, TV.y, wallZ + 0.05);
    const standby = canvasTexture(1024, 576);
    drawStandby(standby.g, BOX_NAMES[b]);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(TV.w, TV.h), new THREE.MeshBasicMaterial({ map: standby.tex }));
    screen.material.color.setScalar(0.85); // lumineux, mais sous le seuil du halo : l'image reste lisible
    screen.position.set(TX, TV.y, wallZ + 0.085);
    scene.add(screen);
    rect(TX - TV.w / 2 - 0.05, wallZ - 0.06, TX + TV.w / 2 + 0.05, wallZ + 0.15);

    // tableau blanc, sur la cloison ouest, tourné vers l'est (vers la table)
    const bz = wallZ + BOX_BOARD.w;
    boards.push(whiteboard({ x: x0 + 0.07, y: BOX_BOARD.y, z: bz, w: BOX_BOARD.width, h: BOX_BOARD.h, ry: Math.PI / 2, px: BOARD_W / 2 }));
    rect(x0, bz - BOX_BOARD.width / 2 - 0.1, x0 + 0.2, bz + BOX_BOARD.width / 2 + 0.1);

    // table de réunion : 5 places de chaque côté, 1 en bout face à la télé (table et chaises : thème du box)
    const tz0 = wallZ + 1.4, tz1 = wallZ + 5.4;
    rect(MX - 0.62, tz0 - 0.02, MX + 0.62, tz1 + 0.02);
    for (let k = 0; k < 5; k++) {
      const z = tz0 + 0.4 + k * 0.8;
      meetingChair(MX - 1.0, z, Math.PI / 2, b);
      meetingChair(MX + 1.0, z, -Math.PI / 2, b);
    }
    meetingChair(MX, tz1 + 0.55, Math.PI, b);

    // 9 postes : deux îlots de 4 postes face à face, l'un derrière l'autre (1,5 m entre les chaises),
    // + 1 poste contre la cloison est, face au mur : le fond du box reste libre
    const islands = [side * 3.8, side * 7.6];
    for (const iz of islands) {
      deskM.identity();
      mats.spine.push(new THREE.Matrix4().makeTranslation(WX, 0.96, iz));
      for (const s of [1, -1]) for (const dx of [-0.72, 0.72]) workstation(WX + dx, iz + s * 0.42, s > 0 ? 0 : Math.PI, b);
      rect(WX - 1.45, iz - 0.82, WX + 1.45, iz + 0.82);
    }
    const sz = side * 5.7;
    workstation(x1 - 0.5, sz, -Math.PI / 2, b);
    rect(x1 - 0.95, sz - 0.78, x1, sz + 0.78);

    boxes.push({ x0, side, wallZ, islands, plate, standby, screen, boardZ: bz });
  });

  for (const [k, [geo, material]] of Object.entries(parts)) {
    if (!mats[k].length) continue;
    const im = new THREE.InstancedMesh(geo, material, mats[k].length);
    mats[k].forEach((m, i) => im.setMatrixAt(i, m));
    scene.add(im);
  }
  for (const k of PROPS) scene.add(instanced(k, mats[k], { glow: GLOW, shadow: k === 'desk' || k === 'officeChair' }));

  // ---------- plantes, coin d'attente, tableaux ----------
  const place = (name, x, z, ry = 0, y = 0) => {
    const o = prop(name, { glow: GLOW, shadow: y === 0 }); // ombre pour ce qui est posé au sol
    o.position.set(x, y, z);
    o.rotation.y = ry;
    scene.add(o);
    return o;
  };
  for (const [x, z, name] of [[18.0, -9.3, 'plantTall']]) {
    place(name, x, z, rnd() * Math.PI * 2);
    circle(x, z, 0.4);
  }
  // plantes du couloir, contre les façades des box
  for (let i = 1; i < BOX_X.length - 1; i++) for (const side of [-1, 1]) {
    const x = BOX_X[i], z = side * (CORRIDOR - 0.32);
    place(i % 2 ? 'plantSmall' : 'plantBush', x, z, rnd() * Math.PI * 2);
    circle(x, z, 0.3);
  }
  // coin d'attente du hall, contre le mur sud (la porte de la cafétéria est plus à l'ouest)
  const RUG_Y = 0.015 - propSize('rugStripes').y; // seul le dessus du tapis dépasse de la moquette
  place('sofa', 15.4, 9.35, Math.PI);
  place('coffeeTable', 15.4, 8.25, 0);
  place('armchair', 13.7, 8.3, Math.PI / 2);
  place('armchair', 17.1, 8.3, -Math.PI / 2);
  place('rugStripes', 15.4, 8.6, 0, RUG_Y);
  place('donuts', 15.0, 8.25, 0.3, 0.27);
  for (const dx of [0.45, 0.55, 0.5]) place('cookie', 15.4 + dx, 8.2 + (dx - 0.5) * 2, dx * 5, 0.27);
  rect(13.2, 7.7, 17.6, 9.95);

  // cafétéria au sud du hall, jardin autour (places assises : addSeat)
  buildCafeteria(scene, { lit, rect, circle, addSeat, glassWall, wallMat });
  buildGarden(scene, { lit, rect, circle, addSeat });
  // sur la banque d'accueil : radio, portable, lampe ; portemanteau à l'entrée
  place('radio', 13.75, 3.6, Math.PI, 1.145);
  place('laptopOpen', 12.3, 3.7, Math.PI, 1.145);
  place('tableLamp', 11.35, 3.6, 0, 1.145);
  place('coatRack', 10.55, 2.6, 0.4);
  circle(10.55, 2.6, 0.25);
  // ---------- thèmes des box (themes.js) : sol, table et chaises, meubles et objets ----------
  // Leurs obstacles sont à part : ils changent avec le thème (room.js refait alors la grille des chemins).
  const themes = BOXES.map(() => ({ group: null, obstacles: [] }));
  function setBoxTheme(b, key) {
    const t = themes[b];
    if (!t) return;
    if (t.group) disposeTheme(t.group);
    const { list, rect: r, circle: c } = createObstacles();
    t.group = buildTheme(key, boxes[b], r, c);
    t.obstacles = list;
    scene.add(t.group);
  }
  BOXES.forEach((_, b) => setBoxTheme(b, DEFAULT_BOX_THEMES[b]));

  // ---------- coin café du hall, contre le mur nord ----------
  const COUNTER = 0.96; // hauteur du plan de travail
  place('fridge', 10.75, -9.6, 0);
  place('kitchenSink', 11.47, -9.64, 0);
  place('kitchenDrawers', 12.07, -9.64, 0);
  place('kitchenDrawers', 12.67, -9.64, 0);
  rect(10.3, -9.95, 13.0, -9.25);
  place('coffeeMachine', 11.98, -9.7, 0, COUNTER);
  place('coffeeJar', 12.25, -9.66, 0, COUNTER);
  place('microwave', 12.67, -9.72, 0, COUNTER);
  // mange-debout et tabourets hauts
  place('barTable', 11.75, -7.7, 0);
  for (const dx of [-0.5, 0.5]) for (const dz of [-0.62, 0.62]) place('highStool', 11.75 + dx, -7.7 + dz, rnd() * 6);
  place('croissant', 11.3, -7.65, 0.6, 1.0);
  place('sodaCan', 12.4, -7.75, 0, 1.0);
  place('donuts', 11.75, -7.7, 0.4, 1.0);
  for (const [name, dx, dz] of [['apple', 0.32, 0.08], ['orange', 0.4, -0.02], ['apple', 0.36, -0.1], ['orange', 0.28, -0.05]]) {
    place(name, 11.75 + dx, -7.7 + dz, rnd() * 6, 1.0);
  }
  rect(10.8, -8.1, 12.7, -7.3);

  if (seats.length !== SEAT_COUNT) console.warn(`office.js : ${seats.length} postes, SEAT_COUNT (shared.js) en attend ${SEAT_COUNT}`);

  return {
    /** Obstacles du décor, thèmes des box compris (à relire après setBoxTheme). */
    obstacles: () => [...obstacles, ...themes.flatMap((t) => t.obstacles)],
    /** Change le décor d'un box (thème de BOX_THEMES). */
    setBoxTheme,
    seats,
    /** Tableaux blancs : 0 = hall, 1 + b = box b ; { mesh, canvas, texture }. */
    boards,
    /** Écrans des télés, par box (clic : voir les partages en grand ; texture remplacée pendant un partage). */
    tvs: boxes.map(({ screen, standby }) => ({ mesh: screen, standby: standby.tex })),
    /** Renomme un box : plaques de la porte et télé éteinte. */
    setBoxName(b, name) {
      const o = boxes[b];
      if (!o) return;
      drawPlate(o.plate.g, name);
      o.plate.tex.needsUpdate = true;
      drawStandby(o.standby.g, name);
      o.standby.tex.needsUpdate = true;
    },
    /** Tableau assez proche du joueur (en unités salle) pour y écrire : { i, d } (d : distance en mètres), ou null. */
    boardNear(x, y) {
      const mx = toMeters(x), mz = toMeters(y);
      if (Math.abs(mx - BOARD.x) < 3 && mz < -6.6) return { i: 0, d: mz - BOARD.z };
      const b = boxAt(x, y);
      if (b < 0) return null;
      const u = mx - boxes[b].x0;
      return u < 1.4 && Math.abs(mz - boxes[b].boardZ) < BOX_BOARD.width / 2 + 0.4 ? { i: 1 + b, d: u } : null;
    },
  };
}
