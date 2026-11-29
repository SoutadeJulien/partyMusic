// Liaison audio avec le serveur (WebSocket) : envoie nos paquets Opus, reçoit ceux des autres.
// Paquet reçu : [type][id de l'émetteur sur 8 octets][données Opus].

export const MUSIC = 1, VOICE = 2;

export function createStream({ onPacket, onState = () => {} }) {
  let ws = null;
  let wanted = false;
  let retry = 0;

  function connect() {
    if (!wanted) return;
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/audio`;
    ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => onState(true);
    ws.onmessage = (e) => {
      const b = new Uint8Array(e.data);
      if (b.length < 10) return;
      const id = Array.from(b.subarray(1, 9), (x) => x.toString(16).padStart(2, '0')).join('');
      onPacket(b[0], id, b.subarray(9));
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
      if (!ws || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > 256 * 1024) return;
      const out = new Uint8Array(bytes.length + 1);
      out[0] = kind;
      out.set(bytes, 1);
      ws.send(out);
    },
  };
}
