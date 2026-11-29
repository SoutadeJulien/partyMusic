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

  pos: (x, y) => send('/api/pos', { x: Math.round(x), y: Math.round(y) }),
  dance: (d) => send('/api/dance', d),
  lights: (mode, color) => send('/api/lights', { mode, color }),
  /** Résout avec la réponse : 409 si le poste est déjà pris. */
  seat: (seat) => post('/api/seat', { seat }),
  board: (op) => send('/api/board', op),
  dj: (on) => send('/api/dj', { on }),
  nowPlaying: (title) => send('/api/nowplaying', { title }),
};
