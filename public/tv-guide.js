// Chaînes de la télé (public/tv-channels.json, scripts/build-channels.js) et guide pour en choisir une parmi des
// milliers : recherche par nom, filtres pays, langue et thème (gardés d'une fois à l'autre). Le zapping (‹ ›) reste
// dans le pays de la chaîne en cours (le fichier est trié par pays puis par nom).
import { el, setIcon } from './common.js';

const FILTERS_KEY = 'pm_tvGuide';
const SHOWN_MAX = 300; // lignes affichées au plus : au-delà, on affine la recherche

/** Thèmes (catégories iptv-org) en français. */
const THEMES = {
  animation: 'Animation', auto: 'Auto-moto', business: 'Économie', classic: 'Classiques', comedy: 'Humour', cooking: 'Cuisine',
  culture: 'Culture', documentary: 'Documentaires', education: 'Éducation', entertainment: 'Divertissement', family: 'Famille',
  general: 'Généraliste', interactive: 'Interactif', kids: 'Jeunesse', legislative: 'Parlement', lifestyle: 'Art de vivre',
  movies: 'Films', music: 'Musique', news: 'Infos', outdoor: 'Plein air', public: 'Service public', relax: 'Détente',
  religious: 'Religion', science: 'Sciences', series: 'Séries', shop: 'Téléachat', sports: 'Sport', travel: 'Voyages',
  weather: 'Météo', woman: 'Féminin',
};
const regionName = new Intl.DisplayNames('fr', { type: 'region' });
const languageName = new Intl.DisplayNames('fr', { type: 'language' });
const safe = (f, code) => { try { return f.of(code) ?? code; } catch { return code; } };
export const countryName = (code) => (code ? safe(regionName, code) : 'International');
const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** @type {[string, string, string, string, string][]} [nom, pays, langues, thèmes, adresse] */
let list = [];
let byCountry = new Map(); // pays -> rangs, dans l'ordre du fichier
let loading = null;
/** Charge la liste (une fois) ; résout avec le nombre de chaînes. */
export function loadChannels() {
  loading ??= fetch('/tv-channels.json').then((r) => r.json()).then((data) => {
    list = data.channels;
    byCountry = new Map();
    list.forEach(([, country], c) => (byCountry.get(country) ?? byCountry.set(country, []).get(country)).push(c));
    return list.length;
  }).catch(() => { loading = null; return 0; });
  return loading;
}
export const channelCount = () => list.length;
/** Chaîne mise à l'allumage d'une télé qui n'en a jamais eu : France 24, sinon la première du pays du navigateur. */
export function defaultChannel() {
  const c = list.findIndex(([name]) => name === 'France 24');
  return c >= 0 ? c : byCountry.get((navigator.language.split('-')[1] ?? '').toUpperCase())?.[0] ?? 0;
}
export const channelName = (c) => list[c]?.[0] ?? `Chaîne ${c + 1}`;
export const channelUrl = (c) => list[c]?.[4] ?? '';
/** Ligne d'information d'une chaîne : « France · Infos ». */
export const channelInfo = (c) => {
  const [, country = '', , cats = ''] = list[c] ?? [];
  const theme = cats.split(';').map((k) => THEMES[k]).find(Boolean);
  return [countryName(country), theme].filter(Boolean).join(' · ');
};
/** Chaîne d (±1) après c, dans le même pays. */
export function zapFrom(c, d) {
  const same = byCountry.get(list[c]?.[1]) ?? [];
  const i = same.indexOf(c);
  return i < 0 ? c : same[(i + d + same.length) % same.length];
}

/**
 * Guide des chaînes : fenêtre au-dessus de tout, ouverte pour une télé. onPick(c) : chaîne choisie.
 * @param {{ onPick: (c: number) => void }} o
 */
