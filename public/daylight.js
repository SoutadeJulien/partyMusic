// Jour et nuit dehors : selon l'heure du PC (réglage « Ciel » : Auto), ou forcés (Jour, Nuit).
//   - ciel : dôme qui mélange les ciels de nuit, du matin et de jour (Kenney, npm run sky) ; brouillard assorti ;
//   - soleil : vraie lumière directionnelle qui se lève à l'est (+x), passe au sud (+z) et se couche à l'ouest ;
//     il n'éclaire que dehors (lighting.js : setIndoor) ; en qualité Maximale, il projette de vraies ombres ;
//   - jardin : pénombre et lampadaires la nuit, pleine lumière le jour (lighting.js : setOutdoorDaylight).
import * as THREE from './vendor/three/three.module.min.js';
import { emitters, setIndoor, setOutdoorDaylight, nightGlows, INDOOR } from './lighting.js';

export const SKY_MODES = [['auto', 'Auto (heure du PC)'], ['day', 'Jour'], ['night', 'Nuit']];
const SKY_KEY = 'pm_sky';
export const savedSkyMode = () => { const m = localStorage.getItem(SKY_KEY); return SKY_MODES.some(([k]) => k === m) ? m : 'auto'; };

const RISE = 7, SET = 19.5;          // heures de lever et de coucher (sans saisons : une salle de discussion)
const SUN_MAX = 0.95;                // hauteur du soleil à midi (radians, ~55°)
const SUN_INTENSITY = 1.6;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Le soleil à l'heure `h` (0 à 24, décimale) : elevation (radians, négative la nuit), dir (vers le soleil),
 * day (0 nuit, 1 plein jour), golden (part du ciel du matin : soleil bas, au lever comme au coucher).
 */
export function sunAt(h) {
  const t = (h - RISE) / (SET - RISE); // 0 au lever, 1 au coucher
  const elevation = t > -0.15 && t < 1.15 ? Math.sin(Math.PI * t) * SUN_MAX : -0.5;
  const az = Math.PI * Math.min(1, Math.max(0, t)); // est -> sud -> ouest
  const dir = new THREE.Vector3(Math.cos(az) * Math.cos(elevation), Math.sin(elevation), Math.sin(az) * Math.cos(elevation)).normalize();
  const day = smooth(-0.1, 0.12, elevation);
  const golden = day * (1 - smooth(0.12, 0.45, elevation));
  return { elevation, dir, day, golden };
}

