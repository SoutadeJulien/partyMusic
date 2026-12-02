// Éclairage « comme dans les jeux » :
//   - sources : chaque décor déclare ses éléments lumineux (lampes, ampoules, néons, torches, lampadaires…)
//     dans `emitters`, par étiquette (un thème, un aménagement) pour les retirer d'un coup ;
//   - lot de vraies lumières (createLightPool) : un nombre FIXE de PointLight (selon la qualité graphique), placées
//     à chaque image sur les sources les plus proches, avec un fondu. Le nombre de lumières ne change jamais en cours
//     de route : pas de recompilation des shaders, coût constant, quel que soit le nombre de lampes posées.
//     En qualité maximale, les deux premières projettent de vraies ombres (mises à jour 10 fois par seconde) ;
//   - zones d'ambiance (setAmbientZone) : là où il y a des lampes (jardin, cafétéria, box tamisés), la lueur propre
//     des matériaux et la lumière d'ambiance baissent ; les lampes font le reste. Ajouté aux shaders de tous les
//     matériaux éclairés de la scène (patchAmbient), une seule fois par matériau.
import * as THREE from './vendor/three/three.module.min.js';
import { CAFETERIA, GARDEN } from './shared.js';

// ---------- intérieur et extérieur ----------

/**
 * Pièces couvertes (mètres) : le club et l'open space (d'un seul tenant), la cafétéria. Tout le reste est dehors.
 * Le soleil n'y éclaire pas (daylight.js) et le brouillard n'y commence qu'au loin (sinon, de jour, il délave tout).
 */
export const INDOOR = [
  { x0: -10.4, z0: -10.4, x1: GARDEN.x0 - 0.05, z1: 10.3 },
  { x0: CAFETERIA.x0 - 0.1, z0: CAFETERIA.z0 - 0.1, x1: CAFETERIA.x1 + 0.1, z1: CAFETERIA.z1 + 0.1 },
];
const INDOOR_FOG_START = 40; // m : à l'intérieur, pas de brume avant 40 m (une pièce reste nette)
// Le brouillard de three.js ne dépend que de la distance : on lui ajoute la position du point dessiné, pour tous les
// matériaux (écrans et néons compris), en modifiant ses morceaux de shader avant toute compilation.
{
  const inside = INDOOR.map((r) => `( p.x > ${r.x0.toFixed(2)} && p.x < ${r.x1.toFixed(2)} && p.y > ${r.z0.toFixed(2)} && p.y < ${r.z1.toFixed(2)} )`).join(' || ');
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex += '\n#ifdef USE_FOG\n\tvarying vec3 vFogWorld;\n#endif';
  // position dans le monde, retrouvée depuis la vue (mvPosition existe dans tous les shaders qui ont du brouillard)
  C.fog_vertex += '\n#ifdef USE_FOG\n\tvFogWorld = transpose( mat3( viewMatrix ) ) * ( mvPosition.xyz - viewMatrix[ 3 ].xyz );\n#endif';
  C.fog_pars_fragment += `\n#ifdef USE_FOG\n\tvarying vec3 vFogWorld;\n\tbool fogIndoor( vec2 p ) { return ${inside}; }\n#endif`;
  C.fog_fragment = `#ifdef USE_FOG
\tfloat fogD = fogIndoor( vFogWorld.xz ) ? max( 0.0, vFogDepth - ${INDOOR_FOG_START.toFixed(1)} ) : vFogDepth;
\t#ifdef FOG_EXP2
\t\tfloat fogFactor = 1.0 - exp( - fogDensity * fogDensity * fogD * fogD );
\t#else
\t\tfloat fogFactor = smoothstep( fogNear, fogFar, fogD );
\t#endif
\tgl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`;
}

// ---------- sources ----------

