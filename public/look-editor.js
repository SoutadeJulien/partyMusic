// Fenêtre « Mon personnage » (ouverte depuis les Réglages) : silhouette, tenue, tête, couleurs et taille,
// avec un aperçu 3D qui tourne. L'allure est gardée en base pour ce prénom (server/store.js) et
// vue de tous aussitôt. Sans choix, le personnage reste celui tiré du prénom.
import * as THREE from './vendor/three/three.module.min.js';
import { makeHuman, animate, disposeHuman } from './humans.js';
import { api } from './api.js';
import { el, setIcon, setModalOpen } from './common.js';
import { GENDERS, OUTFITS, SKINS, HAIRS, CLOTHES, SCALE_RANGE } from './shared.js';

const PREVIEW_W = 300, PREVIEW_H = 400;

/**
 * @param {object} o
 * @param {HTMLButtonElement} o.button  bouton « Mon personnage » (panneau Réglages)
 * @param {ReturnType<import('./room.js').createRoom>} o.room
 * @param {(msg: string) => void} o.notify
 */
export function createLookEditor({ button, room, notify }) {
  let look = null;  // allure en cours de réglage
  let human = null; // personnage de l'aperçu
  let raf = 0;

  // ---------- aperçu 3D ----------
  const canvas = el('canvas', { className: 'look-preview', width: PREVIEW_W, height: PREVIEW_H });
  let renderer = null;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(PREVIEW_W, PREVIEW_H, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
  } catch { /* sans WebGL : réglages sans aperçu */ }
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(30, PREVIEW_W / PREVIEW_H, 0.1, 20);
  camera.position.set(0, 1.15, 4.4);
  camera.lookAt(0, 0.92, 0);
  const turntable = new THREE.Group();
  scene.add(turntable);
  let spin = 0.5, dragX = null;
  canvas.addEventListener('pointerdown', (e) => { dragX = e.clientX; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (dragX !== null) { spin += (e.clientX - dragX) * 0.012; dragX = e.clientX; } });
  canvas.addEventListener('pointerup', () => { dragX = null; });

  function rebuild() {
    if (human) disposeHuman(human);
    human = makeHuman({ ...look, shadow: false });
    turntable.add(human.root);
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (dragX === null) spin += 0.008;
    turntable.rotation.y = spin;
    if (human) animate(human, 'idle', { t: now / 1000, lvl: 0 });
    renderer?.render(scene, camera);
  }

  // ---------- réglages ----------
  const rows = el('div', { className: 'look-rows' });
  /** Ligne de choix : boutons (texte) ou pastilles (couleurs). */
  function choiceRow(label, key, entries, { swatch = false } = {}) {
    const group = el('div', { className: 'row look-choices' });
    const row = el('div', { className: 'look-row' }, el('span', { className: 'look-label', textContent: label }), group);
    row.render = (list = entries) => {
      group.replaceChildren(...list.map(([value, text]) => {
        const b = el('button', { type: 'button', title: text, onclick: () => set({ [key]: value }) });
        if (swatch) {
          b.className = value === null ? 'swatch origin' : 'swatch';
          if (value !== null) b.style.background = value;
        } else b.textContent = text;
        b.classList.toggle('on', look[key] === value);
        return b;
      }));
    };
    rows.append(row);
    return row;
  }
  const outfitsOf = (g) => OUTFITS[g].map(([k, label]) => [k, label]);
  const colors = (list) => list.map((c) => [c, c]);
  const gender = choiceRow('Silhouette', 'gender', GENDERS);
  const outfit = choiceRow('Tenue', 'outfit', []);
  const head = choiceRow('Tête', 'head', []);
  const skin = choiceRow('Peau', 'skin', colors(SKINS), { swatch: true });
  const hair = choiceRow('Cheveux', 'hair', colors(HAIRS), { swatch: true });
  const top = choiceRow('Haut', 'top', [[null, 'Couleur de la tenue'], ...colors(CLOTHES)], { swatch: true });
  const bottom = choiceRow('Bas', 'bottom', [[null, 'Couleur de la tenue'], ...colors(CLOTHES)], { swatch: true });
  const size = el('input', { type: 'range', min: String(SCALE_RANGE[0]), max: String(SCALE_RANGE[1]), step: '0.005' });
  size.oninput = () => set({ scale: +size.value });
  rows.append(el('div', { className: 'look-row' }, el('span', { className: 'look-label', textContent: 'Taille' }), size));

  function render() {
    gender.render();
    outfit.render(outfitsOf(look.gender));
    head.render(outfitsOf(look.gender));
    for (const r of [skin, hair, top, bottom]) r.render();
    size.value = String(look.scale);
  }
  function set(change) {
    look = { ...look, ...change };
    if (change.gender) { // tenue et tête de l'autre silhouette : on repart de la première
      const first = OUTFITS[look.gender][0][0];
      look.outfit = look.head = first;
    }
    if (change.outfit) look.head = change.outfit; // nouvelle tenue : sa propre tête, qu'on peut ensuite changer
    render();
    rebuild();
  }
  const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
  function randomLook() {
    const g = pickOne(GENDERS)[0], outfits = OUTFITS[g].map(([k]) => k), o = pickOne(outfits);
    look = {
      gender: g, outfit: o, head: Math.random() < 0.7 ? o : pickOne(outfits), skin: pickOne(SKINS), hair: pickOne(HAIRS),
      top: Math.random() < 0.5 ? null : pickOne(CLOTHES), bottom: Math.random() < 0.5 ? null : pickOne(CLOTHES),
      scale: Math.round((SCALE_RANGE[0] + Math.random() * (SCALE_RANGE[1] - SCALE_RANGE[0])) * 1000) / 1000,
    };
    render();
    rebuild();
  }

  // ---------- fenêtre ----------
  const btn = (icon, label, onclick, cls = '') => {
    const b = el('button', { type: 'button', className: cls, onclick }, el('span', {}), label);
    setIcon(b.firstChild, icon);
    return b;
  };
  const save = btn('check', 'Enregistrer', () => send(look), 'primary');
  const overlay = el('div', { className: 'look-overlay hidden' },
    el('div', { className: 'look-panel' },
      el('div', { className: 'row look-head' }, el('h2', { textContent: 'Mon personnage' }),
        btn('x', '', () => close(), 'icon-btn')),
      el('div', { className: 'look-body' },
        el('div', { className: 'look-left' }, canvas, el('p', { className: 'note muted', textContent: 'Glisse pour le faire tourner.' })),
        rows),
      el('div', { className: 'row look-actions' },
        btn('shuffle', 'Au hasard', randomLook),
        btn('rotate-ccw', 'Celui de mon prénom', () => send(null)),
        el('span', { className: 'spacer' }),
        save)));
  document.body.append(overlay);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen()) close(); });

  const isOpen = () => !overlay.classList.contains('hidden');
  function open() {
    look = room.myLook();
    overlay.classList.remove('hidden');
    setModalOpen(true);
    render();
    rebuild();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  }
  function close() {
    if (!isOpen()) return;
    overlay.classList.add('hidden');
    setModalOpen(false);
    cancelAnimationFrame(raf);
    if (human) { disposeHuman(human); human = null; }
  }
  async function send(value) {
    save.disabled = true;
    const r = await api.look(value).catch(() => null);
    save.disabled = false;
    if (!r?.ok) { notify(r?.status === 429 ? 'Doucement : réessaie dans quelques secondes.' : 'Personnage non enregistré, réessaie.'); return; }
    close();
    notify(value ? 'Personnage enregistré : tu le retrouveras en entrant avec ce prénom.' : 'Tu as de nouveau le personnage tiré de ton prénom.');
  }

  button.addEventListener('click', open);
  return { open, close };
}
