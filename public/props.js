// Objets du décor (public/models/props.glb, généré par scripts/build-props.js).
// Chaque objet est posé au sol, centré, regardant vers +Z, en mètres.
// prop(name) : une copie à placer ; instanced(name, matrices) : beaucoup de copies en une commande de dessin par pièce.
import * as THREE from './vendor/three/three.module.min.js';
import { GLTFLoader } from './vendor/three/loaders/GLTFLoader.js';
import { blobShadow, blobShadows } from './shadows.js';

const gltf = await new GLTFLoader().loadAsync(new URL('./models/props.glb', import.meta.url).href);
const MODELS = Object.fromEntries(gltf.scene.children.map((o) => [o.name, o]));

// Lambert (moins cher que le PBR) ; `glow` ajoute une lueur propre proportionnelle à la couleur de l'objet,
// comme les autres matériaux du décor (un bureau clair, un club sombre).
// rug : variante des tapis aplatis (RUG_H). Le sol des box (themes.js) est tiré vers la caméra (polygonOffset -1, -1) ;
// vu de loin et de biais, ce décalage dépasse les quelques millimètres qui l'en séparent et il passait devant les tapis.
// Les tapis ont donc le même décalage, plus quelques unités : 'decor' (thème) devant le sol, 'layout' (éditeur) devant
// ceux du thème qu'il recouvre. Les ombres (shadows.js, à 2 cm, -1, -1) restent devant les uns et les autres.
const RUG_OFFSET = { decor: -2, layout: -3 };
const materials = new Map();
function material(src, glow, rug = false) {
  const key = `${src.uuid}:${glow}:${rug}`;
  if (!materials.has(key)) {
    const m = new THREE.MeshLambertMaterial({ map: src.map, vertexColors: src.vertexColors,
      ...(rug ? { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: RUG_OFFSET[rug] } : {}) });
    m.emissive.setScalar(glow);
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= diffuseColor.rgb;');
    };
    m.customProgramCacheKey = () => 'glow-by-albedo';
    materials.set(key, m);
  }
  return materials.get(key);
}

function model(name) {
  const m = MODELS[name];
  if (!m) throw new Error(`props.js : objet inconnu « ${name} »`);
  return m;
}
const meshesOf = (o) => (o.isMesh ? [o] : o.children.filter((c) => c.isMesh));

const SHADOW_MARGIN = 1.15; // l'ombre déborde un peu de l'objet

/** Une copie de l'objet (géométrie partagée) ; `shadow` : avec son ombre au sol ; `rug` : tapis 'decor' ou 'layout' (voir material). */
export function prop(name, { glow = 0, shadow = false, rug = false } = {}) {
  const src = model(name);
  const o = new THREE.Group();
  const copy = src.clone();
  copy.position.set(0, 0, 0);
  for (const m of meshesOf(copy)) m.material = material(m.material, glow, rug);
  o.add(copy);
  if (shadow) {
    const s = propSize(name);
    o.add(blobShadow(s.x * SHADOW_MARGIN, s.z * SHADOW_MARGIN));
  }
  return o;
}

/** Toutes les copies d'un objet en une commande de dessin par pièce. `matrices` : placement de chaque copie. */
export function instanced(name, matrices, { glow = 0, shadow = false } = {}) {
  const group = new THREE.Group();
  if (!matrices.length) return group;
  for (const m of meshesOf(model(name))) {
    const im = new THREE.InstancedMesh(m.geometry, material(m.material, glow), matrices.length);
    const local = m === model(name) ? new THREE.Matrix4() : m.matrix;
    matrices.forEach((mat, i) => im.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(mat, local)));
    im.computeBoundingSphere();
    group.add(im);
  }
  if (shadow) {
    const s = propSize(name);
    group.add(blobShadows(s.x * SHADOW_MARGIN, s.z * SHADOW_MARGIN, matrices));
  }
  return group;
}

const sizes = new Map();
/** Dimensions (largeur x, hauteur y, profondeur z) d'un objet. */
export function propSize(name) {
  if (!sizes.has(name)) sizes.set(name, new THREE.Box3().setFromObject(model(name)).getSize(new THREE.Vector3()));
  return sizes.get(name);
}

export const PROP_NAMES = Object.keys(MODELS);

// Tapis (LAYOUT_ITEMS rug, shared.js) : les modèles vont de 1,5 à 11 cm d'épaisseur. Tous sont aplatis à RUG_H et posés
// juste au-dessus du sol des box (themes.js, à 6 mm) : ni pieds avalés par un tapis épais, ni tapis fin sous le sol.
export const RUG_Y = 0.007;
export const RUG_H = 0.006;
/** Facteur d'échelle verticale qui ramène ce tapis à RUG_H. */
export const rugScaleY = (name) => RUG_H / propSize(name).y;

/**
 * Pièces d'un objet, pour le poser soi-même en instances (furniture.js) : [{ geometry, material, matrix }],
 * `matrix` = placement de la pièce dans le repère de l'objet.
 */
export function propParts(name, glow = 0, { rug = false } = {}) {
  const src = model(name);
  return meshesOf(src).map((m) => ({ geometry: m.geometry, material: material(m.material, glow, rug), matrix: m === src ? new THREE.Matrix4() : m.matrix.clone() }));
}