/** Lampes du catalogue (props.js) : [hauteur de l'ampoule en fraction de la hauteur, couleur, intensité, portée]. */
export const LAMP_PROPS = {
  floorLamp: [0.9, '#ffd59a', 5, 7], lampStanding: [0.88, '#ffd59a', 5, 7], lampRound: [0.9, '#ffe2b0', 4.5, 7],
  lampSquare: [0.9, '#ffd59a', 4.5, 7], lampFloor2: [0.88, '#ffd59a', 5, 7], tableLamp: [0.75, '#ffcf8a', 2.5, 4.5],
  chandelier: [0.35, '#ffd59a', 6, 8], ceilingLamp: [0.4, '#fff1d6', 5.5, 8], fireplace: [0.25, '#ff8a3a', 7, 7],
};

function createEmitters() {
  const list = new Map(); // id -> { x, y, z, color, intensity, range, near, on, tag }
  let next = 1;
  return {
    list,
    /** Source lumineuse (mètres) ; renvoie son numéro. */
    add({ x, y, z, color = '#ffd59a', intensity = 3, range = 6, near = 0.35, on = true }, tag = '') {
      // deux sources du même décor presque au même endroit (torche à deux flammes, lampe et son ampoule) : une seule
      // lumière, la plus forte ; sinon elles prendraient deux places du lot pour le même éclairage
      for (const [other, e] of list) {
        if (e.tag !== tag || typeof other !== 'number' || Math.hypot(e.x - x, e.y - y, e.z - z) > 0.6) continue;
        if (intensity > e.intensity) Object.assign(e, { x, y, z, intensity, color: new THREE.Color(color) });
        e.range = Math.max(e.range, range);
        return other;
      }
      const id = next++;
      list.set(id, { x, y, z, color: new THREE.Color(color), intensity, range, near, on, tag });
      return id;
    },
    /**
     * Sources d'une étiquette remplacées par `items` ({ key, ...source }) : celles de même clé sont mises à jour en
     * place (pas de nouveau fondu pendant qu'on déplace une lampe), les autres retirées.
     */
    sync(tag, items) {
      const keep = new Set();
      for (const { key, x, y, z, color = '#ffd59a', intensity = 3, range = 6, near = 0.35, on = true } of items) {
        const id = `${tag}:${key}`;
        keep.add(id);
        const e = list.get(id) ?? { color: new THREE.Color(), tag };
        Object.assign(e, { x, y, z, intensity, range, near, on });
        e.color.set(color);
        list.set(id, e);
      }
      for (const [id, e] of list) if (e.tag === tag && !keep.has(id)) list.delete(id);
    },
    /** Retire toutes les sources d'une étiquette (un thème, un aménagement reconstruit). */
    removeTag(tag) { for (const [id, e] of list) if (e.tag === tag) list.delete(id); },
    setOn(id, on) { const e = list.get(id); if (e) e.on = on; },
    /** Allume ou éteint toutes les sources d'une étiquette (les lampadaires du jardin, le jour). */
    setTagOn(tag, on) { for (const e of list.values()) if (e.tag === tag) e.on = on; },
    /** Nombre de sources d'une étiquette. */
    count: (tag) => [...list.values()].filter((e) => e.tag === tag).length,
  };
}
export const emitters = createEmitters();

/** Matériaux d'ampoules dehors (lampadaires, guirlandes) : vifs la nuit, pâles le jour (daylight.js). */
export const nightGlows = [];
/** Ce matériau d'ampoule pâlit le jour ; sa couleur de nuit est gardée. */
export function glowAtNight(material) { nightGlows.push({ material, night: material.color.clone() }); return material; }

// ---------- lot de vraies lumières ----------

const FADE = 2;           // vitesse du fondu (1/s) : une source ajoutée ou retirée met ~0,5 s à s'allumer ou s'éteindre
const KEEP = 0.6;         // m : une lampe éclairée garde sa lumière tant qu'une autre n'est pas 60 cm plus proche
const EDGE = 4;           // m : les lumières s'atténuent sur les 4 derniers mètres avant la limite de sélection
const REACH = 40;          // m : au-delà, une source n'est pas candidate
const SHADOW_EVERY = 0.1;  // s : chaque ombre est refaite 10 fois par seconde, les deux en alternance (pas d'à-coup)

