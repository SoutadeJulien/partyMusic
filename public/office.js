// Open space Gear Productions (vide), collé à l'est du club derrière une cloison vitrée avec une porte.
// Coordonnées 3D en mètres : le club va de x = -10 à 10, l'open space de x = 10 à 51,6.
// Un hall d'accueil (tableau blanc, banque d'accueil) puis 6 box vitrés de part et d'autre d'un couloir
// central (BOXES, shared.js). Chaque box a une télé murale, qui affiche les partages d'écran du box ; ses postes,
// tables et meubles viennent de son aménagement (furniture.js, modifiable dans l'éditeur) ; on s'installe à chaque place.
// Chaque box a aussi son tableau blanc, sur la cloison ouest, le long de la table.
// Les pièces répétées sont instanciées : une seule commande de dessin par type de pièce.
import * as THREE from './vendor/three/three.module.min.js';
import {
  BOARD_W, BOARD_H, SEAT_COUNT, BOX_SEAT_MAX, BOXES, BOX_X, BOX_CORRIDOR, BOX_BACK, BOX_NAMES, DEFAULT_BOX_THEMES, GARDEN, CAFETERIA, toUnits, toMeters, boxAt, LAYOUT_ITEMS, boxBoardId, BOARD_BG,
  BOX_W, BOX_D, defaultLayout, themeSeats,
} from './shared.js';
import { createObstacles } from './obstacles.js';
import { prop, propSize } from './props.js';
import { buildTheme, disposeTheme, THEME_MOODS } from './themes.js';
import { emitters, setAmbientZone, LAMP_PROPS } from './lighting.js';
import { createFurniture } from './furniture.js';
import { buildCafeteria } from './cafeteria.js';
import { buildGarden } from './garden.js';

