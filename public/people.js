// Panneau « Présents » : qui est là, qui diffuse, qui parle, dans quel box chacun se trouve, qui partage son écran.
import { el } from './common.js';

/**
 * @param {object} o
 * @param {HTMLElement} o.list    <ul> de la liste
 * @param {HTMLElement} o.count   nombre de présents (panneau replié)
 * @param {(x: number, y: number) => string} o.boxNameAt  nom du box à cette position ('' hors des box)
 */
export function createPeople({ list, count, boxNameAt }) {
  const rows = new Map(); // id -> <li>
  let speaking = new Set();
  let shown = ''; // ce qui est affiché : la liste arrive à chaque déplacement, on ne la refait que si elle change

  return {
    /** Liste envoyée par le serveur (événement « peers »), soi-même compris. */
    update(peers, meId) {
      const whereOf = (p) => [p.dj ? 'DJ' : boxNameAt(p.x, p.y), p.screen != null ? 'partage son écran' : ''].filter(Boolean).join(' · ');
      const key = JSON.stringify(peers.map((p) => [p.id, p.name, whereOf(p)]));
      if (key === shown) return;
      shown = key;
      count.textContent = String(peers.length);
      const sorted = [...peers].sort((a, b) => (b.id === meId) - (a.id === meId) || b.dj - a.dj || a.name.localeCompare(b.name));
      rows.clear();
      list.replaceChildren(...sorted.map((p) => {
        const where = whereOf(p);
        const li = el('li', {}, el('span', { className: 'dot' }), p.id === meId ? `${p.name} (vous)` : p.name,
          where ? el('span', { className: 'muted', textContent: ` · ${where}` }) : '');
        li.classList.toggle('dj', !!p.dj);
        li.classList.toggle('speaking', speaking.has(p.id));
        rows.set(p.id, li);
        return li;
      }));
    },
    /** Personnes qui parlent en ce moment (appelé souvent : ne touche qu'aux classes). */
    setSpeaking(ids) {
      speaking = ids;
      for (const [id, li] of rows) li.classList.toggle('speaking', ids.has(id));
    },
  };
}
