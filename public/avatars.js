// Avatars des participants : personnage, anneau de couleur au sol, ombre et étiquette du prénom.
import * as THREE from './vendor/three/three.module.min.js';
import { makeHuman, animate } from './humans.js';
import { musicVolumeAt, toMeters, SPEAKER } from './shared.js';

export const AVATAR_COLORS = { me: 0xff7a45, peer: 0x7aa5e8, dj: 0x4fc183, speaking: 0x5cff9d };

// Géométries et matériaux partagés par tous les avatars.
const ringGeo = new THREE.RingGeometry(0.38, 0.46, 40).rotateX(-Math.PI / 2);
const blobGeo = new THREE.CircleGeometry(0.45, 24).rotateX(-Math.PI / 2);
const blobMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false });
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

export function createAvatar(scene, name, color) {
  const group = new THREE.Group();
  const h = makeHuman({ top: `#${new THREE.Color(color).getHexString()}`, bottom: '#22223b', sleeves: true, scale: 1.05 });
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
  ring.position.y = 0.012;
  const blob = new THREE.Mesh(blobGeo, blobMat);
  blob.position.y = 0.008;
  const label = makeLabel(name);
  label.position.y = 2.2;
  group.add(blob, ring, h.root, label);
  scene.add(group);
  return { group, h, label, ring, base: new THREE.Color(color), color: new THREE.Color(color), heading: Math.PI, wantHeading: undefined };
}

export function disposeAvatar(scene, av) {
  scene.remove(av.group); // géométries et matériaux des personnages sont partagés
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
  av.group.position.set(toMeters(x), 0, toMeters(y));
  if (av.wantHeading !== undefined && moving) {
    const diff = av.wantHeading - av.heading;
    av.heading += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, dt * 12);
  }
  av.h.root.rotation.y = av.heading;
  const heard = lvl * musicVolumeAt(Math.hypot(x - SPEAKER.x, y - SPEAKER.y)); // musique perçue à cet endroit
  const mode = moving ? 'walk' : heard > 0.03 ? 'dance' : 'idle';
  animate(av.h, mode, { t, beat, lvl: heard, style: dance?.style, power: dance?.power ?? 1 });
}
