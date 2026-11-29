// Liaison WebSocket avec le serveur : envoie nos paquets, reçoit ceux des autres.
// Paquet envoyé : [type][données] ; paquet reçu : [type][id de l'émetteur sur 8 octets][données].
// Deux liaisons : /api/audio (types AUDIO, shared.js) et /api/screen (types SCREEN, partage d'écran).
import { api } from './api.js';

const ID_BYTES = 8;
export function createStream({ url = api.audioUrl(), maxBuffered = 256 * 1024, onPacket, onState = () => {} }) {
  // au-delà de maxBuffered octets en attente, la connexion est encombrée : on saute des paquets
  let ws = null;
  let wanted = false;
  let retry = 0;

  function connect() {
    if (!wanted) return;
    ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => onState(true);
    ws.onmessage = (e) => {
      const b = new Uint8Array(e.data);
      if (b.length < 1 + ID_BYTES) return; // (un paquet peut n'avoir que l'identifiant : demande d'image clé)
      const id = Array.from(b.subarray(1, 1 + ID_BYTES), (x) => x.toString(16).padStart(2, '0')).join('');
      onPacket(b[0], id, b.subarray(1 + ID_BYTES));
    };
    ws.onclose = () => {
      onState(false);
      clearTimeout(retry);
      retry = setTimeout(connect, 2000); // reconnexion automatique
    };
  }

  return {
    start() { if (!wanted) { wanted = true; connect(); } },
    stop() { wanted = false; clearTimeout(retry); ws?.close(); ws = null; },
    /** Octets en attente d'envoi (la connexion est-elle encombrée ?). */
    buffered: () => (ws && ws.readyState === WebSocket.OPEN ? ws.bufferedAmount : Infinity),
    /** Envoie un paquet ; abandonné (false) si la connexion est encombrée : mieux vaut sauter que prendre du retard. */
    send(kind, bytes) {
      if (!ws || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > maxBuffered) return false;
      const out = new Uint8Array(bytes.length + 1);
      out[0] = kind;
      out.set(bytes, 1);
      ws.send(out);
      return true;
    },
  };
}
