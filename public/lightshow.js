// Jeu de lumières du club : dalles de la piste, bordure lumineuse, boule à facettes et ses reflets, projecteurs et
// leurs faisceaux, lasers, fumée.
// Le mode et la couleur sont partagés par tous (lumières réglées par n'importe qui, voir shared.js).
import * as THREE from './vendor/three/three.module.min.js';
import { WORLD, METERS_PER_UNIT, DEFAULT_LIGHTS } from './shared.js';
import { DOOR } from './office.js';

const HALF = (WORLD / 2) * METERS_PER_UNIT; // demi-côté du club, en mètres
const TILES = 20, TILE = (HALF * 2) / TILES;
const SPOTS = 6, SPOT_H = 7;
const LASERS = 10;
const DOWN = new THREE.Vector3(0, -1, 0);
const BALL = new THREE.Vector3(0, 5.2, 0);
const SPECKS = 180;    // reflets de la boule à facettes
const HAZE = 36;       // nappes de fumée
const BACK_WALL = -10; // mur du fond (bar), seule surface verticale où tombent les reflets

// Faisceau de projecteur : plus dense près de la source, s'estompe vers le sol ; bords doux (vu de biais, il
// s'efface), comme un cône de lumière dans la fumée.
const beamShader = {
  vertexShader: `
    varying float vAlong;
    varying float vEdge;
    void main() {
      vAlong = -position.y; // 0 au projecteur, 1 au sol
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vec3 n = normalize(normalMatrix * normal);
      vEdge = abs(dot(n, normalize(-mv.xyz)));
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform vec3 color;
    uniform float opacity;
    varying float vAlong;
    varying float vEdge;
    void main() {
      float a = opacity * pow(1.0 - vAlong, 1.6) * pow(vEdge, 1.8);
      gl_FragColor = vec4(color * a, 1.0);
    }`,
};

// Fumée : quads toujours face à la caméra (un seul dessin pour toutes les nappes), tache douce teintée par la salle.
const hazeShader = {
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      vec3 c = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      float size = length(instanceMatrix[0].xyz);
      vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      vec3 p = c + (right * position.x + up * position.y) * size;
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: `
    uniform vec3 color;
    uniform float opacity;
    varying vec2 vUv;
    void main() {
      float d = length(vUv - 0.5) * 2.0;
      float a = opacity * exp(-d * d * 3.0) * (1.0 - smoothstep(0.85, 1.0, d));
      gl_FragColor = vec4(color * a, 1.0);
    }`,
};

