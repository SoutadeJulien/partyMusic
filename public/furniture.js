// Aménagement des box en 3D (shared.js : LAYOUT_ITEMS, layoutSeats) : postes de travail, tables de réunion et leurs
// chaises (au style du thème du box), objets posés, revêtement intérieur des cloisons (verre dépoli, couleur, papier peint).
//
// Optimisé pour ne pas ramer : chaque pièce (bureau, écran, chaise, plante…) est dessinée en une seule commande pour
// tous les box (InstancedMesh). Les instances sont réécrites en place à chaque changement, sans recréer de maillage tant
// que la réserve suffit ; un déplacement dans l'éditeur ne coûte qu'une réécriture de matrices, une fois par image.
// Seules les tables de réunion (une géométrie par taille et par thème) sont des objets à part, clonés.
import * as THREE from './vendor/three/three.module.min.js';
import { propParts, propSize, RUG_Y, rugScaleY } from './props.js';
import { shadowPart } from './shadows.js';
import { buildTable, disposeTheme, TABLE_Y, banner, neonSign, galaxy, painting } from './themes.js';
import { createObstacles } from './obstacles.js';
import { emitters, LAMP_PROPS } from './lighting.js';
import {
  BOX_W, BOX_D, BOX_SEAT_MAX, LAYOUT_ITEMS, DEFAULT_WALL_COLOR, WALL_DEPTH, BOARD_W, BOARD_H, boxBoardId, itemPoint, tableChairs, tableLength, layoutSeats, toUnits,
} from './shared.js';

const GLOW = 0.3;       // clarté des objets (comme office.js et themes.js)
const WALL_H = 2.6;     // hauteur des cloisons
const SIDE_INSET = 0.04; // revêtement des cloisons vitrées : devant leur bande dépolie, derrière le tableau blanc
const BACK_INSET = 0.012; // mur du fond : derrière les objets muraux
/**
 * Télés (LAYOUT_ITEMS screen) : écran 16:9 de w x h, centré à la hauteur y, tourné vers +Z ; sur pied (stand) ou
 * accrochée au mur (son dos contre la cloison, wallMount). L'écran de partage mural a la taille de l'ancienne télé fixe.
 */
const TV_SPECS = {
  tv: { w: 1.6, h: 0.9, y: 1.45, stand: true },
  shareTv: { w: 1.6, h: 0.9, y: 1.45, stand: true },
  tvWall: { w: 2.0, h: 1.125, y: 1.55 },
  shareTvWall: { w: 3.2, h: 1.8, y: 1.5 },
};
/**
 * Objets accrochés aux murs (LAYOUT_ITEMS du groupe « Aux murs »), tournés vers +Z, dos à la cloison : un modèle de
 * props.js (prop, posé à la hauteur y), une image dessinée (draw : w x h centrée en y ; bright : clarté ; light : il
 * éclaire devant lui), le tableau blanc (board) ou la torche.
 */
const WALL_SPECS = {
  whiteboard: { board: true, w: 4, h: (4 * BOARD_H) / BOARD_W, y: 1.45 },
  painting: { prop: 'painting', y: 1.55 },
  paintingSmall: { prop: 'paintingSmall', y: 1.5 },
  frameA: { prop: 'frameA', y: 1.2 },
  frameB: { prop: 'frameB', y: 1.5 },
  artWarm: { draw: painting(['#2b1d2f', '#c2557a', '#f2b880', '#7a5ea8'], 3), w: 1.3, h: 0.9, y: 1.65 },
  artCool: { draw: painting(['#1d2a2f', '#e0a64a', '#5fa8a0', '#d8d0c0'], 11), w: 1.3, h: 0.9, y: 1.65 },
  galaxy: { draw: galaxy, w: 2.4, h: 1.3, y: 1.6, bright: 1, light: '#7a6cff' },
  neonCafe: { draw: neonSign('CAFÉ', '#ffb347'), w: 2.2, h: 0.8, y: 1.75, bright: 1, light: '#ffb347' },
  neonGame: { draw: neonSign('GAME ON', '#d63cff'), w: 2.4, h: 0.8, y: 1.8, bright: 1, light: '#d63cff' },
  neonGG: { draw: neonSign('GG', '#2ad4ff'), w: 1.0, h: 0.8, y: 1.8, bright: 1, light: '#2ad4ff' },
  bannerRed: { draw: banner('#9d0208'), w: 0.7, h: 1.4, y: 1.7, bright: 0.85 },
  bannerBlue: { draw: banner('#1d4ed8'), w: 0.7, h: 1.4, y: 1.7, bright: 0.85 },
  torch: { torch: true, w: 0.3, h: 0.6, y: 1.7, light: '#ffb347' },
};
/**
 * Taille d'un objet mural ou d'une télé, vu de face : { w, h, cy (hauteur de son centre), z (taille de la télé) }, ou
 * null. Une télé agrandie (it.z) : sur pied, son bas reste au-dessus du pied ; au mur, elle reste entre sol et plafond.
 */
function faceOf(it) {
  const t = TV_SPECS[it.k] ?? WALL_SPECS[it.k];
  if (!t) return null;
  if (t.prop) { const s = propSize(t.prop); return { w: s.x, h: s.y, cy: t.y + s.y / 2, z: 1 }; }
  const z = TV_SPECS[it.k] ? it.z ?? 1 : 1, w = t.w * z, h = t.h * z;
  if (!TV_SPECS[it.k] || z === 1) return { w, h, cy: t.y, z };
  if (t.stand) return { w, h, cy: t.y - t.h / 2 + h / 2, z };
  return { w, h, cy: Math.min(Math.max(t.y, 0.15 + h / 2), Math.max(2.55 - h / 2, 0.15 + h / 2)), z };
}

