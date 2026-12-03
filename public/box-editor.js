// Éditeur d'aménagement d'un box (bouton « Aménager le box » du panneau du box) : on ajoute des objets du catalogue
// (LAYOUT_ITEMS), on les glisse à la souris, on les tourne, on les enlève ; une table change de forme avec son nombre de
// chaises ; on choisit le revêtement des cloisons et si l'on garde les meubles du thème. L'aperçu n'est visible que par
// soi ; « Enregistrer » l'envoie au serveur, qui le garde et le montre à tout le monde (même règle que le thème :
// il faut être dans le box).
import { el, setIcon, shortcutsBlocked } from './common.js';
import { api } from './api.js';
import {
  BOX_W, BOX_D, LAYOUT_ITEMS, LAYOUT_GROUPS, LAYOUT_MAX_ITEMS, BOX_SEAT_MAX, TABLE_SIZES, WALL_MODES, WALLPAPERS, DEFAULT_WALL_COLOR,
  BOXES, BOARDS_PER_BOX, TV_SCALES, defaultLayout, layoutSeats, wallMount, boardSlots,
} from './shared.js';
import { extent, itemContains } from './furniture.js';

const SNAP = 0.05;   // m : pas de la grille de placement
const MARGIN = 0.05; // m : un objet reste à l'intérieur des cloisons
const snap = (v) => Math.round(v / SNAP) * SNAP;
const clone = (l) => JSON.parse(JSON.stringify(l));
const label = (it) => (it.k === 'table' ? `Table de ${it.c} (${it.c === 4 ? 'ronde' : 'rectangulaire'})` : LAYOUT_ITEMS[it.k].label);

/**
 * @param {object} o
 * @param {ReturnType<import('./room.js').createRoom>} o.room
 * @param {(msg: string) => void} o.notify
 */
