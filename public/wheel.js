// Roue radiale (touche F maintenue, ou bouton en bas à gauche) : danses, émotes, lumières.
//   - F maintenue : on vise un choix en déplaçant la souris depuis le centre, on relâche F pour le prendre ;
//     relâcher au centre ne fait rien. Un clic sur un choix le prend aussi.
//   - ouverte par le bouton : elle reste ouverte jusqu'à un choix, Échap, F ou un clic à côté.
//   - molette ou onglets : change de page ; sous l'anneau, les réglages de la page (intensité, effet), qui la laissent ouverte.
//   - souris capturée (vue à la 1re personne) : on vise avec ses déplacements, sans curseur.
// Danses (touches 1 à 8 aussi) et lumières ne servent que dans le club : ailleurs, seules les émotes sont proposées.
import { el, shortcutsBlocked, setIcon } from './common.js';
import { LIGHT_MODES, LIGHT_COLORS, DANCES, DANCE_POWERS, EMOTES } from './shared.js';

const RADIUS = 128;  // px : centre de l'anneau -> centre d'un choix
const DEAD = 34;     // px : au centre, aucun choix visé
const TAB_KEY = 'pm_wheel_tab';

/**
 * @param {HTMLElement} stage  où poser la roue
 * @param {HTMLButtonElement} button  bouton qui l'ouvre (son libellé : danse en cours)
 * @param {object} o
 * @param {() => boolean} o.isActive  salle affichée, hors de l'éditeur d'aménagement
 * @param {() => boolean} o.inClub    danses et lumières disponibles ?
 * @param {() => {dance: object, lights: object}} o.state
 * @param {(d: object) => void} o.onDance  { style } | { power }
 * @param {(e: string) => void} o.onEmote
 * @param {(l: object) => void} o.onLights  { mode } | { color }
 */
