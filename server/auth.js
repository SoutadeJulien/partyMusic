// Accès : code d'accès (comparé en temps constant), blocage après plusieurs échecs, cookie de session.
import crypto from 'node:crypto';
import { ACCESS_CODE, SESSION_COOKIE, SESSION_MAX_AGE, LOGIN_MAX_FAILS, LOGIN_LOCKOUT } from './config.js';
import { normalizeCode } from './validate.js';
import { parseCookies } from './http.js';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest();
const ACCESS_HASH = sha256(ACCESS_CODE);
export const codeMatches = (c) => crypto.timingSafeEqual(sha256(normalizeCode(c)), ACCESS_HASH);

export const sessionToken = (req) => parseCookies(req)[SESSION_COOKIE];

const cookie = (value, maxAge) => `${SESSION_COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/api/; Max-Age=${maxAge}`;
export const sessionCookie = (token) => cookie(token, SESSION_MAX_AGE);
export const clearedSessionCookie = () => cookie('', 0);

/** Échecs de connexion par adresse IP : blocage temporaire après LOGIN_MAX_FAILS essais ratés. */
export function createLoginGuard() {
  const fails = new Map(); // ip -> { count, until, last }
  return {
    isLocked: (ip, now = Date.now()) => (fails.get(ip)?.until ?? 0) > now,
    fail(ip, now = Date.now()) {
      const count = (fails.get(ip)?.count ?? 0) + 1;
      fails.set(ip, { count, last: now, until: count >= LOGIN_MAX_FAILS ? now + LOGIN_LOCKOUT : 0 });
    },
    succeed: (ip) => fails.delete(ip),
    /** Oublie les échecs anciens (30 min). */
    sweep(now = Date.now()) {
      for (const [ip, f] of fails) if (now - f.last > 30 * 60_000) fails.delete(ip);
    },
  };
}