// ---------- empreintes (mètres, repère de l'objet) ----------

/** Rectangle occupé par un objet (repère de l'objet) : [x0, x1, z0, z1]. Le poste compte sa chaise. */
export function footprint(it) {
  if (it.k === 'desk') return [-0.66, 0.66, -0.45, 1.05];
  if (it.k === 'table') {
    if (it.c === 4) return [-1.25, 1.25, -1.25, 1.25];
    const h = tableLength(it.c) / 2 + 0.2;
    return [-1.3, 1.3, -h, h];
  }
  if (it.k === 'chair') return [-0.28, 0.28, -0.28, 0.28];
  const tv = TV_SPECS[it.k];
  if (tv?.stand) { const { w } = faceOf(it); return [-w / 2 - 0.03, w / 2 + 0.03, -0.3, 0.3]; }
  if (LAYOUT_ITEMS[it.k]?.wall) { // un peu devant : facile à attraper (au sol, dans l'éditeur)
    const { w } = faceOf(it);
    return [-w / 2 - 0.05, w / 2 + 0.05, -WALL_DEPTH / 2, WALL_DEPTH / 2 + 0.25];
  }
  const s = propSize(it.k);
  return [-s.x / 2, s.x / 2, -s.z / 2, s.z / 2];
}
/** Ce qui gêne le passage (repère de l'objet), ou null : le poste sans sa chaise, la table sans les siennes. */
function solid(it) {
  if (LAYOUT_ITEMS[it.k].rug || it.k === 'chair' || it.k === 'highStool') return null;
  if (it.k === 'desk') return [-0.63, 0.63, -0.42, 0.32];
  if (it.k === 'table') return it.c === 4 ? [-0.62, 0.62, -0.62, 0.62] : [-0.6, 0.6, -tableLength(it.c) / 2, tableLength(it.c) / 2];
  if (LAYOUT_ITEMS[it.k].wall) return null; // au mur : rien au sol
  if (TV_SPECS[it.k]) return [-0.38, 0.38, -0.3, 0.3]; // télé sur pied : le pied seul
  return footprint(it);
}
/** Étendue d'un objet tourné dans le repère du box, autour de son centre : [du0, du1, dw0, dw1]. */
export function extent(it) {
  const [x0, x1, z0, z1] = footprint(it);
  const pts = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([x, z]) => itemPoint({ u: 0, w: 0, r: it.r }, x, z));
  return [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
}
/** Le point (u, w) du box est-il sur l'objet ? */
export function itemContains(it, u, w) {
  const a = (it.r * Math.PI) / 4, du = u - it.u, dw = w - it.w;
  const x = du * Math.cos(a) - dw * Math.sin(a), z = du * Math.sin(a) + dw * Math.cos(a); // inverse de itemPoint
  const [x0, x1, z0, z1] = footprint(it);
  return x >= x0 && x <= x1 && z >= z0 && z <= z1;
}

// ---------- papiers peints (dessinés une fois, répétés) ----------

