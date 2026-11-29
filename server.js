// partyMusic — serveur web + relais audio. Aucune dépendance externe.
//
// Ce que le serveur expose, et rien d'autre :
//   - quelques fichiers statiques listés explicitement (pas de navigation dans le disque) ;
//   - une API JSON + un flux d'événements (SSE) pour l'état partagé de la salle ;
//   - un WebSocket /api/audio qui relaie l'audio compressé (Opus) : la musique du DJ vers tout
//     le monde, la voix de chacun vers les personnes assez proches pour l'entendre.
// N'importe quel participant peut devenir DJ : le dernier qui lance sa musique prend la main.
//
// Deux modes :
//   - local (par défaut) : HTTPS avec certificat auto-signé ;
//   - hébergé (AlwaysData…) : activé quand l'hébergeur fournit la variable IP (ou HOSTED=1).
//     Le serveur parle HTTP derrière le proxy HTTPS de l'hébergeur et lit la vraie IP des
//     visiteurs dans X-Forwarded-For.

import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const CERT_DIR = path.join(ROOT, 'certs');
const PORT = Number(process.env.PORT) || 8443;
const HOSTED = !!process.env.IP || process.env.HOSTED === '1';
const ACCESS_CODE = normalizeCode(process.env.PARTY_CODE || makeCode());
const MAX_LISTENERS = 50;
const WORLD = 1000;  // le club fait WORLD x WORLD unités
const MAX_X = 2750;  // + l'open space à l'est
const VOICE_RANGE = 620; // au-delà, une voix est inaudible : inutile de l'envoyer
const BOARD_COLORS = ['#111111', '#e63946', '#1d4ed8', '#15803d', '#f59e0b', '#fbfbf8'];
const BOARD_MAX_ITEMS = 4000;
const DANCE_STYLES = ['none', 'bounce', 'sway', 'handsup', 'robot', 'chicken', 'disco', 'helico'];
const LIGHT_MODES = ['off', 'glow', 'disco', 'lasers', 'rainbow'];
const MAX_SEATS = 50;

// ---------- utilitaires ----------

function makeCode() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 8; i++) s += alphabet[crypto.randomInt(alphabet.length)];
  return s;
}
function normalizeCode(c) {
  return String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
function prettyCode(c) {
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}
const sha256 = (s) => crypto.createHash('sha256').update(s).digest();
const ACCESS_HASH = sha256(ACCESS_CODE);
const codeMatches = (c) => crypto.timingSafeEqual(sha256(normalizeCode(c)), ACCESS_HASH);

function lanIPv4s() {
  return Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
}

// Adresse du visiteur : derrière le proxy de l'hébergeur, c'est la dernière entrée de X-Forwarded-For.
function clientIp(req) {
  if (HOSTED) {
    const chain = String(req.headers['x-forwarded-for'] || '').split(',').map((v) => v.trim()).filter(Boolean);
    if (chain.length) return chain[chain.length - 1];
  }
  return String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

function cleanName(n) {
  const s = String(n ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 24);
  return s || 'Anonyme';
}

// ---------- certificat TLS auto-signé (mode local) ----------

function ensureCert() {
  const keyFile = path.join(CERT_DIR, 'key.pem');
  const certFile = path.join(CERT_DIR, 'cert.pem');
  if (!fs.existsSync(keyFile) || !fs.existsSync(certFile)) {
    fs.mkdirSync(CERT_DIR, { recursive: true });
    const san = ['DNS:localhost', 'IP:127.0.0.1', ...lanIPv4s().map((ip) => `IP:${ip}`)];
    if (/^[A-Za-z0-9-]+$/.test(os.hostname())) san.push(`DNS:${os.hostname()}`);
    const args = [
      'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
      '-days', '825', '-keyout', keyFile, '-out', certFile,
      '-subj', '/CN=partyMusic', '-addext', `subjectAltName=${san.join(',')}`,
    ];
    const bins = ['openssl', 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe', 'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe'];
    const ok = bins.some((bin) => {
      try { execFileSync(bin, args, { stdio: 'ignore' }); return true; } catch { return false; }
    });
    if (!ok) {
      console.error('Impossible de générer le certificat : openssl introuvable.');
      console.error(`Installez Git pour Windows, ou placez key.pem et cert.pem dans ${CERT_DIR}`);
      process.exit(1);
    }
    console.log('Certificat TLS généré dans', CERT_DIR);
  }
  const cert = fs.readFileSync(certFile);
  return { key: fs.readFileSync(keyFile), cert, fingerprint: new crypto.X509Certificate(cert).fingerprint256 };
}

// ---------- réponses HTTP ----------

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; " +
    "img-src 'self' data:; media-src 'self' blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(), display-capture=(self)',
  'Cache-Control': 'no-store',
  ...(HOSTED && { 'Strict-Transport-Security': 'max-age=31536000' }),
};

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

function readJson(req, limit = 32 * 1024) {
  return new Promise((resolve, reject) => {
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return reject(new Error('content-type'));
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new Error('json')); }
    });
    req.on('error', reject);
  });
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

