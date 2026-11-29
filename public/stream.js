// Liaison audio avec le serveur (WebSocket) : envoie nos paquets Opus, reçoit ceux des autres.
// Paquet envoyé : [type][données Opus] ; paquet reçu : [type][id de l'émetteur sur 8 octets][données Opus].
// Types : AUDIO dans shared.js.
import { api } from './api.js';

const ID_BYTES = 8;
const MAX_BUFFERED = 256 * 1024; // au-delà, la connexion est encombrée : on saute des paquets

export function createStream({ onPacket, onState = () => {} }) {
  let ws = null;
  let wanted = false;
  let retry = 0;

  function connect() {
    if (!wanted) return;
    ws = new WebSocket(api.audioUrl());
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => onState(true);
    ws.onmessage = (e) => {
      const b = new Uint8Array(e.data);
      if (b.length <= 1 + ID_BYTES) return;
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
    /** Envoie un paquet ; abandonné si la connexion est encombrée (mieux vaut sauter que prendre du retard). */
    send(kind, bytes) {
      if (!ws || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > MAX_BUFFERED) return;
      const out = new Uint8Array(bytes.length + 1);
      out[0] = kind;
      out.set(bytes, 1);
      ws.send(out);
    },
  };
}
