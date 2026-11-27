// partyMusic — serveur HTTPS + signalisation WebRTC. Aucune dépendance externe.
//
// Ce que le serveur expose, et rien d'autre :
//   - quelques fichiers statiques listés explicitement (pas de navigation dans le disque)
//   - une API de signalisation (SSE + POST JSON) pour établir les connexions WebRTC
// La page hôte (/host) et son API ne répondent qu'aux connexions venant de la machine elle-même.
// L'audio circule ensuite en WebRTC (chiffré DTLS-SRTP) directement entre le navigateur
// de l'hôte et ceux des auditeurs.

import https from 'node:https';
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
const ACCESS_CODE = normalizeCode(process.env.PARTY_CODE || makeCode());
const MAX_LISTENERS = 50;
const WORLD = 1000;  // le club fait WORLD x WORLD unités
const MAX_X = 2750;  // + l'open space à l'est
const BOARD_COLORS = ['#111111', '#e63946', '#1d4ed8', '#15803d', '#f59e0b', '#fbfbf8'];
const BOARD_MAX_ITEMS = 4000;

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
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
}

function isLoopback(req) {
  const a = req.socket.remoteAddress;
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

function cleanName(n) {
  const s = String(n ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 24);
  return s || 'Anonyme';
}

// ---------- certificat TLS auto-signé ----------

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
    const bins = [
      'openssl',
      'C:\\Program Files\\Git\\usr\\bin\\openssl.exe',
      'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe',
    ];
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
  return {
    key: fs.readFileSync(keyFile),
    cert,
    fingerprint: new crypto.X509Certificate(cert).fingerprint256,
  };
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
};

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  const payload = isJson ? JSON.stringify(body) : body;
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    ...headers,
  });
  res.end(payload);
}

