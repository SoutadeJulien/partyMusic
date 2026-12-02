// Réglages → Accès : appareils rattachés (ils passent la liste blanche d'IP quelle que soit leur adresse) et liens
// d'invitation pour en rattacher un nouveau (réservé à l'administrateur : adresse de la liste, ou appareil rattaché
// par elle). Voir server/devices.js.
import { $, el, setIcon } from './common.js';
import { api } from './api.js';

const DAY = 86_400_000;
const when = (t) => {
  const days = Math.floor((Date.now() - t) / DAY);
  return days <= 0 ? 'aujourd’hui' : days === 1 ? 'hier' : `il y a ${days} jours`;
};

export function initAccess({ notify }) {
  const note = $('#accessNote'), list = $('#deviceList'), inviteBtn = $('#inviteBtn');
  const box = $('#inviteLink'), url = $('#inviteUrl');

  async function refresh() {
    const r = await api.devices().catch(() => null);
    if (!r?.ok) return;
    const { enabled, admin, devices } = await r.json();
    inviteBtn.hidden = !admin;
    if (!admin) box.hidden = true;
    if (!enabled) {
      note.textContent = 'Pas de liste blanche d’adresses IP : tout le monde voit déjà la page de connexion (le code reste demandé).';
      list.replaceChildren();
      return;
    }
    if (!admin) {
      note.textContent = 'Ce navigateur est rattaché : il ouvre partyMusic même quand ton adresse IP change. '
        + 'Les invitations se font depuis l’appareil de l’administrateur.';
      list.replaceChildren();
      return;
    }
    note.textContent = 'Un appareil rattaché ouvre partyMusic même quand son adresse IP change. '
      + 'Il l’est de lui-même en se connectant depuis une adresse autorisée ; sinon, envoie-lui un lien d’invitation.';
    list.replaceChildren(...devices.map((d) => {
      const remove = el('button', { type: 'button', className: 'icon-btn', title: 'Retirer cet appareil' }, el('span'));
      setIcon(remove.firstChild, 'trash-2');
      remove.onclick = async () => {
        if (d.mine && !confirm('C’est cet appareil : il ne pourra plus ouvrir partyMusic hors d’une adresse autorisée. Le retirer ?')) return;
        await api.device({ op: 'remove', id: d.id }).catch(() => {});
        refresh();
      };
      const via = d.via === 'IP' ? 'adresse autorisée' : `invité par ${d.via}`;
      return el('li', {}, el('span', {}, `${d.label}${d.mine ? ' (cet appareil)' : ''} `,
        el('small', {}, `${via} · vu ${when(d.seen)}`)), remove);
    }));
  }

  inviteBtn.onclick = async () => {
    const r = await api.device({ op: 'invite' }).catch(() => null);
    if (!r?.ok) return notify(r?.status === 429 ? 'Trop de liens en attente : réessaie dans un quart d’heure.' : 'Lien impossible à créer.');
    const { token } = await r.json();
    url.value = `${location.origin}/rattacher?t=${token}`;
    box.hidden = false;
    notify('Lien créé : valable 15 min, pour un seul appareil. Le code d’accès restera demandé.');
  };
  $('#inviteCopy').onclick = async () => {
    await navigator.clipboard.writeText(url.value).then(() => notify('Lien copié.'), () => url.select());
  };
  // relu à l'ouverture de l'onglet ou du panneau (la liste change quand d'autres rattachent ou retirent)
  document.querySelector('#podSettings [data-tab="access"][role="tab"]').addEventListener('click', refresh);
  document.querySelector('#podSettings .pod-head').addEventListener('click', refresh);
  refresh();
}
