// Appels au serveur : toutes les routes HTTP du client sont ici (le protocole est décrit dans server/routes.js).
// Les envois sont faits en série : l'ordre est garanti (un trait du tableau arrive avant le « tout effacer » qui suit).

let queue = Promise.resolve();
function post(url, body) {
  const p = queue.then(() => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
  }));
  queue = p.catch(() => {});
  return p;
}
/** Envoi « fire and forget » : une erreur réseau est sans conséquence (l'état sera renvoyé). */
const send = (url, body) => { post(url, body).catch(() => {}); };

export const api = {
  /** Session encore valide ? (réponse 401 sinon) */
  me: () => fetch('/api/me', { credentials: 'same-origin' }),
  join: (name, code) => post('/api/join', { name, code }),
  leave: () => post('/api/leave', {}),
  events: () => new EventSource('/api/events'),
  audioUrl: () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/audio`,
  screenUrl: () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/screen`,

  pos: (x, y) => send('/api/pos', { x: Math.round(x), y: Math.round(y) }),
  dance: (d) => send('/api/dance', d),
  emote: (emote) => send('/api/emote', { emote }),
  lights: (mode, color) => send('/api/lights', { mode, color }),
  /** Résout avec la réponse : 409 si le poste est déjà pris. */
  seat: (seat) => post('/api/seat', { seat }),
  board: (op) => send('/api/board', op),
  dj: (on) => send('/api/dj', { on }),
  nowPlaying: (title) => send('/api/nowplaying', { title }),
  /** Résout avec la réponse : 403 si l'on n'est pas dans ce box. */
  boxName: (box, name) => post('/api/boxname', { box, name }),
  /** Résout avec la réponse : 403 si l'on n'est pas dans ce box (ou trop vite). */
  boxTheme: (box, theme) => post('/api/boxtheme', { box, theme }),
  boxLayout: (box, layout) => post('/api/boxlayout', { box, layout }),
  boxDnd: (box, on) => post('/api/boxdnd', { box, on }),
  /** Chaîne de la télé tv du box (TV_OFF : éteinte). Résout avec la réponse : 403 hors du box, télé inconnue ou trop vite. */
  boxTv: (box, tv, channel) => post('/api/boxtv', { box, tv, channel }),
  /** Résout avec la réponse : 409 { error: 'box' | 'full' } si refusé. Rappelé pour changer de qualité. */
  screen: (on, quality) => post('/api/screen', quality ? { on, quality } : { on }),
  /** Micro ouvert, son coupé : montrés aux autres au-dessus de la tête. */
  voiceState: (mic, deaf) => send('/api/voicestate', { mic, deaf }),
  /** Son personnage (null : celui tiré du prénom). Résout avec la réponse. */
  look: (look) => post('/api/look', { look }),
  /** Message de chat. Résout avec la réponse : 429 si trop rapide. */
  chat: (channel, text) => post('/api/chat', { channel, text }),
  /** Appareils rattachés : { enabled, devices }. */
  devices: () => fetch('/api/devices', { credentials: 'same-origin' }),
  /** { op: 'invite' } -> { token } | { op: 'remove', id }. Résout avec la réponse. */
  device: (op) => post('/api/devices', op),
  /** Salons : { op: 'create', name } | { op: 'rename', id, name } | { op: 'delete', id }. Résout avec la réponse. */
  channel: (op) => post('/api/channel', op),
};