/**
 * @param {THREE.Scene} scene
 * @param {THREE.WebGLRenderer|null} renderer
 */
export function createLightPool(scene, renderer) {
  let slots = []; // { light, id, level }
  let shadows = false, shadowClock = 0, shadowTurn = 0, flagClock = 0;
  let swaps = 0; // diagnostic : lampes qui ont pris une lumière (moins il y en a en marchant, moins ça scintille)

  /** count lumières, dont 2 avec ombres si `withShadows`. Change le nombre de lumières : recompile une fois. */
  function configure(count, withShadows) {
    for (const s of slots) { s.light.dispose?.(); s.light.removeFromParent(); }
    slots = Array.from({ length: count }, (_, i) => {
      const light = new THREE.PointLight(0xffffff, 0, 6, 1.6);
      light.castShadow = withShadows && i < 2;
      if (light.castShadow) {
        light.shadow.mapSize.set(512, 512);
        light.shadow.bias = -0.002;
        light.shadow.normalBias = 0.03;
        light.shadow.autoUpdate = false; // refaite à tour de rôle (update), pas à chaque image
        light.shadow.needsUpdate = true;
      }
      scene.add(light);
      return { light, id: 0, level: 0 };
    });
    shadows = withShadows;
    if (renderer) {
      renderer.shadowMap.enabled = withShadows;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.shadowMap.autoUpdate = true; // chaque lumière décide (shadow.needsUpdate)
    }
    scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
    flagClock = 1; // drapeaux d'ombre posés dès la prochaine image
  }

  /** Meshes éclairés : reçoivent les ombres ; les opaques en projettent (sauf userData.noShadow). */
  function shadowFlags() {
    scene.traverse((o) => {
      if (!o.isMesh || !o.material || o.material.isMeshBasicMaterial || o.material.isShaderMaterial) return;
      o.receiveShadow = true;
      o.castShadow = !o.userData.noShadow && !(o.material.transparent && !o.material.depthWrite);
    });
  }

  const dist = new Map();
  const ranked = [];
  /**
   * À chaque image : (fx, fz) = point d'intérêt (le personnage, ou le box de l'éditeur), en mètres.
   * Les N sources les plus proches ont une lumière. Pour qu'on ne voie jamais une lumière apparaître ou disparaître
   * en marchant (le scintillement), chacune est atténuée à l'approche de la limite de sélection (la distance de la
   * première source sans lumière) : quand elle passe la main, elle est déjà éteinte, et la nouvelle part de zéro.
   */
  const rank = new Map(); // distance, moins une avance pour les lampes du box où l'on est
  const local = new Set();
  /**
   * box : numéro du box où l'on est (-1 : aucun). Ses lampes (thème et aménagement) passent avant toutes les autres
   * et ne s'atténuent pas avec la distance : tout le box est éclairé, même loin d'une lampe.
   */
  function update(dt, fx, fz, box = -1) {
    if (!slots.length) return;
    dist.clear();
    rank.clear();
    local.clear();
    ranked.length = 0;
    const mine = box >= 0 ? [`theme:${box}`, `layout:${box}`] : [];
    for (const [id, e] of emitters.list) {
      if (!e.on) continue;
      const d = Math.hypot(e.x - fx, e.z - fz);
      if (d > REACH) continue;
      dist.set(id, d);
      const inBox = mine.includes(e.tag);
      if (inBox) local.add(id);
      rank.set(id, inBox ? d - REACH : d);
      ranked.push(id);
    }
    ranked.sort((a, b) => rank.get(a) - rank.get(b)); // (id : numéro, ou clé texte des sources synchronisées)

    // qui éclaire : les plus proches ; une lampe déjà éclairée n'est remplacée que par une nettement plus proche
    const wanted = new Set();
    for (const s of slots) if (s.id && s.level > 0 && dist.has(s.id)) wanted.add(s.id);
    for (const id of ranked) {
      if (wanted.has(id)) continue;
      if (wanted.size < slots.length) { wanted.add(id); continue; }
      let farthest = null;
      for (const w of wanted) if (farthest === null || rank.get(w) > rank.get(farthest)) farthest = w;
      if (rank.get(id) >= rank.get(farthest) - KEEP) break; // les suivantes sont encore plus loin
      wanted.delete(farthest);
      wanted.add(id);
    }
    // limite de sélection : distance de la (N+1)e source la plus proche. Elle varie sans à-coup quand on se déplace
    // (contrairement à « la plus proche des sources sans lumière », qui saute à chaque changement d'attribution).
    // (les lampes du box où l'on est ne s'atténuent pas : seules les autres comptent pour cette limite)
    const firstOut = ranked[slots.length];
    const edge = firstOut === undefined || local.has(firstOut) ? REACH : dist.get(firstOut);
    const held = new Set(slots.map((s) => s.id));
    for (const id of ranked) { // les plus proches d'abord, dans les premières places libres (celles des ombres)
      if (!wanted.has(id) || held.has(id)) continue;
      const free = slots.find((s) => !s.id);
      if (!free) break; // une place se libère quand la lampe remplacée a fini de s'éteindre
      Object.assign(free, { id, level: 0 });
      swaps++;
      held.add(id);
      if (free.light.castShadow) free.light.shadow.needsUpdate = true;
    }
    for (const s of slots) {
      const e = s.id && emitters.list.get(s.id);
      if (!e) { s.id = 0; s.level = 0; s.light.intensity = 0; continue; }
      s.level = wanted.has(s.id) ? Math.min(1, s.level + dt * FADE) : s.level - dt * FADE;
      if (s.level <= 0) { s.id = 0; s.level = 0; s.light.intensity = 0; continue; }
      const near = local.has(s.id) ? 1 : Math.min(1, Math.max(0, (edge - (dist.get(s.id) ?? edge)) / EDGE));
      const k = Math.min(s.level, near);
      s.light.position.set(e.x, e.y, e.z);
      s.light.color.copy(e.color);
      s.light.intensity = e.intensity * k * k * (3 - 2 * k); // adouci
      s.light.distance = e.range;
      if (s.light.castShadow && (s.light.shadow.camera.near !== e.near || s.light.shadow.camera.far !== e.range)) {
        s.light.shadow.camera.near = e.near;
        s.light.shadow.camera.far = e.range;
        s.light.shadow.camera.updateProjectionMatrix();
      }
    }
    if (shadows && renderer) {
      // une seule ombre refaite par image, à tour de rôle : pas d'à-coup (deux ombres = 12 rendus de la scène)
      shadowClock += dt;
      if (shadowClock >= SHADOW_EVERY / 2) {
        shadowClock = 0;
        const s = slots[shadowTurn++ % 2];
        if (s?.light.castShadow && s.id) s.light.shadow.needsUpdate = true;
      }
      flagClock += dt;
      if (flagClock >= 1) { flagClock = 0; shadowFlags(); } // nouveaux meubles, personnages
    }
  }

  return { configure, update, stats: () => ({ swaps, lit: slots.filter((s) => s.id).length, levels: slots.map((s) => s.light.intensity) }) };
}

