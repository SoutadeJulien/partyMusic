// Petits outils HTTP : en-têtes de sécurité, réponses, lecture du JSON, cookies, origine, flux SSE.
import { HOSTED } from './config.js';

export const SECURITY_HEADERS = {
  'Content-Security-Policy':
    // blob: : textures intégrées aux modèles 3D, que le chargeur glTF lit par des URL blob locales ;
    // 'wasm-unsafe-eval' : compiler le WebAssembly de la réduction de bruit (n'autorise pas eval() en JavaScript) ;
    // connect-src https: : la télé des box lit les flux des chaînes (tv-channels.json) chez leurs diffuseurs, dont les
    // segments et les publicités viennent de CDN qui changent : on ne peut pas en dresser la liste
    "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self' blob: https:; " +
    "img-src 'self' data: blob:; media-src 'self' blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(), display-capture=(self)',
  'Cache-Control': 'no-store',
  ...(HOSTED && { 'Strict-Transport-Security': 'max-age=31536000' }),
};

/** Réponse : un objet est envoyé en JSON, une chaîne ou un Buffer tels quels. */
export function send(res, status, body = '', headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Corps JSON de la requête, limité à `limit` octets. Rejette avec une HttpError. */
export function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return reject(new HttpError(415, 'content-type'));
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'too large')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new HttpError(400, 'json')); }
    });
    req.on('error', reject);
  });
}

export function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

/** La requête vient-elle bien de la page elle-même (protection CSRF et WebSocket) ? */
export function sameOrigin(req) {
  const host = (HOSTED && req.headers['x-forwarded-host']) || req.headers.host;
  if (req.headers.origin === `https://${host}`) return true;
  // développement : http://localhost est accepté (jamais une adresse publique)
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host || '') && req.headers.origin === `http://${host}`;
}

/**
 * Adresse du visiteur. Derrière le proxy d'AlwaysData, c'est l'en-tête X-Real-IP : le proxy l'écrase toujours
 * (une valeur envoyée par le visiteur est remplacée), alors qu'il transmet X-Forwarded-For tel quel, donc
 * falsifiable (mesuré en prod). Sans X-Real-IP, l'adresse de la connexion (celle du proxy).
 */
export function clientIp(req) {
  const real = HOSTED && String(req.headers['x-real-ip'] || '').trim();
  return real || String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

// ---------- flux d'événements (Server-Sent Events) ----------

export function openSse(res) {
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Cache-Control': 'no-store, no-transform',
    'X-Accel-Buffering': 'no', // pas de mise en tampon par un proxy
    'Content-Type': 'text/event-stream; charset=utf-8',
    Connection: 'keep-alive',
  });
  res.write(':ok\n\n');
}

export function emit(res, event, data) {
  if (res && !res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/** Commentaire SSE : garde la connexion ouverte à travers les proxys. */
export const ssePing = (res) => { if (res && !res.writableEnded) res.write(':ping\n\n'); };