const OFFICE = { x0: 10.15, x1: BOX_X[BOX_X.length - 1], z0: -10, z1: 10 };
export const DOOR = { z0: -1.4, z1: 1.4 };
const BOARD = { x: 15.6, y: 1.65, z: -9.95, w: 4, h: (4 * BOARD_H) / BOARD_W }; // tableau du hall
// tableau d'un box, sur la cloison ouest (u = 0), centré sur la table (w : distance au mur de la télé)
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
  // Des spots très ouverts tournés vers le sol (et non des lumières ponctuelles) : les zones tamisées (lighting.js)
  // atténuent les spots, pas les lampes du décor ; un box en pénombre n'est donc plus éclairé par le plafond.
  for (const x of [18, 26, 34, 42, 50]) {
    const l = new THREE.SpotLight(0xf4f6ff, 7, 13, 1.5, 0.15, 1);
    l.position.set(x, 4.2, 0);
    l.target.position.set(x, 0, 0);
    scene.add(l, l.target);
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
  const GLOW = 0.3; // même clarté que les matériaux `lit`
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Places où l'on peut s'installer (unités salle), par numéro : BOX_SEAT_MAX par box (null : pas de place à ce
  // numéro dans l'aménagement actuel, voir setBoxLayout), puis la cafétéria et le jardin.
  const seats = Array(BOXES.length * BOX_SEAT_MAX).fill(null);
  /** Place hors des box (cafétéria, jardin) : `info` = { place (nom affiché), pose ('rest' ou 'table', humans.js), seatY }. */
  function addSeat(x, z, heading, info) {
    seats.push({ id: seats.length, x: toUnits(x), y: toUnits(z), heading, box: -1, ...info });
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
  // Pages des tableaux (BOARD_COUNT) : celle du hall, sur son tableau fixe ; celles des box, créées quand un tableau de
  // l'aménagement (furniture.js) ou un contenu reçu en a besoin : { canvas, texture, material }.
  const boards = [whiteboard(BOARD)];
  function boardPage(id) {
    if (boards[id]) return boards[id];
    const canvas = document.createElement('canvas');
    canvas.width = BOARD_W / 2;
    canvas.height = Math.round((canvas.width * BOARD_H) / BOARD_W);
    const g = canvas.getContext('2d');
    g.fillStyle = BOARD_BG;
    g.fillRect(0, 0, canvas.width, canvas.height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const material = new THREE.MeshBasicMaterial({ map: texture });
    material.color.setScalar(0.68); // sous le seuil du halo : le tableau reste lisible
    return (boards[id] = { canvas, texture, material });
  }
  rect(BOARD.x - 2.2, -10, BOARD.x + 2.2, -9.75);

  // Voyant « ne pas déranger » : un rouge franc (trop lumineux, le rendu des tons le tirerait vers l'orange) et un halo
  // rouge dessiné autour, qui ne dépend pas du réglage « halo des lumières » ; éteint : verre rouge sombre.
  const lampGeo = new THREE.CircleGeometry(0.09, 28);
  const lampOff = new THREE.MeshBasicMaterial({ color: 0x3a1c1c });
  const lampOn = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1e14).multiplyScalar(1.15) });
  const haloTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,40,30,0.9)');
    grad.addColorStop(0.35, 'rgba(255,30,20,0.35)');
    grad.addColorStop(1, 'rgba(255,20,10,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const haloMat = new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const haloGeo = new THREE.PlaneGeometry(0.7, 0.7);
  const lamps = []; // par box : voyants et halos « ne pas déranger », des deux côtés de la porte
  const tvBody = lit('#111216', 0.02, { roughness: 0.3, metalness: 0.4 });
  const boxes = []; // par box : plaques, télé, points pour l'habillage

  BOXES.forEach(({ x0, x1, side }, b) => {
    const front = side * CORRIDOR, backZ = side * BOX_BACK;
    const doorX = x0 + 4.8; // entre la table et les postes d'origine : l'allée d'entrée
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
    // voyant « ne pas déranger », à droite de la plaque, des deux côtés de la porte
    lamps[b] = [];
    for (const face of [-1, 1]) {
      box(0.24, 0.24, 0.03, tvBody, doorX + 0.88, 2.35, front + face * 0.03); // boîtier
      const lamp = new THREE.Mesh(lampGeo, lampOff);
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.visible = false;
      halo.renderOrder = 2;
      for (const [m, dz] of [[lamp, 0.05], [halo, 0.055]]) {
        m.position.set(doorX + 0.88, 2.35, front + face * dz);
        m.rotation.y = face > 0 ? 0 : Math.PI;
        scene.add(m);
      }
      lamps[b].push({ lamp, halo });
    }
    lamps[b].light = emitters.add({ x: doorX + 0.88, y: 2.35, z: front - side * 0.3, color: '#ff2a1a', intensity: 1.2, range: 3, near: 0.1, on: false }, 'office');

    // Mur de la télé (w = 0 du repère du box) : le mur du fond pour les box du nord, la façade vitrée pour ceux du
    // sud ; tout le box regarde vers +Z. Les écrans eux-mêmes sont des objets de l'aménagement (furniture.js) ; leur
    // image d'attente (nom du box) est dessinée ici.
    const wallZ = side < 0 ? -BOX_BACK : CORRIDOR;
    const standby = canvasTexture(1024, 576);
    drawStandby(standby.g, BOX_NAMES[b]);

    const islands = [side * 3.8, side * 7.6]; // îlots de postes d'origine (le thème « Bureau » y pose ses tapis)
    boxes.push({ x0, side, wallZ, islands, plate, standby });
  });

  // ---------- plantes, coin d'attente, tableaux ----------
  const place = (name, x, z, ry = 0, y = 0) => {
    const o = prop(name, { glow: GLOW, shadow: y === 0 }); // ombre pour ce qui est posé au sol
    o.position.set(x, y, z);
    o.rotation.y = ry;
    scene.add(o);
    const lamp = LAMP_PROPS[name];
    if (lamp) emitters.add({ x, y: y + propSize(name).y * lamp[0], z, color: lamp[1], intensity: lamp[2], range: lamp[3] }, 'office');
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
  // ---------- box : thème (themes.js : sol, style, meubles du thème) et aménagement (furniture.js) ----------
  // Leurs obstacles sont à part : ils changent avec le thème et l'aménagement (room.js refait la grille des chemins).
  const furniture = createFurniture(scene, { frames: boxes, lit, boardMaterial: (id) => boardPage(id).material });
  boxes.forEach((o, b) => { furniture.shareMaterial(b).map = o.standby.tex; });
  const themes = BOXES.map(() => ({ key: '', decor: true, group: null, obstacles: [] }));
  function buildBoxTheme(b, key, decor) {
    const t = themes[b];
    if (t.group) disposeTheme(t.group);
    const { list, rect: r, circle: c } = createObstacles();
    emitters.removeTag(`theme:${b}`);
    const built = buildTheme(key, boxes[b], r, c, { decor, tag: `theme:${b}` });
    Object.assign(t, { key, decor, group: built.group, obstacles: list });
    scene.add(t.group);
    furniture.setStyle(b, built.style);
    setBoxMood(b);
    refreshSeats(b);
  }
  /**
   * Places du box b (numéros b * BOX_SEAT_MAX + i) : celles de son aménagement, puis les fauteuils et canapés du décor
   * de son thème s'il le garde (themeSeats, marquées decor : un autre thème ne les a pas).
   */
  function refreshSeats(b) {
    const f = boxes[b], t = themes[b];
    // l'aménagement appliqué décide (comme pour le serveur), pas celui d'un aperçu dans l'éditeur
    const decorSeats = layouts[b].decor ? themeSeats(t.key).map((s) => ({ x: toUnits(f.x0 + s.u), y: toUnits(f.wallZ + s.w), heading: s.heading, box: b, pose: s.pose, seatY: s.seatY, front: true, decor: true })) : [];
    const list = [...(furniture.seats(b) ?? []), ...decorSeats];
    for (let i = 0; i < BOX_SEAT_MAX; i++) seats[b * BOX_SEAT_MAX + i] = list[i] ? { id: b * BOX_SEAT_MAX + i, ...list[i] } : null;
  }
  /**
   * Pénombre du box (lighting.js) : celle de son thème s'il garde ses meubles (ce sont ses lampes qui éclairent),
   * un peu tamisé s'il n'a que des lampes posées dans l'éditeur, sinon éclairé comme un bureau.
   */
  function setBoxMood(b, layout = layouts?.[b]) {
    const lamps = !!layout?.items.some((it) => LAMP_PROPS[it.k]);
    const mood = Math.min(themes[b].decor ? THEME_MOODS[themes[b].key] ?? 1 : 1, lamps ? 0.55 : 1);
    const { x0, x1, side } = BOXES[b];
    const z0 = side * BOX_CORRIDOR, z1 = side * BOX_BACK;
    setAmbientZone(`box:${b}`, { x0, x1, z0: Math.min(z0, z1), z1: Math.max(z0, z1) }, mood);
  }
  const layouts = BOXES.map((box) => defaultLayout(box.side));
  /** Aménagement appliqué : 3D, obstacles, places (numéros b * BOX_SEAT_MAX + i). */
  function setBoxLayout(b, layout) {
    layouts[b] = layout;
    if (themes[b].decor !== layout.decor) buildBoxTheme(b, themes[b].key, layout.decor);
    furniture.setLayout(b, layout);
    setBoxMood(b);
    refreshSeats(b);
  }
  BOXES.forEach((_, b) => { buildBoxTheme(b, DEFAULT_BOX_THEMES[b], true); setBoxLayout(b, layouts[b]); });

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
    /** Obstacles du décor, thèmes et aménagements des box compris (à relire après setBoxTheme, setBoxLayout). */
    obstacles: () => [...obstacles, ...themes.flatMap((t) => t.obstacles), ...furniture.obstacles()],
    /** Change le décor d'un box (thème de BOX_THEMES). */
    setBoxTheme: (b, key) => buildBoxTheme(b, key, layouts[b].decor),
    /** Change l'aménagement d'un box (shared.js) ; ses places sont refaites (celles en trop deviennent null). */
    setBoxLayout,
    boxLayout: (b) => layouts[b],
    /** Aperçu d'un aménagement en cours d'édition (null : fin de l'aperçu). Ni places ni obstacles. */
    previewBoxLayout(b, layout) {
      const decor = (layout ?? layouts[b]).decor;
      if (themes[b].decor !== decor) buildBoxTheme(b, themes[b].key, decor);
      furniture.preview(b, layout);
      setBoxMood(b, layout ?? layouts[b]);
    },
    /** Contour d'un objet dans l'éditeur (null : aucun). */
    highlight: (b, it) => furniture.highlight(b, it),
    /** Centre d'un box (mètres), pour la caméra de l'éditeur. */
    boxCenter: (b) => ({ x: boxes[b].x0 + BOX_W / 2, z: boxes[b].wallZ + BOX_D / 2 }),
    /** Point du sol (mètres) dans le repère du box : [u, w]. */
    toBox: (b, x, z) => [x - boxes[b].x0, z - boxes[b].wallZ],
    seats,
    /** Page du tableau id (0 : hall ; boxBoardId), créée au besoin : { canvas, texture } ; existe-t-elle déjà ? */
    boardPage,
    hasBoardPage: (id) => !!boards[id],
    /** Tableau fixe du hall : { mesh, canvas, texture }. */
    hallBoard: boards[0],
    /** Pages des tableaux blancs posés dans le box b (clic : écrire ; userData.board). */
    boardMeshes: (b) => furniture.boardMeshes(b),
    /** Zones de saisie des objets muraux et des télés du box b (éditeur d'aménagement). */
    pickables: (b) => furniture.pickables(b),
    /**
     * Écrans de partage, par box : leur matière commune (screen.js y met la mosaïque des partages, ou l'image d'attente
     * standby) ; shareScreens : leurs maillages (clic : voir les partages en grand).
     */
    tvs: boxes.map(({ standby }, b) => ({ material: furniture.shareMaterial(b), standby: standby.tex })),
    shareScreens: (b) => furniture.shareScreens(b),
    /** Télés de chaînes d'un box (tv.js) : image de la télé n, et leurs écrans (clic ; userData.n = rang). */
    setChannelImage: (b, n, tex) => furniture.setChannelImage(b, n, tex),
    channelScreens: (b) => furniture.channelScreens(b),
    /** Voyants « ne pas déranger » d'un box : rouges (on) ou éteints. */
    setBoxDnd(b, on) {
      for (const { lamp, halo } of lamps[b] ?? []) { lamp.material = on ? lampOn : lampOff; halo.visible = on; }
      if (lamps[b]) emitters.setOn(lamps[b].light, on);
    },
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
      // le plus proche des tableaux du box devant lesquels on se tient (à moins de 1,4 m, pas trop sur le côté)
      const u = mx - boxes[b].x0, w = mz - boxes[b].wallZ;
      let best = null;
      for (const it of layouts[b].items) {
        if (!LAYOUT_ITEMS[it.k]?.board) continue;
        const a = (it.r * Math.PI) / 4, du = u - it.u, dw = w - it.w;
        const d = du * Math.sin(a) + dw * Math.cos(a), side = du * Math.cos(a) - dw * Math.sin(a);
        if (d > 0 && d < 1.4 && Math.abs(side) < 2.4 && (!best || d < best.d)) best = { i: boxBoardId(b, it.n ?? 0), d };
      }
      return best;
    },
  };
}