// La requête vient-elle bien de la page elle-même (protection CSRF et WebSocket) ?
function sameOrigin(req) {
  const host = (HOSTED && req.headers['x-forwarded-host']) || req.headers.host;
  if (req.headers.origin === `https://${host}`) return true;
  // développement : http://localhost est accepté (jamais une adresse publique)
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host || '') && req.headers.origin === `http://${host}`;
}

function openSse(res) {
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Cache-Control': 'no-store, no-transform',
    'X-Accel-Buffering': 'no', // pas de mise en tampon par un proxy
    'Content-Type': 'text/event-stream; charset=utf-8',
    Connection: 'keep-alive',
  });
  res.write(':ok\n\n');
}

function emit(res, event, data) {
  if (res && !res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

// ---------- fichiers statiques (liste blanche) ----------

const STATIC = {
  '/': { file: 'index.html', type: 'text/html' },
  '/app.js': { file: 'app.js', type: 'text/javascript' },
  '/common.js': { file: 'common.js', type: 'text/javascript' },
  '/room.js': { file: 'room.js', type: 'text/javascript' },
  '/club.js': { file: 'club.js', type: 'text/javascript' },
  '/humans.js': { file: 'humans.js', type: 'text/javascript' },
  '/office.js': { file: 'office.js', type: 'text/javascript' },
  '/board.js': { file: 'board.js', type: 'text/javascript' },
  '/voice.js': { file: 'voice.js', type: 'text/javascript' },
  '/beat.js': { file: 'beat.js', type: 'text/javascript' },
  '/pathfind.js': { file: 'pathfind.js', type: 'text/javascript' },
  '/dj.js': { file: 'dj.js', type: 'text/javascript' },
  '/opus.js': { file: 'opus.js', type: 'text/javascript' },
  '/stream.js': { file: 'stream.js', type: 'text/javascript' },
  '/pcm-worklet.js': { file: 'pcm-worklet.js', type: 'text/javascript' },
  '/style.css': { file: 'style.css', type: 'text/css' },
  '/favicon.svg': { file: 'favicon.svg', type: 'image/svg+xml' },
};

// Three.js (stocké dans public/vendor, servi par ce serveur : aucun CDN).
// La liste est figée au démarrage : seuls les .js présents à ce moment sont servis.
(function addVendor(dir, prefix) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = `${prefix}/${e.name}`;
    if (e.isDirectory()) addVendor(path.join(dir, e.name), rel);
    else if (e.name.endsWith('.js')) STATIC[rel] = { file: rel.slice(1), type: 'text/javascript', cache: true };
  }
})(path.join(PUBLIC_DIR, 'vendor'), '/vendor');

// ---------- état de la salle ----------

