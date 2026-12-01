// Panneaux repliables des coins de l'écran (<section class="pod"> dans index.html).
// Fermés par défaut pour laisser la salle 3D au premier plan ; l'état de chacun est mémorisé.
//   - clic sur l'en-tête (.pod-head) : ouvre / ferme ;
//   - data-key="KeyP" : raccourci clavier ;
//   - data-open-first-visit : ouvert à la toute première visite (l'aide) ;
//   - Échap : replie tout.
import { shortcutsBlocked, releaseFocusOnClick } from './common.js';

const STORAGE_KEY = 'pm_panels';

function loadState() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { return null; }
}

export function initPanels(root = document) {
  const saved = loadState();
  const pods = [...root.querySelectorAll('.pod')];
  const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(pods.map((p) => [p.id, isOpen(p)]))));
  const isOpen = (pod) => pod.classList.contains('open');

  function setOpen(pod, open) {
    pod.classList.toggle('open', open);
    pod.querySelector('.pod-head').setAttribute('aria-expanded', String(open));
  }

  for (const pod of pods) {
    setOpen(pod, saved ? !!saved[pod.id] : pod.hasAttribute('data-open-first-visit'));
    releaseFocusOnClick(pod);
    pod.querySelector('.pod-head').addEventListener('click', () => {
      setOpen(pod, !isOpen(pod));
      save();
    });
  }

  addEventListener('keydown', (e) => {
    // salle masquée : aucun panneau visible (pas seulement le premier, celui de la musique est masqué hors du club)
    if (e.repeat || shortcutsBlocked(e) || !pods.some((p) => p.offsetParent)) return;
    if (e.key === 'Escape') {
      pods.forEach((p) => setOpen(p, false));
      save();
      return;
    }
    const pod = pods.find((p) => p.dataset.key === e.code && p.offsetParent); // visible seulement (lui ou son coin peut être masqué)
    if (pod) { setOpen(pod, !isOpen(pod)); save(); }
  });
}
