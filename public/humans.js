// Personnages stylisés (joueurs et PNJ) et leurs animations.
// Repère local : le personnage regarde vers +Z, pieds à y = 0.
import * as THREE from '/vendor/three/three.module.min.js';

export const DANCES = [
  ['none', 'Aucune'], ['bounce', 'Rebond'], ['sway', 'Balancement'], ['handsup', 'Bras en l’air'],
  ['robot', 'Robot'], ['chicken', 'Poulet'], ['disco', 'Disco'], ['helico', 'Hélico'],
];
export const POWERS = [['0', 'Doucement'], ['1', 'Normal'], ['2', 'À fond']];
const POWER_K = [0.45, 1, 1.75];

export const SKINS = ['#f3cfb3', '#e0ac85', '#c68863', '#8d5a3b', '#5c3a26'];
export const CLOTHES = ['#e63946', '#f4a261', '#2a9d8f', '#457b9d', '#8338ec', '#ff006e', '#fb5607',
  '#3a86ff', '#06d6a0', '#ffbe0b', '#22223b', '#f1faee', '#9d0208', '#4cc9f0', '#b5179e'];
export const HAIRS = ['#151515', '#3b2416', '#7a4a24', '#d8b45a', '#a83232', '#e8e8e8', '#5a3fa0', '#2b9fd6'];

// Géométries partagées par tous les personnages.
const G = {
  torso: new THREE.CapsuleGeometry(0.2, 0.4, 4, 12).translate(0, 1.1, 0),
  head: new THREE.SphereGeometry(0.155, 16, 12),
  hair: new THREE.SphereGeometry(0.168, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
  bun: new THREE.SphereGeometry(0.08, 10, 8),
  eye: new THREE.SphereGeometry(0.022, 6, 4),
  upper: new THREE.CapsuleGeometry(0.062, 0.2, 4, 8).translate(0, -0.16, 0),
  fore: new THREE.CapsuleGeometry(0.055, 0.2, 4, 8).translate(0, -0.155, 0),
  leg: new THREE.CapsuleGeometry(0.085, 0.52, 4, 8).translate(0, -0.345, 0),
  shoe: new THREE.BoxGeometry(0.13, 0.08, 0.24).translate(0, -0.66, 0.04),
};
const mats = new Map();
function mat(color) {
  if (!mats.has(color)) mats.set(color, new THREE.MeshLambertMaterial({ color }));
  return mats.get(color);
}
const shoeMat = new THREE.MeshLambertMaterial({ color: 0x111111 });
const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });

export const pick = (arr, r = Math.random()) => arr[Math.floor(r * arr.length) % arr.length];

/** Crée un personnage. Toutes les options sont facultatives (tirées au hasard sinon). */
export function makeHuman({ top = pick(CLOTHES), bottom = pick(CLOTHES), skin = pick(SKINS), hair = pick(HAIRS),
  bun = Math.random() < 0.35, sleeves = Math.random() < 0.5, scale = 0.92 + Math.random() * 0.14, topMaterial } = {}) {
  const root = new THREE.Group();
  const fig = new THREE.Group();
  root.add(fig);
  fig.scale.setScalar(scale);

  const torso = new THREE.Mesh(G.torso, topMaterial ?? mat(top));
  const head = new THREE.Group();
  head.position.y = 1.68;
  head.add(new THREE.Mesh(G.head, mat(skin)));
  const hairMesh = new THREE.Mesh(G.hair, mat(hair));
  hairMesh.rotation.x = -0.25;
  head.add(hairMesh);
  if (bun) {
    const b = new THREE.Mesh(G.bun, mat(hair));
    b.position.set(0, 0.1, -0.13);
    head.add(b);
  }
  for (const x of [-0.055, 0.055]) {
    const e = new THREE.Mesh(G.eye, eyeMat);
    e.position.set(x, 0.02, 0.142);
    head.add(e);
  }

  const limb = (x, y, geo, material) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    pivot.add(new THREE.Mesh(geo, material));
    return pivot;
  };
  const armMat = sleeves ? (topMaterial ?? mat(top)) : mat(skin);
  const armL = limb(-0.27, 1.42, G.upper, armMat);
  const armR = limb(0.27, 1.42, G.upper, armMat);
  const foreL = limb(0, -0.31, G.fore, mat(skin));
  const foreR = limb(0, -0.31, G.fore, mat(skin));
  armL.add(foreL);
  armR.add(foreR);
  const legL = limb(-0.11, 0.8, G.leg, mat(bottom));
  const legR = limb(0.11, 0.8, G.leg, mat(bottom));
  legL.add(new THREE.Mesh(G.shoe, shoeMat));
  legR.add(new THREE.Mesh(G.shoe, shoeMat));

  fig.add(torso, head, armL, armR, legL, legR);
  return { root, fig, head, armL, armR, foreL, foreR, legL, legR, phase: Math.random() * 20, scale };
}