const listeners = new Map(); // id -> { id, token, name, x, y, sse, ws, offlineSince, dance, seat }
const byToken = new Map();   // token -> listener
let dj = null;               // id du participant qui diffuse
let nowPlaying = '';
let lights = { mode: 'glow', color: '#ff7a45', by: '' };
let board = [];
let peersDirty = false;
const failedJoins = new Map();     // ip -> { count, until, last }
const lastLightChange = new Map(); // id -> timestamp (anti-spam)
const lastBoardOp = new Map();     // id -> timestamp (anti-spam)

const sessionOf = (req) => byToken.get(parseCookies(req).pm_session);
const onlineListeners = () => [...listeners.values()].filter((l) => l.sse);
function broadcast(event, data, except = null) {
  for (const l of onlineListeners()) if (l.id !== except) emit(l.sse, event, data);
}

function djInfo() {
  const l = dj && listeners.get(dj);
  return l ? { id: l.id, name: l.name } : null;
}
function setDj(id) {
  if (dj === id) return;
  dj = id;
  nowPlaying = '';
  broadcast('dj', djInfo());
  broadcast('nowplaying', { title: nowPlaying });
  peersDirty = true;
}

function removeListener(l) {
  listeners.delete(l.id);
  byToken.delete(l.token);
  lastLightChange.delete(l.id);
  lastBoardOp.delete(l.id);
  if (l.sse) l.sse.end();
  l.ws?.close();
  if (dj === l.id) setDj(null);
  peersDirty = true;
}

function validDance(body) {
  const style = DANCE_STYLES.includes(body?.style) ? body.style : null;
  const power = [0, 1, 2].includes(body?.power) ? body.power : null;
  return style && power !== null ? { style, power } : null;
}

function setLights(body, who, id) {
  const mode = LIGHT_MODES.includes(body?.mode) ? body.mode : null;
  const color = /^#[0-9a-f]{6}$/i.test(body?.color ?? '') ? body.color.toLowerCase() : null;
  if (!mode || !color) return false;
  const now = Date.now();
  if (now - (lastLightChange.get(id) ?? 0) < 300) return true; // ignoré silencieusement
  lastLightChange.set(id, now);
  lights = { mode, color, by: who };
  broadcast('lights', lights);
  return true;
}

// Un poste ne peut être occupé que par une personne connectée à la fois.
function takeSeat(body, me) {
  const seat = body?.seat;
  if (seat === null) { me.seat = null; peersDirty = true; return 204; }
  if (!Number.isInteger(seat) || seat < 0 || seat >= MAX_SEATS) return 400;
  if (onlineListeners().some((l) => l.seat === seat && l.id !== me.id)) return 409;
  me.seat = seat;
  peersDirty = true;
  return 204;
}

function validBoardItem(it) {
  if (!it || typeof it !== 'object' || !BOARD_COLORS.includes(it.c)) return null;
  const n01 = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
  if (it.t === 'line') {
    const p = it.p;
    if (![3, 6, 12, 40].includes(it.w) || !Array.isArray(p) || p.length < 2 || p.length > 1000 || p.length % 2) return null;
    if (!p.every(n01)) return null;
    return { t: 'line', c: it.c, w: it.w, p: p.map((v) => Math.round(v * 10000) / 10000) };
  }
  if (it.t === 'text') {
    if (![28, 44, 72].includes(it.s) || !n01(it.x) || !n01(it.y) || typeof it.text !== 'string') return null;
    const text = it.text.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120);
    return text ? { t: 'text', c: it.c, s: it.s, x: it.x, y: it.y, text } : null;
  }
  return null;
}

// Opération sur le tableau, diffusée à tous sauf à son auteur.
function boardOp(body, authorId) {
  const now = Date.now();
  if (now - (lastBoardOp.get(authorId) ?? 0) < 40) return 429;
  lastBoardOp.set(authorId, now);
  let msg;
  if (body?.op === 'clear') {
    board = [];
    msg = { op: 'clear' };
  } else if (body?.op === 'add') {
    const item = validBoardItem(body.item);
    if (!item) return 400;
    board.push(item);
    if (board.length > BOARD_MAX_ITEMS) board.splice(0, board.length - BOARD_MAX_ITEMS);
    // au plus ~300 000 coordonnées au total : les plus anciens traits disparaissent d'abord
    let total = board.reduce((n, b) => n + (b.p ? b.p.length : 2), 0);
    while (total > 300_000 && board.length > 1) total -= board.shift().p?.length ?? 2;
    msg = { op: 'add', item };
  } else return 400;
  broadcast('board', msg, authorId);
  return 204;
}