export function createBoxEditor({ room, notify }) {
  let box = -1, layout = null, sel = -1, drag = null, dirty = false;

  // ---------- panneau ----------
  const icon = (name) => { const s = el('span'); setIcon(s, name); return s; };
  const button = (content, onclick, title = '', cls = '') => el('button', { type: 'button', className: cls, title, onclick: (e) => { e.currentTarget.blur(); onclick(); } }, ...content);

  const title = el('h3');
  const catalogue = el('div', { className: 'layout-catalogue' });
  for (const [group, name] of LAYOUT_GROUPS) {
    const items = Object.entries(LAYOUT_ITEMS).filter(([, d]) => d.group === group);
    const list = el('div', { className: 'layout-items' });
    for (const [k, d] of items) {
      if (k === 'table') for (const c of TABLE_SIZES) list.append(button([`Table de ${c}`], () => addItem({ k, c }), c === 4 ? 'Table ronde, 4 chaises' : `Table rectangulaire, ${c} chaises`));
      else list.append(button([d.label], () => addItem({ k })));
    }
    catalogue.append(el('details', { open: group === 'work' }, el('summary', { textContent: name }), list));
  }

  const selName = el('strong');
  const chairs = el('span', { className: 'muted' });
  const lessBtn = button([icon('minus')], () => setChairs(-1), 'Moins de chaises (−)');
  const moreBtn = button([icon('plus')], () => setChairs(1), 'Plus de chaises (+)');
  const tableRow = el('div', { className: 'row' }, el('span', { textContent: 'Chaises' }), lessBtn, chairs, moreBtn);
  const size = el('span', { className: 'muted' });
  const smallerBtn = button([icon('minus')], () => setSize(-1), 'Plus petite (−)');
  const biggerBtn = button([icon('plus')], () => setSize(1), 'Plus grande (+)');
  const sizeRow = el('div', { className: 'row' }, el('span', { textContent: 'Taille' }), smallerBtn, size, biggerBtn);
  const selBox = el('div', { className: 'layout-selection' },
    selName,
    el('div', { className: 'row' },
      button([icon('rotate-ccw')], () => rotate(-1), 'Tourner à gauche (Maj+R)'),
      button([icon('rotate-cw')], () => rotate(1), 'Tourner à droite (R)'),
      button([icon('copy')], duplicate, 'Dupliquer (Ctrl+D)'),
      button([icon('trash-2'), 'Enlever'], remove, 'Enlever (Suppr)'),
    ),
    tableRow,
    sizeRow,
  );

  const wallMode = el('select', { ariaLabel: 'Revêtement des cloisons' }, ...WALL_MODES.map(([k, l]) => el('option', { value: k, textContent: l })));
  const wallColor = el('input', { type: 'color', value: DEFAULT_WALL_COLOR, ariaLabel: 'Couleur des cloisons' });
  const wallPaper = el('select', { ariaLabel: 'Papier peint' }, ...WALLPAPERS.map(([k, l]) => el('option', { value: k, textContent: l })));
  const setWalls = () => {
    const m = wallMode.value;
    layout.walls = m === 'color' ? { m, c: wallColor.value } : m === 'paper' ? { m, p: wallPaper.value } : { m };
    changed();
  };
  // le choix fait, le focus revient à la salle : R, Suppr et les flèches agissent de nouveau sur l'objet choisi
  wallMode.onchange = () => { setWalls(); wallMode.blur(); };
  wallColor.oninput = setWalls;
  wallColor.onchange = () => wallColor.blur();
  wallPaper.onchange = () => { setWalls(); wallPaper.blur(); };
  const decor = el('input', { type: 'checkbox' });
  decor.onchange = () => { layout.decor = decor.checked; decor.blur(); changed(); };

  const count = el('p', { className: 'note muted' });
  const saveBtn = button(['Enregistrer'], save, 'Enregistrer pour tout le monde', 'primary');
  const panel = el('aside', { className: 'layout-editor card hidden' },
    title,
    el('p', { className: 'note muted', textContent: 'Glisse les objets pour les déplacer. R : tourner · Suppr : enlever · flèches : ajuster · + / − : chaises d’une table, taille d’une télé.' }),
    selBox,
    el('h4', { textContent: 'Ajouter' }),
    catalogue,
    el('h4', { textContent: 'Murs' }),
    el('label', { className: 'slider' }, 'Cloisons', wallMode),
    el('label', { className: 'slider wall-color' }, 'Couleur', wallColor),
    el('label', { className: 'slider wall-paper' }, 'Motif', wallPaper),
    el('label', { className: 'check' }, decor, ' Meubles et objets du thème'),
    count,
    el('div', { className: 'row layout-actions' },
      button(['Tout vider'], () => { layout.items = []; select(-1); changed(); }, 'Enlever tous les objets'),
      button(['Origine'], () => { layout = defaultLayout(BOXES[box].side); select(-1); refreshWalls(); changed(); }, 'Revenir à l’aménagement d’origine'),
    ),
    el('div', { className: 'row layout-actions' }, button(['Annuler'], () => close(), 'Fermer sans enregistrer'), saveBtn),
  );
  document.body.append(panel);

  function refreshWalls() {
    wallMode.value = layout.walls.m;
    if (layout.walls.c) wallColor.value = layout.walls.c;
    if (layout.walls.p) wallPaper.value = layout.walls.p;
    panel.querySelector('.wall-color').classList.toggle('hidden', layout.walls.m !== 'color');
    panel.querySelector('.wall-paper').classList.toggle('hidden', layout.walls.m !== 'paper');
    decor.checked = layout.decor;
  }
  function render() {
    const it = layout.items[sel];
    selBox.classList.toggle('hidden', !it);
    if (it) {
      selName.textContent = label(it);
      tableRow.classList.toggle('hidden', it.k !== 'table');
      chairs.textContent = it.c ?? '';
      lessBtn.disabled = it.c === TABLE_SIZES[0];
      moreBtn.disabled = it.c === TABLE_SIZES[TABLE_SIZES.length - 1];
      const z = it.z ?? 1;
      sizeRow.classList.toggle('hidden', !LAYOUT_ITEMS[it.k].screen);
      size.textContent = `${Math.round(z * 100)} %`;
      smallerBtn.disabled = z === TV_SCALES[0];
      biggerBtn.disabled = z === TV_SCALES[TV_SCALES.length - 1];
    }
    const seats = layoutSeats(layout).length;
    count.textContent = `${layout.items.length} objet(s) · ${seats} place(s) assise(s)` + (seats > BOX_SEAT_MAX ? ` : ${BOX_SEAT_MAX} au plus !` : '');
    saveBtn.disabled = seats > BOX_SEAT_MAX || layout.items.length > LAYOUT_MAX_ITEMS;
    panel.querySelector('.wall-color').classList.toggle('hidden', layout.walls.m !== 'color');
    panel.querySelector('.wall-paper').classList.toggle('hidden', layout.walls.m !== 'paper');
  }
  function changed() {
    dirty = true;
    room.previewBoxLayout(box, layout);
    room.highlight(box, layout.items[sel] ?? null);
    render();
  }
  function select(i) {
    sel = i;
    room.highlight(box, layout.items[sel] ?? null);
    render();
  }

  // ---------- objets ----------
  /** Pose l'objet : dans le box, au pas de la grille ; une télé murale contre la cloison la plus proche, face à la pièce. */
  function place(it) {
    if (!LAYOUT_ITEMS[it.k].wall) { keepInside(it); return; }
    wallMount(it);
    keepInside(it);
    wallMount(it); // keepInside l'a écartée de la cloison : on l'y remet
  }
  /** Garde l'objet dans le box (son empreinte tournée comprise), au pas de la grille. */
  function keepInside(it) {
    const [a, b, c, d] = extent(it);
    it.u = Math.min(BOX_W - MARGIN - b, Math.max(MARGIN - a, snap(it.u)));
    it.w = Math.min(BOX_D - MARGIN - d, Math.max(MARGIN - c, snap(it.w)));
    it.u = Math.round(it.u * 100) / 100;
    it.w = Math.round(it.w * 100) / 100;
  }
  function addItem(base) {
    if (layout.items.length >= LAYOUT_MAX_ITEMS) { notify(`${LAYOUT_MAX_ITEMS} objets au plus dans un box.`); return; }
    const it = { r: 0, u: BOX_W / 2, w: BOX_D / 2, s: Math.floor(Math.random() * 1000), ...base };
    if (LAYOUT_ITEMS[it.k].board) { // tableau blanc : le premier emplacement libre, c'est-à-dire une page à lui
      const used = boardSlots(layout);
      it.n = [...Array(BOARDS_PER_BOX).keys()].find((n) => !used.has(n));
      if (it.n === undefined) { notify(`${BOARDS_PER_BOX} tableaux blancs au plus dans un box.`); return; }
    }
    place(it);
    // les tapis dessous : en tête de liste, les autres objets se cliquent avant eux
    if (LAYOUT_ITEMS[it.k].rug) { layout.items.unshift(it); sel = 0; } else { layout.items.push(it); sel = layout.items.length - 1; }
    changed();
  }
  function rotate(dir) {
    const it = layout.items[sel];
    if (!it) return;
    it.r = (it.r + dir + 8) % 8;
    place(it);
    changed();
  }
  function setChairs(dir) {
    const it = layout.items[sel];
    if (it?.k !== 'table') return;
    const i = TABLE_SIZES.indexOf(it.c) + dir;
    if (i < 0 || i >= TABLE_SIZES.length) return;
    it.c = TABLE_SIZES[i];
    place(it);
    changed();
  }
  /** Télé : taille suivante (dir 1) ou précédente (-1) de TV_SCALES. */
  function setSize(dir) {
    const it = layout.items[sel];
    if (!it || !LAYOUT_ITEMS[it.k].screen) return;
    const i = TV_SCALES.indexOf(it.z ?? 1) + dir;
    if (i < 0 || i >= TV_SCALES.length) return;
    if (TV_SCALES[i] === 1) delete it.z; else it.z = TV_SCALES[i];
    place(it);
    changed();
  }
  function remove() {
    if (sel < 0) return;
    layout.items.splice(sel, 1);
    sel = -1;
    changed();
  }
  function duplicate() {
    const it = layout.items[sel];
    if (!it) return;
    addItem({ ...it, u: it.u + 0.5, w: it.w + 0.5, s: Math.floor(Math.random() * 1000) });
  }
  function nudge(du, dw) {
    const it = layout.items[sel];
    if (!it) return;
    it.u += du; it.w += dw;
    place(it);
    changed();
  }

  // ---------- souris (dans le repère du box, room.setEditor) ----------
  /** Objet sous le point : le dernier de la liste d'abord (posé par-dessus), les tapis en dernier. */
  function hit(u, w) {
    for (let i = layout.items.length - 1; i >= 0; i--) if (!LAYOUT_ITEMS[layout.items[i].k].rug && itemContains(layout.items[i], u, w)) return i;
    for (let i = layout.items.length - 1; i >= 0; i--) if (itemContains(layout.items[i], u, w)) return i;
    return -1;
  }
  const handlers = {
    /** h : hauteur du point visé (un écran de télé), gardée pendant le glissé (height). */
    down(u, w, e, h = 0) {
      const i = hit(u, w);
      select(i);
      if (i >= 0) drag = { du: layout.items[i].u - u, dw: layout.items[i].w - w, moved: false, h };
    },
    height: () => drag?.h ?? 0,
    move(u, w) {
      const it = layout.items[sel];
      if (!drag || !it) return;
      const nu = u + drag.du, nw = w + drag.dw;
      if (Math.abs(snap(nu) - it.u) < 1e-6 && Math.abs(snap(nw) - it.w) < 1e-6) return;
      it.u = nu; it.w = nw;
      place(it);
      drag.moved = true;
      changed();
    },
    up() { drag = null; },
  };

  // ---------- clavier (avant les raccourcis de la salle) ----------
  addEventListener('keydown', (e) => {
    if (box < 0 || shortcutsBlocked(e)) return; // pas pendant une saisie (chat, menu) ni au tableau blanc
    let done = true;
    const step = e.shiftKey ? 0.5 : SNAP;
    if (e.code === 'KeyR') rotate(e.shiftKey ? -1 : 1);
    else if (e.code === 'Delete' || e.code === 'Backspace') remove();
    else if (e.code === 'KeyD' && (e.ctrlKey || e.metaKey)) duplicate();
    else if (e.key === '+' || e.code === 'NumpadAdd') { setChairs(1); setSize(1); } // chaises d'une table, taille d'une télé
    else if (e.key === '-' || e.code === 'NumpadSubtract') { setChairs(-1); setSize(-1); }
    else if (e.code === 'ArrowLeft') nudge(-step, 0);
    else if (e.code === 'ArrowRight') nudge(step, 0);
    else if (e.code === 'ArrowUp') nudge(0, -step);
    else if (e.code === 'ArrowDown') nudge(0, step);
    else if (e.code === 'Escape' && sel >= 0) select(-1);
    else if (e.code === 'Escape') close();
    else done = false;
    if (done) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  // ---------- ouverture, enregistrement ----------
  function open(b) {
    if (box >= 0) close();
    box = b;
    layout = clone(room.boxLayout(b));
    sel = -1;
    dirty = false;
    title.textContent = `Aménager ${room.boxName(b)}`;
    refreshWalls();
    room.setEditor(b, handlers);
    room.previewBoxLayout(b, layout);
    panel.classList.remove('hidden');
    render();
  }
  /** force : sans demander (on quitte la salle). */
  function close(force = false) {
    if (box < 0) return;
    if (dirty && !force && !confirm('Fermer sans enregistrer l’aménagement ?')) return;
    room.setEditor(box, null);
    panel.classList.add('hidden');
    box = -1;
    layout = null;
    drag = null;
  }
  async function save() {
    // un tableau blanc enlevé emporte sa page (le serveur l'efface) : on prévient avant
    const kept = boardSlots(layout), lost = [...boardSlots(room.boxLayout(box))].filter((n) => !kept.has(n)).length;
    if (lost && !confirm(lost > 1 ? `${lost} tableaux blancs enlevés : ce qui est écrit dessus sera effacé. Enregistrer ?`
      : 'Un tableau blanc enlevé : ce qui est écrit dessus sera effacé. Enregistrer ?')) return;
    saveBtn.disabled = true;
    const r = await api.boxLayout(box, layout).catch(() => null);
    saveBtn.disabled = false;
    if (!r?.ok) { notify(r?.status === 403 ? 'Il faut être dans le box pour l’aménager.' : 'Aménagement refusé, réessaie dans un instant.'); return; }
    room.setBoxLayout(box, clone(layout)); // tout de suite chez soi ; le serveur le renvoie à tous
    dirty = false;
    close();
    notify('Aménagement enregistré');
  }

  return {
    open,
    close,
    isOpen: () => box >= 0,
    /** L'aménagement d'un box a été changé (par n'importe qui) pendant qu'on l'édite. */
    changed(b, by, byId) {
      if (b === box && byId !== room.me.id) notify(`${by} vient d’enregistrer un autre aménagement : le tien le remplacera si tu enregistres.`);
    },
  };
}