// ---------- zones d'ambiance ----------

const MAX_ZONES = 16;
const zoneUniforms = {
  ambZones: { value: Array.from({ length: MAX_ZONES }, () => new THREE.Vector4()) },
  ambDims: { value: new Array(MAX_ZONES).fill(1) },
  ambCount: { value: 0 },
  // partout : la lueur propre des matériaux et la lumière d'ambiance sont baissées, pour que les vraies lumières
  // (plafonniers, lampes) fassent la différence
  ambGlobal: { value: 0.6 },
  // intérieur (club, open space, cafétéria) : le soleil n'y éclaire pas (la salle n'a pas de plafond)
  ambIndoor: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
  ambIndoorCount: { value: 0 },
};
const zones = new Map(); // clé -> { x0, z0, x1, z1, dim, night (pénombre de nuit, pour les zones qui suivent le jour) }

/** Pièces couvertes (mètres) : le soleil (lumière directionnelle) n'y éclaire pas. Au plus 4. */
export function setIndoor(rects) {
  rects.slice(0, 4).forEach((r, i) => zoneUniforms.ambIndoor.value[i].set(r.x0, r.z0, r.x1, r.z1));
  zoneUniforms.ambIndoorCount.value = Math.min(4, rects.length);
}

/** Zones dehors (clés commençant par `prefix`) : de leur pénombre de nuit (day 0) à pleine lumière (day 1). */
export function setOutdoorDaylight(prefix, day) {
  for (const [key, z] of zones) if (key.startsWith(prefix)) z.dim = z.night + (1 - z.night) * day;
  writeZones();
}

