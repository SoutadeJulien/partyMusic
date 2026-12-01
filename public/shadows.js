// Ombres douces au sol (taches dégradées), sous les personnages et les meubles : du relief pour presque rien,
// sans vraie ombre portée (trop chère avec des dizaines de personnages animés).
import * as THREE from './vendor/three/three.module.min.js';

const texture = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.6)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const materials = new Map();
function material(opacity) {
  if (!materials.has(opacity)) {
    materials.set(opacity, new THREE.MeshBasicMaterial({
      map: texture, transparent: true, opacity, depthWrite: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }));
  }
  return materials.get(opacity);
}

const Y = 0.02; // au-dessus du sol et des tapis

/** Une ombre de `w` x `d` mètres, à poser dans le repère de l'objet (au sol). */
export function blobShadow(w, d = w, opacity = 0.5) {
  const m = new THREE.Mesh(geometry, material(opacity));
  m.scale.set(w, 1, d);
  m.position.y = Y;
  m.renderOrder = -1;
  return m;
}

/** Les ombres de plusieurs objets en une commande de dessin (`matrices` : placement de chaque objet). */
export function blobShadows(w, d, matrices, opacity = 0.5) {
  const im = new THREE.InstancedMesh(geometry, material(opacity), matrices.length);
  const local = new THREE.Matrix4().compose(new THREE.Vector3(0, Y, 0), new THREE.Quaternion(), new THREE.Vector3(w, 1, d));
  matrices.forEach((m, i) => im.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(m, local)));
  im.computeBoundingSphere();
  im.renderOrder = -1;
  return im;
}

/** Ombre de `w` x `d` mètres comme pièce à instancier (furniture.js) : { geometry, material, matrix, renderOrder }. */
export function shadowPart(w, d, opacity = 0.5) {
  return { geometry, material: material(opacity), matrix: new THREE.Matrix4().compose(new THREE.Vector3(0, Y, 0), new THREE.Quaternion(), new THREE.Vector3(w, 1, d)), renderOrder: -1 };
}