// ---------- WebSocket minimal (RFC 6455) pour le relais audio ----------
// Uniquement des petits messages binaires non fragmentés, comme en envoient les navigateurs.

const WS_MAX_FRAME = 16 * 1024;
const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function wsFrame(opcode, payload) {
  const len = payload.length;
  const head = len < 126 ? Buffer.from([0x80 | opcode, len]) : Buffer.from([0x80 | opcode, 126, len >> 8, len & 255]);
  return Buffer.concat([head, payload]);
}

function wsServe(socket, onMessage, onClose) {
  let buf = Buffer.alloc(0);
  let closed = false;
  const finish = () => { if (!closed) { closed = true; onClose(); } };
  const conn = {
    send(payload) {
      // client trop lent : on jette l'audio plutôt que d'accumuler du retard (et de la mémoire)
      if (!closed && socket.writableLength < 512 * 1024) socket.write(wsFrame(0x2, payload));
    },
    ping() { if (!closed) socket.write(wsFrame(0x9, Buffer.alloc(0))); },
    close() {
      if (closed) return;
      socket.end(wsFrame(0x8, Buffer.alloc(0)));
      finish();
    },
  };
  socket.on('data', (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    while (buf.length >= 2) {
      const fin = buf[0] & 0x80, opcode = buf[0] & 0x0f, masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) return conn.close(); // trop gros pour de l'audio
      if (!fin || !masked || len > WS_MAX_FRAME) return conn.close();
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4);
      const data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(off + 4 + len);
      if (opcode === 0x8) return conn.close();
      if (opcode === 0x9) socket.write(wsFrame(0xA, data));
      else if (opcode === 0x2) onMessage(data);
    }
  });
  socket.on('close', finish);
  socket.on('error', () => socket.destroy());
  return conn;
}

// Paquets : client -> serveur [type][opus] ; serveur -> client [type][id émetteur (8 octets)][opus]
const AUDIO_MUSIC = 1, AUDIO_VOICE = 2;
function relayAudio(from, data) {
  if (data.length < 2 || data.length > 4000) return;
  const kind = data[0];
  if (kind === AUDIO_MUSIC && dj !== from.id) return; // seul le DJ actuel diffuse
  if (kind !== AUDIO_MUSIC && kind !== AUDIO_VOICE) return;
  const now = Date.now(); // au plus ~200 paquets par seconde et par personne
  if (now - from.rateStart > 1000) { from.rateStart = now; from.rateCount = 0; }
  if (++from.rateCount > 200) return;
  const out = Buffer.concat([Buffer.from([kind]), Buffer.from(from.id, 'hex'), data.subarray(1)]);
  for (const l of listeners.values()) {
    if (!l.ws || l.id === from.id) continue;
    if (kind === AUDIO_VOICE && Math.hypot(l.x - from.x, l.y - from.y) > VOICE_RANGE) continue;
    l.ws.send(out);
  }
}

function onUpgrade(req, socket) {
  const refuse = (status) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
  if (new URL(req.url, 'https://x').pathname !== '/api/audio') return refuse('404 Not Found');
  if (!sameOrigin(req)) return refuse('403 Forbidden');
  const me = sessionOf(req);
  const key = req.headers['sec-websocket-key'];
  if (!me || !key || String(req.headers.upgrade).toLowerCase() !== 'websocket') return refuse('401 Unauthorized');
  const accept = crypto.createHash('sha1').update(key + WS_MAGIC).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  me.ws?.close();
  me.rateStart = 0;
  const conn = wsServe(socket, (data) => relayAudio(me, data), () => { if (me.ws === conn) me.ws = null; });
  me.ws = conn;
}

