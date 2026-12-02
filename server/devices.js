// Appareils rattachés : un navigateur connu passe la liste blanche d'IP même quand son adresse change
// (box internet sans IP fixe, IPv6 qui tourne). Le cookie pm_device porte un jeton aléatoire ; la base n'en garde
// que l'empreinte. Un appareil est rattaché :
//   - de lui-même, à la connexion (code bon) depuis une adresse de la liste blanche ;
//   - par un lien d'invitation (/rattacher?t=…) : usage unique, valable 15 min. Seul l'administrateur en crée (adresse de
//     la liste, ou appareil rattaché par elle : voir routes.js) ; un appareil invité n'invite pas à son tour.
// Le code d'accès reste demandé ensuite : le rattachement ne remplace que la liste d'IP.
import crypto from 'node:crypto';
import { parseCookies } from './http.js';

export const DEVICE_COOKIE = 'pm_device';
export const DEVICE_MAX_AGE = 400 * 24 * 3600; // secondes : le plus long qu'accepte Chrome, renouvelé à chaque connexion
export const INVITE_TTL = 15 * 60_000;          // ms : un lien qui traîne ne sert plus longtemps
export const INVITE_MAX = 20;                  // invitations en attente au plus
export const INVITE_PATH = '/rattacher';

// SameSite=Lax, pas Strict : un lien vers le site ouvert depuis le chat ou un mail doit présenter le cookie,
// sinon la page elle-même serait refusée. Path=/ : la page et les WebSocket sont gardés, pas seulement l'API.
const cookie = (value, maxAge) => `${DEVICE_COOKIE}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
const newToken = () => crypto.randomBytes(32).toString('base64url');

export function createDevices(store) {
  const tokenOf = (req) => parseCookies(req)[DEVICE_COOKIE];
  /** Appareil rattaché présenté par la requête, ou undefined. */
  const of = (req) => { const t = tokenOf(req); return t ? store.device(t) : undefined; };

  return {
    of,
    /**
     * À la connexion (code bon) : l'appareil connu est renouvelé ; un appareil inconnu venu d'une adresse de la liste
     * est rattaché. Renvoie l'en-tête Set-Cookie à ajouter, ou null.
     */
    onJoin(req, name, { ipAllowed }) {
      const now = Date.now();
      const token = tokenOf(req);
      if (token && store.device(token)) {
        store.touchDevice(token, name, now);
        return cookie(token, DEVICE_MAX_AGE);
      }
      if (!ipAllowed) return null;
      const fresh = newToken();
      store.addDevice(fresh, { id: crypto.randomBytes(8).toString('hex'), label: name, via: 'IP', since: now, seen: now });
      console.log(`Appareil rattaché (adresse de la liste blanche) : ${name}`);
      return cookie(fresh, DEVICE_MAX_AGE);
    },
    /** Nouveau lien d'invitation : le jeton, ou null s'il y en a déjà trop en attente. */
    invite(by) {
      const now = Date.now();
      if (store.countInvites(now) >= INVITE_MAX) return null;
      const token = newToken();
      store.addInvite(token, by, now + INVITE_TTL);
      return token;
    },
    /** Ouvre un lien d'invitation : Set-Cookie d'un nouvel appareil, ou null (lien inconnu, déjà servi ou expiré). */
    redeem(token) {
      const now = Date.now();
      const inv = typeof token === 'string' && token.length <= 100 ? store.takeInvite(token, now) : undefined;
      if (!inv) return null;
      const fresh = newToken();
      store.addDevice(fresh, { id: crypto.randomBytes(8).toString('hex'), label: '(pas encore connecté)', via: inv.by, since: now, seen: now });
      console.log(`Appareil rattaché (invitation de ${inv.by})`);
      return cookie(fresh, DEVICE_MAX_AGE);
    },
    /** Appareils rattachés ; `mine` marque celui de la requête. */
    list(req) {
      const me = of(req)?.id;
      return store.devices().map((d) => ({ ...d, mine: d.id === me }));
    },
    remove: (id) => typeof id === 'string' && store.deleteDevice(id),
    sweep(now = Date.now()) {
      store.deleteDevicesSeenBefore(now - DEVICE_MAX_AGE * 1000);
      store.deleteInvitesBefore(now);
    },
  };
}
