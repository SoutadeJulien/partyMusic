// WebSocket minimal (RFC 6455) pour le relais audio et le partage d'écran : messages binaires.
// Un gros message peut arriver en plusieurs trames (fragmentation) : Chrome découpe ainsi les messages de plus
// de quelques dizaines de Ko (une image clé de partage d'écran), il faut les reconstituer.
import crypto from 'node:crypto';

const MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const MAX_FRAME = 16 * 1024; // par défaut (audio) ; le partage d'écran en accepte de plus grandes
const MAX_BUFFERED = 512 * 1024; // client trop lent : au-delà, on jette plutôt que d'accumuler du retard
const OP = { CONTINUATION: 0x0, TEXT: 0x1, BINARY: 0x2, CLOSE: 0x8, PING: 0x9, PONG: 0xa };

/** Trame serveur -> client (jamais masquée). */
export function encodeFrame(opcode, payload) {
  const len = payload.length;
  if (len > 0xffffffff) throw new RangeError('trame trop grande');
  let head;
  if (len < 126) head = Buffer.from([0x80 | opcode, len]);
  else if (len <= 0xffff) head = Buffer.from([0x80 | opcode, 126, len >> 8, len & 255]);
  else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeUInt32BE(len, 6); // les 4 premiers octets de la longueur sur 64 bits restent à 0
  }
  return Buffer.concat([head, payload]);
}

/**
 * Lit une trame client -> serveur au début de `buf`.
 * @returns {null | {error: true} | {fin: boolean, opcode: number, data: Buffer, size: number}}
 *   null : trame incomplète ; error : trame refusée (non masquée, trop grande, ou trame de contrôle fragmentée) ;
 *   fin : dernière trame du message (sinon, la suite arrive en trames de continuation).
 */
export function decodeFrame(buf, maxFrame = MAX_FRAME) {
  if (buf.length < 2) return null;
  const fin = buf[0] & 0x80, opcode = buf[0] & 0x0f, masked = buf[1] & 0x80;
  let len = buf[1] & 0x7f, off = 2;
  if (len === 127) {
    if (maxFrame <= 0xffff) return { error: true }; // trop gros pour de l'audio
    if (buf.length < 10) return null;
    if (buf.readUInt32BE(2) !== 0) return { error: true };
    len = buf.readUInt32BE(6);
    off = 10;
  } else if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2);
    off = 4;
  }
  if (!masked || len > maxFrame || (opcode >= 0x8 && !fin)) return { error: true };
  if (buf.length < off + 4 + len) return null;
  const mask = buf.subarray(off, off + 4);
  const data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
  for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
  return { fin: !!fin, opcode, data, size: off + 4 + len };
}

/** Termine la poignée de main : true si la connexion est passée en WebSocket. */
export function acceptUpgrade(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket') return false;
  const accept = crypto.createHash('sha1').update(key + MAGIC).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  return true;
}

/**
 * Sert une connexion WebSocket déjà acceptée.
 * @returns {{send(payload: Buffer): void, ping(): void, close(): void}}
 */
export function serveWebSocket(socket, { onMessage, onClose, maxFrame = MAX_FRAME, maxBuffered = MAX_BUFFERED }) {
  let buf = Buffer.alloc(0);
  let closed = false;
  let parts = null, partsLength = 0, partsOpcode = 0; // message fragmenté en cours de reconstitution
  const finish = () => { if (!closed) { closed = true; onClose(); } };
  const conn = {
    send(payload) {
      if (!closed && socket.writableLength < maxBuffered) socket.write(encodeFrame(OP.BINARY, payload));
    },
    ping() { if (!closed) socket.write(encodeFrame(OP.PING, Buffer.alloc(0))); },
    /** Octets en attente d'envoi vers ce client (lent ?). */
    buffered: () => socket.writableLength,
    close() {
      if (closed) return;
      socket.end(encodeFrame(OP.CLOSE, Buffer.alloc(0)));
      finish();
    },
  };
  socket.on('data', (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    for (;;) {
      const frame = decodeFrame(buf, maxFrame);
      if (!frame) return;
      if (frame.error) return conn.close();
      buf = buf.subarray(frame.size);
      const { fin, opcode, data } = frame;
      if (opcode === OP.CLOSE) return conn.close();
      if (opcode === OP.PING) { socket.write(encodeFrame(OP.PONG, data)); continue; } // permis entre deux fragments
      if (opcode >= 0x8) continue; // PONG
      if (opcode === OP.CONTINUATION) { // suite d'un message fragmenté
        if (!parts) return conn.close();
        parts.push(data);
        partsLength += data.length;
        if (partsLength > maxFrame) return conn.close(); // le message entier reste limité
        if (!fin) continue;
        const message = Buffer.concat(parts, partsLength);
        parts = null;
        if (partsOpcode === OP.BINARY) onMessage(message);
        continue;
      }
      if (parts) return conn.close(); // nouveau message avant la fin du précédent
      if (!fin) { parts = [data]; partsLength = data.length; partsOpcode = opcode; continue; }
      if (opcode === OP.BINARY) onMessage(data);
    }
  });
  socket.on('close', finish);
  socket.on('error', () => socket.destroy());
  return conn;
}