// ---------- routes ----------

async function handle(req, res, tls) {
  const route = new URL(req.url, 'https://x').pathname;

  if (req.method === 'GET' && STATIC[route]) {
    const s = STATIC[route];
    const body = fs.readFileSync(path.join(PUBLIC_DIR, s.file));
    return send(res, 200, body, {
      'Content-Type': `${s.type}; charset=utf-8`,
      ...(s.cache && { 'Cache-Control': 'public, max-age=86400' }),
    });
  }
  if (route === '/host') return send(res, 301, '', { Location: '/' }); // ancienne page hôte

  if (!route.startsWith('/api/')) return send(res, 404, 'Introuvable.');
  if (req.method === 'POST' && !sameOrigin(req)) return send(res, 403, { error: 'origin' });

  if (req.method === 'POST' && route === '/api/join') {
    const ip = clientIp(req);
    const f = failedJoins.get(ip);
    if (f && f.until > Date.now()) return send(res, 429, { error: 'Trop d’essais, réessayez dans quelques minutes.' });
    const body = await readJson(req, 2048);
    if (!codeMatches(body?.code)) {
      const count = (f?.count ?? 0) + 1;
      failedJoins.set(ip, { count, last: Date.now(), until: count >= 5 ? Date.now() + 5 * 60_000 : 0 });
      return send(res, 401, { error: 'Code d’accès incorrect.' });
    }
    failedJoins.delete(ip);
    if (listeners.size >= MAX_LISTENERS) return send(res, 503, { error: 'La salle est pleine.' });
    const old = sessionOf(req);
    if (old) removeListener(old);
    const l = {
      id: crypto.randomBytes(8).toString('hex'),
      token: crypto.randomBytes(32).toString('base64url'),
      name: cleanName(body?.name),
      x: WORLD / 2 + (Math.random() - 0.5) * 300,
      y: WORLD * 0.85,
      sse: null,
      ws: null,
      offlineSince: Date.now(),
      dance: { style: 'bounce', power: 1 },
      seat: null,
    };
    listeners.set(l.id, l);
    byToken.set(l.token, l);
    return send(res, 200, { id: l.id, name: l.name }, {
      'Set-Cookie': `pm_session=${l.token}; HttpOnly; Secure; SameSite=Strict; Path=/api/; Max-Age=43200`,
    });
  }

  // Toutes les routes suivantes exigent une session valide.
  const me = sessionOf(req);
  if (!me) return send(res, 401, { error: 'Non connecté.' });

  if (req.method === 'GET' && route === '/api/me') {
    return send(res, 200, { id: me.id, name: me.name, x: me.x, y: me.y });
  }

  if (req.method === 'GET' && route === '/api/events') {
    if (me.sse) me.sse.end();
    openSse(res);
    me.sse = res;
    me.offlineSince = 0;
    emit(res, 'welcome', { id: me.id, name: me.name, x: me.x, y: me.y, nowPlaying, lights, dance: me.dance, board, seat: me.seat, dj: djInfo() });
    peersDirty = true;
    req.on('close', () => {
      if (me.sse !== res) return;
      me.sse = null;
      me.offlineSince = Date.now();
      if (dj === me.id) setDj(null);
      peersDirty = true;
    });
    return;
  }

  if (req.method === 'POST' && route === '/api/dj') {
    const body = await readJson(req, 256);
    if (body?.on === true) setDj(me.id); // prend la main, sans demander
    else if (body?.on === false && dj === me.id) setDj(null);
    return send(res, 204, '');
  }

  if (req.method === 'POST' && route === '/api/nowplaying') {
    if (dj !== me.id) return send(res, 409, { error: 'not dj' });
    const body = await readJson(req);
    nowPlaying = String(body?.title ?? '').replace(/[\u0000-\u001f]/g, '').slice(0, 200);
    broadcast('nowplaying', { title: nowPlaying });
    return send(res, 204, '');
  }

  if (req.method === 'POST' && route === '/api/pos') {
    const body = await readJson(req, 256);
    const x = Number(body?.x), y = Number(body?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return send(res, 400, { error: 'bad pos' });
    me.x = Math.min(MAX_X, Math.max(0, x));
    me.y = Math.min(WORLD, Math.max(0, y));
    peersDirty = true;
    return send(res, 204, '');
  }

  if (req.method === 'POST' && route === '/api/dance') {
    const d = validDance(await readJson(req, 256));
    if (!d) return send(res, 400, { error: 'bad dance' });
    me.dance = d;
    peersDirty = true;
    return send(res, 204, '');
  }

  if (req.method === 'POST' && route === '/api/seat') {
    const code = takeSeat(await readJson(req, 256), me);
    return code === 204 ? send(res, 204, '') : send(res, code, { error: 'seat' });
  }

  if (req.method === 'POST' && route === '/api/board') {
    const code = boardOp(await readJson(req, 64 * 1024), me.id);
    return code === 204 ? send(res, 204, '') : send(res, code, { error: 'bad board op' });
  }

  if (req.method === 'POST' && route === '/api/lights') {
    return setLights(await readJson(req, 256), me.name, me.id) ? send(res, 204, '') : send(res, 400, { error: 'bad lights' });
  }

  if (req.method === 'POST' && route === '/api/leave') {
    removeListener(me);
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'pm_session=; HttpOnly; Secure; SameSite=Strict; Path=/api/; Max-Age=0' });
  }

  return send(res, 404, { error: 'not found' });
}

