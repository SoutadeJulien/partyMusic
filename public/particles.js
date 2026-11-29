// Effets de particules du club (moteur three.quarks, MIT, copié dans public/vendor/quarks/) :
// canons à CO2 autour du DJ et confettis sur les montées de la musique, cierge magique dans le carré VIP.
import * as THREE from './vendor/three/three.module.min.js';
import {
  BatchedRenderer, ParticleSystem, RenderMode, ConstantValue, IntervalValue, ConeEmitter, SphereEmitter,
  ConstantColor, RandomColor, Vector4, Vector3, ColorOverLife, Gradient, SizeOverLife, PiecewiseBezier, Bezier,
  ApplyForce, RotationOverLife,
} from './vendor/quarks/three.quarks.esm.js';

const DROP_COOLDOWN = 22;   // secondes minimum entre deux montées
const DROP_EVERY = 64;      // à défaut de montée détectée : un effet tous les 64 temps quand la musique joue

function softTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const fade = (keep = 0.6) => new ColorOverLife(new Gradient([[new Vector3(1, 1, 1), 0], [new Vector3(1, 1, 1), 1]], [[1, 0], [1, keep], [0, 1]]));
const grow = (from, to) => new SizeOverLife(new PiecewiseBezier([[new Bezier(from, from + (to - from) / 3, from + (to - from) * 2 / 3, to), 0]]));
const gravity = (g) => new ApplyForce(new Vector3(0, -1, 0), new ConstantValue(g));

/**
 * @param {THREE.Scene} scene
 * @param {object} o  { jets: [[x, z], …] canons à CO2 (au sol), sparkler: [x, y, z] cierge magique }
 */
export function createClubParticles(scene, { jets, sparkler }) {
  const batch = new BatchedRenderer();
  scene.add(batch);
  const soft = softTexture();
  const add = (ps, x, y, z, pointing) => {
    ps.emitter.position.set(x, y, z);
    ps.emitter.rotation.x = pointing === 'up' ? -Math.PI / 2 : Math.PI / 2; // les cônes émettent selon +Z
    scene.add(ps.emitter);
    batch.addSystem(ps);
    return ps;
  };

  // canons à CO2 : un jet blanc d'une seconde qui monte et s'étale
  const smoke = new THREE.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false, color: 0xaab2c4 }); // gris clair : blanc, le halo l'aveuglerait
  const co2 = jets.map(([x, z]) => {
    const ps = new ParticleSystem({
      duration: 1.1, looping: false, worldSpace: true, maxParticle: 260,
      startLife: new IntervalValue(0.8, 1.3), startSpeed: new IntervalValue(8, 11), startSize: new IntervalValue(0.35, 0.6),
      startColor: new ConstantColor(new Vector4(1, 1, 1, 0.25)), startRotation: new IntervalValue(0, Math.PI * 2),
      emissionOverTime: new ConstantValue(120), shape: new ConeEmitter({ radius: 0.06, angle: 0.09 }),
      material: smoke, renderMode: RenderMode.BillBoard,
    });
    ps.addBehavior(grow(1, 4));
    ps.addBehavior(fade(0.3));
    ps.addBehavior(gravity(6)); // la poussée s'essouffle, la fumée retombe un peu
    ps.stop();
    return add(ps, x, 0.4, z, 'up');
  });

  // confettis : une nuée depuis le plafond, qui tombe en tournoyant
  const paper = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
  const confetti = new ParticleSystem({
    duration: 0.6, looping: false, worldSpace: true, maxParticle: 700,
    startLife: new IntervalValue(4.5, 6), startSpeed: new IntervalValue(0.3, 1.2), startSize: new IntervalValue(0.06, 0.1),
    startColor: new RandomColor(new Vector4(1, 0.15, 0.35, 1), new Vector4(0.2, 0.9, 1, 1)), startRotation: new IntervalValue(0, Math.PI * 2),
    emissionOverTime: new ConstantValue(0), emissionBursts: [{ time: 0, count: new ConstantValue(650), cycle: 1, interval: 0.01, probability: 1 }],
    shape: new ConeEmitter({ radius: 7, angle: 0.5 }), material: paper, renderMode: RenderMode.BillBoard,
  });
  confetti.addBehavior(new RotationOverLife(new IntervalValue(-7, 7)));
  confetti.addBehavior(gravity(0.45));
  confetti.addBehavior(fade(0.85));
  confetti.stop();
  add(confetti, 0, 6.5, 0, 'down');

  // cierge magique : gerbe d'étincelles continue
  const spark = new THREE.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const sparks = new ParticleSystem({
    duration: 1, looping: true, worldSpace: true, maxParticle: 120,
    startLife: new IntervalValue(0.25, 0.6), startSpeed: new IntervalValue(0.6, 1.4), startSize: new IntervalValue(0.015, 0.03),
    startColor: new ConstantColor(new Vector4(1, 0.85, 0.45, 1)),
    emissionOverTime: new ConstantValue(90), shape: new SphereEmitter({ radius: 0.02 }),
    material: spark, renderMode: RenderMode.BillBoard,
  });
  sparks.addBehavior(gravity(2.5));
  sparks.addBehavior(fade(0.4));
  add(sparks, ...sparkler, 'up');

  let fast = 0, slow = 0, cooldown = 8, lastDropBeat = 0, drops = 0;

  /** Montée : jets de CO2, et confettis une fois sur deux. */
  function drop() {
    for (const ps of co2) { ps.restart(); ps.play(); }
    if (drops++ % 2 === 0) { confetti.restart(); confetti.play(); }
    cooldown = DROP_COOLDOWN;
  }

  return {
    drop,
    /** @param {object} o  { dt, lvl (niveau 0..1), beat (position en temps), silent (musique arrêtée) } */
    update({ dt, lvl, beat, silent }) {
      fast += (lvl - fast) * Math.min(1, dt * 8);
      slow += (lvl - slow) * Math.min(1, dt * 0.25);
      cooldown -= dt;
      if (silent) lastDropBeat = beat;
      else if (cooldown <= 0 && ((fast > 0.4 && fast > slow * 1.4) || beat - lastDropBeat >= DROP_EVERY)) {
        lastDropBeat = beat;
        drop();
      }
      batch.update(Math.min(dt, 0.1));
    },
  };
}
