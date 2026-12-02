// Thèmes de décoration des box (choisis dans le panneau du box, gardés en base : BOX_THEMES, shared.js).
// Un thème habille un box : sol, style de la table de réunion et modèle de ses chaises, meubles et objets dans
// les espaces libres, lumières. Les tables, chaises et postes, eux, viennent de l'aménagement du box (furniture.js) :
// le thème n'en donne que le style (buildTheme -> style). Sans « meubles du thème » (decor), il ne pose que le sol.
//
// Repère du box (mètres) : u de la cloison ouest (0) vers l'est (11), w du mur de la télé (0) vers l'autre
// bout (8,35). La télé regarde toujours vers +Z : le même thème vaut pour les box du nord et du sud.
// Espaces libres (ce qu'un thème peut meubler, obstacles compris) :
//   S1 coin au bout de la table    u 0,25..3,9   w 6,55..8,2
//   S2 à gauche de la télé         u 0,15..1,15  w 0,1..1,1
//   E1 cloison est, côté télé      u 9,15..10,9  w 0,15..3,1
//   E2 cloison est, autre bout     u 9,15..10,9  w 5,35..8,2
//   mur du fond (box du nord seulement, w = 0) : u 5..10,5, au-dessus des îlots
// Tout ce qui est construit ici est fusionné par matériau : quelques commandes de dessin par box.
import * as THREE from './vendor/three/three.module.min.js';
import { mergeGeometries } from './vendor/three/utils/BufferGeometryUtils.js';
import { prop, propSize, RUG_Y, rugScaleY } from './props.js';
import { emitters, LAMP_PROPS } from './lighting.js';
import { THEME_SEATING, FACE, LAYOUT_ITEMS } from './shared.js';

/**
 * Pénombre de chaque thème (lighting.js : zones d'ambiance) : 1 = éclairé comme un bureau, moins = tamisé, et ce sont
 * ses lampes, bougies et néons qui éclairent. Seulement avec les meubles du thème (ce sont eux qui éclairent).
 */
export const THEME_MOODS = { office: 1, cafe: 0.6, zen: 0.65, library: 0.4, lounge: 0.35, chalet: 0.35, medieval: 0.28, neon: 0.25, space: 0.25 };

const GLOW = 0.3;           // clarté des objets du décor (comme office.js)
export const TABLE_Y = 0.745; // dessus de la table de réunion (hauteur d'assise des personnages)
const ROT = FACE; // direction vers laquelle regarde un objet (shared.js)

// ---------- sols (textures dessinées une fois par thème) ----------

