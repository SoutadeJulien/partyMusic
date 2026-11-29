// Avatars des participants : personnage (avec son ombre), anneau de couleur au sol et étiquette du prénom.
import * as THREE from './vendor/three/three.module.min.js';
import { makeHuman, animate, disposeHuman, seeded } from './humans.js';
import { musicVolumeAt, toMeters, SPEAKER } from './shared.js';

export const AVATAR_COLORS = { me: 0xff7a45, peer: 0x7aa5e8, dj: 0x4fc183, speaking: 0x5cff9d };

// Géométries et matériaux partagés par tous les avatars.
const ringGeo = new THREE.RingGeometry(0.38, 0.46, 40).rotateX(-Math.PI / 2);
const djColor = new THREE.Color(AVATAR_COLORS.dj);

function makeLabel(text) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.font = '600 44px system-ui, sans-serif';
  const w = Math.min(500, g.measureText(text).width + 48);
  g.fillStyle = 'rgba(10, 9, 14, 0.75)';
  g.beginPath();
  g.roundRect((512 - w) / 2, 12, w, 72, 36);
  g.fill();
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 50, 460);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // couleur atténuée : les étiquettes restent nettes, sans halo de bloom
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0x8a8a8a, depthWrite: false, fog: false }));
  sprite.scale.set(2.4, 0.45, 1);
  sprite.renderOrder = 10;
  return sprite;
}

/** Personnage tiré de `seed` (le prénom : même allure chez tout le monde), ou selon l'allure choisie. */
const human = (seed, look) => makeHuman({ rnd: seeded(seed), ...(look ?? {}) });
const lookKey = (seed, look) => `${seed}|${JSON.stringify(look ?? null)}`;

/**
 * @param {string} name   prénom affiché
 * @param {string} [seed] texte dont est tiré le personnage (le prénom par défaut)
 * @param {object|null} [look] allure choisie (« Mon personnage »), null : tirée de `seed`
 */
export function createAvatar(scene, name, color, seed = name, look = null) {
  const group = new THREE.Group();
  const h = human(seed, look);
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
  ring.position.y = 0.025; // au-dessus des tapis et des ombres
  const label = makeLabel(name);
  label.position.y = 2.2;
  group.add(ring, h.root, label);
  scene.add(group);
  return { group, h, look: lookKey(seed, look), label, ring, base: new THREE.Color(color), color: new THREE.Color(color), heading: Math.PI, wantHeading: undefined, speed: 0 };
}

/** Change l'allure d'un avatar : personnage tiré de `seed`, ou allure choisie `look`. Rien à faire si elle n'a pas changé. */
export function setLook(av, seed, look = null) {
  const key = lookKey(seed, look);
  if (av.look === key) return;
  disposeHuman(av.h);
  av.h = human(seed, look);
  av.look = key;
  av.group.add(av.h.root);
}

export function disposeAvatar(scene, av) {
  scene.remove(av.group);
  disposeHuman(av.h);
  av.label.material.map.dispose();
  av.label.material.dispose();
  av.ring.material.dispose();
}

/** Anneau vert pour le DJ, couleur d'origine sinon. */
export function paintDj(av, isDj) {
  av.color.copy(isDj ? djColor : av.base);
  av.ring.material.color.copy(av.color);
}

/** Met en valeur l'anneau de quelqu'un qui parle. */
export function paintSpeaking(av, on) {
  av.ring.material.color.set(on ? AVATAR_COLORS.speaking : av.color).multiplyScalar(on ? 1.6 : 1);
  av.ring.scale.setScalar(on ? 1.25 : 1);
}

/**
 * Place et anime un avatar pour l'image courante.
 * @param {object} av
 * @param {object} o  { x, y (unités salle), moving, dance, seat (poste occupé ou null), lvl, t, dt, beat }
 */
export function updateAvatar(av, { x, y, moving, dance, seat, lvl, t, dt, beat }) {
  if (seat) {
    av.group.position.set(toMeters(seat.x), 0, toMeters(seat.y));
    av.heading = seat.heading;
    av.h.root.rotation.y = seat.heading;
    animate(av.h, 'work', { t, beat, lvl, seatY: 0.52 });
    return;
  }
  // vitesse mesurée sur le déplacement (lissée) : règle la cadence des pas, et la course
  const step = Math.hypot(toMeters(x) - av.group.position.x, toMeters(y) - av.group.position.z);
  if (dt > 0) av.speed += (Math.min(step / dt, 8) - av.speed) * Math.min(1, dt * (moving ? 6 : 14)); // freine vite à l'arrêt
  av.group.position.set(toMeters(x), 0, toMeters(y));
  if (av.wantHeading !== undefined && moving) {
    const diff = av.wantHeading - av.heading;
    av.heading += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, dt * 12);
  }
  av.h.root.rotation.y = av.heading;
  const heard = lvl * musicVolumeAt(Math.hypot(x - SPEAKER.x, y - SPEAKER.y)); // musique perçue à cet endroit
  // un arrêt de quelques images (collision, à-coup du réseau) ne fait pas repasser à l'arrêt
  av.still = moving ? 0 : (av.still ?? 1) + dt;
  const mode = av.still < 0.12 ? 'walk' : heard > 0.03 ? 'dance' : 'idle';
  animate(av.h, mode, { t, beat, lvl: heard, style: dance?.style, power: dance?.power ?? 1, speed: av.speed });
}
