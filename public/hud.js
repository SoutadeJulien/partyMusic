// Panneaux posés sur la salle 3D : réglage des lumières (pour tout le monde) et choix de sa danse.
import { el, shortcutsBlocked, releaseFocusOnClick } from './common.js';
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

/** Barre des lumières (en bas à droite). onChange({ mode } | { color }) */
export function createLightBar(parent, onChange) {
  const modes = el('div', { className: 'row' });
  const swatches = el('div', { className: 'row swatches' });
  const by = el('div', { className: 'by muted' });
  const modeBtns = toggleGroup(modes, LIGHT_MODES, (mode) => onChange({ mode }));
  const colorBtns = toggleGroup(swatches, LIGHT_COLORS.map((c) => [c, '']), (color) => onChange({ color }), (b, color) => {
    b.className = 'swatch';
    b.title = color;
    b.style.background = color;
  });
  const panel = el('div', { className: 'lightbar' }, modes, swatches, by);
  releaseFocusOnClick(panel);
  parent.append(panel);
  return {
    update(l) {
      markActive(modeBtns, l.mode);
      markActive(colorBtns, l.color);
      by.textContent = l.by ? `Lumières réglées par ${l.by}` : '';
    },
  };
}

/** Barre « Ma danse » (en bas à gauche), touches 1 à 8. onChange({ style } | { power }) */
export function createDanceBar(parent, onChange) {
  const styles = el('div', { className: 'row' });
  const powers = el('div', { className: 'row' });
  const styleBtns = toggleGroup(styles, DANCES, (style) => onChange({ style }), (b, _, i) => { b.title = `Touche ${i + 1}`; });
  const powerBtns = toggleGroup(powers, DANCE_POWERS, (power) => onChange({ power }));
  const panel = el('div', { className: 'lightbar dancebar' },
    el('div', { className: 'by muted', textContent: `Ma danse (touches 1 à ${DANCES.length})` }), styles, powers);
  releaseFocusOnClick(panel);
  addEventListener('keydown', (e) => {
    if (shortcutsBlocked(e) || !panel.offsetParent) return;
    const n = /^Digit([1-9])$/.exec(e.code);
    const dance = n && DANCES[+n[1] - 1];
    if (dance) onChange({ style: dance[0] });
  });
  parent.append(panel);
  return {
    update(d) {
      markActive(styleBtns, d.style);
      markActive(powerBtns, d.power);
    },
  };
}
