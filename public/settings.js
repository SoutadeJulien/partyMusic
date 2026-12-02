// Panneau Réglages : onglets Son, Affichage, Contrôles, Accès, Aide (l'onglet ouvert est mémorisé ;
// à la toute première visite, l'aide).
const KEY = 'pm_settings_tab';

export function initSettings(root = document.getElementById('podSettings')) {
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const panels = [...root.querySelectorAll('[role="tabpanel"]')];
  function show(name) {
    if (!tabs.some((t) => t.dataset.tab === name)) name = 'help';
    for (const t of tabs) {
      const on = t.dataset.tab === name;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    }
    for (const p of panels) p.hidden = p.dataset.tab !== name;
    localStorage.setItem(KEY, name);
  }
  for (const t of tabs) t.addEventListener('click', () => show(t.dataset.tab));
  show(localStorage.getItem(KEY) || 'help');
  return { show };
}
