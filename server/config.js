// Réglages du serveur, lus dans l'environnement.
//   PORT        port d'écoute (8443 par défaut)
//   PARTY_CODE  code d'accès (sinon un code aléatoire, nouveau à chaque lancement)
//   IP          fourni par l'hébergeur (AlwaysData) : active le mode hébergé et l'adresse d'écoute
//   HOSTED=1    force le mode hébergé (HTTP derrière un proxy HTTPS)
//   PARTY_ALLOWED_IPS  liste blanche d'adresses IP (ex. « 82.64.12.34, 10.0.0.0/8 ») ; vide : tout le monde
//   DATA_DIR    dossier des données gardées (base SQLite) ; data/ par défaut, ':memory:' pour ne rien garder
// Option de lancement :
//   --dev       (npm run dev) on entre avec son seul prénom, sans code ; jamais en mode hébergé
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeCode } from './validate.js';
import { parseAllowlist } from './allowlist.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PUBLIC_DIR = path.join(ROOT, 'public');
export const CERT_DIR = path.join(ROOT, 'certs');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');

export const PORT = Number(process.env.PORT) || 8443;
export const HOSTED = !!process.env.IP || process.env.HOSTED === '1';
export const BIND_IP = (HOSTED && process.env.IP) || '0.0.0.0';
export const DEV = process.argv.includes('--dev') && !HOSTED;

function randomCode() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sans 0/O ni 1/I/L
  return Array.from({ length: 8 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
}
export const ACCESS_CODE_FROM_ENV = !!process.env.PARTY_CODE;
export const ACCESS_CODE = normalizeCode(process.env.PARTY_CODE || randomCode());
export const prettyCode = (c) => (c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c);

/** Liste blanche d'adresses IP, ou null si tout le monde est admis. */
export const ALLOWLIST = parseAllowlist(process.env.PARTY_ALLOWED_IPS, { allowLoopback: !HOSTED });

export const SESSION_COOKIE = 'pm_session';
export const SESSION_MAX_AGE = 12 * 3600; // secondes
export const OFFLINE_GRACE = 2 * 60_000;  // ms : déconnecté plus longtemps, on quitte la salle (la session reste valable jusqu'à SESSION_MAX_AGE)
export const LOGIN_MAX_FAILS = 5;
export const LOGIN_LOCKOUT = 5 * 60_000;