function readJson(req, limit = 32 * 1024) {
  return new Promise((resolve, reject) => {
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
      return reject(new Error('content-type'));
    }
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

function openSse(res) {
  res.writeHead(200, {
    ...SECURITY_HEADERS,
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
  '/style.css': { file: 'style.css', type: 'text/css' },
  '/favicon.svg': { file: 'favicon.svg', type: 'image/svg+xml' },
  '/host': { file: 'host.html', type: 'text/html', hostOnly: true },
  '/host.js': { file: 'host.js', type: 'text/javascript', hostOnly: true },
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

// ---------- état ----------

const listeners = new Map(); // id -> { id, token, name, ip, x, y, sse, offlineSince }
const byToken = new Map();   // token -> listener
let hostSse = null;
const hostPos = { x: WORLD / 2, y: WORLD * 0.75 };
const DANCE_STYLES = ['none', 'bounce', 'sway', 'handsup', 'robot', 'chicken', 'disco', 'helico'];
const hostDance = { style: 'bounce', power: 1 };
const MAX_SEATS = 50;
let hostSeat = null;

// Un poste ne peut être occupé que par une personne connectée à la fois.
function seatOwner(seat) {
  if (hostSse && hostSeat === seat) return 'host';
  return onlineListeners().find((l) => l.seat === seat)?.id ?? null;
}
// Renvoie 204 si accepté, 400 si invalide, 409 si déjà pris par quelqu'un d'autre.
function takeSeat(body, who, set) {
  const seat = body?.seat;
  if (seat === null) { set(null); peersDirty = true; return 204; }
  if (!Number.isInteger(seat) || seat < 0 || seat >= MAX_SEATS) return 400;
  const owner = seatOwner(seat);
  if (owner && owner !== who) return 409;
  set(seat);
  peersDirty = true;
  return 204;
}

// Valide un choix de danse ; renvoie null si invalide.
function validDance(body) {
  const style = DANCE_STYLES.includes(body?.style) ? body.style : null;
  const power = [0, 1, 2].includes(body?.power) ? body.power : null;
  return style && power !== null ? { style, power } : null;
}
const LIGHT_MODES = ['off', 'glow', 'disco', 'lasers', 'rainbow'];
let lights = { mode: 'glow', color: '#ff7a45', by: '' };
const lastLightChange = new Map(); // id -> timestamp (anti-spam)

// Change les lumières pour tout le monde. Renvoie false si la demande est invalide.
function setLights(body, who, id) {
  const mode = LIGHT_MODES.includes(body?.mode) ? body.mode : null;
  const color = /^#[0-9a-f]{6}$/i.test(body?.color ?? '') ? body.color.toLowerCase() : null;
  if (!mode || !color) return false;
  const now = Date.now();
  if (now - (lastLightChange.get(id) ?? 0) < 300) return true; // ignoré silencieusement
  lastLightChange.set(id, now);
  lights = { mode, color, by: who };
  broadcast('lights', lights);
  emit(hostSse, 'lights', lights);
  return true;
}
let nowPlaying = '';
let board = [];
const lastBoardOp = new Map(); // id -> timestamp (anti-spam)

// Valide un élément du tableau blanc ; renvoie une copie propre ou null.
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

// Applique une opération sur le tableau et la diffuse à tous sauf à son auteur.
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
  for (const l of onlineListeners()) if (l.id !== authorId) emit(l.sse, 'board', msg);
  if (authorId !== 'host') emit(hostSse, 'board', msg);
  return 204;
}

// Relaie un message WebRTC « voix » d'un participant à un autre (hôte = 'host').
function voiceRelay(from, body) {
  const data = validSignal(body?.data, ['offer', 'answer', 'candidate']);
  const to = body?.to;
  const target = to === 'host' ? hostSse : listeners.get(to)?.sse;
  if (!data || !target || to === from) return 400;
  emit(target, 'vsignal', { from, data });
  return 204;
}

const plainIp = (a) => String(a || '').replace(/^::ffff:/, '');
let peersDirty = false;
const failedJoins = new Map(); // ip -> { count, until }

function sessionOf(req) {
  const token = parseCookies(req).pm_session;
  return token ? byToken.get(token) : undefined;
}

function onlineListeners() {
  return [...listeners.values()].filter((l) => l.sse);
}

function broadcast(event, data) {
  for (const l of onlineListeners()) emit(l.sse, event, data);
}

function removeListener(l) {
  listeners.delete(l.id);
  lastLightChange.delete(l.id);
  lastBoardOp.delete(l.id);
  byToken.delete(l.token);
  if (l.sse) l.sse.end();
  emit(hostSse, 'leave', { id: l.id });
  peersDirty = true;
}

// Validation stricte des messages de signalisation relayés.
function validSignal(d, allowed) {
  if (!d || typeof d !== 'object' || !allowed.includes(d.type)) return null;
  switch (d.type) {
    case 'offer':
    case 'answer':
      return typeof d.sdp === 'string' && d.sdp.length < 20000 ? { type: d.type, sdp: d.sdp } : null;
    case 'candidate': {
      const c = d.candidate;
      if (c === null) return { type: 'candidate', candidate: null };
      if (!c || typeof c.candidate !== 'string' || c.candidate.length > 1000) return null;
      return {
        type: 'candidate',
        candidate: {
          candidate: c.candidate,
          sdpMid: typeof c.sdpMid === 'string' ? c.sdpMid.slice(0, 64) : null,
          sdpMLineIndex: Number.isInteger(c.sdpMLineIndex) ? c.sdpMLineIndex : null,
        },
      };
    }
    case 'ready':
      return { type: 'ready' };
  }
  return null;
}

// ---------- routes ----------

async function handle(req, res, tls) {
  const url = new URL(req.url, 'https://x');
  const route = url.pathname;

  // Fichiers statiques
  if (req.method === 'GET' && STATIC[route]) {
    const s = STATIC[route];
    if (s.hostOnly && !isLoopback(req)) return send(res, 403, 'Réservé à l’hôte.');
    const body = fs.readFileSync(path.join(PUBLIC_DIR, s.file));
    return send(res, 200, body, {
      'Content-Type': `${s.type}; charset=utf-8`,
      ...(s.cache && { 'Cache-Control': 'public, max-age=86400' }),
    });
  }

  if (!route.startsWith('/api/')) return send(res, 404, 'Introuvable.');

  // Protection CSRF : les POST doivent venir de la page elle-même.
  if (req.method === 'POST' && req.headers.origin !== `https://${req.headers.host}`) {
    return send(res, 403, { error: 'origin' });
  }

  // ----- API hôte (machine locale uniquement) -----
  if (route.startsWith('/api/host/')) {
    if (!isLoopback(req)) return send(res, 403, { error: 'forbidden' });

    if (req.method === 'GET' && route === '/api/host/info') {
      return send(res, 200, {
        urls: lanIPv4s().map((ip) => `https://${ip}:${PORT}/`),
        lanIPs: lanIPv4s(),
        code: prettyCode(ACCESS_CODE),
        fingerprint: tls.fingerprint,
      });
    }

    if (req.method === 'GET' && route === '/api/host/events') {
      if (hostSse) hostSse.end();
      openSse(res);
      hostSse = res;
      for (const l of onlineListeners()) emit(res, 'join', { id: l.id, name: l.name });
      emit(res, 'welcome', { id: 'host', x: hostPos.x, y: hostPos.y, lights, dance: hostDance, board, seat: hostSeat, ip: plainIp(req.socket.localAddress) });
      broadcast('host', { online: true });
      peersDirty = true;
      req.on('close', () => {
        if (hostSse !== res) return;
        hostSse = null;
        broadcast('host', { online: false });
        peersDirty = true;
      });
      return;
    }

    if (req.method === 'POST' && route === '/api/host/signal') {
      const body = await readJson(req);
      const target = listeners.get(body?.to);
      const data = validSignal(body?.data, ['offer', 'candidate']);
      if (!target?.sse || !data) return send(res, 400, { error: 'bad signal' });
      emit(target.sse, 'signal', data);
      return send(res, 200, { ok: true });
    }

    if (req.method === 'POST' && route === '/api/host/pos') {
      const body = await readJson(req, 256);
      const x = Number(body?.x), y = Number(body?.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return send(res, 400, { error: 'bad pos' });
      hostPos.x = Math.min(MAX_X, Math.max(0, x));
      hostPos.y = Math.min(WORLD, Math.max(0, y));
      peersDirty = true;
      return send(res, 204, '');
    }

    if (req.method === 'POST' && route === '/api/host/seat') {
      const code = takeSeat(await readJson(req, 256), 'host', (v) => { hostSeat = v; });
      return code === 204 ? send(res, 204, '') : send(res, code, { error: 'seat' });
    }

    if (req.method === 'POST' && route === '/api/host/voice') {
      const code = voiceRelay('host', await readJson(req));
      return code === 204 ? send(res, 204, '') : send(res, code, { error: 'bad voice signal' });
    }

    if (req.method === 'POST' && route === '/api/host/board') {
      const code = boardOp(await readJson(req, 64 * 1024), 'host');
      return code === 204 ? send(res, 204, '') : send(res, code, { error: 'bad board op' });
    }

    if (req.method === 'POST' && route === '/api/host/dance') {
      const d = validDance(await readJson(req, 256));
      if (!d) return send(res, 400, { error: 'bad dance' });
      Object.assign(hostDance, d);
      peersDirty = true;
      return send(res, 204, '');
    }

    if (req.method === 'POST' && route === '/api/host/lights') {
      return setLights(await readJson(req, 256), 'Hôte', 'host')
        ? send(res, 204, '') : send(res, 400, { error: 'bad lights' });
    }

    if (req.method === 'POST' && route === '/api/host/nowplaying') {
      const body = await readJson(req);
      nowPlaying = String(body?.title ?? '').replace(/[\u0000-\u001f]/g, '').slice(0, 200);
      broadcast('nowplaying', { title: nowPlaying });
      return send(res, 200, { ok: true });
    }

    return send(res, 404, { error: 'not found' });
  }

  // ----- API auditeurs -----

  if (req.method === 'POST' && route === '/api/join') {
    const ip = req.socket.remoteAddress;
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
      ip,
      x: WORLD / 2 + (Math.random() - 0.5) * 300,
      y: WORLD * 0.85,
      sse: null,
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
    emit(res, 'welcome', { id: me.id, name: me.name, x: me.x, y: me.y, host: !!hostSse, nowPlaying, lights, dance: me.dance, board, seat: me.seat, ip: plainIp(req.socket.remoteAddress) });
    emit(hostSse, 'join', { id: me.id, name: me.name });
    peersDirty = true;
    req.on('close', () => {
      if (me.sse !== res) return;
      me.sse = null;
      me.offlineSince = Date.now();
      emit(hostSse, 'leave', { id: me.id });
      peersDirty = true;
    });
    return;
  }

  if (req.method === 'POST' && route === '/api/signal') {
    const data = validSignal(await readJson(req), ['answer', 'candidate', 'ready']);
    if (!data) return send(res, 400, { error: 'bad signal' });
    if (!hostSse) return send(res, 409, { error: 'host offline' });
    if (data.type === 'ready') emit(hostSse, 'join', { id: me.id, name: me.name });
    else emit(hostSse, 'signal', { from: me.id, data });
    return send(res, 200, { ok: true });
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

  if (req.method === 'POST' && route === '/api/seat') {
    const code = takeSeat(await readJson(req, 256), me.id, (v) => { me.seat = v; });
    return code === 204 ? send(res, 204, '') : send(res, code, { error: 'seat' });
  }

  if (req.method === 'POST' && route === '/api/voice') {
    const code = voiceRelay(me.id, await readJson(req));
    return code === 204 ? send(res, 204, '') : send(res, code, { error: 'bad voice signal' });
  }

  if (req.method === 'POST' && route === '/api/board') {
    const code = boardOp(await readJson(req, 64 * 1024), me.id);
    return code === 204 ? send(res, 204, '') : send(res, code, { error: 'bad board op' });
  }

  if (req.method === 'POST' && route === '/api/dance') {
    const d = validDance(await readJson(req, 256));
    if (!d) return send(res, 400, { error: 'bad dance' });
    me.dance = d;
    peersDirty = true;
    return send(res, 204, '');
  }

  if (req.method === 'POST' && route === '/api/lights') {
    return setLights(await readJson(req, 256), me.name, me.id)
      ? send(res, 204, '') : send(res, 400, { error: 'bad lights' });
  }

  if (req.method === 'POST' && route === '/api/leave') {
    removeListener(me);
    return send(res, 200, { ok: true }, {
      'Set-Cookie': 'pm_session=; HttpOnly; Secure; SameSite=Strict; Path=/api/; Max-Age=0',
    });
  }

  return send(res, 404, { error: 'not found' });
}

// ---------- tâches périodiques ----------

setInterval(() => {
  if (!peersDirty) return;
  peersDirty = false;
  const list = onlineListeners().map(({ id, name, x, y, dance, seat }) => ({ id, name, x, y, dance, seat }));
  if (hostSse) list.push({ id: 'host', name: 'Hôte 🎧', x: hostPos.x, y: hostPos.y, host: true, dance: hostDance, seat: hostSeat });
  broadcast('peers', list);
  emit(hostSse, 'peers', list);
}, 100);

setInterval(() => {
  const now = Date.now();
  for (const l of listeners.values()) {
    if (!l.sse && now - l.offlineSince > 2 * 60_000) removeListener(l);
  }
  for (const [ip, f] of failedJoins) if (now - f.last > 30 * 60_000) failedJoins.delete(ip);
  // garde les connexions SSE ouvertes à travers proxys / veille réseau
  for (const l of onlineListeners()) l.sse.write(':ping\n\n');
  if (hostSse) hostSse.write(':ping\n\n');
}, 20_000);

// ---------- démarrage ----------

const tls = ensureCert();
const server = https.createServer({ key: tls.key, cert: tls.cert, minVersion: 'TLSv1.2' }, (req, res) => {
  handle(req, res, tls).catch(() => { if (!res.headersSent) send(res, 400, { error: 'bad request' }); });
});
server.headersTimeout = 10_000;

server.listen(PORT, '0.0.0.0', () => {
  const line = '─'.repeat(64);
  console.log(`\n${line}\n  partyMusic est lancé\n${line}`);
  console.log(`  Page hôte (sur ce PC uniquement) : https://localhost:${PORT}/host`);
  console.log('  Adresse pour les collègues       :');
  for (const ip of lanIPv4s()) console.log(`      https://${ip}:${PORT}/`);
  console.log(`  Code d'accès                     : ${prettyCode(ACCESS_CODE)}`);
  console.log(`  Empreinte du certificat (SHA-256) :\n      ${tls.fingerprint}`);
  console.log(`${line}\n`);
});
