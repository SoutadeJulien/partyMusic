// Panneau du box (en haut à gauche, touche B), visible seulement dans un box de l'open space :
// renommer le box, choisir sa décoration et l'aménager (pour tout le monde, box-editor.js), partager son écran sur la
// télé, voir les écrans en grand, régler le son des écrans et celui de la musique du club dans le box ; allumer la
// télés de chaînes posées dans l'aménagement et changer leur chaîne (pour tout le box, tv.js), régler le son de chacune.
import { $, el, setIcon } from './common.js';
import { api } from './api.js';
import { createScreens, screenSupported } from './screen.js';
import { createBoxEditor } from './box-editor.js';
import { createTv } from './tv.js';
import { createGuide, channelName, zapFrom, defaultChannel } from './tv-guide.js';
import { BOX_THEMES, BOXES, SCREEN_QUALITIES, TV_OFF } from './shared.js';

const MUSIC_KEY = 'pm_boxMusic';

/**
 * @param {object} o
 * @param {AudioContext} o.ctx
 * @param {ReturnType<import('./room.js').createRoom>} o.room
 * @param {(msg: string) => void} o.notify
 * @param {AudioNode} [o.output]  sortie du son (le volume général)
 */
export function createBoxPanel({ ctx, room, notify, output }) {
  const pod = $('#podBox'), label = $('#boxLabel'), badge = $('#boxShares');
  const input = $('#boxNameInput'), shareBtn = $('#shareBtn'), shareLabel = $('#shareLabel'), list = $('#shareList');
  let box = -1;

  const screens = createScreens({
    ctx,
    tvs: room.tvs,
    myBox: () => room.myBox(),
    myId: () => room.me.id,
    boxName: (b) => room.boxName(b),
    notify,
    onChange: render,
    output,
  });

  // ---------- réglages ----------
  $('#shareVol').oninput = (e) => screens.setVolume(+e.target.value);
  const music = $('#boxMusic');
  music.value = localStorage.getItem(MUSIC_KEY) ?? '0';
  room.setBoxMusic(+music.value);
  music.oninput = () => { room.setBoxMusic(+music.value); localStorage.setItem(MUSIC_KEY, music.value); };

  // ---------- télés de chaînes (objets de l'aménagement : une ligne par télé) ----------
  const tv = createTv({
    ctx, output, notify,
    boxes: BOXES.length,
    myBox: () => room.myBox(),
    tvsOf: (b) => room.channelTvs(b),
    setImage: (b, n, tex) => room.setChannelImage(b, n, tex),
    boxName: () => room.boxName(box),
    controls: { power: (n) => power(n), zap: (n, d) => zap(n, d), tune: (n, c) => tune(n, c) },
  });
  const tvList = $('#tvList'), tvNone = $('#tvNone');
  const lastChannels = []; // par télé : chaîne remise à l'allumage (la dernière regardée)
  let muteHint = false; // « le son de la télé est coupé » : dit une fois
  const channelOf = (n) => room.channelTvs(box)[n]?.channel ?? TV_OFF;
  async function tune(n, channel) {
    if (box < 0) return;
    const r = await api.boxTv(box, n, channel).catch(() => null);
    if (!r?.ok) { notify('Télé : pas si vite, réessaie dans un instant.'); renderTv(); }
  }
  // ‹ › : chaîne voisine dans le même pays ; marche : la dernière regardée sur cette télé
  const zap = (n, d) => { const c = channelOf(n); tune(n, c === TV_OFF ? lastChannels[n] ?? defaultChannel() : zapFrom(c, d)); };
  const power = (n) => tune(n, channelOf(n) === TV_OFF ? lastChannels[n] ?? defaultChannel() : TV_OFF);
  let guideFor = 0; // télé pour laquelle le guide est ouvert
  const guide = createGuide({ onPick: (c) => tune(guideFor, c) });

  const iconBtn = (name, title, onclick) => {
    const span = el('span');
    setIcon(span, name);
    return el('button', { type: 'button', title, onclick: (e) => { e.currentTarget.blur(); onclick(); } }, span);
  };
  /** Ligne d'une télé du panneau : marche, ‹ chaîne (le guide) ›, en grand ; dessous, son volume (pour soi seul). */
  function tvRow(n) {
    const powerBtn = iconBtn('power', '', () => power(n));
    const select = el('button', { type: 'button', className: 'tv-pick', title: 'Choisir la chaîne (recherche, pays, langue, thème), pour tout le box',
      onclick: (e) => {
        e.currentTarget.blur();
        guideFor = n;
        guide.open(channelOf(n), room.channelTvs(box).length > 1 ? `Chaînes · télé ${n + 1}` : 'Chaînes');
      } });
    const vol = el('input', { type: 'range', min: '0', max: '1', step: '0.01', oninput: () => tv.setVolume(n, +vol.value) });
    const sound = el('span');
    setIcon(sound, 'volume-2');
    const row = el('div', { className: 'tv-item' }, el('div', { className: 'row tv-row' },
      el('span', { className: 'tv-num muted', textContent: String(n + 1), title: `Télé ${n + 1} (ordre de l'aménagement)` }),
      powerBtn,
      iconBtn('chevron-left', 'Chaîne précédente, pour tout le box', () => zap(n, -1)),
      select,
      iconBtn('chevron-right', 'Chaîne suivante, pour tout le box', () => zap(n, 1)),
      iconBtn('maximize', 'Voir cette télé en grand (ou clic sur la télé)', () => tv.open(n))),
      el('label', { className: 'slider tv-vol', title: 'Son de cette télé, pour toi seul' }, sound, vol));
    return { row, powerBtn, select, vol };
  }
  let rows = [];
  function renderTv() {
    const tvs = box >= 0 ? room.channelTvs(box) : [];
    if (rows.length !== tvs.length) {
      rows = tvs.map((_, n) => tvRow(n));
      tvList.replaceChildren(...rows.map((r) => r.row));
    }
    tvList.classList.toggle('one', tvs.length === 1); // une seule télé : pas de numéro
    tvNone.classList.toggle('hidden', tvs.length > 0);
    tvs.forEach(({ channel }, n) => {
      const on = channel !== TV_OFF, { powerBtn, select, vol } = rows[n];
      vol.value = String(tv.volume(n));
      vol.setAttribute('aria-label', tvs.length > 1 ? `Son de la télé ${n + 1}` : 'Son de la télé');
      if (on) lastChannels[n] = channel;
      powerBtn.classList.toggle('on', on);
      powerBtn.setAttribute('aria-pressed', String(on));
      powerBtn.title = on ? 'Éteindre cette télé, pour tout le box' : 'Allumer cette télé, pour tout le box (son volume se règle juste dessous)';
      select.textContent = on ? channelName(channel) : 'Choisir une chaîne';
    });
    if (!muteHint && tvs.some((t) => t.channel !== TV_OFF) && tvs.every((t, n) => t.channel === TV_OFF || tv.volume(n) === 0)) {
      muteHint = true;
      notify('Le son de la télé est coupé : monte son curseur dans le panneau du box (B).');
    }
    tv.refresh();
  }

  // ---------- renommer ----------
  $('#boxRename').onsubmit = async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    input.blur();
    if (box < 0 || name === room.boxName(box)) return;
    const r = await api.boxName(box, name).catch(() => null);
    if (!r?.ok) { notify(r?.status === 403 ? 'Entre dans le box pour le renommer.' : 'Renommage refusé, réessaie dans un instant.'); input.value = room.boxName(box); }
  };

  // ---------- décoration ----------
  const themeSelect = $('#boxTheme');
  themeSelect.append(...BOX_THEMES.map(([value, text]) => el('option', { value, textContent: text })));
  themeSelect.onchange = async () => {
    themeSelect.blur();
    if (box < 0) return;
    const r = await api.boxTheme(box, themeSelect.value).catch(() => null);
    if (!r?.ok) { notify('Décor non changé : réessaie dans un instant.'); themeSelect.value = room.boxTheme(box); }
  };
  const themeLabel = (key) => BOX_THEMES.find(([k]) => k === key)?.[1] ?? key;

  // ---------- aménagement ----------
  const editor = createBoxEditor({ room, notify });
  $('#layoutBtn').onclick = () => { $('#layoutBtn').blur(); if (box >= 0) editor.open(box); };

  // ---------- ne pas déranger ----------
  const dndBtn = $('#dndBtn');
  function renderDnd() {
    const on = box >= 0 && room.boxDnd(box);
    dndBtn.classList.toggle('dnd', on);
    dndBtn.setAttribute('aria-pressed', String(on));
    dndBtn.title = on ? 'Le box est en « ne pas déranger » (voyant rouge à la porte) : clic pour le lever'
      : 'Allumer le voyant rouge à la porte, pour tout le monde (il s’éteint quand le box se vide)';
    $('#boxDndDot').classList.toggle('hidden', !on);
  }
  dndBtn.onclick = async () => {
    dndBtn.blur();
    if (box < 0) return;
    const on = !room.boxDnd(box);
    const r = await api.boxDnd(box, on).catch(() => null);
    if (!r?.ok) { notify('Réessaie dans un instant.'); return; }
    room.setBoxDnd(box, on); // tout de suite chez soi ; le serveur le diffuse aux autres
    renderDnd();
  };

  // ---------- partage d'écran ----------
  if (!screenSupported()) {
    shareBtn.disabled = true;
    shareBtn.title = 'Ce navigateur ne sait pas partager l’écran : utilise Chrome ou Edge récent.';
  }
  shareBtn.onclick = () => screens.toggle();
  // qualité de notre partage : avant de partager, ou en cours (appliquée tout de suite)
  const qualitySelect = $('#shareQuality');
  qualitySelect.append(...SCREEN_QUALITIES.map(([value, text]) => el('option', { value, textContent: text })));
  qualitySelect.value = screens.quality();
  qualitySelect.onchange = () => {
    qualitySelect.blur();
    screens.setQuality(qualitySelect.value);
    if (qualitySelect.value === 'max') notify('Qualité maximale : beaucoup de débit pour toi et pour le serveur, à réserver aux détails fins.');
  };
  $('#tvBtn').onclick = () => screens.open();

  function render() {
    const sharing = screens.isSharing();
    setIcon(shareBtn.querySelector('[data-icon]'), sharing ? 'screen-share-off' : 'screen-share');
    shareLabel.textContent = sharing ? 'Arrêter le partage' : 'Partager mon écran';
    shareBtn.classList.toggle('on', sharing);
    const names = [...(sharing ? ['Toi'] : []), ...screens.sharers().map((s) => s.name)];
    list.replaceChildren(...names.map((n) => el('li', {}, el('span', { className: 'dot' }), `${n} partage son écran`)));
    badge.textContent = String(names.length);
    badge.classList.toggle('hidden', !names.length);
  }

  /** Box où l'on est : le panneau n'apparaît que dedans. Appelé à chaque liste de participants. */
  function refreshBox() {
    const b = room.myBox();
    if (b === box) return;
    box = b;
    pod.classList.toggle('hidden', box < 0);
    renderDnd();
    renderTv();
    if (box >= 0) {
      if (room.boxDnd(box)) notify(`${room.boxName(box)} est en « ne pas déranger »`);
      label.textContent = room.boxName(box);
      themeSelect.value = room.boxTheme(box);
      if (document.activeElement !== input) input.value = room.boxName(box);
    } else screens.close();
  }
  setInterval(refreshBox, 250); // on peut entrer ou sortir sans que la liste des participants change
  render();

  return {
    start() { screens.start(); renderTv(); },
    stop() { screens.stop(); tv.stop(); editor.close(true); render(); },
    openScreens: () => screens.open(),
    /** Clic sur la télé de chaînes n : sa vue en grand (et la télé allumée si elle était éteinte). */
    openTv(n) {
      if (box < 0) return;
      if (channelOf(n) === TV_OFF) power(n);
      tv.open(n);
    },
    /**
     * Les chaînes d'un box ont changé : la télé tv (par n'importe qui), ou toutes (tv -1 : box vidé, télés ajoutées
     * ou enlevées).
     */
    tuned(b, n, channel, by, byId) {
      if (b === box) {
        renderTv();
        const which = room.channelTvs(b).length > 1 ? ` (télé ${n + 1})` : '';
        if (by && byId !== room.me.id) notify(channel === TV_OFF ? `${by} a éteint la télé${which}` : `${by} a mis ${channelName(channel)}${which}`);
      } else tv.refresh(); // cartons des télés de ce box, vues à travers les vitres
    },
    update(peers) {
      refreshBox();
      if (screens.update(peers)) render();
    },
    /** La décoration d'un box a changé (par n'importe qui). */
    themed(b, theme, by, byId) {
      if (b !== box) return;
      themeSelect.value = theme;
      if (byId !== room.me.id) notify(`${by} a changé le décor : ${themeLabel(theme)}`);
    },
    /** « Ne pas déranger » d'un box allumé ou éteint (par n'importe qui, ou parce que le box s'est vidé). */
    dnd(b, on, by, byId) {
      if (b !== box) return;
      renderDnd();
      if (by && byId !== room.me.id) notify(on ? `${by} a mis le box en « ne pas déranger »` : `${by} a levé le « ne pas déranger »`);
    },
    /** L'aménagement d'un box a changé (par n'importe qui). */
    layouted(b, by, byId) {
      editor.changed(b, by, byId);
      if (b === box) renderTv(); else tv.refresh(); // télés ajoutées, enlevées ou déplacées
      if (b === box && byId !== room.me.id && !editor.isOpen()) notify(`${by} a réaménagé le box`);
    },
    /** Un box a été renommé (par n'importe qui). */
    renamed(b, name, by, byId) {
      if (b !== box) return;
      label.textContent = name;
      if (document.activeElement !== input) input.value = name;
      if (byId !== room.me.id) notify(`${by} a renommé le box : ${name}`);
    },
  };
}