export function createGuide({ onPick }) {
  const saved = (() => { try { return JSON.parse(localStorage.getItem(FILTERS_KEY)) ?? {}; } catch { return {}; } })();
  const myRegion = (navigator.language.split('-')[1] ?? '').toUpperCase();
  const title = el('h2');
  const search = el('input', { type: 'search', placeholder: 'Chercher une chaîne…', ariaLabel: 'Chercher une chaîne' });
  const country = el('select', { ariaLabel: 'Pays' });
  const language = el('select', { ariaLabel: 'Langue' });
  const theme = el('select', { ariaLabel: 'Thème' });
  const count = el('p', { className: 'note muted' });
  const results = el('ul', { className: 'tv-guide-list' });
  const closeBtn = el('button', { type: 'button', className: 'icon-btn', title: 'Fermer (Échap)', onclick: () => close() }, el('span'));
  setIcon(closeBtn.firstChild, 'x');
  const overlay = el('div', { className: 'screen-overlay tv-guide hidden' },
    el('div', { className: 'screen-panel' },
      el('div', { className: 'row screen-head' }, title, closeBtn),
      el('div', { className: 'row tv-guide-filters' }, search, country, language, theme),
      count, results));
  document.body.append(overlay);
  overlay.addEventListener('pointerdown', (e) => { if (e.target === overlay) close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen()) { e.stopImmediatePropagation(); close(); } }, true);

  let current = -1;
  /** Remplit les filtres (une fois la liste chargée) : pays et langues présents, triés par nom, avec leur nombre. */
  function fillFilters() {
    const tally = (pick) => {
      const n = new Map();
      for (const ch of list) for (const k of pick(ch)) if (k) n.set(k, (n.get(k) ?? 0) + 1);
      return n;
    };
    const options = (sel, all, n, label) => {
      const items = [...n].map(([k, v]) => [k, `${label(k)} (${v})`]).sort((a, b) => a[1].localeCompare(b[1], 'fr'));
      sel.replaceChildren(el('option', { value: '', textContent: all }), ...items.map(([k, t]) => el('option', { value: k, textContent: t })));
    };
    options(country, 'Tous les pays', tally((ch) => [ch[1] || 'INT']), (k) => (k === 'INT' ? 'International' : countryName(k)));
    options(language, 'Toutes les langues', tally((ch) => ch[2].split(';')), (k) => safe(languageName, k));
    options(theme, 'Tous les thèmes', tally((ch) => ch[3].split(';').filter((k) => THEMES[k])), (k) => THEMES[k]);
    country.value = saved.country ?? (byCountry.has(myRegion) ? myRegion : '');
    language.value = saved.language ?? '';
    theme.value = saved.theme ?? '';
    for (const sel of [country, language, theme]) if (sel.selectedIndex < 0) sel.value = '';
  }
  function render() {
    localStorage.setItem(FILTERS_KEY, JSON.stringify({ country: country.value, language: language.value, theme: theme.value }));
    const q = plain(search.value.trim()), cv = country.value, lv = language.value, tv = theme.value;
    const found = [];
    list.forEach(([name, co, langs, cats], c) => {
      if (cv && (co || 'INT') !== cv) return;
      if (lv && !langs.split(';').includes(lv)) return;
      if (tv && !cats.split(';').includes(tv)) return;
      if (q && !plain(name).includes(q)) return;
      found.push(c);
    });
    count.textContent = found.length > SHOWN_MAX ? `${found.length} chaînes : les ${SHOWN_MAX} premières (affine la recherche)` : `${found.length} chaîne(s)`;
    results.replaceChildren(...found.slice(0, SHOWN_MAX).map((c) => el('li', {},
      el('button', { type: 'button', className: c === current ? 'on' : '', onclick: () => { close(); onPick(c); } },
        el('strong', { textContent: channelName(c) }), el('span', { className: 'muted', textContent: channelInfo(c) })))));
  }
  search.oninput = render;
  for (const sel of [country, language, theme]) sel.onchange = () => { sel.blur(); render(); };

  const isOpen = () => !overlay.classList.contains('hidden');
  /** Ouvre le guide ; current : chaîne en cours (mise en évidence), label : pour quelle télé. */
  async function open(cur, label) {
    current = cur;
    title.textContent = label;
    // en plein écran, le navigateur n'affiche que l'élément en plein écran et ce qu'il contient : le guide s'y place
    const host = document.fullscreenElement ?? document.body;
    if (overlay.parentNode !== host) host.append(overlay);
    overlay.classList.remove('hidden');
    count.textContent = 'Chargement des chaînes…';
    await loadChannels();
    if (!country.options.length) fillFilters();
    render();
    search.focus();
  }
  function close() { overlay.classList.add('hidden'); }
  return { open, close, isOpen };
}