export function createLightShow(scene, env) {
  /** Couleur choisie pour la salle (suivie aussi par les LED du décor). */
  const color = new THREE.Color(DEFAULT_LIGHTS.color);
  const tmpColor = new THREE.Color();
  const tmpVec = new THREE.Vector3();
  const baseHsl = { h: 0, s: 0, l: 0 };
  const hsl = (h, s, l) => tmpColor.setHSL(((h % 1) + 1) % 1, s, l);

  // ----- piste de danse : dalles qui s'allument (par-dessus le sol, en mode additif) -----
  const tileGeo = new THREE.PlaneGeometry(TILE * 0.92, TILE * 0.92);
  tileGeo.rotateX(-Math.PI / 2);
  const tiles = new THREE.InstancedMesh(
    tileGeo,
    new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
    TILES * TILES,
  );
  const tileInfo = [];
  {
    const m = new THREE.Matrix4();
    for (let i = 0; i < TILES; i++) {
      for (let j = 0; j < TILES; j++) {
        const x = -HALF + TILE * (i + 0.5), z = -HALF + TILE * (j + 0.5);
        const k = i * TILES + j;
        tiles.setMatrixAt(k, m.makeTranslation(x, 0.012, z));
        tiles.setColorAt(k, tmpColor.setRGB(0, 0, 0));
        tileInfo.push({ d: Math.hypot(x, z), a: Math.atan2(z, x), seed: (Math.sin(k * 12.9898) * 43758.5453) % 1 });
      }
    }
  }
  scene.add(tiles);

  // ----- bordure lumineuse (basse, pour que la caméra voie toujours par-dessus), ouverte sur la porte à l'est -----
  const rimMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const rimBaseMat = new THREE.MeshStandardMaterial({ color: 0x0d0c12, roughness: 0.6, metalness: 0.5, envMap: env, envMapIntensity: 0.3 });
  const rims = [[0, -HALF, HALF * 2 + 0.3, 0.3], [0, HALF, HALF * 2 + 0.3, 0.3], [-HALF, 0, 0.3, HALF * 2],
    [HALF, (-HALF + DOOR.z0) / 2, 0.3, DOOR.z0 + HALF], [HALF, (DOOR.z1 + HALF) / 2, 0.3, HALF - DOOR.z1]];
  for (const [x, z, w, d] of rims) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 0.45, d), rimBaseMat);
    base.position.set(x, 0.225, z);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), rimMat);
    strip.position.set(x, 0.47, z);
    scene.add(base, strip);
  }

  const speakerLight = new THREE.PointLight(0xffffff, 0, 16, 1.2);
  speakerLight.position.set(0, 3.4, 0); // au-dessus du caisson, pas dedans
  scene.add(speakerLight);

  // ----- boule à facettes -----
  const ball = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.6, 2),
    new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.12, flatShading: true, envMap: env, envMapIntensity: 0.55 }),
  );
  ball.position.set(0, 5.2, 0);
  const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 6), new THREE.MeshBasicMaterial({ color: 0x333333 }));
  wire.position.set(0, 8.4, 0);
  scene.add(ball, wire);

  // ----- projecteurs (disco, arc-en-ciel) avec faisceaux visibles -----
  const beamGeo = new THREE.ConeGeometry(1, 1, 24, 1, true);
  beamGeo.translate(0, -0.5, 0); // sommet à l'origine, cône vers -Y
  const spots = [];
  for (let i = 0; i < SPOTS; i++) {
    const a = (i / SPOTS) * Math.PI * 2;
    const spot = new THREE.SpotLight(0xffffff, 0, 30, 0.22, 0.6, 1);
    spot.position.set(Math.cos(a) * 7, SPOT_H, Math.sin(a) * 7);
    const beam = new THREE.Mesh(beamGeo, new THREE.ShaderMaterial({
      ...beamShader,
      uniforms: { color: { value: new THREE.Color() }, opacity: { value: 0 } },
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    beam.position.copy(spot.position);
    scene.add(spot, spot.target, beam);
    spots.push({ spot, beam });
  }

  // ----- lasers -----
  const laserGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 6);
  laserGeo.translate(0, 0.5, 0);
  laserGeo.rotateX(Math.PI / 2); // le long de +Z
  const lasers = [];
  for (let i = 0; i < LASERS; i++) {
    const l = new THREE.Mesh(laserGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    l.position.set(0, 2.5, 0);
    l.scale.z = 16;
    scene.add(l);
    lasers.push(l);
  }

  // ----- reflets de la boule à facettes : taches de lumière qui tournent sur la piste et le mur du fond -----
  const dotTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.4, 'rgba(255,255,255,0.7)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  })();
  const specks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: dotTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }), SPECKS);
  specks.frustumCulled = false;
  const speckDirs = [];
  for (let i = 0; i < SPECKS; i++) { // directions réparties sur la moitié basse de la boule (spirale de Fibonacci)
    const y = -0.08 - 0.9 * ((i + 0.5) / SPECKS);
    const r = Math.sqrt(1 - y * y), a = i * 2.39996;
    speckDirs.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  scene.add(specks);
  const speckM = new THREE.Matrix4(), speckP = new THREE.Vector3(), speckS = new THREE.Vector3();
  const FLOOR_Q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const WALL_Q = new THREE.Quaternion();

  // ----- fumée : nappes lentes au-dessus de la piste -----
  const haze = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    ...hazeShader,
    uniforms: { color: { value: new THREE.Color() }, opacity: { value: 0 } },
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }), HAZE);
  haze.frustumCulled = false;
  const hazeInfo = Array.from({ length: HAZE }, (_, i) => {
    const r = Math.sqrt((i + 0.5) / HAZE) * HALF * 0.9, a = i * 2.39996;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r, y: 0.5 + ((i * 0.37) % 1) * 1.6, size: 3 + ((i * 0.61) % 1) * 3, phase: i * 1.3 };
  });
  scene.add(haze);
  const hazeM = new THREE.Matrix4();

  /**
   * @param {string} mode  mode des lumières (LIGHT_MODES)
   * @param {number} lvl   niveau de la musique 0..1 (lissé)
   * @param {number} t     temps en secondes
   * @param {number} beat  position en temps de la musique
   */
  function update(mode, lvl, t, beat) {
    color.getHSL(baseHsl);

    // bordure et lumière principale
    rimMat.color.copy(color).multiplyScalar(mode === 'off' ? 0.08 : 0.5 + lvl * 0.9);
    if (mode === 'rainbow') rimMat.color.copy(hsl(t * 0.08, 0.9, 0.5)).multiplyScalar(0.4 + lvl * 0.6);
    speakerLight.color.copy(color);
    speakerLight.intensity = mode === 'off' ? 1 : mode === 'glow' ? 5 + lvl * 22 : 1.5 + lvl * 5;
    ball.rotation.y = t * 0.45;

    // projecteurs
    const spotsOn = mode === 'disco' || mode === 'rainbow';
    spots.forEach(({ spot, beam }, i) => {
      spot.visible = beam.visible = spotsOn;
      if (!spotsOn) return;
      const dir = i % 2 ? 1 : -1;
      const r = 2.5 + ((i * 1.7) % 5.5);
      const a = t * (0.35 + (i % 3) * 0.12) * dir + i * 2.1;
      spot.target.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      const c = mode === 'rainbow' ? hsl(t * 0.1 + i / SPOTS, 0.95, 0.55) : hsl(baseHsl.h + (i % 3 - 1) * 0.08, Math.max(0.6, baseHsl.s), 0.55);
      spot.color.copy(c);
      spot.intensity = 14 + lvl * 36;
      // faisceau visible du projecteur au sol
      tmpVec.subVectors(spot.target.position, spot.position);
      const len = tmpVec.length();
      beam.quaternion.setFromUnitVectors(DOWN, tmpVec.normalize());
      const rad = Math.tan(spot.angle) * len;
      beam.scale.set(rad, len, rad);
      beam.material.uniforms.color.value.copy(c);
      beam.material.uniforms.opacity.value = 0.12 + lvl * 0.18;
    });

    // lasers
    const lasersOn = mode === 'lasers';
    lasers.forEach((l, i) => {
      l.visible = lasersOn;
      if (!lasersOn) return;
      const a = (i / LASERS) * Math.PI * 2 + t * 0.55 * (i % 2 ? 1 : -1);
      l.rotation.set(0.12 + Math.sin(t * 0.9 + i) * 0.08, a, 0, 'YXZ');
      l.material.color.copy(i % 2 ? color : hsl(baseHsl.h + 0.5, 0.9, 0.55)).multiplyScalar(0.9 + lvl * 2);
    });

    // reflets de la boule (disco, arc-en-ciel) : rayons depuis la boule qui tourne, posés sur le sol ou le mur du fond
    const specksOn = mode === 'disco' || mode === 'rainbow';
    specks.visible = specksOn;
    if (specksOn) {
      const rot = t * 0.45, cr = Math.cos(rot), sr = Math.sin(rot);
      for (let i = 0; i < SPECKS; i++) {
        const d = speckDirs[i];
        const dx = d.x * cr - d.z * sr, dz = d.x * sr + d.z * cr, dy = d.y;
        let k = (0.02 - BALL.y) / dy; // distance jusqu'au sol
        let q = FLOOR_Q;
        if (BALL.z + dz * k < BACK_WALL + 0.05) { k = (BACK_WALL + 0.05 - BALL.z) / dz; q = WALL_Q; } // le mur arrête le rayon avant
        speckP.set(BALL.x + dx * k, BALL.y + dy * k, BALL.z + dz * k);
        const size = Math.abs(speckP.x) < HALF && speckP.z < HALF ? 0.1 + k * 0.025 : 0; // hors du club : caché
        specks.setMatrixAt(i, speckM.compose(speckP, q, speckS.setScalar(size)));
      }
      specks.instanceMatrix.needsUpdate = true;
      specks.material.color.copy(mode === 'rainbow' ? hsl(t * 0.1, 0.5, 0.75) : tmpColor.setRGB(1, 1, 1).lerp(color, 0.25))
        .multiplyScalar(0.25 + lvl * 0.6);
    }

    // fumée : teintée par la salle, plus dense quand la musique est forte
    haze.visible = mode !== 'off';
    if (haze.visible) {
      hazeInfo.forEach((h, i) => {
        const x = h.x + Math.sin(t * 0.07 + h.phase) * 1.5, z = h.z + Math.cos(t * 0.05 + h.phase * 1.7) * 1.5;
        const y = h.y + Math.sin(t * 0.2 + h.phase) * 0.25;
        haze.setMatrixAt(i, hazeM.makeScale(h.size, h.size, h.size).setPosition(x, y, z));
      });
      haze.instanceMatrix.needsUpdate = true;
      haze.material.uniforms.color.value.copy(mode === 'rainbow' ? hsl(t * 0.05, 0.7, 0.5) : color);
      haze.material.uniforms.opacity.value = 0.035 + lvl * 0.07;
    }

    // dalles de la piste : changent toutes les 2 temps (lent : pas d'effet stroboscopique)
    const step = Math.floor(beat / 2);
    for (let k = 0; k < tileInfo.length; k++) {
      const { d, a, seed } = tileInfo[k];
      let b = 0;
      let c = color;
      if (mode === 'glow') {
        b = Math.max(0, 1 - d / 9) * (0.08 + lvl * 0.5);
      } else if (mode === 'disco') {
        const on = ((seed * 997 + step * 0.618) % 1) > 0.72;
        b = on ? 0.18 + lvl * 0.55 : 0.01;
        c = hsl(baseHsl.h + ((seed * 7) % 1 - 0.5) * 0.25, 0.9, 0.5);
      } else if (mode === 'lasers') {
        b = Math.pow(Math.max(0, Math.sin(d * 1.3 - t * 3)), 6) * (0.15 + lvl * 0.6);
      } else if (mode === 'rainbow') {
        b = (0.03 + lvl * 0.2) * (0.6 + 0.4 * Math.sin(d * 0.9 - t * 2));
        c = hsl(a / (Math.PI * 2) + t * 0.06 + d * 0.03, 0.9, 0.5);
      }
      tiles.setColorAt(k, tmpColor.copy(c).multiplyScalar(b));
    }
    tiles.instanceColor.needsUpdate = true;
  }

  return { color, update };
}