/** Zone (mètres) où la lueur propre et la lumière d'ambiance sont multipliées par `dim` (1 : inchangées ; null : retirée). */
export function setAmbientZone(key, rect, dim) {
  if (!rect || dim === null || dim >= 1) zones.delete(key);
  else zones.set(key, { ...rect, dim, night: dim });
  writeZones();
}
function writeZones() {
  let i = 0;
  for (const z of zones.values()) {
    if (i >= MAX_ZONES) break;
    zoneUniforms.ambZones.value[i].set(z.x0, z.z0, z.x1, z.z1);
    zoneUniforms.ambDims.value[i] = z.dim;
    i++;
  }
  zoneUniforms.ambCount.value = i;
}

const VERTEX_HEAD = 'varying vec3 vAmbWorld;\n';
const VERTEX_BODY = `
  vec4 ambW = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    ambW = instanceMatrix * ambW;
  #endif
  vAmbWorld = ( modelMatrix * ambW ).xyz;`;
const FRAGMENT_HEAD = `
uniform vec4 ambZones[ ${MAX_ZONES} ];
uniform float ambDims[ ${MAX_ZONES} ];
uniform int ambCount;
uniform float ambGlobal;
uniform vec4 ambIndoor[ 4 ];
uniform int ambIndoorCount;
varying vec3 vAmbWorld;
float ambSun() {
  for ( int i = 0; i < 4; i ++ ) {
    if ( i >= ambIndoorCount ) break;
    vec4 z = ambIndoor[ i ];
    if ( vAmbWorld.x > z.x && vAmbWorld.x < z.z && vAmbWorld.z > z.y && vAmbWorld.z < z.w ) return 0.0;
  }
  return 1.0;
}
float ambDim() {
  float d = 1.0;
  for ( int i = 0; i < ${MAX_ZONES}; i ++ ) {
    if ( i >= ambCount ) break;
    vec4 z = ambZones[ i ];
    if ( vAmbWorld.x > z.x && vAmbWorld.x < z.z && vAmbWorld.z > z.y && vAmbWorld.z < z.w ) d = min( d, ambDims[ i ] );
  }
  return d;
}
`;

// Les spots (plafonniers du bureau, projecteurs du club) sont atténués comme la lumière d'ambiance ; les lumières
// ponctuelles (les lampes du décor, createLightPool) ne le sont pas : ce sont elles qui éclairent la pénombre.
const SPOT_INFO = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';
if (!THREE.ShaderChunk.lights_fragment_begin.includes(SPOT_INFO)) console.warn('lighting.js : three.js a changé, spots non atténués');
const DIR_INFO = 'getDirectionalLightInfo( directionalLight, directLight );';
if (!THREE.ShaderChunk.lights_fragment_begin.includes(DIR_INFO)) console.warn('lighting.js : three.js a changé, soleil non masqué à l\'intérieur');
const SPOTS_DIMMED = THREE.ShaderChunk.lights_fragment_begin
  .replace(SPOT_INFO, `${SPOT_INFO}\n\t\tdirectLight.color *= ambD;`)
  .replace(DIR_INFO, `${DIR_INFO}\n\t\tdirectLight.color *= ambSun();`); // le soleil : dehors seulement

