// Utilitaires du navigateur (DOM, clavier). Les règles partagées avec le serveur sont dans shared.js.

import { ICONS } from './icons.js';

export const $ = (s) => document.querySelector(s);

/** Met l'icône `name` (icons.js) dans l'élément. */
export function setIcon(e, name) {
  e.dataset.icon = name;
  e.innerHTML = ICONS[name] ?? ''; // SVG générés par scripts/build-icons.js : contenu sûr
}
/** Remplit tous les <span data-icon="…"> de la page. */
export const applyIcons = (root = document) => root.querySelectorAll('[data-icon]').forEach((e) => setIcon(e, e.dataset.icon));

/** Crée un élément : el('button', { className: 'on', textContent: 'OK', onclick }, ...enfants). */
export function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

// Une fenêtre modale (tableau blanc) est ouverte : les raccourcis de la salle sont suspendus.
export const isModalOpen = () => document.body.classList.contains('modal-open');
export const setModalOpen = (open) => document.body.classList.toggle('modal-open', open);

/** Le raccourci clavier doit-il être ignoré (fenêtre modale, saisie de texte en cours) ? */
export const shortcutsBlocked = (e) => isModalOpen() || typing(e.target);

/** Champ où l'on écrit ou choisit au clavier (texte, menu déroulant) : il garde le focus et les touches. */
const typing = (t) => (t instanceof HTMLInputElement && t.type !== 'range') || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
/** Après un clic dans ce panneau, rend le focus : les flèches servent à se déplacer, pas à naviguer entre boutons. */
export const releaseFocusOnClick = (panel) => panel.addEventListener('click', (e) => {
  if (!typing(e.target)) document.activeElement?.blur(); // sauf dans un champ (sinon un menu déroulant se refermerait aussitôt)
});