const papers = new Map();
/** Texture d'un papier peint (WALLPAPERS) ; userData.meters : largeur couverte par une image. */
function wallpaper(key) {
  if (papers.has(key)) return papers.get(key);
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  let rnd = 1;
  const r = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  /** Dessine aussi de l'autre côté des bords : l'image se répète sans couture. */
  const wrap = (draw) => { for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { g.save(); g.translate(dx, dy); draw(); g.restore(); } };
  const fill = (color) => { g.fillStyle = color; g.fillRect(0, 0, S, S); };
  let meters = 1;
  switch (key) {
    case 'stripes':
      fill('#ece4d2');
      for (let i = 0; i < 8; i += 2) { g.fillStyle = '#d3c19b'; g.fillRect((i * S) / 8, 0, S / 8, S); }
      g.fillStyle = '#b89f6e';
      for (let i = 0; i < 8; i++) g.fillRect((i * S) / 8 - 1, 0, 2, S);
      meters = 0.8;
      break;
    case 'damask': {
      fill('#2f4a5a');
      g.fillStyle = '#47697c';
      const motif = (x, y) => {
        g.beginPath();
        g.moveTo(x, y - 90);
        g.bezierCurveTo(x + 70, y - 40, x + 50, y + 40, x, y + 90);
        g.bezierCurveTo(x - 50, y + 40, x - 70, y - 40, x, y - 90);
        g.fill();
        g.beginPath(); g.arc(x, y, 22, 0, Math.PI * 2); g.fillStyle = '#5a7f93'; g.fill(); g.fillStyle = '#47697c';
        for (const s of [-1, 1]) { g.beginPath(); g.ellipse(x + s * 48, y - 70, 14, 30, s * 0.6, 0, Math.PI * 2); g.fill(); }
      };
      wrap(() => { motif(S / 4, S / 4); motif((3 * S) / 4, (3 * S) / 4); });
      meters = 0.9;
      break;
    }
    case 'brick': {
      fill('#d6cdc2');
      const rows = 8, h = S / rows, w = S / 4;
      for (let y = 0; y < rows; y++) for (let x = -1; x < 5; x++) {
        const v = Math.floor(r() * 30) - 15;
        g.fillStyle = `rgb(${165 + v},${86 + v / 2},${60 + v / 2})`;
        g.fillRect(x * w + (y % 2) * (w / 2) + 3, y * h + 3, w - 6, h - 6);
      }
      meters = 1.0;
      break;
    }
    case 'wood':
      for (let i = 0; i < 6; i++) {
        const v = Math.floor(r() * 26) - 13;
        g.fillStyle = `rgb(${168 + v},${122 + v},${80 + v})`;
        g.fillRect((i * S) / 6, 0, S / 6, S);
        g.strokeStyle = 'rgba(70,40,20,0.25)';
        for (let k = 0; k < 6; k++) { g.beginPath(); const x = (i * S) / 6 + 8 + r() * (S / 6 - 16); g.moveTo(x, 0); g.bezierCurveTo(x + 6, S / 3, x - 6, (2 * S) / 3, x, S); g.stroke(); }
        g.fillStyle = 'rgba(50,30,15,0.6)';
        g.fillRect((i * S) / 6, 0, 3, S);
      }
      meters = 1.0;
      break;
    case 'dots':
      fill('#f3eee4');
      g.fillStyle = '#d98c6a';
      wrap(() => { for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.beginPath(); g.arc(x * (S / 4) + (y % 2) * (S / 8) + S / 8, y * (S / 4) + S / 8, 14, 0, Math.PI * 2); g.fill(); } });
      meters = 0.6;
      break;
    case 'chevron': {
      fill('#e5e9f0');
      g.fillStyle = '#3b4252';
      const n = 4, h = S / n;
      for (let i = 0; i < n; i++) {
        g.beginPath();
        for (let x = 0; x <= S; x += S / 4) g.lineTo(x, i * h + (((x / (S / 4)) % 2) ? h * 0.25 : h * 0.75) - h * 0.25);
        for (let x = S; x >= 0; x -= S / 4) g.lineTo(x, i * h + (((x / (S / 4)) % 2) ? h * 0.25 : h * 0.75) + h * 0.12 - h * 0.25);
        g.fill();
      }
      meters = 0.8;
      break;
    }
    case 'diamond':
      fill('#e8dcc8');
      g.fillStyle = '#c4a87a';
      wrap(() => { for (const [x, y] of [[S / 2, S / 2], [0, 0]]) { g.beginPath(); g.moveTo(x, y - S / 2); g.lineTo(x + S / 4, y); g.lineTo(x, y + S / 2); g.lineTo(x - S / 4, y); g.fill(); } });
      g.strokeStyle = '#8f6f45';
      g.lineWidth = 2;
      wrap(() => { g.beginPath(); g.moveTo(0, 0); g.lineTo(S, S); g.moveTo(S, 0); g.lineTo(0, S); g.stroke(); });
      meters = 0.7;
      break;
    case 'leaves':
      fill('#1f3d2b');
      wrap(() => {
        for (let i = 0; i < 26; i++) {
          const x = r() * S, y = r() * S, a = r() * Math.PI * 2, s = 18 + r() * 26;
          g.fillStyle = r() < 0.5 ? '#3f7a52' : '#5c9a6a';
          g.beginPath(); g.ellipse(x, y, s, s * 0.42, a, 0, Math.PI * 2); g.fill();
          g.strokeStyle = 'rgba(20,50,30,0.6)';
          g.beginPath(); g.moveTo(x - Math.cos(a) * s, y - Math.sin(a) * s); g.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s); g.stroke();
        }
        rnd = 1; // même tirage pour chaque copie : les feuilles coupées au bord se raccordent
      });
      meters = 1.2;
      break;
    case 'subway': {
      fill('#bfc4c9');
      const rows = 8, h = S / rows, w = S / 2;
      for (let y = 0; y < rows; y++) for (let x = -1; x < 3; x++) {
        g.fillStyle = '#f5f6f4';
        g.fillRect(x * w + (y % 2) * (w / 2) + 2, y * h + 2, w - 4, h - 4);
      }
      meters = 0.6;
      break;
    }
    default: // béton
      fill('#9ea1a3');
      for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${r() * 0.08})`; g.fillRect(r() * S, r() * S, 3, 3); }
      g.strokeStyle = 'rgba(0,0,0,0.12)';
      g.strokeRect(0, 0, S, S); // joints de banche
      meters = 1.5;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.userData.meters = meters;
  papers.set(key, tex);
  return tex;
}

// ---------- écrans des postes ----------

function codeScreen(chart) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 150;
  const g = c.getContext('2d');
  g.fillStyle = chart ? '#101826' : '#0d1b2a';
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
  if (chart) { // second écran : un graphique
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

/**
 * @param {THREE.Scene} scene
 * @param {object} o
 * @param {{x0:number, wallZ:number, side:number}[]} o.frames  repère de chaque box (office.js)
 * @param {(color:string, k?:number, o?:object) => THREE.Material} o.lit  matériau du bureau (office.js)
 */
/**
 * @param {THREE.Scene} scene
 * @param {object} o
 * @param {object[]} o.frames  box (office.js) : { x0, wallZ, side }
 * @param {Function} o.lit     matière éclairée (office.js)
 * @param {(id: number) => THREE.Material} o.boardMaterial  matière d'un tableau blanc (son dessin, office.js)
 */
export function createFurniture(scene, { frames, lit, boardMaterial }) {
  const root = new THREE.Group();
  scene.add(root);

  // Pièces dessinées ici (écrans doubles, cloison d'îlot) ; le reste vient de props.js.
  const PARTS = {
    monitor: [new THREE.BoxGeometry(0.6, 0.36, 0.03), lit('#1b1d22', 0.05)],
    screenA: [new THREE.PlaneGeometry(0.56, 0.32), new THREE.MeshBasicMaterial({ map: codeScreen(false) })],
    screenB: [new THREE.PlaneGeometry(0.56, 0.32), new THREE.MeshBasicMaterial({ map: codeScreen(true) })],
    stand: [new THREE.BoxGeometry(0.05, 0.2, 0.05), lit('#2a2c31', 0.1)],
    foot: [new THREE.BoxGeometry(0.22, 0.015, 0.16), lit('#2a2c31', 0.1)],
    mug: [new THREE.CylinderGeometry(0.04, 0.035, 0.1, 10), lit('#e9e4da', 0.35)],
    spine: [new THREE.BoxGeometry(1.44, 0.4, 0.03), lit('#56657a', 0.3, { roughness: 0.95 })],
    tvBase: [new THREE.BoxGeometry(0.76, 0.04, 0.6), lit('#2a2c31', 0.1, { roughness: 0.4, metalness: 0.5 })],
    tvPole: [new THREE.BoxGeometry(0.1, 1, 0.06), lit('#2a2c31', 0.1, { roughness: 0.4, metalness: 0.5 })],
    torchStick: [new THREE.BoxGeometry(0.05, 0.4, 0.05), lit('#3b2a1a', 0.1)],
    torchFlame: [new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb347').multiplyScalar(1.8) })],
    torchTip: [new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff6a1a').multiplyScalar(1.8) })],
  };
  const tvBodyMat = lit('#111216', 0.02, { roughness: 0.3, metalness: 0.4 });
  for (const [k, t] of Object.entries(TV_SPECS)) PARTS[`body:${k}`] = [new THREE.BoxGeometry(t.w + 0.08, t.h + 0.08, t.stand ? 0.05 : WALL_DEPTH), tvBodyMat];
  // Écrans des télés : un maillage par télé posée (pas d'instances : chacune peut avoir son image).
  //   - chaînes : une matière par télé (son rang dans le box), dont tv.js remplace l'image (chaîne, carton, écran noir) ;
  //   - partage : une matière par box, la même mosaïque sur tous ses écrans (screen.js, image d'attente sinon).
  const tvGeos = Object.fromEntries(Object.entries(TV_SPECS).map(([k, t]) => [k, new THREE.PlaneGeometry(t.w, t.h)]));
  const TINT = 0.85; // allumée : lumineuse, mais sous le seuil du halo : l'image reste lisible
  const channelMats = frames.map(() => []);
  function channelMat(b, n) {
    return (channelMats[b][n] ??= new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(0.02) }));
  }
  const shareMats = frames.map(() => new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(TINT) }));
  const tvScreens = frames.map(() => []); // par box : { mesh, k, n (rang parmi les télés de chaînes) }

  // ---------- objets muraux : images dessinées (une matière par sorte), tableaux blancs, zones de saisie ----------
  const drawn = new Map(); // sorte -> { geometry, material }
  function drawnOf(k) {
    if (drawn.has(k)) return drawn.get(k);
    const t = WALL_SPECS[k], c = document.createElement('canvas');
    c.width = 256; c.height = Math.round((256 * t.h) / t.w);
    t.draw(c.getContext('2d'), c.width, c.height);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
    material.color.setScalar(t.bright ?? 0.8);
    const d = { geometry: new THREE.PlaneGeometry(t.w, t.h), material };
    drawn.set(k, d);
    return d;
  }
  const pictures = frames.map(() => []); // par box : maillages des images dessinées
  // tableau blanc : cadre, rebord et feutres (un modèle, cloné), la page (matière du tableau, office.js) à part
  const markerGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.14, 8);
  const boardTemplate = (() => {
    const { w, h } = WALL_SPECS.whiteboard, g = new THREE.Group();
    const frameMat = lit('#8a8f99', 0.2, { metalness: 0.8, roughness: 0.3 });
    const part = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
    part(new THREE.BoxGeometry(w + 0.12, h + 0.12, 0.04), frameMat, 0, 0, -0.025);
    part(new THREE.BoxGeometry(w * 0.6, 0.04, 0.1), frameMat, 0, -h / 2 - 0.08, 0.05); // rebord à feutres
    ['#111111', '#e63946', '#1d4ed8', '#15803d'].forEach((c, i) => { part(markerGeo, new THREE.MeshBasicMaterial({ color: c }), -0.6 + i * 0.2, -h / 2 - 0.05, 0.06).rotation.z = Math.PI / 2; });
    return g;
  })();
  const boardGeo = new THREE.PlaneGeometry(WALL_SPECS.whiteboard.w, WALL_SPECS.whiteboard.h);
  const boardObjs = frames.map(() => []); // par box : { group, mesh (la page, userData.board) }
  // Zones de saisie : un rectangle invisible devant chaque objet mural et chaque télé, pour l'attraper dans l'éditeur
  // par sa face (au sol, le point visé tomberait derrière la cloison) ; userData.i : son rang dans l'aménagement.
  const pickMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  const pickGeos = new Map();
  const picks = frames.map(() => []);

  // ---------- réserves d'instances : une par pièce, pour tous les box ----------
  const pools = new Map(); // clé -> { parts, meshes, cap, mats, n }
  function pool(key) {
    let p = pools.get(key);
    if (p) return p;
    let parts;
    if (PARTS[key]) parts = [{ geometry: PARTS[key][0], material: PARTS[key][1], matrix: new THREE.Matrix4() }];
    else {
      const [name, shadow] = key.split('|');
      parts = propParts(name, GLOW, { rug: LAYOUT_ITEMS[name]?.rug ? 'layout' : false });
      if (shadow) { const s = propSize(name); parts.push(shadowPart(s.x * 1.15, s.z * 1.15)); }
    }
    p = { parts, meshes: [], cap: 0, mats: [], n: 0 };
    pools.set(key, p);
    return p;
  }
  const add = (key, m) => { const p = pool(key); (p.mats[p.n] ??= new THREE.Matrix4()).copy(m); p.n++; };
  const tmp = new THREE.Matrix4();
  function commit() {
    for (const p of pools.values()) {
      if (p.n > p.cap) { // réserve trop petite : on refait les maillages, avec de la marge
        for (const im of p.meshes) { im.removeFromParent(); im.dispose(); }
        p.cap = Math.ceil(p.n * 1.5) + 8;
        p.meshes = p.parts.map((pt) => {
          const im = new THREE.InstancedMesh(pt.geometry, pt.material, p.cap);
          im.renderOrder = pt.renderOrder ?? 0;
          root.add(im);
          return im;
        });
      }
      p.meshes.forEach((im, j) => {
        const local = p.parts[j].matrix;
        for (let i = 0; i < p.n; i++) im.setMatrixAt(i, tmp.multiplyMatrices(p.mats[i], local));
        im.count = p.n;
        im.visible = p.n > 0;
        im.instanceMatrix.needsUpdate = true;
        if (p.n) im.computeBoundingSphere();
      });
    }
  }

  // ---------- état par box ----------
  const layouts = frames.map(() => null);   // aménagement appliqué
  const previews = frames.map(() => null);  // aménagement en cours d'édition (affiché à la place)
  const styles = frames.map(() => ({ table: {}, chair: 'officeChair', onTable: [], onTableN: 0 }));
  const tables = frames.map(() => ({ templates: new Map(), objs: [] })); // tables : modèles par taille, clones posés
  const walls = frames.map(() => ({ key: '', mesh: null }));
  const obstacleLists = frames.map(() => []);
  const seatLists = frames.map(() => []);

  const up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), scale = new THREE.Vector3();
  const q = new THREE.Quaternion(), v = new THREE.Vector3();
  const itemM = new THREE.Matrix4(), localM = new THREE.Matrix4(), out = new THREE.Matrix4();
  /** Place `key` dans le repère de l'objet courant (itemM) ; sy : échelle verticale (tapis aplatis). */
  const put = (key, x, y, z, ry = 0, sy = 1) =>
    add(key, out.multiplyMatrices(itemM, localM.compose(v.set(x, y, z), q.setFromAxisAngle(up, ry), sy === 1 ? one : scale.set(1, sy, 1))));
  /** Comme put, agrandi de s en largeur et en hauteur (boîtier d'une télé agrandie). */
  const putScaled = (key, x, y, z, s) =>
    add(key, out.multiplyMatrices(itemM, localM.compose(v.set(x, y, z), q.setFromAxisAngle(up, 0), scale.set(s, s, 1))));
  const prop = (name, shadow) => `${name}|${shadow ? 's' : ''}`;

  function workstation(rnd) {
    put(prop('desk', true), 0, 0, 0);
    for (const [mx, ang, scr] of [[-0.31, 0.16, 'screenA'], [0.31, -0.16, 'screenB']]) { // deux écrans
      put('monitor', mx, 1.12, -0.2, ang);
      put(scr, mx + Math.sin(ang) * 0.016, 1.12, -0.2 + Math.cos(ang) * 0.016, ang);
      put('stand', mx, 0.86, -0.23);
      put('foot', mx, 0.765, -0.23);
    }
    put('spine', 0, 0.96, -0.42); // cloison au dos du bureau (deux postes dos à dos : la même)
    put(prop('pcCase'), 0.5, 0, -0.12, Math.PI / 2);
    put(prop('keyboard'), -0.05, 0.76, 0.1);
    put(prop('mousePad'), 0.32, 0.76, 0.1);
    put(prop('mouse'), 0.32, 0.765, 0.1);
    put(prop('officeChair', true), 0, 0, 0.72, Math.PI); // dossier côté allée, assise vers le bureau
    // un peu de vie sur le bureau
    const r = rnd();
    if (r < 0.35) put('mug', -0.5, 0.81, 0.05);
    else if (r < 0.55) put(prop(rnd() < 0.5 ? 'books' : 'books2'), -0.45, 0.76, 0.0, rnd() * 0.6 - 0.3);
    else if (r < 0.7) put(prop(rnd() < 0.5 ? 'cactus' : 'cactus2'), -0.52, 0.76, -0.1);
    else if (r < 0.8) put(prop('notepad'), -0.45, 0.76, 0.12, rnd() * 0.5);
    else if (r < 0.88) put(prop('deskLamp'), -0.52, 0.76, -0.18, 0.5);
    else if (r < 0.92) put(prop('plantDesk'), -0.52, 0.76, -0.12);
    else if (r < 0.96) put(prop('sodaCan'), -0.5, 0.76, 0.05);
    else if (r < 0.98) put(prop('cupcakeCherry'), -0.5, 0.76, 0.08);
    else put(prop('hotdog'), -0.45, 0.76, 0.1, 0.4);
    if (rnd() < 0.3) put(prop('stickyNote'), -0.52, 1.17, -0.18, 0.16); // post-it sur l'écran de gauche
  }

  function meetingTable(b, it, rnd, k) {
    const style = styles[b], t = tables[b];
    for (const ch of tableChairs(it.c)) put(prop(style.chair, true), ch.x, 0, ch.z, ch.h);
    const n = Math.round((style.onTableN * it.c) / 10);
    for (let i = 0; i < n && style.onTable.length; i++) {
      const name = style.onTable[Math.floor(rnd() * style.onTable.length)];
      const [x, z] = it.c === 4 ? [(rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.6] : [(rnd() - 0.5) * 0.7, (rnd() - 0.5) * (tableLength(it.c) - 0.6)];
      put(prop(name), x, TABLE_Y + 0.025, z, rnd() * 6.28);
    }
    if (!t.templates.has(it.c)) t.templates.set(it.c, buildTable(style.table, it.c));
    let obj = t.objs[k];
    if (!obj || obj.userData.c !== it.c) {
      obj?.removeFromParent();
      obj = t.templates.get(it.c).clone();
      obj.userData.c = it.c;
      t.objs[k] = obj;
      root.add(obj);
    }
    obj.position.set(frames[b].x0 + it.u, 0, frames[b].wallZ + it.w);
    obj.rotation.y = (it.r * Math.PI) / 4;
  }

  function placeBox(b) {
    const layout = previews[b] ?? layouts[b];
    const t = tables[b];
    let nTables = 0, nTvs = 0, nChannels = 0, nPictures = 0, nBoards = 0, nPicks = 0;
    const lights = []; // lampes posées : de vraies sources de lumière (lighting.js)
    if (layout) layout.items.forEach((it, i) => {
      const lamp = LAMP_PROPS[it.k];
      if (lamp) lights.push({ key: i, x: frames[b].x0 + it.u, y: propSize(it.k).y * lamp[0], z: frames[b].wallZ + it.w, color: lamp[1], intensity: lamp[2], range: lamp[3] });
      const glow = WALL_SPECS[it.k]?.light; // néon, torche : ils éclairent devant eux
      if (glow) {
        const a = (it.r * Math.PI) / 4, torch = WALL_SPECS[it.k].torch;
        lights.push({ key: i, x: frames[b].x0 + it.u + Math.sin(a) * 0.45, y: WALL_SPECS[it.k].y, z: frames[b].wallZ + it.w + Math.cos(a) * 0.45,
          color: glow, intensity: torch ? 3.6 : 4, range: torch ? 5.7 : 6, near: 0.1 });
      }
    });
    emitters.sync(`layout:${b}`, lights);
    if (layout) layout.items.forEach((it, i) => {
      const f = frames[b];
      itemM.compose(v.set(f.x0 + it.u, 0, f.wallZ + it.w), q.setFromAxisAngle(up, (it.r * Math.PI) / 4), one);
      let seed = 1 + (it.s ?? 0) * 7919;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      if (it.k === 'desk') workstation(rnd);
      else if (it.k === 'table') meetingTable(b, it, rnd, nTables++);
      else if (it.k === 'chair') put(prop(styles[b].chair, true), 0, 0, 0);
      else if (TV_SPECS[it.k]) television(b, it, nTvs++, LAYOUT_ITEMS[it.k].screen === 'channel' ? nChannels++ : -1);
      else if (WALL_SPECS[it.k]?.board) whiteboard(b, it, nBoards++);
      else if (WALL_SPECS[it.k]?.draw) picture(b, it, nPictures++);
      else if (WALL_SPECS[it.k]?.torch) {
        put('torchStick', 0, WALL_SPECS.torch.y - 0.2, 0.04);
        put('torchFlame', 0, WALL_SPECS.torch.y + 0.06, 0.04);
        put('torchTip', 0, WALL_SPECS.torch.y + 0.13, 0.04);
      } else if (WALL_SPECS[it.k]?.prop) put(prop(WALL_SPECS[it.k].prop), 0, WALL_SPECS[it.k].y, -0.01);
      else if (LAYOUT_ITEMS[it.k].rug) put(prop(it.k), 0, RUG_Y, 0, 0, rugScaleY(it.k));
      else put(prop(it.k, true), 0, 0, 0);
      if (faceOf(it)) pickZone(b, it, i, nPicks++);
    });
    for (const obj of t.objs.splice(nTables)) obj.removeFromParent();
    for (const { mesh } of tvScreens[b].splice(nTvs)) mesh.removeFromParent();
    for (const m of pictures[b].splice(nPictures)) m.removeFromParent();
    for (const o of boardObjs[b].splice(nBoards)) o.group.removeFromParent();
    for (const m of picks[b].splice(nPicks)) m.removeFromParent();
  }

  /** Pose un maillage à part dans le repère de l'objet it (x, y, z : point de l'objet ; tourné comme lui). */
  function place3(o, b, it, x, y, z) {
    const [u, w] = itemPoint(it, x, z), f = frames[b];
    o.position.set(f.x0 + u, y, f.wallZ + w);
    o.rotation.y = (it.r * Math.PI) / 4;
  }
  /** Image dessinée (toile, affiche, néon, bannière), contre la cloison. */
  function picture(b, it, k) {
    const d = drawnOf(it.k);
    let m = pictures[b][k];
    if (!m) { m = pictures[b][k] = new THREE.Mesh(); root.add(m); }
    m.geometry = d.geometry;
    m.material = d.material;
    place3(m, b, it, 0, WALL_SPECS[it.k].y, -WALL_DEPTH / 2 + 0.012);
  }
  /** Tableau blanc : sa page est celle de son emplacement (it.n : boxBoardId). */
  function whiteboard(b, it, k) {
    let o = boardObjs[b][k];
    if (!o) {
      const group = boardTemplate.clone();
      const mesh = new THREE.Mesh(boardGeo);
      group.add(mesh);
      root.add(group);
      o = boardObjs[b][k] = { group, mesh };
    }
    const id = boxBoardId(b, it.n ?? 0);
    if (o.mesh.userData.board !== id) { o.mesh.material = boardMaterial(id); o.mesh.userData = { board: id }; }
    place3(o.group, b, it, 0, WALL_SPECS.whiteboard.y, -WALL_DEPTH / 2 + 0.07); // la page à 7 cm de la cloison
  }
  /** Zone de saisie invisible devant la face de l'objet i (télé, objet mural). */
  function pickZone(b, it, i, k) {
    const { w, h, cy } = faceOf(it), key = `${w}x${h}`;
    if (!pickGeos.has(key)) pickGeos.set(key, new THREE.PlaneGeometry(w, h));
    let m = picks[b][k];
    if (!m) { m = picks[b][k] = new THREE.Mesh(pickGeos.get(key), pickMat); root.add(m); }
    m.geometry = pickGeos.get(key);
    m.userData = { i };
    place3(m, b, it, 0, cy, TV_SPECS[it.k]?.stand ? 0 : WALL_DEPTH / 2 + 0.06);
  }

  /** Télé : pied (sur pied) et boîtier en instances, écran à part ; n : rang parmi les télés de chaînes (-1 : partage). */
  function television(b, it, k, n) {
    const t = TV_SPECS[it.k], { cy, z } = faceOf(it);
    const front = t.stand ? -0.022 : WALL_DEPTH / 2 + 0.003; // devant du boîtier
    if (t.stand) {
      put('tvBase', 0, 0.02, 0);
      put('tvPole', 0, 0.54, -0.05);
      putScaled(`body:${it.k}`, 0, cy, -0.05, z);
    } else putScaled(`body:${it.k}`, 0, cy, 0, z);
    let sc = tvScreens[b][k];
    if (!sc) {
      sc = tvScreens[b][k] = { mesh: new THREE.Mesh(), k: '', n: -2 };
      root.add(sc.mesh);
    }
    if (sc.k !== it.k || sc.n !== n) {
      sc.k = it.k; sc.n = n;
      sc.mesh.geometry = tvGeos[it.k];
      sc.mesh.material = n >= 0 ? channelMat(b, n) : shareMats[b];
      sc.mesh.userData = { box: b, n };
    }
    const f = frames[b], a = (it.r * Math.PI) / 4;
    sc.mesh.position.set(f.x0 + it.u + Math.sin(a) * front, cy, f.wallZ + it.w + Math.cos(a) * front);
    sc.mesh.rotation.y = a;
    sc.mesh.scale.set(z, z, 1);
  }

  let pending = 0;
  function rebuild() {
    pending = 0;
    for (const p of pools.values()) p.n = 0;
    frames.forEach((_, b) => placeBox(b));
    commit();
  }
  /** Redessine à la prochaine image (plusieurs changements dans la même image : une seule fois). */
  const schedule = () => { pending ||= requestAnimationFrame(rebuild); };

  // ---------- revêtement des cloisons ----------
  function setWalls(b, spec) {
    const key = JSON.stringify(spec ?? { m: 'glass' });
    const wl = walls[b];
    if (wl.key === key) return;
    wl.key = key;
    if (wl.mesh) { wl.mesh.removeFromParent(); wl.mesh.geometry.dispose(); if (wl.mesh.material.userData.own) wl.mesh.material.dispose(); wl.mesh = null; }
    if (!spec || spec.m === 'glass') return;
    let material;
    const common = { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
    if (spec.m === 'frosted') material = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, emissive: 0x8a8d90, transparent: true, opacity: 0.72, roughness: 0.9, depthWrite: false, ...common });
    else if (spec.m === 'color') material = Object.assign(lit(spec.c ?? DEFAULT_WALL_COLOR, 0.22), common);
    else {
      const tex = wallpaper(spec.p);
      material = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.22, ...common });
    }
    material.userData.own = true; // la texture du papier peint, elle, est partagée (cache)
    const f = frames[b], meters = spec.m === 'paper' ? wallpaper(spec.p).userData.meters : 1;
    const plane = (len, x, z, ry) => {
      const g = new THREE.PlaneGeometry(len, WALL_H);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * len) / meters, (uv.getY(i) * WALL_H) / meters);
      return g.rotateY(ry).translate(x, WALL_H / 2, z);
    };
    const backW = f.side < 0 ? BACK_INSET : BOX_D - BACK_INSET; // le mur du fond (la façade, côté couloir, reste vitrée)
    const geos = [
      plane(BOX_D, f.x0 + SIDE_INSET, f.wallZ + BOX_D / 2, Math.PI / 2),
      plane(BOX_D, f.x0 + BOX_W - SIDE_INSET, f.wallZ + BOX_D / 2, -Math.PI / 2),
      plane(BOX_W, f.x0 + BOX_W / 2, f.wallZ + backW, f.side < 0 ? 0 : Math.PI),
    ];
    const merged = new THREE.BufferGeometry();
    const pos = [], uvs = [], idx = [];
    for (const g of geos) {
      const base = pos.length / 3;
      pos.push(...g.attributes.position.array);
      uvs.push(...g.attributes.uv.array);
      idx.push(...Array.from(g.index.array, (i) => i + base));
      g.dispose();
    }
    merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    merged.setIndex(idx);
    merged.computeVertexNormals();
    wl.mesh = new THREE.Mesh(merged, material);
    root.add(wl.mesh);
  }

  // ---------- surlignage (éditeur) ----------
  const outline = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([0, 1, 2, 3].map(() => new THREE.Vector3())),
    new THREE.LineBasicMaterial({ color: 0xff7a45, depthTest: false }));
  outline.renderOrder = 10;
  outline.visible = false;
  scene.add(outline);

  return {
    /**
     * Image de la télé de chaînes n (rang dans le box b, channelTvs) : une texture (chaîne, carton), ou null pour un
     * écran noir. Gardée même si cette télé n'est pas (encore) posée : les écrans se refont à la prochaine image.
     */
    setChannelImage(b, n, tex) {
      const m = channelMat(b, n);
      if (m.map === tex) return;
      m.map = tex;
      m.color.setScalar(tex ? TINT : 0.02);
      m.needsUpdate = true;
    },
    /** Écrans des télés de chaînes du box b (clic) : maillages, userData.n = rang. */
    channelScreens: (b) => tvScreens[b].filter((sc) => sc.n >= 0).map((sc) => sc.mesh),
    /** Pages des tableaux blancs du box b (clic : écrire ; userData.board = numéro du tableau). */
    boardMeshes: (b) => boardObjs[b].map((o) => o.mesh),
    /** Zones de saisie des objets muraux et des télés du box b (éditeur). */
    pickables: (b) => picks[b],
    /** Matière des écrans de partage du box b (screen.js change son image) et leurs maillages (clic). */
    shareMaterial: (b) => shareMats[b],
    shareScreens: (b) => tvScreens[b].filter((sc) => sc.n < 0).map((sc) => sc.mesh),
    /** Aménagement appliqué à un box (de tout le monde) : 3D, places et obstacles. */
    setLayout(b, layout) {
      layouts[b] = layout;
      if (!previews[b]) setWalls(b, layout.walls);
      const f = frames[b];
      seatLists[b] = layoutSeats(layout).slice(0, BOX_SEAT_MAX).map((s) => ({
        x: toUnits(f.x0 + s.u), y: toUnits(f.wallZ + s.w), heading: s.heading, box: b, ...(s.pose ? { pose: s.pose, ...(s.seatY ? { seatY: s.seatY } : {}) } : {}), ...(s.front ? { front: true } : {}),
      }));
      const { list, rect, circle } = createObstacles();
      for (const it of layout.items) {
        const s = solid(it);
        if (!s) continue;
        const [x0, x1, z0, z1] = s;
        if (it.r % 2 === 0) { // droit : un rectangle
          const pts = [[x0, z0], [x1, z1]].map(([x, z]) => itemPoint(it, x, z));
          rect(f.x0 + Math.min(pts[0][0], pts[1][0]), f.wallZ + Math.min(pts[0][1], pts[1][1]), f.x0 + Math.max(pts[0][0], pts[1][0]), f.wallZ + Math.max(pts[0][1], pts[1][1]));
        } else { // de biais : des cercles le long du grand côté
          const along = x1 - x0 >= z1 - z0, r = (along ? z1 - z0 : x1 - x0) / 2, len = along ? x1 - x0 : z1 - z0;
          const n = Math.max(1, Math.ceil(len / (2 * r)));
          for (let i = 0; i < n; i++) {
            const t = (i + 0.5) / n;
            const [u, w] = itemPoint(it, along ? x0 + t * len : (x0 + x1) / 2, along ? (z0 + z1) / 2 : z0 + t * len);
            circle(f.x0 + u, f.wallZ + w, r);
          }
        }
      }
      obstacleLists[b] = list;
      schedule();
    },
    /** Aménagement en cours d'édition (affiché seulement ici), ou null pour revenir à celui appliqué. */
    preview(b, layout) {
      previews[b] = layout;
      setWalls(b, (layout ?? layouts[b])?.walls);
      schedule();
    },
    /** Style du thème du box (table, chaises, objets sur la table). */
    setStyle(b, style) {
      styles[b] = style;
      for (const tpl of tables[b].templates.values()) disposeTheme(tpl);
      tables[b].templates.clear();
      for (const obj of tables[b].objs) obj.removeFromParent();
      tables[b].objs = [];
      schedule();
    },
    /** Places du box, en unités salle : { x, y, heading, box, pose?, seatY? } (numéro dans le box = rang). */
    seats: (b) => seatLists[b],
    obstacles: () => obstacleLists.flat(),
    /** Contour orange autour d'un objet (éditeur), ou rien. */
    highlight(b, it) {
      outline.visible = !!it;
      if (!it) return;
      const [x0, x1, z0, z1] = footprint(it), f = frames[b];
      const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => itemPoint(it, x, z));
      const pos = outline.geometry.attributes.position;
      pts.forEach(([u, w], i) => pos.setXYZ(i, f.x0 + u, 0.03, f.wallZ + w));
      pos.needsUpdate = true;
      outline.geometry.computeBoundingSphere();
    },
  };
}