export function createWheel(stage, button, { isActive, inClub, state, onDance, onEmote, onLights }) {
  const ring = el('div', { className: 'wheel-ring' });
  const hub = el('div', { className: 'wheel-hub' });
  const tabsRow = el('div', { className: 'wheel-tabs', role: 'tablist' });
  const extra = el('div', { className: 'wheel-extra' });
  const root = el('div', { className: 'wheel hidden', role: 'dialog', ariaLabel: 'Roue des gestes' }, tabsRow, ring, extra);
  ring.append(hub);
  stage.append(root);

  const PAGES = {
    dance: {
      label: 'Danses', club: true,
      items: () => DANCES.map(([k, label], i) => ({ label, key: i + 1, on: state().dance.style === k, pick: () => onDance({ style: k }) })),
      extra: () => DANCE_POWERS.map(([k, label]) => ({ label, on: state().dance.power === k, pick: () => onDance({ power: k }) })),
    },
    emote: {
      label: 'Émotes', club: false,
      items: () => EMOTES.map(([k, label]) => ({ label, pick: () => onEmote(k) })),
      extra: () => [],
    },
    lights: {
      label: 'Lumières', club: true,
      items: () => LIGHT_COLORS.map((c) => ({ color: c, label: 'Couleur', on: state().lights.color === c, pick: () => onLights({ color: c }) })),
      extra: () => LIGHT_MODES.map(([k, label]) => ({ label, on: state().lights.mode === k, pick: () => onLights({ mode: k }) })),
      note: () => (state().lights.by ? `Réglées par ${state().lights.by}` : ''),
    },
  };

  let open = null;     // null | 'hold' (F maintenue) | 'sticky' (bouton)
  let wanted = localStorage.getItem(TAB_KEY) in PAGES ? localStorage.getItem(TAB_KEY) : 'dance'; // dernière page choisie
  let page = wanted;  // page affichée : hors du club, toujours les émotes
  let items = [], aimed = -1;
  let cx = 0, cy = 0, vx = 0, vy = 0; // centre de la roue à l'écran ; visée (souris capturée)

  const pages = () => Object.keys(PAGES).filter((p) => inClub() || !PAGES[p].club);

  function render() {
    page = pages().includes(wanted) ? wanted : 'emote';
    const P = PAGES[page];
    tabsRow.replaceChildren(...pages().map((p) => el('button', {
      type: 'button', role: 'tab', textContent: PAGES[p].label, className: p === page ? 'on' : '',
      onclick: () => setPage(p),
    })));
    items = P.items();
    ring.replaceChildren(hub, ...items.map((it, i) => {
      const a = (i / items.length) * Math.PI * 2 - Math.PI / 2; // le premier en haut, dans le sens des aiguilles d'une montre
      const b = el('button', { type: 'button', className: `wheel-item${it.on ? ' on' : ''}${it.color ? ' swatch' : ''}`, title: it.color ?? it.label });
      b.style.transform = `translate(${Math.cos(a) * RADIUS}px, ${Math.sin(a) * RADIUS}px)`;
      if (it.color) b.style.setProperty('--swatch', it.color);
      else b.append(it.key ? el('span', { className: 'key', textContent: it.key }) : '', it.label);
      b.addEventListener('click', () => { choose(i); });
      b.addEventListener('pointerenter', () => aim(i));
      return b;
    }));
    extra.replaceChildren(...P.extra().map((it) => el('button', {
      type: 'button', textContent: it.label, className: it.on ? 'on' : '',
      onclick: () => { it.pick(); render(); },
    })));
    const note = P.note?.();
    if (note) extra.append(el('span', { className: 'muted', textContent: note }));
    aim(aimed);
  }

  function aim(i) {
    aimed = i < items.length ? i : -1;
    ring.querySelectorAll('.wheel-item').forEach((b, k) => b.classList.toggle('aimed', k === aimed));
    hub.textContent = aimed >= 0 ? items[aimed].label : PAGES[page].label;
  }
  /** Choix visé d'après le vecteur (dx, dy) depuis le centre. */
  function aimAt(dx, dy) {
    if (Math.hypot(dx, dy) < DEAD) return aim(-1);
    const a = Math.atan2(dy, dx) + Math.PI / 2;
    const n = items.length;
    aim(((Math.round((a / (Math.PI * 2)) * n) % n) + n) % n);
  }

  function setPage(p) {
    wanted = p;
    localStorage.setItem(TAB_KEY, p);
    aimed = -1;
    render();
  }

  function show(how) {
    if (open || !isActive()) return;
    open = how;
    aimed = -1; vx = vy = 0;
    root.classList.remove('hidden');
    document.body.classList.add('wheel-open');
    render();
    const r = ring.getBoundingClientRect();
    cx = r.left + r.width / 2; cy = r.top + r.height / 2;
  }
  function hide() {
    if (!open) return;
    open = null;
    root.classList.add('hidden');
    document.body.classList.remove('wheel-open');
  }
  function choose(i) {
    const it = items[i];
    hide();
    it?.pick();
  }

  addEventListener('keydown', (e) => {
    if (e.code === 'KeyF' && !e.repeat) {
      if (open) { e.preventDefault(); hide(); return; } // ouverte par le bouton : F la referme
      if (shortcutsBlocked(e) || !isActive()) return;
      e.preventDefault();
      show('hold');
      return;
    }
    if (open && e.key === 'Escape') { e.stopImmediatePropagation(); hide(); return; }
    // danses aux touches 1 à 8, dans le club
    if (e.repeat || shortcutsBlocked(e) || !isActive() || !inClub()) return;
    const n = /^Digit([1-9])$/.exec(e.code);
    const dance = n && DANCES[+n[1] - 1];
    if (dance) onDance({ style: dance[0] });
  }, true); // avant panels.js : Échap ferme la roue sans replier les panneaux
  addEventListener('keyup', (e) => {
    if (e.code !== 'KeyF' || open !== 'hold') return;
    if (aimed >= 0) choose(aimed); else hide();
  });
  addEventListener('blur', () => { if (open === 'hold') hide(); }); // F relâchée hors de la fenêtre

  addEventListener('pointermove', (e) => {
    if (!open) return;
    if (document.pointerLockElement) { // souris capturée : la visée suit ses déplacements, bornée à l'anneau
      vx += e.movementX; vy += e.movementY;
      const d = Math.hypot(vx, vy);
      if (d > RADIUS) { vx *= RADIUS / d; vy *= RADIUS / d; }
      aimAt(vx, vy);
    } else if (!e.target.closest?.('.wheel-tabs, .wheel-extra')) aimAt(e.clientX - cx, e.clientY - cy);
  });
  // souris capturée : le clic va à la 3D, on le prend pour la roue
  addEventListener('pointerdown', (e) => {
    if (!open || root.contains(e.target)) return;
    if (document.pointerLockElement && e.button === 0) { e.stopImmediatePropagation(); e.preventDefault(); choose(aimed); return; }
    if (open === 'sticky' && e.target !== button && !button.contains(e.target)) hide(); // clic à côté
  }, true);
  addEventListener('wheel', (e) => { // roue ouverte : la molette tourne les pages (et ne zoome pas)
    if (!open) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const list = pages(), i = list.indexOf(page);
    setPage(list[(i + (e.deltaY > 0 ? 1 : -1) + list.length) % list.length]);
  }, { passive: false, capture: true });

  button.addEventListener('click', () => (open ? hide() : show('sticky')));

  const label = button.querySelector('.wheel-btn-label'), icon = button.querySelector('[data-icon]');
  return {
    isOpen: () => !!open,
    /** Danse en cours (ou « Émotes » hors du club) dans le bouton ; roue ouverte : la remet à jour. */
    update() {
      const club = inClub();
      label.textContent = club ? DANCES.find(([k]) => k === state().dance.style)?.[1] ?? '' : 'Émotes';
      const name = club ? 'person-standing' : 'smile';
      if (icon.dataset.icon !== name) setIcon(icon, name);
      if (open) render();
    },
  };
}