// ---------- tâches périodiques ----------

setInterval(() => {
  if (!peersDirty) return;
  peersDirty = false;
  broadcast('peers', onlineListeners().map(({ id, name, x, y, dance, seat }) => ({ id, name, x, y, dance, seat, dj: id === dj })));
}, 100);

setInterval(() => {
  const now = Date.now();
  for (const l of listeners.values()) if (!l.sse && now - l.offlineSince > 2 * 60_000) removeListener(l);
  for (const [ip, f] of failedJoins) if (now - f.last > 30 * 60_000) failedJoins.delete(ip);
  // garde les connexions ouvertes à travers les proxys (certains coupent après 60 s de silence)
  for (const l of listeners.values()) { l.sse?.write(':ping\n\n'); l.ws?.ping(); }
}, 20_000);

// ---------- démarrage ----------

const tls = HOSTED ? null : ensureCert();
const onRequest = (req, res) => {
  handle(req, res, tls).catch(() => { if (!res.headersSent) send(res, 400, { error: 'bad request' }); });
};
const server = HOSTED ? http.createServer(onRequest)
  : https.createServer({ key: tls.key, cert: tls.cert, minVersion: 'TLSv1.2' }, onRequest);
server.headersTimeout = 10_000;
server.on('upgrade', onUpgrade);

const bindIp = HOSTED ? process.env.IP || '0.0.0.0' : '0.0.0.0';
server.listen(PORT, bindIp, () => {
  if (HOSTED) {
    console.log(`partyMusic (mode hébergé) écoute sur ${bindIp}:${PORT}`);
    console.log(`Code d'accès : ${process.env.PARTY_CODE ? 'variable PARTY_CODE' : `${prettyCode(ACCESS_CODE)} (aléatoire : définissez PARTY_CODE)`}`);
    return;
  }
  const line = '─'.repeat(64);
  console.log(`\n${line}\n  partyMusic est lancé\n${line}`);
  console.log('  Adresse (pour vous et vos collègues) :');
  console.log(`      https://localhost:${PORT}/   (sur ce PC)`);
  for (const ip of lanIPv4s()) console.log(`      https://${ip}:${PORT}/`);
  console.log(`  Code d'accès : ${prettyCode(ACCESS_CODE)}`);
  console.log(`  Empreinte du certificat (SHA-256) :\n      ${tls.fingerprint}`);
  console.log(`${line}\n`);
});
