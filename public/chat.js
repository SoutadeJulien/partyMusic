// Chat écrit, par salons (panneau « Chat », touche T) : n'importe qui peut créer, renommer ou supprimer
// un salon (« général » reste). Les messages sont gardés par le serveur ; à l'arrivée, on reçoit les derniers
// de chaque salon. Tout est affiché en texte (textContent) : aucun HTML venu d'un message n'est interprété.
// Mentions : « @ » propose les présents (et @tous) ; une mention de soi est surlignée, sonne et se compte à part.
// Les autres messages, s'ils ne sont pas déjà sous les yeux, font un petit son plus discret (onMessage).
// Chat replié : chaque nouveau message d'un autre s'affiche quelques secondes en bulle au-dessus de la pastille.
import { el, setIcon, shortcutsBlocked } from './common.js';
import { api } from './api.js';
import { CHAT_TEXT_MAX, CHAT_CHANNEL_MAX, CHAT_DEFAULT_CHANNEL } from './shared.js';

const KEY = 'pm_chat_channel';
const ERRORS = {
  full: 'Trop de salons : supprimes-en un d’abord.',
  slow: 'Doucement : réessaie dans quelques secondes.',
  default: '« général » ne peut être ni renommé ni supprimé.',
  unknown: 'Ce salon n’existe plus.',
};

/**
 * @param {object} o
 * @param {HTMLElement} o.pod      le panneau (section.pod)
 * @param {HTMLElement} o.badge    pastille des messages non lus (dans l'en-tête)
 * @param {() => string} o.myId
 * @param {(msg: string) => void} o.notify
 * @param {(m: object, channelName: string) => void} [o.onMention]  quelqu'un nous a mentionné (son, message bref)
 * @param {(m: object) => void} [o.onMessage]  message d'un autre, sans mention de soi, pas sous les yeux (son discret)
 */
