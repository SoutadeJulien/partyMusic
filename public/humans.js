// Personnages (joueurs et PNJ) et leurs animations.
// Modèles : packs « Ultimate Modular Men / Women » de Quaternius (CC0), convertis par scripts/build-models.js.
// Chaque personnage assemble une tête, un buste, des jambes et des pieds du même pack (même squelette).
// Repère local : le personnage regarde vers +Z, pieds à y = 0.
//
// Deux sortes d'animation :
//   - clips du pack (marche, course, attente), joués par un AnimationMixer ;
//   - poses calculées (danses, DJ, assis…) : des pivots virtuels (h.pose) sont tournés comme sur un pantin,
//     puis reportés sur les os du squelette (applyPose).
// Au changement de mode, la pose précédente se fond dans la nouvelle (BLEND secondes).
import * as THREE from './vendor/three/three.module.min.js';
import { GLTFLoader } from './vendor/three/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from './vendor/three/utils/SkeletonUtils.js';
import { blobShadow } from './shadows.js';
import { SKINS, HAIRS, OUTFITS, FREE_HEADS, EMOTE_SECONDS } from './shared.js';

// Amplitude des mouvements selon l'intensité choisie (DANCE_POWERS de shared.js : 0, 1, 2).
const POWER_K = [0.45, 1, 1.75];
const BLEND = 0.25;


export const pick = (arr, r = Math.random()) => arr[Math.floor(r * arr.length) % arr.length];

