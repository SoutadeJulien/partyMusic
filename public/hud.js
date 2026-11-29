// Contenu des panneaux « Lumières » (réglées pour tout le monde) et « Ma danse » (voir panels.js).
import { el, shortcutsBlocked } from './common.js';
import { LIGHT_MODES, LIGHT_COLORS, DANCES, DANCE_POWERS } from './shared.js';

/** Groupe de boutons à bascule : renvoie [valeur, bouton][] pour marquer celui qui est actif. */
function toggleGroup(row, entries, onPick, decorate = () => {}) {
  return entries.map(([value, label], i) => {
    const b = el('button', { type: 'button', textContent: label, onclick: () => onPick(value) });
    decorate(b, value, i);
    row.append(b);
    return [value, b];
  });
}
const markActive = (buttons, current) => { for (const [v, b] of buttons) b.classList.toggle('on', v === current); };

/** Réglage des lumières, dans `slot`. onChange({ mode } | { color }) */
export function createLightBar(slot, onChange) {
  const modes = el('div', { className: 'row' });
  const swatches = el('div', { className: 'row swatches' });
  const by = el('div', { className: 'by muted' });
  const modeBtns = toggleGroup(modes, LIGHT_MODES, (mode) => onChange({ mode }));
  const colorBtns = toggleGroup(swatches, LIGHT_COLORS.map((c) => [c, '']), (color) => onChange({ color }), (b, color) => {
    b.className = 'swatch';
    b.title = color;
    b.style.background = color;
  });
  slot.append(modes, swatches, by);
  return {
    update(l) {
      markActive(modeBtns, l.mode);
      markActive(colorBtns, l.color);
      by.textContent = l.by ? `Lumières réglées par ${l.by}` : '';
    },
  };
}

/**
 * Choix de sa danse, dans `slot` ; `label` affiche la danse en cours (panneau replié). Touches 1 à 8.
 * onChange({ style } | { power }, viaKey)
 */
export function createDanceBar(slot, label, onChange) {
  const styles = el('div', { className: 'row' });
  const powers = el('div', { className: 'row' });
  const styleBtns = toggleGroup(styles, DANCES, (style) => onChange({ style }, false), (b, value, i) => {
    b.textContent = `${i + 1} ${b.textContent}`;
    b.title = `Touche ${i + 1}`;
  });
  const powerBtns = toggleGroup(powers, DANCE_POWERS, (power) => onChange({ power }, false));
  slot.append(styles, powers);
  addEventListener('keydown', (e) => {
    if (shortcutsBlocked(e) || !label.offsetParent) return; // salle masquée
    const n = /^Digit([1-9])$/.exec(e.code);
    const dance = n && DANCES[+n[1] - 1];
    if (dance) onChange({ style: dance[0] }, true);
  });
  return {
    update(d) {
      markActive(styleBtns, d.style);
      markActive(powerBtns, d.power);
      label.textContent = DANCES.find(([k]) => k === d.style)?.[1] ?? '';
    },
  };
}