export function createChat({ pod, badge, myId, notify, onMention = () => {}, onMessage = () => {} }) {
  const body = pod.querySelector('.pod-body');
  let channels = [];              // [{ id, name }]
  const messages = new Map();     // salon -> [message]
  const unread = new Map();       // salon -> nombre
  const mentions = new Map();     // salon -> mentions de soi non lues
  let people = [];                // prénoms des présents (nous compris)
  let myName = '';
  let current = Number(localStorage.getItem(KEY)) || CHAT_DEFAULT_CHANNEL;

  // ---------- interface ----------
  const iconBtn = (icon, title, onclick) => {
    const b = el('button', { type: 'button', className: 'icon-btn', title, onclick }, el('span', {}));
    setIcon(b.firstChild, icon);
    b.setAttribute('aria-label', title);
    return b;
  };
  const tabs = el('div', { className: 'chat-tabs', role: 'tablist' });
  const addBtn = iconBtn('plus', 'Nouveau salon', () => openForm('create'));
  const renameBtn = iconBtn('pencil', 'Renommer ce salon', () => openForm('rename'));
  const deleteBtn = iconBtn('trash-2', 'Supprimer ce salon (et ses messages)', removeChannel);
  const formInput = el('input', { type: 'text', maxLength: CHAT_CHANNEL_MAX, placeholder: 'Nom du salon', autocomplete: 'off' });
  const form = el('form', { className: 'row chat-form hidden' }, formInput,
    el('button', { type: 'submit', textContent: 'OK' }), el('button', { type: 'button', textContent: 'Annuler', onclick: () => closeForm() }));
  form.setAttribute('aria-label', 'Nom du salon');
  const list = el('ol', { className: 'chat-list' });
  list.setAttribute('aria-live', 'polite');
  const input = el('textarea', { rows: 1, maxLength: CHAT_TEXT_MAX, placeholder: 'Écrire un message… (Entrée pour envoyer)' });
  input.setAttribute('aria-label', 'Message');
  const sendBtn = iconBtn('send', 'Envoyer (Entrée)', () => submit());
  const suggest = el('ul', { className: 'chat-suggest hidden', role: 'listbox' });
  suggest.setAttribute('aria-label', 'Mentionner');
  const composer = el('form', { className: 'row chat-composer' }, input, sendBtn);
  body.append(el('div', { className: 'row chat-head' }, tabs, addBtn, renameBtn, deleteBtn), form, list, suggest, composer);

  // ---------- bulle d'aperçu (chat replié) ----------
  const PEEK_MS = 4000;
  const peek = el('button', { type: 'button', className: 'chat-peek', tabIndex: -1 });
  pod.before(peek);
  let peekChannel = null, peekTimer = 0;
  function showPeek(m) {
    peekChannel = m.channel;
    peek.classList.toggle('mentioned', mentionsMe(m.text));
    peek.title = `Ouvrir # ${nameOf(m.channel)}`;
    peek.replaceChildren(el('div', { className: 'chat-meta' }, el('b', { textContent: m.author }), el('span', { textContent: `# ${nameOf(m.channel)}` })), richText(m.text));
    peek.classList.add('on');
    clearTimeout(peekTimer);
    peekTimer = setTimeout(hidePeek, PEEK_MS);
  }
  function hidePeek() { clearTimeout(peekTimer); peek.classList.remove('on'); }
  peek.onclick = () => {
    const id = peekChannel;
    hidePeek();
    if (!isOpen()) pod.querySelector('.pod-head').click(); // ouvre comme un clic sur la pastille (état mémorisé, panels.js)
    if (id !== null && channels.some((c) => c.id === id)) select(id);
    input.focus();
  };

  // ---------- mentions ----------
  const EVERYONE = 'tous';
  const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const lower = (t) => t.toLocaleLowerCase('fr');
  /** « @Prénom » suivi d'autre chose qu'une lettre ou un chiffre (« @Jo » ne mentionne pas « Joël »). */
  const mentionRe = (names) => new RegExp(`@(${names.map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  const mentionsMe = (text) => !!myName && mentionRe([myName, EVERYONE]).test(text);
  /** Prénoms reconnaissables dans les messages : présents et auteurs déjà vus, les plus longs d'abord (« Jean Marc » avant « Jean »). */
  function knownNames() {
    const set = new Map();
    for (const n of [...people, ...[...messages.values()].flat().map((m) => m.author), EVERYONE]) set.set(lower(n), n);
    return [...set.values()].sort((a, b) => b.length - a.length);
  }
  /** Texte d'un message, mentions mises en valeur (nœuds texte et span, jamais de HTML). */
  let nameRe = null; // recalculée à chaque rendu de la liste (présents et auteurs changent)
  function richText(text) {
    const div = el('div', { className: 'chat-text' });
    const re = nameRe ?? mentionRe(knownNames());
    re.lastIndex = 0;
    let last = 0;
    for (const m of text.matchAll(re)) {
      if (m.index > last) div.append(text.slice(last, m.index));
      const who = m[1];
      const me = lower(who) === lower(myName) || lower(who) === EVERYONE;
      div.append(el('span', { className: `mention${me ? ' me' : ''}`, textContent: m[0] }));
      last = m.index + m[0].length;
    }
    if (last < text.length) div.append(text.slice(last));
    return div;
  }

  // ---------- rendu ----------
  const nameOf = (id) => channels.find((c) => c.id === id)?.name ?? '';
  const time = (at) => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  function renderTabs() {
    tabs.replaceChildren(...channels.map((c) => {
      const n = unread.get(c.id) || 0, at = mentions.get(c.id) || 0;
      const b = el('button', { type: 'button', role: 'tab', className: c.id === current ? 'on' : '', onclick: () => select(c.id) },
        `# ${c.name}`, ...(n ? [el('span', { className: `badge${at ? ' mention' : ''}`, textContent: at ? `@${at}` : String(n) })] : []));
      b.setAttribute('aria-selected', String(c.id === current));
      return b;
    }));
    const fixed = current === CHAT_DEFAULT_CHANNEL;
    renameBtn.hidden = deleteBtn.hidden = fixed;
    const total = [...unread.values()].reduce((a, b) => a + b, 0);
    const totalAt = [...mentions.values()].reduce((a, b) => a + b, 0);
    badge.textContent = totalAt ? `@${totalAt}` : total > 99 ? '99+' : String(total);
    badge.classList.toggle('hidden', !total);
    badge.classList.toggle('mention', !!totalAt);
  }
  function line(m) {
    const mine = m.authorId === myId();
    const li = el('li', { className: mine ? 'mine' : !mine && mentionsMe(m.text) ? 'mentioned' : '' },
      el('div', { className: 'chat-meta' }, el('b', { textContent: m.author }), el('time', { textContent: time(m.at) })),
      richText(m.text));
    li.querySelector('time').dateTime = new Date(m.at).toISOString();
    return li;
  }
  function renderList() {
    const msgs = messages.get(current) || [];
    nameRe = mentionRe(knownNames());
    list.replaceChildren(...(msgs.length ? msgs.map(line) : [el('li', { className: 'muted chat-empty', textContent: `Aucun message dans # ${nameOf(current)}.` })]));
    list.scrollTop = list.scrollHeight;
  }
  const isOpen = () => pod.classList.contains('open');
  function select(id) {
    current = id;
    localStorage.setItem(KEY, String(id));
    if (isOpen()) { unread.delete(id); mentions.delete(id); }
    closeForm();
    renderTabs();
    renderList();
  }

  // ---------- envoi ----------
  async function submit() {
    const text = input.value.trim();
    if (!text) return;
    const r = await api.chat(current, text).catch(() => null);
    if (r?.status === 204) { input.value = ''; autosize(); return; }
    notify(r?.status === 429 ? ERRORS.slow : 'Message non envoyé.');
  }
  composer.onsubmit = (e) => { e.preventDefault(); submit(); };
  const autosize = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 120)}px`; };
  input.addEventListener('input', () => { autosize(); updateSuggest(); });
  input.addEventListener('click', updateSuggest);
  input.addEventListener('blur', () => setTimeout(closeSuggest, 150));

  // « @ » : liste des présents (et @tous) qui commencent par ce qui est tapé ; flèches, Entrée ou Tab pour choisir
  let choices = [], picked = 0, at = null; // at : { start, end } de « @texte » dans la zone de saisie
  function updateSuggest() {
    const before = input.value.slice(0, input.selectionStart);
    const m = /(^|\s)@([^\s@]{0,24})$/u.exec(before);
    if (!m) { closeSuggest(); return; }
    const typed = lower(m[2]);
    const others = people.filter((n) => lower(n) !== lower(myName));
    choices = [...others, EVERYONE].filter((n) => lower(n).startsWith(typed)).slice(0, 8);
    if (!choices.length) { closeSuggest(); return; }
    at = { start: before.length - m[2].length - 1, end: input.selectionStart };
    picked = Math.min(picked, choices.length - 1);
    suggest.replaceChildren(...choices.map((n, i) => {
      const li = el('li', { role: 'option', className: i === picked ? 'on' : '', textContent: n === EVERYONE ? '@tous (toute la salle)' : `@${n}` });
      li.setAttribute('aria-selected', String(i === picked));
      li.addEventListener('pointerdown', (e) => { e.preventDefault(); pick(i); }); // garde le curseur dans la zone de saisie
      return li;
    }));
    suggest.classList.remove('hidden');
  }
  function closeSuggest() { choices = []; picked = 0; at = null; suggest.classList.add('hidden'); }
  function pick(i) {
    const name = choices[i];
    if (!name || !at) return;
    const insert = `@${name} `;
    input.value = input.value.slice(0, at.start) + insert + input.value.slice(at.end);
    const caret = at.start + insert.length;
    input.setSelectionRange(caret, caret);
    closeSuggest();
    autosize();
    input.focus();
  }
  input.addEventListener('keydown', (e) => {
    if (choices.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        picked = (picked + (e.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length;
        updateSuggest();
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) { e.preventDefault(); pick(picked); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSuggest(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } // Maj+Entrée : nouvelle ligne
    if (e.key === 'Escape') { input.blur(); e.stopPropagation(); }
  });

  // ---------- salons ----------
  let formMode = null;
  let wantNew = false; // on vient de créer un salon : on y entre dès qu'il arrive
  function openForm(mode) {
    formMode = mode;
    formInput.value = mode === 'rename' ? nameOf(current) : '';
    form.classList.remove('hidden');
    formInput.focus();
    formInput.select();
  }
  function closeForm() { formMode = null; form.classList.add('hidden'); }
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = formInput.value.trim();
    if (!name) return;
    const creating = formMode !== 'rename';
    wantNew = creating;
    const r = await api.channel(creating ? { op: 'create', name } : { op: 'rename', id: current, name }).catch(() => null);
    if (r?.status === 204) { closeForm(); input.focus(); return; }
    wantNew = false;
    notify(ERRORS[(await r?.json().catch(() => ({})))?.error] ?? 'Action refusée.');
  };
  formInput.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeForm(); e.stopPropagation(); } });
  async function removeChannel() {
    if (!confirm(`Supprimer le salon « ${nameOf(current)} » et tous ses messages, pour tout le monde ?`)) return;
    const r = await api.channel({ op: 'delete', id: current }).catch(() => null);
    if (r?.status !== 204) notify(ERRORS[(await r?.json().catch(() => ({})))?.error] ?? 'Suppression refusée.');
  }

  // touche T : ouvre le chat et place le curseur dans la zone de saisie
  addEventListener('keydown', (e) => {
    if (e.code !== 'KeyT' || e.repeat || shortcutsBlocked(e) || !pod.offsetParent) return;
    e.preventDefault();
    setTimeout(() => input.focus()); // après l'ouverture du panneau (panels.js)
  });
  // panneau ouvert : le salon affiché est lu
  new MutationObserver(() => { if (isOpen()) { hidePeek(); unread.delete(current); mentions.delete(current); renderTabs(); list.scrollTop = list.scrollHeight; } })
    .observe(pod, { attributes: true, attributeFilter: ['class'] });

  return {
    /** État complet à l'arrivée (événement welcome). */
    setAll({ channels: chs = [], messages: msgs = [] } = {}) {
      channels = chs;
      messages.clear();
      for (const m of msgs) {
        if (!messages.has(m.channel)) messages.set(m.channel, []);
        messages.get(m.channel).push(m);
      }
      unread.clear();
      if (!channels.some((c) => c.id === current)) current = CHAT_DEFAULT_CHANNEL;
      renderTabs();
      renderList();
    },
    /** Nouveau message (événement chat). */
    receive(m) {
      if (!messages.has(m.channel)) messages.set(m.channel, []);
      const arr = messages.get(m.channel);
      arr.push(m);
      if (arr.length > 300) arr.splice(0, arr.length - 300);
      const seen = isOpen() && m.channel === current && document.hasFocus();
      if (m.authorId !== myId() && !(isOpen() && m.channel === current)) unread.set(m.channel, (unread.get(m.channel) || 0) + 1);
      if (m.authorId !== myId() && mentionsMe(m.text)) {
        if (!(isOpen() && m.channel === current)) mentions.set(m.channel, (mentions.get(m.channel) || 0) + 1);
        if (!seen) onMention(m, nameOf(m.channel));
      } else if (m.authorId !== myId() && !seen) onMessage(m);
      if (m.authorId !== myId() && !isOpen()) showPeek(m);
      renderTabs();
      if (m.channel === current) renderList(); // on suit le fil (défile jusqu'au dernier message)
    },
    /** Présents (événement peers) : pour proposer et reconnaître les mentions. */
    setPeople(list) {
      const names = list.map((p) => p.name);
      const me = list.find((p) => p.id === myId())?.name ?? myName;
      if (names.join('\n') === people.join('\n') && me === myName) return;
      const meChanged = me !== myName;
      people = names;
      myName = me;
      if (meChanged) renderList(); // nos mentions surlignées dans l'historique
    },
    /** Salons créés, renommés, supprimés (événement channels). */
    setChannels({ channels: chs, op, id, by }) {
      channels = chs;
      if (op === 'create' && wantNew) { // notre salon : le plus récent
        wantNew = false;
        current = Math.max(...chs.map((c) => c.id));
        localStorage.setItem(KEY, String(current));
      }
      if (op === 'delete') {
        messages.delete(id);
        unread.delete(id);
        if (current === id) { current = CHAT_DEFAULT_CHANNEL; notify(`${by} a supprimé le salon où tu étais.`); }
      }
      renderTabs();
      renderList();
    },
  };
}
