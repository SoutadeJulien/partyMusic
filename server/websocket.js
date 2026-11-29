// WebSocket minimal (RFC 6455) pour le relais audio : uniquement de petits messages binaires
// non fragmentés, comme en envoient les navigateurs. Aucune dépendance.
import crypto from 'node:crypto';

const MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const MAX_FRAME = 16 * 1024;
const MAX_BUFFERED = 512 * 1024; // client trop lent : au-delà, on jette l'audio plutôt que d'accumuler du retard
const OP = { BINARY: 0x2, CLOSE: 0x8, PING: 0x9, PONG: 0xa };

/** Trame serveur -> client (jamais masquée). */
export function encodeFrame(opcode, payload) {
  const len = payload.length;
  if (len > 0xffff) throw new RangeError('trame trop grande');
  const head = len < 126 ? Buffer.from([0x80 | opcode, len]) : Buffer.from([0x80 | opcode, 126, len >> 8, len & 255]);
  return Buffer.concat([head, payload]);
}

/**
 * Lit une trame client -> serveur au début de `buf`.
 * @returns {null | {error: true} | {opcode: number, data: Buffer, size: number}}
 *   null : trame incomplète ; error : trame refusée (fragmentée, non masquée ou trop grande).
 */
export function decodeFrame(buf) {
  if (buf.length < 2) return null;
  const fin = buf[0] & 0x80, opcode = buf[0] & 0x0f, masked = buf[1] & 0x80;
  let len = buf[1] & 0x7f, off = 2;
  if (len === 127) return { error: true }; // trop gros pour de l'audio
  if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2);
    off = 4;
  }
  if (!fin || !masked || len > MAX_FRAME) return { error: true };
  if (buf.length < off + 4 + len) return null;
  const mask = buf.subarray(off, off + 4);
  const data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
  for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
  return { opcode, data, size: off + 4 + len };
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
export function serveWebSocket(socket, { onMessage, onClose }) {
  let buf = Buffer.alloc(0);
  let closed = false;
  const finish = () => { if (!closed) { closed = true; onClose(); } };
  const conn = {
    send(payload) {
      if (!closed && socket.writableLength < MAX_BUFFERED) socket.write(encodeFrame(OP.BINARY, payload));
    },
    ping() { if (!closed) socket.write(encodeFrame(OP.PING, Buffer.alloc(0))); },
    close() {
      if (closed) return;
      socket.end(encodeFrame(OP.CLOSE, Buffer.alloc(0)));
      finish();
    },
  };
  socket.on('data', (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    for (;;) {
      const frame = decodeFrame(buf);
      if (!frame) return;
      if (frame.error) return conn.close();
      buf = buf.subarray(frame.size);
      if (frame.opcode === OP.CLOSE) return conn.close();
      if (frame.opcode === OP.PING) socket.write(encodeFrame(OP.PONG, frame.data));
      else if (frame.opcode === OP.BINARY) onMessage(frame.data);
    }
  });
  socket.on('close', finish);
  socket.on('error', () => socket.destroy());
  return conn;
}
