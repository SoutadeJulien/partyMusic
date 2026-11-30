// Chat écrit, par salons (panneau « Chat », touche T) : n'importe qui peut créer, renommer ou supprimer
// un salon (« général » reste). Les messages sont gardés par le serveur ; à l'arrivée, on reçoit les derniers
// de chaque salon. Tout est affiché en texte (textContent) : aucun HTML venu d'un message n'est interprété.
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
 */
export function createChat({ pod, badge, myId, notify }) {
  const body = pod.querySelector('.pod-body');
  let channels = [];              // [{ id, name }]
  const messages = new Map();     // salon -> [message]
  const unread = new Map();       // salon -> nombre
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
  const composer = el('form', { className: 'row chat-composer' }, input, sendBtn);
  body.append(el('div', { className: 'row chat-head' }, tabs, addBtn, renameBtn, deleteBtn), form, list, composer);

  // ---------- rendu ----------
  const nameOf = (id) => channels.find((c) => c.id === id)?.name ?? '';
  const time = (at) => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  function renderTabs() {
    tabs.replaceChildren(...channels.map((c) => {
      const n = unread.get(c.id) || 0;
      const b = el('button', { type: 'button', role: 'tab', className: c.id === current ? 'on' : '', onclick: () => select(c.id) },
        `# ${c.name}`, ...(n ? [el('span', { className: 'badge', textContent: String(n) })] : []));
      b.setAttribute('aria-selected', String(c.id === current));
      return b;
    }));
    const fixed = current === CHAT_DEFAULT_CHANNEL;
    renameBtn.hidden = deleteBtn.hidden = fixed;
    const total = [...unread.values()].reduce((a, b) => a + b, 0);
    badge.textContent = total > 99 ? '99+' : String(total);
    badge.classList.toggle('hidden', !total);
  }
  function line(m) {
    const li = el('li', { className: m.authorId === myId() ? 'mine' : '' },
      el('div', { className: 'chat-meta' }, el('b', { textContent: m.author }), el('time', { textContent: time(m.at) })),
      el('div', { className: 'chat-text', textContent: m.text }));
    li.querySelector('time').dateTime = new Date(m.at).toISOString();
    return li;
  }
  function renderList() {
    const msgs = messages.get(current) || [];
    list.replaceChildren(...(msgs.length ? msgs.map(line) : [el('li', { className: 'muted chat-empty', textContent: `Aucun message dans # ${nameOf(current)}.` })]));
    list.scrollTop = list.scrollHeight;
  }
  const isOpen = () => pod.classList.contains('open');
  function select(id) {
    current = id;
    localStorage.setItem(KEY, String(id));
    if (isOpen()) unread.delete(id);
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
  input.addEventListener('input', autosize);
  input.addEventListener('keydown', (e) => {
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
  new MutationObserver(() => { if (isOpen()) { unread.delete(current); renderTabs(); list.scrollTop = list.scrollHeight; } })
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
      if (m.authorId !== myId() && !(isOpen() && m.channel === current)) unread.set(m.channel, (unread.get(m.channel) || 0) + 1);
      renderTabs();
      if (m.channel === current) renderList(); // on suit le fil (défile jusqu'au dernier message)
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