/** Générateur aléatoire reproductible tiré d'un texte (même prénom -> même personnage chez tout le monde). */
export function seeded(text) {
  let a = 2166136261;
  for (const c of String(text)) a = Math.imul(a ^ c.codePointAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tenues (avec leur poids dans le tirage), têtes échangeables et couleurs : shared.js (choix de « Mon personnage »).

// ---------- chargement et préparation des squelettes ----------

const gltf = await new GLTFLoader().loadAsync(new URL('./models/characters.glb', import.meta.url).href);
const baseName = (n) => n.replace(/_\d+$/, ''); // le chargeur suffixe les noms en double (_1, _2…)

const CURL = 0.45, CURL_AXIS = new THREE.Vector3(-1, 0, 0); // doigts repliés vers la paume (axe local des phalanges)
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _v = new THREE.Vector3(), _s = new THREE.Vector3();

// Matériaux Lambert (moins chers que le PBR du fichier) avec une légère lueur propre : les couleurs du pack
// sont sombres et le club l'est aussi, les personnages doivent rester lisibles.
const GLOW = 0.22;
const lambert = new Map();
function toLambert(m) {
  if (!lambert.has(m)) {
    const l = new THREE.MeshLambertMaterial({ name: m.name, color: m.color });
    l.emissive.copy(m.color).multiplyScalar(GLOW);
    lambert.set(m, l);
  }
  return lambert.get(m);
}

function prepare(scene, prefix) {
  scene.traverse((o) => { if (o.isMesh) o.material = toLambert(o.material); });
  const parts = {}; // 'Head_Suit' -> nom de l'objet dans la scène
  scene.traverse((o) => {
    const m = /^[MF]_(\w+?)_(\w+)$/.exec(o.name);
    if (m && (o.isMesh || o.isGroup) && !parts[`${m[1]}_${m[2]}`]) parts[`${m[1]}_${m[2]}`] = o.name;
  });
  let skeleton = null;
  scene.traverse((o) => { if (o.isSkinnedMesh && !skeleton) skeleton = o.skeleton; });
  skeleton.pose(); // pose de liaison (T-pose), dans le repère de l'armature
  const bones = Object.fromEntries(skeleton.bones.map((b) => [baseName(b.name), b]));

  // Repère monde (armature) de chaque os en pose de liaison.
  const W = {};
  for (const [n, b] of Object.entries(bones)) {
    const p = new THREE.Vector3(), q = new THREE.Quaternion();
    b.matrixWorld.decompose(p, q, _s);
    W[n] = { p, q };
  }
  // Pieds : cibles de cinématique inverse rattachées à la racine. On garde leur place par rapport au bas
  // de la jambe pour les recoller au bout du tibia dans les poses calculées.
  const footOffset = {};
  for (const s of ['L', 'R']) footOffset[s] = new THREE.Matrix4().copy(bones[`LowerLeg${s}`].matrixWorld).invert().multiply(bones[`Foot${s}`].matrixWorld);

  // Pose de repos des poses calculées : bras le long du corps, jambes droites.
  const subtree = (n) => { const out = []; bones[n].traverse((o) => { if (o.isBone) out.push(baseName(o.name)); }); return out; };
  const align = (n, dir) => {
    const from = new THREE.Vector3(0, 1, 0).applyQuaternion(W[n].q); // les os pointent selon leur +Y
    const delta = new THREE.Quaternion().setFromUnitVectors(from, dir.normalize());
    const pivot = W[n].p.clone();
    for (const c of subtree(n)) {
      W[c].q.premultiply(delta);
      W[c].p.sub(pivot).applyQuaternion(delta).add(pivot);
    }
  };
  for (const [s, x] of [['L', 1], ['R', -1]]) {
    align(`UpperArm${s}`, new THREE.Vector3(0.24 * x, -1, 0.02));
    align(`LowerArm${s}`, new THREE.Vector3(0.1 * x, -1, 0.12));
    align(`UpperLeg${s}`, new THREE.Vector3(0.03 * x, -1, 0));
    align(`LowerLeg${s}`, new THREE.Vector3(0, -1, 0));
  }
  const hang = {};
  for (const [n, b] of Object.entries(bones)) {
    const parent = b.parent?.isBone ? W[baseName(b.parent.name)].q : new THREE.Quaternion();
    hang[n] = { p: b.position.clone(), q: parent.clone().invert().multiply(W[n].q) };
  }
  // doigts légèrement repliés (la pose de liaison les écarte, main grande ouverte)
  for (const n of Object.keys(hang)) {
    const m = /^(Index|Middle|Ring|Pinky|Thumb)(\d)[LR]$/.exec(n);
    if (m) hang[n].q.multiply(new THREE.Quaternion().setFromAxisAngle(CURL_AXIS, m[1] === 'Thumb' ? CURL * 0.4 : CURL));
  }
  const parentQ = (n) => W[baseName(bones[n].parent.name)].q.clone();

  // Ancre de la tête (accessoires) : centre approximatif du crâne, un peu au-dessus de l'os Head (base du crâne).
  const headCenter = W.Head.p.clone().add(new THREE.Vector3(0, 0.11, 0.02));

  const clips = Object.fromEntries(gltf.animations.filter((a) => a.name.startsWith(prefix)).map((a) => [a.name.slice(prefix.length), a]));
  // Vitesse au sol d'un clip de déplacement (m/s) : un pied recule de toute sa course en un demi-cycle.
  const groundSpeed = (clip) => {
    const z = clip.tracks.find((tr) => /^FootL(_\d+)?\.position$/.test(tr.name)).values.filter((_, i) => i % 3 === 2);
    return (Math.max(...z) - Math.min(...z)) / (clip.duration / 2);
  };
  return {
    scene, parts, clips, hang, footOffset, headCenter,
    walkSpeed: groundSpeed(clips.Walk), runSpeed: groundSpeed(clips.Run),
    hipY: W.UpperLegL.p.y,
    Q: Object.fromEntries(['Head', 'UpperArmL', 'UpperArmR', 'LowerArmL', 'LowerArmR', 'UpperLegL', 'UpperLegR', 'LowerLegL', 'LowerLegR']
      .map((n) => [n, W[n].q.clone()])),
    P: Object.fromEntries(['Head', 'UpperArmL', 'UpperArmR', 'UpperLegL', 'UpperLegR'].map((n) => [n, parentQ(n).invert()])),
    headFwd: new THREE.Vector3(0, 0, 1).applyQuaternion(parentQ('Head').invert()), // +Z du corps, vu du cou
  };
}

const TEMPLATES = {};
for (const [g, prefix] of [['men', 'M_'], ['women', 'F_']]) TEMPLATES[g] = prepare(gltf.scenes.find((s) => s.name === g), prefix);

// ---------- matériaux ----------

/** Matériau propre au personnage (les autres restent partagés). */
function paint(mesh, color, k = 1) {
  mesh.material = mesh.material.clone();
  mesh.material.color.set(color).multiplyScalar(k);
  mesh.material.emissive.copy(mesh.material.color).multiplyScalar(GLOW);
  mesh.material.userData.own = true;
}

/** Libère ce qui appartient au personnage (géométries et matériaux d'origine sont partagés). */
export function disposeHuman(h) {
  h.root.removeFromParent();
  h.root.traverse((o) => { if (o.isMesh && o.material.userData.own) o.material.dispose(); });
  h.mixer.stopAllAction();
}

/** Peau et cheveux à la couleur choisie. */
function recolor(meshes, skin, hair) {
  for (const m of meshes) {
    const name = m.material.name;
    if (name === 'Skin') paint(m, skin);
    else if (name === 'Skin_Darker') paint(m, skin, 0.8);
    else if (name.startsWith('Hair') || name === 'Moustache') paint(m, hair);
  }
}

/** Tirage pondéré dans une liste [clé, libellé, poids]. */
function weighted(list, r) {
  let x = r() * list.reduce((s, [, , w]) => s + w, 0);
  for (const [k, , w] of list) if ((x -= w) <= 0) return k;
  return list[0][0];
}

/** Pièce la plus grande (en triangles) hors peau : le vêtement à recolorer. */
function mainGarment(part) {
  let best = null, n = 0;
  part.traverse((o) => {
    if (!o.isMesh || /^Skin/.test(o.material.name)) return;
    const c = o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count;
    if (c > n) { n = c; best = o; }
  });
  return best;
}

// ---------- création ----------

/**
 * Crée un personnage. Toutes les options sont facultatives (tirées au hasard sinon).
 * @param {object} o  { gender: 'men'|'women', outfit, head (tenue dont on prend la tête), top / bottom (couleurs
 *                    imposées du haut et du bas), skin, hair, scale, rnd (générateur aléatoire),
 *                    shadow (ombre au sol, true par défaut) }
 */
export function makeHuman({ rnd = Math.random, gender, outfit, head, top, bottom, skin, hair, scale, shadow = true } = {}) {
  gender ??= rnd() < 0.5 ? 'men' : 'women';
  const tpl = TEMPLATES[gender];
  outfit ??= weighted(OUTFITS[gender], rnd);
  head ??= FREE_HEADS[gender].includes(outfit) && rnd() < 0.5 ? pick(FREE_HEADS[gender], rnd()) : outfit;
  skin ??= pick(SKINS, rnd());
  hair ??= pick(HAIRS, rnd());
  scale ??= 0.94 + rnd() * 0.1;

  const model = cloneSkinned(tpl.scene);
  const want = new Set(['Body', 'Legs', 'Feet'].map((k) => tpl.parts[`${k}_${outfit}`]).concat(tpl.parts[`Head_${head}`]));
  const chosen = {};
  for (const name of Object.values(tpl.parts)) {
    const o = model.getObjectByName(name);
    if (want.has(name)) chosen[name.split('_')[1]] = o;
    else o.removeFromParent();
  }
  const meshes = [];
  model.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
  const skeleton = meshes[0].skeleton;
  for (const m of meshes) {
    m.skeleton = skeleton; // un seul squelette par personnage : calculé une fois par image
    // Détection hors champ gardée (sinon chaque personnage est dessiné même hors de l'écran) : sphère de la
    // pose de liaison élargie, pour couvrir les bras levés et les jambes pliées des danses.
  }
  for (const m of meshes) {
    m.computeBoundingSphere();
    m.boundingSphere.radius *= 1.6;
  }
  recolor(meshes, skin, hair);
  if (top) paint(mainGarment(chosen.Body), top);
  if (bottom) paint(mainGarment(chosen.Legs), bottom);

  const bones = Object.fromEntries(skeleton.bones.map((b) => [baseName(b.name), b]));
  const root = new THREE.Group();
  const fig = new THREE.Group();
  fig.scale.setScalar(scale);
  fig.add(model);
  root.add(fig);
  if (shadow) root.add(blobShadow(0.8, 0.8, 0.55));

  const headAnchor = new THREE.Group();
  bones.Head.add(headAnchor);
  model.updateMatrixWorld(true);
  headAnchor.position.copy(bones.Head.worldToLocal(model.localToWorld(tpl.headCenter.clone())));

  const mixer = new THREE.AnimationMixer(model);
  const actions = Object.fromEntries(Object.entries(tpl.clips).map(([k, c]) => [k, mixer.clipAction(c)]));

  const pivot = () => new THREE.Object3D();
  const pose = { head: pivot(), armL: pivot(), armR: pivot(), foreL: pivot(), foreR: pivot(), legL: pivot(), legR: pivot(), kneeL: pivot(), kneeR: pivot() };
  return {
    root, fig, head: headAnchor, pose, tpl, bones, mixer, actions, gender, outfit, scale,
    look: { gender, outfit, head, skin, hair, top: top ?? null, bottom: bottom ?? null, scale }, // allure obtenue (tirage compris)
    phase: rnd() * 20, hipY: tpl.hipY, current: null, cycle: 0, runW: 0, blendT: 1, lastT: null, snap: null,
  };
}

// ---------- report des poses sur le squelette ----------

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

/** Pivots virtuels -> os. Le côté « gauche » des poses (x < 0) est le côté droit (.R) du modèle. */
function applyPose(h) {
  const { bones: b, tpl, pose } = h;
  for (const [n, s] of Object.entries(tpl.hang)) {
    b[n].position.copy(s.p);
    b[n].quaternion.copy(s.q);
  }
  b.Head.quaternion.copy(tpl.P.Head).multiply(pose.head.quaternion).multiply(tpl.Q.Head);
  b.Head.position.addScaledVector(tpl.headFwd, pose.head.position.z / h.scale);
  for (const [side, arm, fore, leg, knee] of [['R', pose.armL, pose.foreL, pose.legL, pose.kneeL], ['L', pose.armR, pose.foreR, pose.legR, pose.kneeR]]) {
    b[`UpperArm${side}`].quaternion.copy(tpl.P[`UpperArm${side}`]).multiply(arm.quaternion).multiply(tpl.Q[`UpperArm${side}`]);
    b[`LowerArm${side}`].quaternion.copy(_q.copy(tpl.Q[`UpperArm${side}`]).invert()).multiply(fore.quaternion).multiply(tpl.Q[`LowerArm${side}`]);
    b[`UpperLeg${side}`].quaternion.copy(tpl.P[`UpperLeg${side}`]).multiply(leg.quaternion).multiply(tpl.Q[`UpperLeg${side}`]);
    b[`LowerLeg${side}`].quaternion.copy(_q2.copy(tpl.Q[`UpperLeg${side}`]).invert()).multiply(knee.quaternion).multiply(tpl.Q[`LowerLeg${side}`]);
  }
  // pieds recollés au bout des tibias
  b.Root.updateMatrixWorld(true);
  _m2.copy(b.Root.matrixWorld).invert();
  for (const s of ['L', 'R']) {
    _m.copy(_m2).multiply(b[`LowerLeg${s}`].matrixWorld).multiply(tpl.footOffset[s]);
    _m.decompose(b[`Foot${s}`].position, b[`Foot${s}`].quaternion, _s);
  }
}

/** Fond la pose de départ (photo prise au changement de mode) dans la pose calculée. */
function blend(h) {
  if (h.blendT >= 1 || !h.snap) return;
  const k = h.blendT * h.blendT * (3 - 2 * h.blendT);
  for (const [n, s] of Object.entries(h.snap)) {
    h.bones[n].quaternion.slerpQuaternions(s.q, h.bones[n].quaternion, k);
    h.bones[n].position.lerpVectors(s.p, h.bones[n].position, k);
  }
  // Les pieds (rattachés à la racine) ne suivraient pas les jambes interpolées : on les recolle aux chevilles.
  const b = h.bones;
  b.Root.updateMatrixWorld(true);
  _m2.copy(b.Root.matrixWorld).invert();
  for (const s of ['L', 'R']) {
    _m.copy(_m2).multiply(b[`LowerLeg${s}`].matrixWorld).multiply(h.tpl.footOffset[s]);
    b[`Foot${s}`].position.setFromMatrixPosition(_m);
  }
}

/** Change de mode ; renvoie true si c'est un nouveau mode. */
function setMode(h, key) {
  if (h.current === key) return false;
  h.snap = h.current ? Object.fromEntries(Object.entries(h.bones).map(([n, b]) => [n, { p: b.position.clone(), q: b.quaternion.clone() }])) : null;
  h.blendT = h.snap ? 0 : 1;
  h.current = key;
  h.mixer.stopAllAction();
  if (key === 'move') { h.actions.Walk.play(); h.actions.Run.play(); h.actions.Idle_Neutral.play(); }
  // reset() ne remet pas le poids : sans setEffectiveWeight(1), l'attente garderait celui qu'elle avait
  // en fin de marche (souvent < 1), et Three.js compléterait avec la pose d'origine des os (accroupi…)
  else h.actions[CLIP_MODES[key]]?.reset().setEffectiveWeight(1).play();
  return true;
}

function resetPose(h) {
  h.fig.position.set(0, 0, 0);
  h.fig.rotation.set(0, 0, 0);
  for (const p of Object.values(h.pose)) { p.rotation.set(0, 0, 0); p.position.set(0, 0, 0); }
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const CLIP_MODES = { idle: 'Idle_Neutral' };
const RUN_FROM = 2.2; // m/s : autour de cette vitesse, la marche se fond dans la course
const smoothstep = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

/**
 * Anime un personnage pour l'image courante.
 * @param {object} h      personnage (makeHuman)
 * @param {string} mode   'dance' | 'walk' | 'sit' (verre à la main) | 'rest' (adossé) | 'table' (accoudé) | 'work' (clavier)
 *                        | 'pole' | 'dj' | 'bartender' | 'idle'
 * @param {object} o      { t, beat, lvl, style, power, seatY, speed, emote, emoteT } — beat : position en temps de la musique,
 *                        speed : vitesse de déplacement en m/s (cadence des pas, part de course),
 *                        emote : geste en cours (EMOTES) joué depuis emoteT secondes, debout ou assis (pas en marchant)
 */
export function animate(h, mode, { t, beat = t * 2, lvl, style = 'bounce', power = 1, seatY = 0.5, speed = 1, emote = null, emoteT = 0 }) {
  const dt = h.lastT === null ? 0 : clamp(t - h.lastT, 0, 0.1);
  h.lastT = t;
  if (mode === 'dance' && style === 'none') mode = 'idle';
  const standing = mode === 'idle' || mode === 'dance';
  if (!EMOTE_BASES.has(mode)) emote = null;
  const base = mode === 'walk' ? 'move' : mode === 'dance' ? `dance:${style}` : mode;
  const key = emote ? `${standing ? 'stand' : base}+${emote}` : base; // l'émote remplace la danse ; assis, elle garde les jambes
  const switched = setMode(h, key);
  h.blendT = Math.min(1, h.blendT + dt / BLEND);
  resetPose(h);

  if (emote) {
    if (!standing) pose(h, mode, { t, beat, lvl, style, power, seatY });
    emotePose(h, emote, emoteT, standing);
    applyPose(h);
    blend(h);
    return;
  }

  if (key === 'move') {
    // Marche et course jouées ensemble, au même point du cycle, mélangées selon la vitesse : pas de saut
    // d'un clip à l'autre, et la cadence suit la vitesse (les pieds ne glissent pas).
    // En ralentissant, l'attente se fond dedans : le personnage finit son pas au lieu de se figer en pleine foulée.
    const { Walk, Run, Idle_Neutral: Idle } = h.actions, wd = Walk.getClip().duration, rd = Run.getClip().duration;
    const runW = smoothstep(RUN_FROM - 0.6, RUN_FROM + 0.6, speed);
    const still = 1 - smoothstep(0.2, 1.6, speed);
    if (switched) { h.runW = runW; h.cycle = h.phase % 1; } // pas tous au même pas
    h.runW += (runW - h.runW) * Math.min(1, dt * 4);
    const rate = (1 - h.runW) * speed / (h.scale * h.tpl.walkSpeed * wd) + h.runW * speed / (h.scale * h.tpl.runSpeed * rd);
    h.cycle = (h.cycle + dt * clamp(rate, 0.4 / wd, 1.6 / rd)) % 1;
    Walk.time = h.cycle * wd;
    Run.time = h.cycle * rd;
    Idle.time = (Idle.time + dt) % Idle.getClip().duration;
    Walk.setEffectiveWeight((1 - h.runW) * (1 - still));
    Run.setEffectiveWeight(h.runW * (1 - still));
    Idle.setEffectiveWeight(still);
    h.mixer.update(0);
    blend(h);
    return;
  }
  if (CLIP_MODES[key]) {
    h.mixer.update(dt);
    blend(h);
    return;
  }
  pose(h, mode, { t, beat, lvl, style, power, seatY });
  applyPose(h);
  blend(h);
}

const EMOTE_BASES = new Set(['idle', 'dance', 'work', 'rest', 'table']);

/**
 * Émote : bras et tête (debout, tout le corps). et : secondes depuis le début du geste.
 * Repères des pivots (voir pose) : arm.z < 0 lève le bras gauche sur le côté (> 0 le droit), arm.x < 0 le porte en avant,
 * fore.x < 0 plie le coude vers l'avant, fore.z prolonge (même signe que arm.z) ou replie le geste du bras.
 */
function emotePose(h, emote, et, standing) {
  const { fig } = h;
  const { head, armL, armR, foreL, foreR, legL, legR } = h.pose;
  for (const p of [head, armL, armR, foreL, foreR]) p.rotation.set(0, 0, 0);
  const ramp = smoothstep(0, 0.35, et) * (1 - smoothstep(EMOTE_SECONDS - 0.45, EMOTE_SECONDS, et)); // 0 -> 1 -> 0
  switch (emote) {
    case 'wave': // la main droite levée, l'avant-bras qui va et vient
      armR.rotation.z = 1.25;
      foreR.rotation.z = 1.15 + Math.sin(et * 11) * 0.45;
      armL.rotation.z = -0.08;
      head.rotation.z = -0.08;
      break;
    case 'clap': { // bras en avant, les mains se rejoignent
      const open = 0.5 + 0.5 * Math.cos(et * 15);
      armL.rotation.x = armR.rotation.x = -0.95;
      armL.rotation.z = 0.32 - 0.28 * open;
      armR.rotation.z = -(0.32 - 0.28 * open);
      foreL.rotation.x = foreR.rotation.x = -0.9;
      head.rotation.x = -0.05;
      break;
    }
    case 'flex': // les deux biceps
      armL.rotation.z = -1.45;
      armR.rotation.z = 1.45;
      foreL.rotation.z = -(1.55 + Math.sin(et * 6) * 0.12);
      foreR.rotation.z = 1.55 + Math.sin(et * 6) * 0.12;
      head.rotation.x = -0.12;
      break;
    case 'laugh': { // les mains sur le ventre, secoué de rire
      const shake = Math.sin(et * 19);
      armL.rotation.x = armR.rotation.x = -0.3;
      armL.rotation.z = 0.18; armR.rotation.z = -0.18;
      foreL.rotation.x = foreR.rotation.x = -1.35;
      head.rotation.x = -0.32 + shake * 0.07;
      if (standing) fig.rotation.x = (-0.07 + shake * 0.025) * ramp;
      break;
    }
    case 'cheer': { // les deux poings en l'air, en rythme
      const pump = Math.abs(Math.sin(et * 5.5));
      armL.rotation.z = -(2.35 + pump * 0.3);
      armR.rotation.z = 2.35 + pump * 0.3;
      foreL.rotation.z = -0.25; foreR.rotation.z = 0.25;
      head.rotation.x = -0.25;
      if (standing) fig.position.y = pump * 0.05;
      break;
    }
    case 'shrug': // avant-bras en avant, paumes au ciel, la tête penchée
      armL.rotation.z = -0.45; armR.rotation.z = 0.45;
      armL.rotation.x = armR.rotation.x = -0.25;
      foreL.rotation.x = foreR.rotation.x = -1.5;
      foreL.rotation.z = -0.7; foreR.rotation.z = 0.7;
      head.rotation.z = 0.22;
      head.rotation.x = -0.08;
      break;
    case 'facepalm': // la main droite sur le visage, la tête basse qui dit non
      armR.rotation.x = -1.15;
      armR.rotation.z = -0.38;
      foreR.rotation.x = -2.05;
      head.rotation.x = 0.35;
      head.rotation.y = Math.sin(et * 3.2) * 0.14;
      break;
    case 'bow': { // révérence : une main sur le ventre, le buste penché depuis les pieds, jambes recalées à la verticale
      armR.rotation.x = -0.3; armR.rotation.z = -0.2;
      foreR.rotation.x = -1.4;
      armL.rotation.z = -0.35;
      head.rotation.x = 0.2 * ramp;
      if (!standing) break;
      const a = 0.5 * ramp, hip = h.hipY * h.scale;
      fig.rotation.x = a;
      legL.rotation.x = legR.rotation.x = -a;
      fig.position.z = -hip * Math.sin(a);
      fig.position.y = hip * (1 - Math.cos(a));
      break;
    }
  }
}

/** Poses calculées : rotations des pivots virtuels (repère du corps, bras et jambes pendants au repos). */
function pose(h, mode, { t, beat, lvl, style, power, seatY }) {
  const e = clamp((0.25 + lvl * 1.1) * POWER_K[power], 0, 2.2); // énergie : musique x intensité choisie
  const b = beat * Math.PI * 2; // un cycle par temps : tout le monde danse sur le rythme
  const s = Math.sin(b), s2 = Math.sin(b / 2);
  const { fig } = h;
  const { head, armL, armR, foreL, foreR, legL, legR, kneeL, kneeR } = h.pose;

  if (mode === 'work') {
    fig.position.y = seatY - h.hipY * h.scale;
    legL.rotation.x = legR.rotation.x = -1.5;
    kneeL.rotation.x = kneeR.rotation.x = 1.45;
    legL.rotation.z = -0.06; legR.rotation.z = 0.06;
    armL.rotation.x = armR.rotation.x = -0.55;
    armL.rotation.z = 0.12; armR.rotation.z = -0.12;
    foreL.rotation.x = -1.0 + Math.max(0, Math.sin(t * 17 + h.phase)) * 0.07; // frappe au clavier
    foreR.rotation.x = -1.0 + Math.max(0, Math.sin(t * 15 + h.phase + 1)) * 0.07;
    head.rotation.x = 0.12 + Math.sin(beat * Math.PI * 2) * 0.03 * Math.min(1, lvl * 3);
    fig.rotation.x = 0.08;
    return;
  }

  if (mode === 'rest') { // canapé, fauteuil, chaise, banc : adossé, mains sur les cuisses, on regarde autour de soi
    fig.position.y = seatY - h.hipY * h.scale + Math.sin(t * 1.7 + h.phase) * 0.003; // respiration
    legL.rotation.x = legR.rotation.x = -1.45;
    kneeL.rotation.x = kneeR.rotation.x = 1.35;
    legL.rotation.z = -0.1; legR.rotation.z = 0.1;
    fig.rotation.x = -0.08;
    armL.rotation.x = armR.rotation.x = -0.3;
    armL.rotation.z = -0.16; armR.rotation.z = 0.16; // une main sur chaque cuisse
    foreL.rotation.x = foreR.rotation.x = -0.8;
    head.rotation.y = Math.sin(t * 0.21 + h.phase) * 0.3;
    head.rotation.x = -0.04 + Math.max(0, s) * 0.06 * Math.min(1, lvl * 3); // la tête suit un peu la musique
    return;
  }

  if (mode === 'table') { // table de réunion ou de café : avant-bras sur la table, une gorgée de temps en temps
    fig.position.y = seatY - h.hipY * h.scale + Math.sin(t * 1.7 + h.phase) * 0.003;
    legL.rotation.x = legR.rotation.x = -1.5;
    kneeL.rotation.x = kneeR.rotation.x = 1.45;
    legL.rotation.z = -0.06; legR.rotation.z = 0.06;
    fig.rotation.x = 0.06;
    armL.rotation.x = -0.5;
    armL.rotation.z = 0.14;
    foreL.rotation.x = -1.05;
    const sip = Math.sin(t * 0.35 + h.phase) > 0.93;
    armR.rotation.x = sip ? -1.2 : -0.5;
    armR.rotation.z = sip ? 0 : -0.14;
    foreR.rotation.x = sip ? -1.7 : -1.05;
    head.rotation.y = sip ? 0 : Math.sin(t * 0.27 + h.phase) * 0.35;
    head.rotation.x = sip ? -0.15 : 0.05;
    return;
  }

  if (mode === 'sit') { // client du club : un verre à la main
    fig.position.y = seatY - h.hipY * h.scale;
    legL.rotation.x = legR.rotation.x = -1.45;
    kneeL.rotation.x = kneeR.rotation.x = 1.4;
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
    kneeL.rotation.x = 0.9;
    foreL.rotation.z = -0.2;
    legR.rotation.x = 0.25 + s2 * 0.15;
    head.rotation.z = 0.2;
    return;
  }

  if (mode === 'dj') {
    head.rotation.x = 0.1 + Math.max(0, s) * 0.3 * Math.min(1.2, e);
    fig.position.y = Math.abs(s2) * 0.04 * e;
    kneeL.rotation.x = kneeR.rotation.x = Math.abs(s2) * 0.15 * e;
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

  switch (style) {
    case 'bounce': {
      const k = 0.5 - 0.5 * Math.cos(b); // une flexion par temps
      legL.rotation.x = legR.rotation.x = -0.3 * e * k;
      kneeL.rotation.x = kneeR.rotation.x = 0.6 * e * k; // les genoux plient, le bassin descend
      fig.position.y = -0.08 * e * k;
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
      kneeL.rotation.x = Math.max(0, s2) * 0.25 * e;
      kneeR.rotation.x = Math.max(0, -s2) * 0.25 * e;
      head.rotation.z = -s2 * 0.12 * e;
      break;
    case 'handsup':
      armL.rotation.z = -clamp(2.3 + 0.25 * s * e, 1.4, 2.9);
      armR.rotation.z = clamp(2.3 + 0.25 * s * e, 1.4, 2.9);
      foreL.rotation.z = -0.3 * s * e;
      foreR.rotation.z = 0.3 * s * e;
      fig.position.y = Math.max(0, s) * 0.2 * e;
      legL.rotation.x = legR.rotation.x = -Math.max(0, s) * 0.25 * e;
      kneeL.rotation.x = kneeR.rotation.x = Math.max(0, s) * 0.5 * e;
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
      kneeL.rotation.x = Math.max(0, s2) * 0.9 * e;
      kneeR.rotation.x = Math.max(0, -s2) * 0.9 * e;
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
      kneeR.rotation.x = Math.max(0, s) * 0.5 * e;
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