const SKY_VERTEX = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  gl_Position.z = gl_Position.w; // tout au fond
}`;
const SKY_FRAGMENT = `
uniform sampler2D tNight, tMorning, tDay;
uniform vec3 weights;
uniform float intensity;
uniform vec3 horizon; // couleur du brouillard : le sol lointain s'y fond, le ciel aussi
uniform float band;   // hauteur du fondu du ciel vers l'horizon (large le soir, fin le jour)
varying vec3 vDir;
#include <common>
void main() {
  vec3 d = normalize( vDir );
  // Le bas des images de ciel (sous l'horizon) n'est jamais montré : une bande grise entre le ciel et le sol.
  // On lit le ciel juste au-dessus de l'horizon, et on le fond dans la couleur du brouillard en descendant :
  // sous l'horizon, le ciel prolonge le sol brumeux jusqu'en bas, sans séparation.
  float up = max( d.y, 0.03 );
  vec2 uv = vec2( atan( d.z, d.x ) * RECIPROCAL_PI2 + 0.5, asin( up ) * RECIPROCAL_PI + 0.5 );
  vec3 c = texture2D( tNight, uv ).rgb * weights.x + texture2D( tMorning, uv ).rgb * weights.y + texture2D( tDay, uv ).rgb * weights.z;
  c = mix( horizon, c * intensity, smoothstep( 0.0, band, d.y ) );
  gl_FragColor = vec4( c, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * @param {object} o
 * @param {THREE.Scene} o.scene
 * @param {THREE.Camera} o.camera
 */
export function createDaylight({ scene, camera }) {
  // ---------- ciel ----------
  const loader = new THREE.TextureLoader();
  const sky = (name) => {
    const t = loader.load(`/sky-${name}.png`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = false; // pas de couture au raccord de l'image (atan)
    t.minFilter = THREE.LinearFilter;
    return t;
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { tNight: { value: sky('night') }, tMorning: { value: sky('morning') }, tDay: { value: sky('day') }, weights: { value: new THREE.Vector3(1, 0, 0) }, intensity: { value: 0.85 }, horizon: { value: new THREE.Color(0x29355f) }, band: { value: 0.22 } },
    vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(150, 48, 24), skyMat);
  dome.renderOrder = -1000;
  dome.frustumCulled = false;
  scene.add(dome);
  // Couleurs du brouillard = couleur de l'horizon de chaque ciel (mesurée sur les images, atténuée comme le ciel) :
  // le sol lointain se fond dans le ciel sans raccord visible.
  const FOG_NIGHT = new THREE.Color('#303d6d').multiplyScalar(0.85), FOG_GOLD = new THREE.Color('#f9dec4').multiplyScalar(0.8);
  const FOG_DAY = new THREE.Color('#b2c6f2').multiplyScalar(0.75);

  // ---------- soleil ----------
  const sun = new THREE.DirectionalLight(0xffffff, 0);
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 160 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  sun.shadow.autoUpdate = false;
  scene.add(sun, sun.target);
  const WARM = new THREE.Color(0xffb36b), WHITE = new THREE.Color(0xfff4e0);

  // le soleil n'entre pas dans le club, l'open space ni la cafétéria (la salle n'a pas de plafond)
  setIndoor(INDOOR);

  let mode = savedSkyMode(), state = null, clock = 10, shadowClock = 0;
  let ground = null; // la plaine autour du monde : sombre la nuit, herbe le jour (sinon une bande noire à l'horizon)
  const GROUND_NIGHT = new THREE.Color(0x1b2a22), GROUND_DAY = new THREE.Color(0x4a7a3c);
  const lastFocus = new THREE.Vector3(Infinity, 0, 0);

  /** Heure prise en compte : celle du PC (Auto), ou une heure fixe (Jour : 14 h 30, Nuit : 23 h). */
  const hour = () => {
    if (mode === 'day') return 14.5;
    if (mode === 'night') return 23;
    const d = new Date();
    return d.getHours() + d.getMinutes() / 60;
  };

  function apply() {
    state = sunAt(hour());
    const { day, golden, dir, elevation } = state;
    skyMat.uniforms.weights.value.set(1 - day, golden, day - golden);
    skyMat.uniforms.intensity.value = 0.85 - 0.1 * day; // ciel de jour : sous le seuil du halo
    if (scene.fog) {
      scene.fog.color.copy(FOG_NIGHT).lerp(FOG_DAY, day).lerp(FOG_GOLD, golden * 0.6);
      skyMat.uniforms.horizon.value.copy(scene.fog.color);
      // brume de nuit et du soir (ambiance) ; le jour, elle ne sert qu'à effacer le bord du sol, tout au fond
      scene.fog.near = 10 + 90 * day;
      scene.fog.far = 80 + 110 * day;
      skyMat.uniforms.band.value = 0.22 - 0.16 * day;
    }
    sun.intensity = SUN_INTENSITY * smooth(0, 0.15, elevation);
    sun.color.copy(WARM).lerp(WHITE, smooth(0.05, 0.5, elevation));
    sun.userData.dir = dir;
    setOutdoorDaylight('garden', day);
    emitters.setTagOn('garden', day < 0.75); // lampadaires et guirlandes : dès le crépuscule, jusqu'à l'aube
    for (const { material, night } of nightGlows) material.color.copy(night).multiplyScalar(1 - 0.6 * day); // pâles le jour
    ground?.color.copy(GROUND_NIGHT).lerp(GROUND_DAY, day);
  }
  apply();

  return {
    /** À chaque image : le dôme suit la caméra ; le soleil (et son ombre) suit le point d'intérêt (mètres). */
    update(dt, fx, fz) {
      clock += dt;
      if (clock > 10) { clock = 0; apply(); } // l'heure avance doucement : toutes les 10 s suffit
      dome.position.copy(camera.position);
      // la zone d'ombre (60 m de côté) se recentre par paliers de 8 m, pas à chaque pas : sinon il faudrait la
      // recalculer à chaque image ; entre deux paliers, mise à jour 10 fois par seconde (les personnages bougent)
      if (Math.hypot(fx - lastFocus.x, fz - lastFocus.z) > 8) {
        lastFocus.set(fx, 0, fz);
        sun.shadow.needsUpdate = true;
      }
      sun.target.position.copy(lastFocus);
      sun.position.copy(sun.userData.dir).multiplyScalar(80).add(lastFocus);
      if (sun.castShadow && sun.intensity > 0) {
        shadowClock += dt;
        if (shadowClock > 0.1) { shadowClock = 0; sun.shadow.needsUpdate = true; }
      }
    },
    /** Ombres du soleil (qualité Maximale). */
    setShadows(on) { sun.castShadow = on; sun.shadow.needsUpdate = true; },
    setMode(m) {
      if (!SKY_MODES.some(([k]) => k === m)) return;
      mode = m;
      localStorage.setItem(SKY_KEY, m);
      apply();
    },
    mode: () => mode,
    /** La plaine autour du monde (room.js) : sa couleur suit le jour. */
    setGround(material) { ground = material; apply(); },
  };
}