// Une lampe tout contre un mur (torche, applique, ampoule dans un abat-jour) l'éclaire en 1/distance : un point minuscule
// et extrêmement lumineux, qui saute d'un pixel à l'autre quand on bouge et que le halo (bloom) change en éclair.
// On plafonne l'éclairage à moins de 50 cm de la source : plus de points brûlés, plus de scintillement.
const FALLOFF = 'float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );';
if (!THREE.ShaderChunk.lights_pars_begin.includes(FALLOFF)) console.warn('lighting.js : three.js a changé, éclairage de près non plafonné');
const LIGHTS_PARS = THREE.ShaderChunk.lights_pars_begin.replace(FALLOFF,
  'float distanceFalloff = 1.0 / pow( max( lightDistance, 0.5 ), decayExponent );');

// Reflets des vraies lumières sur les surfaces lisses (cloisons vitrées, cadres métalliques, miroir du bar) : très lisse,
// le reflet d'une lampe est un point minuscule et intense, qui glisse d'un pixel à l'autre quand on bouge et que le
// halo fait clignoter. Pour la lumière directe seulement, la surface est traitée comme un peu rugueuse (reflet doux) ;
// le reflet de l'environnement, calculé après, garde la rugosité d'origine.
const SPOTS_DIMMED_SOFT = `float ambRoughness = material.roughness;
material.roughness = max( material.roughness, 0.45 );
${SPOTS_DIMMED}
material.roughness = ambRoughness;`;

const patched = new WeakSet();
/** Ajoute les zones d'ambiance au shader d'un matériau éclairé (Lambert, Phong, Standard), une seule fois. */
function patchMaterial(m) {
  if (patched.has(m)) return;
  patched.add(m);
  if (!(m.isMeshLambertMaterial || m.isMeshStandardMaterial || m.isMeshPhongMaterial) || m.userData.noAmbient) return;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey(); // avant de remplacer onBeforeCompile (la clé par défaut en dépend)
  m.onBeforeCompile = (shader, r) => {
    prev.call(m, shader, r);
    Object.assign(shader.uniforms, zoneUniforms);
    shader.vertexShader = VERTEX_HEAD + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>${VERTEX_BODY}`);
    shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader
      .replace('#include <lights_pars_begin>', LIGHTS_PARS)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\tfloat ambD = ambDim();\n\ttotalEmissiveRadiance *= ambD * ambGlobal;')
      .replace('#include <lights_fragment_begin>', m.isMeshStandardMaterial ? SPOTS_DIMMED_SOFT : SPOTS_DIMMED)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\treflectedLight.indirectDiffuse *= ambD * ambGlobal;\n\treflectedLight.indirectSpecular *= ambD * ambGlobal;');
  };
  m.customProgramCacheKey = () => `${prevKey}|amb`;
  m.needsUpdate = true;
}
/**
 * Zones d'ambiance pour tous les matériaux éclairés de cette scène : chaque matériau est modifié juste avant d'être
 * dessiné la première fois (three.js appelle onBeforeRender avant de choisir son shader). Rien n'est parcouru à chaque
 * image, et un matériau remplacé en cours de route (personnage repeint, cloison changée) est pris aussi.
 * Les autres scènes (éditeur d'apparence) ne sont pas touchées.
 */
export function patchAmbient(scene) {
  const own = THREE.Object3D.prototype.onBeforeRender;
  THREE.Object3D.prototype.onBeforeRender = function (renderer, s, camera, geometry, material) {
    if (s === scene && material) patchMaterial(material);
    own.apply(this, arguments);
  };
}
