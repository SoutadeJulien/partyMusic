// Utilitaires du navigateur (DOM, clavier). Les règles partagées avec le serveur sont dans shared.js.

export const $ = (s) => document.querySelector(s);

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
export const shortcutsBlocked = (e) =>
  isModalOpen() || (e.target instanceof HTMLInputElement && e.target.type !== 'range');

/** Après un clic dans ce panneau, rend le focus : les flèches servent à se déplacer, pas à naviguer entre boutons. */
export const releaseFocusOnClick = (panel) => panel.addEventListener('click', () => document.activeElement?.blur());