function canvasTexture(size, draw, repeatMeters) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.userData.meters = repeatMeters; // une image couvre ce nombre de mètres
  return tex;
}
const noise = (g, s, n, alpha) => {
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * alpha})`;
    g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
  }
};
function planks(base, line, n = 4) {
  return (g, s) => {
    g.fillStyle = base;
    g.fillRect(0, 0, s, s);
    const h = s / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = `rgba(0,0,0,${0.04 + Math.random() * 0.08})`;
      g.fillRect(0, i * h, s, h);
      const cut = Math.random() * s;
      g.fillStyle = line;
      g.fillRect(cut, i * h, 2, h);
      g.fillRect(0, i * h, s, 2);
    }
    noise(g, s, 500, 0.05);
  };
}
const FLOORS = {
  parquet: () => canvasTexture(256, planks('#c9a77c', 'rgba(60,40,20,0.35)'), 1.6),
  darkwood: () => canvasTexture(256, planks('#5a3b26', 'rgba(0,0,0,0.45)'), 1.6),
  chalet: () => canvasTexture(256, planks('#8a5a34', 'rgba(40,20,5,0.5)', 3), 1.8),
  burgundy: () => canvasTexture(128, (g, s) => { g.fillStyle = '#5a1f2b'; g.fillRect(0, 0, s, s); noise(g, s, 900, 0.08); }, 1),
  checker: () => canvasTexture(128, (g, s) => {
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { g.fillStyle = (x + y) % 2 ? '#2b2b30' : '#efece6'; g.fillRect(x * s / 2, y * s / 2, s / 2, s / 2); }
  }, 1),
  neon: () => canvasTexture(256, (g, s) => {
    g.fillStyle = '#0d0b16';
    g.fillRect(0, 0, s, s);
    g.strokeStyle = '#d63cff';
    g.lineWidth = 3;
    g.strokeRect(1.5, 1.5, s - 3, s - 3);
    g.strokeStyle = 'rgba(60,220,255,0.6)';
    g.lineWidth = 1;
    g.strokeRect(s / 2, s / 2, s / 2, s / 2);
  }, 1.5),
  stars: () => canvasTexture(512, (g, s) => {
    g.fillStyle = '#070a1c';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 260; i++) {
      const r = Math.random() < 0.9 ? 1 : 2.2;
      g.fillStyle = `rgba(${200 + Math.random() * 55},${200 + Math.random() * 55},255,${0.4 + Math.random() * 0.6})`;
      g.beginPath();
      g.arc(Math.random() * s, Math.random() * s, r, 0, Math.PI * 2);
      g.fill();
    }
  }, 4),
  stone: () => canvasTexture(256, (g, s) => {
    g.fillStyle = '#5d5953';
    g.fillRect(0, 0, s, s);
    const rows = 4;
    for (let r = 0; r < rows; r++) {
      let x = -Math.random() * 40;
      while (x < s) {
        const w = 50 + Math.random() * 50;
        g.fillStyle = `hsl(35,6%,${30 + Math.random() * 14}%)`;
        g.fillRect(x + 2, r * s / rows + 2, w - 4, s / rows - 4);
        x += w;
      }
    }
    noise(g, s, 800, 0.08);
  }, 2.2),
};
const floorCache = new Map();
const floorTexture = (key) => { if (!floorCache.has(key)) floorCache.set(key, FLOORS[key]()); return floorCache.get(key); };

// ---------- matériaux simples (créés par construction, libérés avec elle) ----------

function lit(color, k = 0.25, o = {}) {
  const c = new THREE.Color(color);
  const m = new THREE.MeshStandardMaterial({ color: c, emissive: c.clone().multiplyScalar(k), roughness: 0.75, ...o });
  m.userData.own = true;
  return m;
}
function glow(color, k = 1.4) { // lumineux : passe le seuil du halo (néons, flammes, ampoules)
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) });
  m.userData.own = true;
  return m;
}

/** Fusionne les maillages d'un groupe par matériau (et par jeu d'attributs) : quelques commandes de dessin. */
function mergeByMaterial(group) {
  group.updateMatrixWorld(true);
  const buckets = new Map();
  const keep = [];
  group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.keep) return;
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
    const attrs = Object.keys(g.attributes).sort().join(',');
    const key = `${o.material.uuid}|${attrs}`;
    if (!buckets.has(key)) buckets.set(key, { material: o.material, geos: [], renderOrder: o.renderOrder });
    buckets.get(key).geos.push(g);
    keep.push(o);
  });
  const out = new THREE.Group();
  for (const { material, geos, renderOrder } of buckets.values()) {
    const merged = mergeGeometries(geos);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const m = new THREE.Mesh(merged, material);
    m.renderOrder = renderOrder;
    m.userData.ownGeometry = true;
    out.add(m);
  }
  group.traverse((o) => { if (o.userData.keep) out.add(o.clone()); });
  return out;
}

/** Libère ce qu'une construction a créé (géométries fusionnées, matériaux propres), pas ce qui est partagé. */
export function disposeTheme(group) {
  group.removeFromParent();
  group.traverse((o) => {
    if (!o.isMesh) return;
    if (o.userData.ownGeometry) o.geometry.dispose();
    if (o.material.userData.own) o.material.dispose();
  });
}

// ---------- construction ----------

/**
 * @param {string} key    thème (BOX_THEMES)
 * @param {object} frame  { x0, wallZ, side, islands } : coin ouest du box, mur de la télé (z), côté du couloir
 *                        (-1 nord, 1 sud), z des îlots de postes
 * @param {(x0:number,z0:number,x1:number,z1:number) => void} rectObstacle  obstacle rectangulaire (mètres)
 * @param {(x:number,z:number,r:number) => void} circleObstacle
 * @param {{decor?: boolean, tag?: string}} [o]  decor false : seulement le sol (et le style de la table) ;
 *                                 tag : étiquette de ses sources lumineuses (lighting.js), à retirer avant de reconstruire
 * @returns {{group: THREE.Group, style: {table: object, chair: string, onTable: string[], onTableN: number}}}
 */
export function buildTheme(key, frame, rectObstacle, circleObstacle, { decor = true, tag = '' } = {}) {
  const build = THEMES[key] ?? THEMES.office;
  const group = new THREE.Group();
  const style = { table: {}, chair: 'officeChair', onTable: [], onTableN: 0 };
  let seed = 1 + frame.x0 * 7 + (frame.side + 2) * 13;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const X = (u) => frame.x0 + u, Z = (w) => frame.wallZ + w;

  const k = {
    rnd,
    north: frame.side < 0, // le mur de la télé est le mur du fond (on peut y accrocher des cadres)
    islands: frame.islands.map((z) => z - frame.wallZ), // îlots de postes (w)
    /** Objet de props.js en (u, w), tourné vers `face` (ROT) ou d'un angle, posé à la hauteur y (tapis : RUG_Y, aplatis). */
    put(name, u, w, face = 'away', y = 0, { shadow = y === 0, glow: g = GLOW } = {}) {
      const rug = !!LAYOUT_ITEMS[name]?.rug; // tapis : aplati, juste au-dessus du sol (props.js)
      const o = prop(name, { glow: g, shadow, rug: rug && 'decor' });
      o.position.set(X(u), rug ? RUG_Y : y, Z(w));
      if (rug) o.scale.y = rugScaleY(name);
      const lamp = LAMP_PROPS[name];
      if (lamp) emitters.add({ x: X(u), y: y + propSize(name).y * lamp[0], z: Z(w), color: lamp[1], intensity: lamp[2], range: lamp[3] }, tag);
      o.rotation.y = typeof face === 'number' ? face : ROT[face];
      group.add(o);
      return o;
    },
    /** Fauteuils et canapés du thème (THEME_SEATING, shared.js : on peut s'y asseoir). */
    seating() { for (const [name, u, w, face] of THEME_SEATING[key] ?? []) k.put(name, u, w, face); },
    box(w, h, d, material, u, y, wz, ry = 0) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      m.position.set(X(u), y, Z(wz));
      m.rotation.y = ry;
      group.add(m);
      return m;
    },
    mesh(geometry, material, u, y, w) {
      const m = new THREE.Mesh(geometry, material);
      m.position.set(X(u), y, Z(w));
      group.add(m);
      return m;
    },
    rect(u0, w0, u1, w1) { rectObstacle(X(Math.min(u0, u1)), Math.min(Z(w0), Z(w1)), X(Math.max(u0, u1)), Math.max(Z(w0), Z(w1))); },
    circle(u, w, r) { circleObstacle(X(u), Z(w), r); },
    /** Sol du box (texture FLOORS), sous les tapis et les ombres. */
    floor(name, brightness = 0.2) {
      const tex = floorTexture(name).clone();
      tex.needsUpdate = true;
      const W = 10.92, D = 8.27;
      tex.repeat.set(W / tex.userData.meters, D / tex.userData.meters);
      const mat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: brightness,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      mat.userData.own = true;
      mat.addEventListener('dispose', () => tex.dispose());
      const m = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(X(5.5), 0.006, Z(4.175));
      group.add(m);
    },
    /** Style de la table de réunion (voir buildTable) et modèle de ses chaises (props.js) : posées par furniture.js. */
    table(tableStyle, chair) { style.table = tableStyle; style.chair = chair; },
    /** Objets posés sur les tables de réunion, au hasard parmi `names` (n pour une table de 10). */
    onTable(names, n = 6) { style.onTable = names; style.onTableN = n; },
    /** Bandeaux lumineux au pied des cloisons (LED). */
    ledStrips(color) {
      for (const u of [0.6, 10.3]) emitters.add({ x: X(u), y: 0.3, z: Z(4.175), color, intensity: 1.4, range: 5, near: 0.1 }, tag);
      const mat = glow(color, 1.5);
      k.box(10.9, 0.03, 0.03, mat, 5.5, 0.06, 0.08);
      k.box(10.9, 0.03, 0.03, mat, 5.5, 0.06, 8.27);
      k.box(0.03, 0.03, 8.2, mat, 0.08, 0.06, 4.175);
      k.box(0.03, 0.03, 8.2, mat, 10.92, 0.06, 4.175);
    },
    /** Image dessinée (cadre, affiche, bannière) : plan vertical en (u, y, w), tourné vers `face`. */
    picture(draw, wm, hm, u, y, w, face = 'away', { bright = 0.8, px = 256, light = null } = {}) {
      if (light) { // néon : il éclaire devant lui
        const a = typeof face === 'number' ? face : ROT[face];
        emitters.add({ x: X(u + Math.sin(a) * 0.45), y, z: Z(w + Math.cos(a) * 0.45), color: light, intensity: 4, range: 6, near: 0.1 }, tag);
      }
      const c = document.createElement('canvas');
      c.width = px; c.height = Math.round((px * hm) / wm);
      draw(c.getContext('2d'), c.width, c.height);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
      mat.color.setScalar(bright);
      mat.userData.own = true;
      mat.addEventListener('dispose', () => tex.dispose());
      const m = new THREE.Mesh(new THREE.PlaneGeometry(wm, hm), mat);
      m.position.set(X(u), y, Z(w));
      m.rotation.y = typeof face === 'number' ? face : ROT[face];
      group.add(m);
      return m;
    },
    /** Ampoule ou flamme : petite sphère lumineuse. */
    bulb(color, u, y, w, r = 0.06) {
      emitters.add({ x: X(u), y, z: Z(w), color, intensity: 1.2 + r * 34, range: 3.5 + r * 32, near: r + 0.05 }, tag);
      return k.mesh(new THREE.SphereGeometry(r, 10, 8), glow(color, 1.8), u, y, w);
    },
  };

  if (!decor) { // sans les meubles du thème : seulement son sol et son style de table
    const none = () => new THREE.Object3D();
    for (const name of ['put', 'box', 'mesh', 'picture', 'bulb', 'rect', 'circle', 'ledStrips']) k[name] = none;
  }
  build(k);
  return { group: mergeByMaterial(group), style };
}

/**
 * Table de réunion de `c` chaises (TABLE_SIZES) au style d'un thème, centrée sur l'origine, en long sur z
 * (4 chaises : table ronde). style : { top, legs, legStyle: 'panel' | 'posts' | 'trestle', thick, glass, edge }.
 * Fusionnée par matériau ; à cloner pour chaque table (géométries partagées).
 */
export function buildTable(style, c) {
  const { top = '#d9cbb5', legs = '#3a3d44', legStyle = 'panel', thick = 0.05, glass = false, edge = null } = style;
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  const topMat = glass
    ? Object.assign(new THREE.MeshStandardMaterial({ color: 0xbfe3ff, transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.3, depthWrite: false }), { userData: { own: true } })
    : lit(top, 0.25, { roughness: 0.5 });
  const legMat = lit(legs, 0.1, { metalness: 0.5, roughness: 0.4 });
  const legH = TABLE_Y - thick + 0.025, topY = TABLE_Y - thick / 2 + 0.025;
  if (c === 4) { // ronde, sur un pied central
    add(new THREE.CylinderGeometry(0.62, 0.62, thick, 40), topMat, 0, topY, 0);
    add(new THREE.CylinderGeometry(0.05, 0.05, legH, 12), legMat, 0, legH / 2, 0);
    add(new THREE.CylinderGeometry(0.3, 0.32, 0.03, 24), legMat, 0, 0.015, 0);
    if (edge) add(new THREE.TorusGeometry(0.62, 0.012, 6, 48).rotateX(Math.PI / 2), glow(edge, 1.6), 0, TABLE_Y - thick + 0.02, 0);
    return mergeByMaterial(g);
  }
  const len = (c / 2) * 0.8;
  add(new THREE.BoxGeometry(1.2, thick, len), topMat, 0, topY, 0);
  const box = (w, h, d, x, y, z) => add(new THREE.BoxGeometry(w, h, d), legMat, x, y, z);
  const inset = Math.min(0.35, len / 2 - 0.15);
  if (legStyle === 'panel') for (const d of [-1, 1]) box(0.9, legH, 0.06, 0, legH / 2, d * (len / 2 - inset));
  else if (legStyle === 'posts') for (const du of [-0.5, 0.5]) for (const dw of [-1, 1]) box(0.07, legH, 0.07, du, legH / 2, dw * (len / 2 - 0.12));
  else { // tréteaux : deux pieds en X et une traverse
    for (const d of [-1, 1]) for (const tilt of [-0.35, 0.35]) box(0.1, legH * 1.08, 0.1, 0, legH / 2, d * (len / 2 - 0.4)).rotation.z = tilt;
    box(0.08, 0.08, len - 0.6, 0, 0.3, 0);
  }
  if (edge) add(new THREE.BoxGeometry(1.24, 0.02, len + 0.04), glow(edge, 1.6), 0, TABLE_Y - thick + 0.02, 0);
  return mergeByMaterial(g);
}

// ---------- les thèmes ----------

const shelfItems = ['books', 'books2', 'booksAlt', 'bookSet', 'cactus', 'photo', 'plantDesk'];
const planet = (k, color, u, y, w, r, ring = null) => {
  const m = new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(0.55), roughness: 0.8 });
  m.userData.own = true;
  k.mesh(new THREE.SphereGeometry(r, 24, 16), m, u, y, w);
  if (ring) {
    const t = k.mesh(new THREE.TorusGeometry(r * 1.6, r * 0.08, 6, 40), glowLike(ring), u, y, w);
    t.rotation.x = Math.PI / 2.4;
  }
};
const glowLike = (color) => Object.assign(new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.2) }), { userData: { own: true } });

/** Torche murale : manche et flamme. */
function torch(k, u, w, y = 1.7) {
  k.box(0.05, 0.4, 0.05, lit('#3b2a1a', 0.1), u, y - 0.2, w);
  k.bulb('#ffb347', u, y + 0.06, w, 0.07);
  k.bulb('#ff6a1a', u, y + 0.13, w, 0.045);
}
/** Bannière médiévale (rouge, or, blason). */
const banner = (color) => (g, W, H) => {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, 0); g.lineTo(W, 0); g.lineTo(W, H); g.lineTo(W / 2, H * 0.86); g.lineTo(0, H);
  g.fill();
  g.strokeStyle = '#d8b45a';
  g.lineWidth = W * 0.05;
  g.strokeRect(W * 0.08, W * 0.05, W * 0.84, H * 0.7);
  g.fillStyle = '#d8b45a';
  g.beginPath(); // blason
  g.moveTo(W * 0.3, H * 0.25); g.lineTo(W * 0.7, H * 0.25); g.lineTo(W * 0.7, H * 0.45); g.lineTo(W / 2, H * 0.58); g.lineTo(W * 0.3, H * 0.45);
  g.fill();
};
/** Affiche néon : contour lumineux et texte. */
const neonSign = (text, color) => (g, W, H) => {
  g.fillStyle = '#0c0a14';
  g.fillRect(0, 0, W, H);
  g.shadowColor = color;
  g.shadowBlur = H * 0.12;
  g.strokeStyle = color;
  g.lineWidth = H * 0.05;
  g.strokeRect(H * 0.08, H * 0.08, W - H * 0.16, H - H * 0.16);
  g.fillStyle = '#ffffff';
  g.font = `800 ${Math.round(H * 0.38)}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, W / 2, H * 0.53, W * 0.85);
};
const galaxy = (g, W, H) => {
  g.fillStyle = '#05061a';
  g.fillRect(0, 0, W, H);
  const grd = g.createRadialGradient(W * 0.5, H * 0.5, 0, W * 0.5, H * 0.5, W * 0.45);
  grd.addColorStop(0, 'rgba(255,230,255,0.95)');
  grd.addColorStop(0.25, 'rgba(160,90,255,0.6)');
  grd.addColorStop(1, 'rgba(10,10,40,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(255,255,255,${Math.random()})`; g.fillRect(Math.random() * W, Math.random() * H, 1.5, 1.5); }
};
const painting = (palette) => (g, W, H) => { // toile abstraite
  g.fillStyle = palette[0];
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 7; i++) {
    g.fillStyle = palette[1 + (i % (palette.length - 1))];
    g.globalAlpha = 0.85;
    g.beginPath();
    g.arc(Math.random() * W, Math.random() * H, H * (0.1 + Math.random() * 0.3), 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
  g.strokeStyle = '#1c1f26';
  g.lineWidth = W * 0.04;
  g.strokeRect(0, 0, W, H);
};

/** Chaque thème meuble le box avec les outils `k` (voir buildTheme). */
const THEMES = {
  // Le décor d'origine : moquette, tapis sous les îlots, buffet, étagère garnie, cartons.
  office(k) {
    for (const w of k.islands) k.put('carpetRect', 7.2, w, 'away', 0.01, { shadow: false });
    k.put('carpetRect', 2.6, 3.4, 'east', 0.01, { shadow: false });
    k.table({ top: '#d9cbb5', legs: '#3a3d44' }, 'officeChair');
    k.put('cabinet', 1.0, 7.95, 'tv');
    k.put(k.rnd() < 0.5 ? 'plantDesk' : 'books2Alt', 1.0, 7.95, k.rnd() * 6, propSize('cabinet').y, { shadow: false });
    k.rect(0.45, 7.65, 1.55, 8.3);
    k.put('boxClosed', 2.2, 7.95, k.rnd() * 0.4);
    k.put('boxOpen', 2.2, 7.95, k.rnd() * 0.6, propSize('boxClosed').y, { shadow: false });
    k.rect(1.9, 7.65, 2.5, 8.3);
    k.put('plantSlim', 0.5, 0.55);
    k.circle(0.5, 0.55, 0.3);
    k.put('shelves', 10.55, 1.4, 'west');
    for (const y of [0.47, 0.85, 1.22]) for (let i = 0; i < 3; i++) k.put(shelfItems[Math.floor(k.rnd() * shelfItems.length)], 10.55, 1.0 + i * 0.35, 'west', y, { shadow: false });
    k.rect(10.3, 0.8, 10.9, 2.0);
    k.put('trash', 9.4, 7.6, k.rnd() * 6);
    if (k.north) k.put('painting', 7.2, 0.03, 'away', 1.55, { shadow: false });
  },

  // Parquet clair, plantes partout, salon bas sur tapis ovale.
  zen(k) {
    k.floor('parquet', 0.22);
    k.table({ top: '#e8d6b4', legs: '#b08a5a', legStyle: 'posts' }, 'chairCushion');
    k.onTable(['plantPot1', 'plantPot3', 'cactus'], 3);
    k.put('rugOval', 2.1, 7.4, 'away', 0, { shadow: false });
    k.seating();
    k.put('tableLow', 2.1, 6.95, 'away');
    k.put('plantPot1', 2.1, 6.95, 0, 0.21, { shadow: false });
    k.rect(0.6, 6.55, 3.6, 8.2);
    k.put('lampStanding', 0.45, 7.9);
    for (const [name, u, w] of [['plantTall', 0.55, 0.55], ['plantLeafy', 10.3, 0.8], ['plantFern', 10.6, 1.9], ['cactusB', 10.2, 2.7],
      ['plantBig', 10.35, 5.9], ['pottedPlant', 10.6, 6.8], ['plantLeafy', 10.25, 7.6], ['plantBush', 3.7, 0.5]]) {
      k.put(name, u, w, k.rnd() * 6);
      k.circle(u, w, Math.min(0.55, propSize(name).x / 2 + 0.05));
    }
    if (k.north) for (const u of [6.2, 8.2]) k.put('plantFern', u, 0.3, 0);
  },

  // Moquette bordeaux, table sombre, canapés, lampadaires et tableaux.
  lounge(k) {
    k.floor('burgundy', 0.25);
    k.table({ top: '#2e2420', legs: '#151515', legStyle: 'posts' }, 'chairModern');
    k.put('rugRect', 2.1, 7.35, 'away', 0, { shadow: false });
    k.seating(); // canapé, chauffeuses et canapé à coussins
    k.put('tableCoffeeGlass', 2.1, 7.0, 'away');
    k.rect(1.0, 6.6, 3.2, 8.25);
    k.put('lampSquare', 0.5, 7.9);
    k.bulb('#ffd59a', 0.5, 1.5, 7.9, 0.08);
    k.put('sideTable', 10.55, 1.68, 'west');
    k.rect(9.9, 0.5, 10.9, 2.85);
    k.rect(9.75, 5.75, 10.9, 7.85);
    k.put('lampRound', 0.5, 0.5);
    k.bulb('#ffd59a', 0.5, 1.55, 0.5, 0.07);
    if (k.north) {
      k.picture(painting(['#2b1d2f', '#c2557a', '#f2b880', '#7a5ea8']), 1.3, 0.9, 6.3, 1.65, 0.03);
      k.picture(painting(['#1d2a2f', '#e0a64a', '#5fa8a0', '#d8d0c0']), 1.3, 0.9, 8.1, 1.65, 0.03);
    }
  },

  // Carrelage en damier, comptoir avec machine à café, mange-debout, viennoiseries.
  cafe(k) {
    k.floor('checker', 0.18);
    k.table({ top: '#f4f1ea', legs: '#2a2a2e', legStyle: 'posts' }, 'chairRounded');
    k.onTable(['croissant', 'donuts', 'sodaCan', 'cupcakeCherry', 'apple'], 7);
    for (const u of [1.0, 2.0, 3.0]) k.put('kitchenBar', u, 7.95, 'tv');
    k.put('coffeeMachine', 1.0, 7.95, 'tv', 0.98, { shadow: false });
    k.put('microwave', 2.0, 7.98, 'tv', 0.98, { shadow: false });
    k.put('croissant', 2.9, 7.85, 0.5, 0.98, { shadow: false });
    k.put('donuts', 3.2, 7.9, 0.2, 0.98, { shadow: false });
    k.rect(0.45, 7.65, 3.55, 8.3);
    for (const u of [1.3, 2.7]) k.put('stoolBar', u, 7.3, 'away');
    k.put('barTable', 10.2, 1.6);
    for (const [du, dw] of [[-0.55, 0], [0.55, 0], [0, -0.6], [0, 0.6]]) k.put('highStool', 10.2 + du, 1.6 + dw, k.rnd() * 6);
    k.put('milkshake', 10.15, 1.6, 0, 1.0, { shadow: false });
    k.circle(10.2, 1.6, 0.45);
    k.put('fridgeLarge', 10.4, 7.4, 'west');
    k.put('kitchenCabinet', 10.55, 6.3, 'west');
    k.put('kitchenCabinet', 10.55, 5.7, 'west');
    k.put('blender', 10.55, 6.3, 'west', 0.63, { shadow: false });
    k.rect(9.8, 5.35, 10.9, 7.95);
    k.put('plantBush', 0.55, 0.55, k.rnd() * 6);
    k.circle(0.55, 0.55, 0.35);
    if (k.north) k.picture(neonSign('CAFÉ', '#ffb347'), 2.2, 0.8, 7.2, 1.75, 0.03, 'away', { bright: 1.0, light: '#ffb347' });
  },

  // Parquet sombre, bibliothèques le long des murs, fauteuil de lecture.
  library(k) {
    k.floor('darkwood', 0.2);
    k.table({ top: '#4a2f1f', legs: '#2b1a10', legStyle: 'panel', thick: 0.07 }, 'chairWoodB');
    k.onTable(['bookSet', 'books', 'tableLamp', 'books2'], 6);
    for (const w of [0.6, 1.5, 2.4, 5.9, 6.8, 7.7]) k.put('bookcase', 10.62, w, 'west');
    k.rect(10.3, 0.15, 10.9, 2.85);
    k.rect(10.3, 5.45, 10.9, 8.15);
    k.put('bookcaseWide', 1.4, 8.02, 'tv');
    k.rect(0.4, 7.7, 2.4, 8.3);
    k.seating(); // fauteuil de lecture
    k.put('lampStanding', 3.75, 8.0);
    k.rect(2.6, 7.0, 3.95, 8.3);
    k.put('rugPattern', 2.6, 7.3, 'away', 0, { shadow: false });
    if (k.north) for (const u of [5.6, 6.65, 7.7, 8.75]) k.put('bookshelf', u, 0.18, 'away');
    k.put('plantFern', 0.55, 0.5);
    k.circle(0.55, 0.5, 0.25);
  },

  // Sol sombre quadrillé de néons, LED, sièges gamer, enceintes, affiches lumineuses.
  neon(k) {
    k.floor('neon', 0.5);
    k.table({ top: '#111114', legs: '#0a0a0c', legStyle: 'panel', edge: '#2ad4ff' }, 'chairGaming');
    k.ledStrips('#d63cff');
    k.seating(); // canapé et chauffeuse
    k.put('tableCoffeeGlass', 2.1, 7.0, 'away');
    k.put('sodaCan', 1.9, 7.0, 0, 0.38, { shadow: false });
    k.put('hotdog', 2.3, 6.95, 0.5, 0.38, { shadow: false });
    k.rect(1.0, 6.6, 3.2, 8.25);
    for (const [u, w] of [[0.45, 7.9], [3.7, 7.9], [0.45, 0.45], [10.6, 0.45], [10.6, 7.9]]) { k.put('speakerTall', u, w, u > 5 ? 'west' : 'away'); k.circle(u, w, 0.2); }
    k.box(0.5, 0.5, 1.3, lit('#1a1a22', 0.1), 10.6, 0.25, 1.9);
    k.put('tvModern', 10.6, 1.9, 'west', 0.5, { shadow: false });
    k.rect(10.3, 1.2, 10.9, 2.6);
    k.rect(9.8, 5.9, 10.9, 6.9);
    if (k.north) {
      k.picture(neonSign('GAME ON', '#d63cff'), 2.4, 0.8, 6.4, 1.8, 0.03, 'away', { bright: 1.0, light: '#d63cff' });
      k.picture(neonSign('GG', '#2ad4ff'), 1.0, 0.8, 8.8, 1.8, 0.03, 'away', { bright: 1.0, light: '#2ad4ff' });
    }
  },

  // Sol étoilé, planètes, cristaux lumineux, table blanche au liseré bleu.
  space(k) {
    k.floor('stars', 0.9);
    k.table({ top: '#e8ecf4', legs: '#9aa3b5', legStyle: 'panel', edge: '#4dd2ff' }, 'chairFrame');
    k.ledStrips('#4d7cff');
    k.onTable(['crystal'], 3);
    planet(k, '#c96b3c', 2.0, 2.1, 7.3, 0.45, '#ffd59a');
    planet(k, '#3c7bc9', 10.1, 2.2, 6.6, 0.35);
    planet(k, '#8b5cc9', 10.2, 1.6, 1.6, 0.22, '#c9a8ff');
    planet(k, '#e0e0e0', 0.6, 2.3, 0.6, 0.15);
    for (const [u, w] of [[0.5, 7.9], [3.6, 7.9], [10.5, 3.6]]) {
      k.put('crystal', u, w, k.rnd() * 6, 0.9, { shadow: false, glow: 0.8 });
      k.box(0.3, 0.9, 0.3, lit('#2b3245', 0.15), u, 0.45, w);
      k.circle(u, w, 0.25);
    }
    if (k.north) k.picture(galaxy, 3.0, 1.6, 7.2, 1.6, 0.03, 'away', { bright: 1.0, light: '#7a6cff' });
    else k.picture(galaxy, 2.4, 1.3, 2.1, 1.6, 8.3, 'tv', { bright: 1.0, light: '#7a6cff' });
  },

  // Dalles de pierre, table à tréteaux, bannières, torches, cheminée, chaudron et caisses.
  medieval(k) {
    k.floor('stone', 0.22);
    k.table({ top: '#4a3020', legs: '#3a2414', legStyle: 'trestle', thick: 0.09 }, 'chairWoodA');
    k.onTable(['jar', 'apple', 'croissant', 'orange'], 6);
    k.put('chandelier', 2.6, 3.4, 'away', 1.9, { shadow: false });
    for (const w of [2.3, 3.4, 4.5]) k.bulb('#ffb347', 2.6, 2.05, w, 0.05);
    k.put('fireplace', 2.1, 8.05, 'tv');
    k.bulb('#ff7a1a', 2.1, 0.35, 7.95, 0.12);
    k.bulb('#ffd27a', 2.1, 0.3, 7.92, 0.07);
    k.rect(1.25, 7.7, 2.95, 8.3);
    k.put('cauldron', 3.4, 7.6, 'away');
    k.circle(3.4, 7.6, 0.35);
    for (const [name, u, w] of [['crate', 10.5, 0.6], ['crateCarrots', 10.45, 1.35], ['crate', 10.5, 2.1], ['crateTomatoes', 10.4, 6.0], ['crate', 10.5, 6.75]]) k.put(name, u, w, k.rnd() * 0.3);
    k.put('crate', 10.5, 0.6, 0.2, propSize('crate').y, { shadow: false });
    k.rect(10.1, 0.25, 10.9, 2.45);
    k.rect(10.05, 5.65, 10.9, 7.1);
    // bannières sur le mur est (la cloison ouest porte le tableau blanc), de part et d'autre de la torche
    for (const w of [3.1, 5.3]) k.picture(banner(w === 3.1 ? '#1d4ed8' : '#9d0208'), 0.6, 1.2, 10.83, 1.75, w, 'west', { bright: 0.85 });
    torch(k, 0.12, 6.4);
    torch(k, 10.88, 4.2);
    if (k.north) { k.picture(banner('#9d0208'), 0.7, 1.4, 6.4, 1.7, 0.03); k.picture(banner('#1d4ed8'), 0.7, 1.4, 8.0, 1.7, 0.03); torch(k, 7.2, 0.1); }
  },

  // Planches chaudes, cheminée, canapé et fauteuils sur tapis rond, lampadaire.
  chalet(k) {
    k.floor('chalet', 0.2);
    k.table({ top: '#9a6a3e', legs: '#5a3a20', legStyle: 'posts', thick: 0.07 }, 'chairCushion');
    k.onTable(['croissant', 'apple', 'tableLamp'], 4);
    k.put('rugRound', 2.1, 7.3, 'away', 0, { shadow: false });
    k.seating(); // canapé et fauteuils
    k.put('tableCoffeeWood', 2.1, 7.0, 'away');
    k.rect(0.9, 6.6, 3.3, 8.25);
    k.put('lampFloor2', 0.5, 7.9);
    k.bulb('#ffcf8a', 0.5, 1.45, 7.9, 0.08);
    k.put('fireplace', 10.6, 6.8, 'west');
    k.bulb('#ff7a1a', 10.5, 0.35, 6.8, 0.12);
    k.rect(10.25, 5.95, 10.9, 7.65);
    k.rect(9.8, 0.7, 10.9, 2.9);
    k.put('coatRack', 0.5, 0.5);
    k.circle(0.5, 0.5, 0.25);
    if (k.north) { k.put('frameA', 6.4, 0.08, 'away', 1.2, { shadow: false }); k.put('frameB', 8.0, 0.06, 'away', 1.5, { shadow: false }); }
  },
};
