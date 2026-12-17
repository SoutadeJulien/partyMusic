// Périphériques audio (Réglages → Son) : le micro utilisé et la sortie (casque, haut-parleurs), mémorisés.
// La sortie s'applique au contexte audio de la page (AudioContext.setSinkId) : musique, voix, écrans, DJ, sons.
// Les noms des appareils ne sont donnés par le navigateur qu'une fois le micro autorisé : avant, « Micro 1 »…
const KEYS = { audioinput: 'pm_mic_device', audiooutput: 'pm_out_device' };

/** Appareil choisi ('' : celui du système). */
export const savedDevice = (kind) => localStorage.getItem(KEYS[kind]) ?? '';
export const saveDevice = (kind, id) => (id ? localStorage.setItem(KEYS[kind], id) : localStorage.removeItem(KEYS[kind]));

/** Le navigateur sait-il changer la sortie du son ? */
export const outputSelectable = () => typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;

/**
 * Micro virtuel d'un logiciel qui traite déjà la voix (noiseCanceller et tout ce qui passe par VB-CABLE,
 * Voicemeeter, NVIDIA Broadcast, Krisp) ? Il est alors envoyé tel quel, quel que soit le mode choisi :
 * l'annulation d'écho du navigateur prend pour référence la musique de la salle, qui n'est pas dans ce
 * micro, et coupe des morceaux de mots (mesuré : ~10 % de la parole perdue).
 */
export const isProcessedMic = (label) => /\bcable\b|vb-audio|voicemeeter|nvidia broadcast|krisp/i.test(label);

/** Appareils d'un type : [{ id, label }] (sans « default » / « communications », doublons du système). */
export async function listDevices(kind) {
  const all = await navigator.mediaDevices?.enumerateDevices?.().catch(() => []) ?? [];
  const base = kind === 'audioinput' ? 'Micro' : 'Sortie';
  return all.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
    .map((d, i) => ({ id: d.deviceId, label: d.label || `${base} ${i + 1}` }));
}

/**
 * Menu d'un type d'appareil, tenu à jour (branchement, autorisation du micro).
 * @param {HTMLSelectElement} select
 * @param {'audioinput'|'audiooutput'} kind
 * @param {(id: string) => void} onChange  '' : celui du système
 */
export function deviceMenu(select, kind, onChange) {
  async function fill() {
    const list = await listDevices(kind);
    const current = savedDevice(kind);
    const opts = [['', kind === 'audioinput' ? 'Celui du système' : 'Celle du système'], ...list.map((d) => [d.id, d.label])];
    // appareil choisi mais débranché : on le garde dans la liste, marqué absent
    if (current && !list.some((d) => d.id === current)) opts.push([current, 'Appareil choisi (débranché)']);
    select.replaceChildren(...opts.map(([value, label]) => Object.assign(document.createElement('option'), { value, textContent: label, selected: value === current })));
  }
  select.onchange = () => {
    saveDevice(kind, select.value);
    select.blur();
    onChange(select.value);
  };
  navigator.mediaDevices?.addEventListener?.('devicechange', fill);
  fill();
  return { refresh: fill };
}