function reset(h) {
  h.fig.position.set(0, 0, 0);
  h.fig.rotation.set(0, 0, 0);
  h.head.rotation.set(0, 0, 0);
  h.head.position.z = 0;
  for (const p of [h.armL, h.armR, h.foreL, h.foreR, h.legL, h.legR]) p.rotation.set(0, 0, 0);
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * Anime un personnage pour l'image courante.
 * @param {object} h      personnage (makeHuman)
 * @param {string} mode   'dance' | 'walk' | 'sit' | 'pole' | 'dj' | 'bartender' | 'idle'
 * @param {object} o      { t, beat, lvl, style, power, seatY } — beat : position en temps de la musique
 */
export function animate(h, mode, { t, beat = t * 2, lvl, style = 'bounce', power = 1, seatY = 0.5 }) {
  reset(h);
  const e = clamp((0.25 + lvl * 1.1) * POWER_K[power], 0, 2.2); // énergie : musique x intensité choisie
  const b = beat * Math.PI * 2; // un cycle par temps : tout le monde danse sur le rythme
  const s = Math.sin(b), s2 = Math.sin(b / 2);
  const { fig, head, armL, armR, foreL, foreR, legL, legR } = h;

  if (mode === 'walk') {
    const w = t * 11 + h.phase;
    legL.rotation.x = Math.sin(w) * 0.55;
    legR.rotation.x = -Math.sin(w) * 0.55;
    armL.rotation.x = -Math.sin(w) * 0.45;
    armR.rotation.x = Math.sin(w) * 0.45;
    foreL.rotation.x = foreR.rotation.x = -0.35;
    fig.position.y = Math.abs(Math.sin(w)) * 0.05;
    return;
  }

  if (mode === 'work') {
    fig.position.y = seatY - 0.8;
    legL.rotation.x = legR.rotation.x = -1.5;
    legL.rotation.z = -0.06; legR.rotation.z = 0.06;
    armL.rotation.x = armR.rotation.x = -0.55;
    armL.rotation.z = 0.12; armR.rotation.z = -0.12;
    foreL.rotation.x = -1.0 + Math.max(0, Math.sin(t * 17 + h.phase)) * 0.07; // frappe au clavier
    foreR.rotation.x = -1.0 + Math.max(0, Math.sin(t * 15 + h.phase + 1)) * 0.07;
    head.rotation.x = 0.12 + Math.sin(beat * Math.PI * 2) * 0.03 * Math.min(1, lvl * 3);
    fig.rotation.x = 0.08;
    return;
  }

  if (mode === 'sit') {
    fig.position.y = seatY - 0.8;
    legL.rotation.x = legR.rotation.x = -1.45;
    legL.rotation.z = -0.08; legR.rotation.z = 0.08;
    head.rotation.x = s * 0.12 * e;
    armL.rotation.x = -0.5;
    foreL.rotation.x = -0.6;
    const sip = Math.max(0, Math.sin(t * 0.6 + h.phase)) > 0.85; // une gorgée de temps en temps (hors rythme)
    armR.rotation.x = sip ? -1.3 : -0.6 + Math.max(0, s) * 0.15 * e;
    foreR.rotation.x = sip ? -1.6 : -0.9;
    fig.rotation.z = s2 * 0.04 * e;
    return;
  }

  if (mode === 'pole') {
    fig.rotation.z = -0.32;
    armL.rotation.z = -2.75;
    armR.rotation.z = 1.1 + s * 0.25 * e;
    foreR.rotation.z = 0.4;
    legL.rotation.x = -0.95;
    foreL.rotation.z = -0.2;
    legR.rotation.x = 0.25 + s2 * 0.15;
    head.rotation.z = 0.2;
    return;
  }

  if (mode === 'dj') {
    head.rotation.x = 0.1 + Math.max(0, s) * 0.3 * Math.min(1.2, e);
    fig.position.y = Math.abs(s2) * 0.04 * e;
    armL.rotation.x = -1.05;
    foreL.rotation.x = -0.55 + Math.sin(b * 2) * 0.18; // scratch
    if (Math.sin(t * 0.45 + h.phase) > 0.55) { // main en l'air pour chauffer la foule
      armR.rotation.z = 2.5 + s * 0.2;
      foreR.rotation.z = 0.3 * s;
    } else {
      armR.rotation.x = -1.0;
      foreR.rotation.x = -0.5 + Math.sin(t * 2.3) * 0.1;
    }
    return;
  }

  if (mode === 'bartender') {
    armR.rotation.x = -1.6;
    armR.rotation.z = 0.3;
    foreR.rotation.x = -1.1 + Math.sin(t * 14 + h.phase) * 0.45; // shaker
    armL.rotation.x = -0.4;
    head.rotation.x = s * 0.06;
    return;
  }

  if (mode === 'idle' || style === 'none') {
    fig.rotation.z = Math.sin(t * 1.3 + h.phase) * 0.03;
    head.rotation.y = Math.sin(t * 0.4 + h.phase) * 0.3;
    return;
  }

  switch (style) {
    case 'bounce': {
      const k = 0.5 - 0.5 * Math.cos(b); // une flexion par temps
      fig.position.y = -0.07 * e * k;
      legL.rotation.x = legR.rotation.x = -0.22 * e * k;
      legL.rotation.z = -0.04; legR.rotation.z = 0.04;
      armL.rotation.z = -(0.25 + 0.45 * e * Math.abs(s2));
      armR.rotation.z = 0.25 + 0.45 * e * Math.abs(s2);
      foreL.rotation.x = foreR.rotation.x = -0.7;
      head.rotation.x = s * 0.15 * e;
      break;
    }
    case 'sway':
      fig.rotation.z = s2 * 0.16 * e;
      fig.position.x = s2 * 0.07 * e;
      armL.rotation.x = -0.3 - 0.45 * e * (0.5 + 0.5 * s);
      armR.rotation.x = -0.3 - 0.45 * e * (0.5 - 0.5 * s);
      foreL.rotation.x = foreR.rotation.x = -1.0;
      legL.rotation.z = -0.05 - s2 * 0.05 * e;
      legR.rotation.z = 0.05 - s2 * 0.05 * e;
      head.rotation.z = -s2 * 0.12 * e;
      break;
    case 'handsup':
      armL.rotation.z = -clamp(2.3 + 0.25 * s * e, 1.4, 2.9);
      armR.rotation.z = clamp(2.3 + 0.25 * s * e, 1.4, 2.9);
      foreL.rotation.z = -0.3 * s * e;
      foreR.rotation.z = 0.3 * s * e;
      fig.position.y = Math.max(0, s) * 0.2 * e;
      legL.rotation.x = legR.rotation.x = -Math.max(0, s) * 0.25 * e;
      head.rotation.x = -0.25;
      break;
    case 'robot': {
      const q = Math.floor(b / (Math.PI / 2)) % 4; // mouvements saccadés, un par demi-temps
      const k = Math.min(1, e);
      armL.rotation.x = q % 2 ? -1.57 * k : 0;
      foreL.rotation.x = q % 2 ? 0 : -1.57 * k;
      armR.rotation.x = q % 2 ? 0 : -1.57 * k;
      foreR.rotation.x = q % 2 ? -1.57 * k : 0;
      head.rotation.y = (q < 2 ? 0.6 : -0.6) * k;
      fig.rotation.y = (q === 1 ? 0.35 : q === 3 ? -0.35 : 0) * k;
      fig.position.y = q % 2 ? 0.03 : 0;
      break;
    }
    case 'chicken':
      armL.rotation.z = -(0.35 + 0.55 * e * (0.5 + 0.5 * s));
      armR.rotation.z = 0.35 + 0.55 * e * (0.5 + 0.5 * s);
      foreL.rotation.z = 2.4;
      foreR.rotation.z = -2.4;
      head.position.z = 0.04 + 0.1 * Math.min(1.3, e) * Math.max(0, s); // coup de bec
      head.rotation.x = 0.2 * Math.max(0, s);
      legL.rotation.x = -Math.max(0, s2) * 0.6 * e;
      legR.rotation.x = -Math.max(0, -s2) * 0.6 * e;
      fig.position.y = Math.abs(s) * 0.05 * e;
      break;
    case 'disco': {
      const up = s2 > 0; // doigt vers le ciel, puis vers le sol en croisant
      armR.rotation.z = up ? 2.5 : 0.7;
      armR.rotation.x = up ? -0.2 : -0.7;
      foreR.rotation.z = 0;
      armL.rotation.z = -0.65;
      foreL.rotation.z = 1.9; // main sur la hanche
      fig.rotation.z = s * 0.08 * e;
      fig.rotation.y = up ? 0.25 : -0.15;
      legR.rotation.x = -Math.max(0, s) * 0.35 * e;
      legR.rotation.z = 0.15 * e * Math.max(0, s);
      head.rotation.z = up ? -0.2 : 0.1;
      break;
    }
    case 'helico':
      fig.rotation.y = t * (2.5 + 3 * e) + h.phase;
      armL.rotation.z = -1.57;
      armR.rotation.z = 1.57;
      foreL.rotation.y = foreR.rotation.y = s * 0.2;
      fig.position.y = Math.abs(s2) * 0.06 * e;
      legL.rotation.z = -0.12;
      legR.rotation.z = 0.12;
      break;
  }
}
