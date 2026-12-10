// Routes HTTP et WebSocket. Toutes les routes POST exigent la même origine (anti-CSRF) ;
// toutes sauf /api/join exigent une session (cookie pm_session).
//
//   POST /api/join        { name, code }       -> 200 { id, name } + cookie   | 401 code faux | 409 prénom déjà présent | 429 bloqué | 503 salle pleine
//   POST /api/leave       {}                   -> 200, cookie effacé
//   GET  /api/me                               -> 200 { id, name, x, y }      | 401 sans session
//   GET  /api/events      flux SSE : welcome (tout l'état), peers, dj, nowplaying, lights, emote, board, boxname, boxtheme, boxlayout, boxdnd, boxtv, look, chat, channels,
//                         presence ({ op: 'join' | 'leave', id, name } : arrivée ou départ, pas pour une simple reconnexion)
//   POST /api/pos         { x, y }             position en unités salle
//   POST /api/dance       { style, power }
//   POST /api/emote       { emote }            geste bref vu de tous (EMOTES ; événement emote : { id, emote }) -> 429 si trop rapide
//   POST /api/lights      { mode, color }      pour tout le monde
//   POST /api/seat        { seat | null }      -> 409 si le poste est pris
//   POST /api/board       { op: 'add', b, item } | { op: 'clear', b } (b : tableau, 0 = hall)  -> 429 si trop rapide
//   POST /api/dj          { on: boolean }      prendre la main / la rendre -> 429 si trop rapide
//   POST /api/nowplaying  { title }            -> 409 si l'on n'est pas le DJ (ou trop rapide)
//   POST /api/boxname     { box, name }        renommer le box où l'on est (nom vide : nom d'origine) -> 403 sinon
//   POST /api/boxtheme    { box, theme }       décoration du box où l'on est (BOX_THEMES) -> 403 sinon
//   POST /api/boxlayout   { box, layout|null } aménagement du box où l'on est (shared.js ; null : d'origine) -> 403 sinon
//   POST /api/boxdnd      { box, on }          « ne pas déranger » du box où l'on est (s'éteint quand il se vide) -> 403 sinon
//   POST /api/boxtv       { box, tv, channel } chaîne de la télé tv (rang parmi les télés de chaînes de l'aménagement) du box où l'on est
//                         (rang dans tv-channels.json, -1 : éteinte ; tout s'éteint quand il se vide) -> 403 sinon ou télé inconnue (événement boxtv : { box, channels, … })
//   POST /api/screen      { on, quality? }     partager son écran dans son box (qualité : SCREEN_QUALITIES) -> 409 { error: 'box' | 'full' }
//   POST /api/look        { look | null }      son personnage (null : celui tiré du prénom) -> 429 si trop rapide
//   POST /api/voicestate  { mic, deaf }        micro ouvert, son coupé (affichés au-dessus de la tête) -> 429 si trop rapide
//   POST /api/chat        { channel, text }    message dans un salon -> 429 trop rapide ou salon inconnu (événement chat)
//   GET  /api/devices                          -> 200 { enabled, admin, devices: [{ id, label, via, since, seen, mine }] } (liste : admin seulement)
//   POST /api/devices     { op: 'invite' }     -> 200 { token } (lien /rattacher?t=token) | 429 trop d'invitations en attente
//                         { op: 'remove', id } -> 204 | 409 inconnu ; 409 { error: 'disabled' } sans liste blanche
//                         admin seulement (403 sinon) : depuis une adresse de la liste, ou appareil rattaché par elle
//   GET  /rattacher?t=…   page qui propose de rattacher ce navigateur ; POST /rattacher?t=… : rattache (même origine)
//   POST /api/channel     { op: 'create', name } | { op: 'rename', id, name } | { op: 'delete', id }
//                         -> 409 { error: 'unknown' | 'default' | 'full' }, 429 { error: 'slow' } (événement channels)
//   WS   /api/audio       paquets Opus binaires (voir room.relayAudio)
//   WS   /api/screen      partage d'écran : images VP8 et son Opus (voir room.relayScreen)
//
// Réponses sans contenu : 204. Erreurs : { error }.
import { send, readJson, sameOrigin, clientIp, openSse, HttpError } from './http.js';
import { codeMatches, sessionToken, sessionCookie, clearedSessionCookie, createLoginGuard } from './auth.js';
import { acceptUpgrade, serveWebSocket } from './websocket.js';
import { SCREEN_PACKET_MAX, SCREEN_QUALITIES, DEFAULT_SCREEN_QUALITY, BOARD_COUNT } from '../public/shared.js';
import * as v from './validate.js';
import { ALLOWLIST, DEV } from './config.js';
import { INVITE_PATH } from './devices.js';

const SMALL = 256; // octets : la plupart des messages tiennent largement

/**
 * Routes authentifiées « simples » : corps JSON validé -> statut HTTP.
 * run(room, me, body) renvoie true / undefined (204) ou un code d'erreur.
 */
const ACTIONS = {
  '/api/pos': { limit: SMALL, run: (room, me, body) => { const p = v.validPos(body); if (!p) return 400; room.move(me, p); } },
  '/api/dance': { limit: SMALL, run: (room, me, body) => { const d = v.validDance(body); if (!d) return 400; room.setDance(me, d); } },
  '/api/emote': { limit: SMALL, run: (room, me, body) => { const k = v.validEmote(body); if (!k) return 400; if (!room.emote(me, k)) return 429; } },
  '/api/lights': { limit: SMALL, run: (room, me, body) => { const l = v.validLights(body); if (!l) return 400; room.setLights(me, l); } },
  '/api/seat': {
    limit: SMALL,
    run(room, me, body) {
      const seat = v.validSeat(body);
      if (seat === undefined) return 400;
      if (!room.takeSeat(me, seat)) return 409;
    },
  },
  '/api/board': {
    limit: 64 * 1024,
    run(room, me, body) {
      const b = body?.b ?? 0;
      if (!Number.isInteger(b) || b < 0 || b >= BOARD_COUNT) return 400;
      let op = null;
      if (body?.op === 'clear') op = { op: 'clear', b };
      else if (body?.op === 'add') { const item = v.validBoardItem(body.item); if (item) op = { op: 'add', b, item }; }
      if (!op) return 400;
      if (!room.boardOp(me, op)) return 429;
    },
  },
  '/api/dj': { limit: SMALL, run: (room, me, body) => { if (typeof body?.on !== 'boolean') return 400; if (!room.claimDj(me, body.on)) return 429; } },
  '/api/nowplaying': { limit: 4096, run: (room, me, body) => { if (!room.setNowPlaying(me, v.cleanTitle(body?.title))) return 409; } },
  '/api/boxname': {
    limit: SMALL,
    run(room, me, body) {
      const b = v.validBoxName(body);
      if (!b) return 400;
      if (!room.renameBox(me, b)) return 403;
    },
  },
  '/api/voicestate': {
    limit: SMALL,
    run(room, me, body) {
      if (typeof body?.mic !== 'boolean' || typeof body?.deaf !== 'boolean') return 400;
      if (!room.setVoiceState(me, { mic: body.mic, deaf: body.deaf })) return 429;
    },
  },
  '/api/look': {
    limit: 1024,
    run(room, me, body) {
      const look = v.validLook(body?.look);
      if (look === undefined) return 400;
      if (!room.setLook(me, look)) return 429;
    },
  },
  '/api/boxtheme': {
    limit: SMALL,
    run(room, me, body) {
      const t = v.validBoxTheme(body);
      if (!t) return 400;
      if (!room.setBoxTheme(me, t)) return 403;
    },
  },
  '/api/boxdnd': {
    limit: SMALL,
    run(room, me, body) {
      const d = v.validBoxDnd(body);
      if (!d) return 400;
      if (!room.setBoxDnd(me, d)) return 403;
    },
  },
  '/api/boxtv': {
    limit: SMALL,
    run(room, me, body) {
      const t = v.validBoxTv(body);
      if (!t) return 400;
      if (!room.setBoxTv(me, t)) return 403;
    },
  },
  '/api/boxlayout': {
    limit: 32 * 1024,
    run(room, me, body) {
      const l = v.validBoxLayout(body);
      if (!l) return 400;
      if (!room.setBoxLayout(me, l)) return 403;
    },
  },
  '/api/chat': {
    limit: 4096,
    run(room, me, body) {
      const m = v.validChatMessage(body);
      if (!m) return 400;
      if (!room.sendChat(me, m)) return 429;
    },
  },
  '/api/channel': {
    limit: SMALL,
    run(room, me, body) {
      const op = v.validChannelOp(body);
      if (!op) return 400;
      const r = room.channelOp(me, op);
      if (r !== true) return [r === 'slow' ? 429 : 409, r];
    },
  },
  '/api/screen': {
    limit: SMALL,
    run(room, me, body) {
      const quality = body?.quality ?? DEFAULT_SCREEN_QUALITY;
      if (typeof body?.on !== 'boolean' || !SCREEN_QUALITIES.some(([k]) => k === quality)) return 400;
      const r = room.setScreen(me, body.on, quality);
      if (r !== true) return [409, r]; // [statut, motif]
    },
  },
};

/** Page d'un lien d'invitation : un bouton, pour que l'aperçu automatique d'un lien (chat, mail) ne le consomme pas. */
const invitePage = (token) => `<!doctype html><html lang="fr"><meta charset="utf-8"><title>partyMusic : rattacher cet appareil</title>
<h1>Rattacher cet appareil</h1>
<p>Ce lien autorise ce navigateur à ouvrir partyMusic, quelle que soit ton adresse IP. Il ne sert qu'une fois.</p>
<form method="post" action="${INVITE_PATH}?t=${encodeURIComponent(token)}"><button>Rattacher ce navigateur</button></form>`;

export function createRoutes({ room, statics, devices, allowlist = ALLOWLIST }) {
  // Liste blanche d'IP : une adresse inconnue ne voit rien du site (pas même la page de connexion),
  // sauf depuis un appareil rattaché (cookie pm_device, voir devices.js).
  const refused = new Map(); // ip -> dernier refus journalisé (une ligne par minute et par adresse)
  const allowed = (req) => {
    if (!allowlist) return true;
    const ip = clientIp(req);
    if (allowlist.allows(ip) || devices.of(req)) return true;
    const now = Date.now();
    if (now - (refused.get(ip) ?? 0) > 60_000) {
      refused.set(ip, now);
      console.warn(`Accès refusé (IP hors liste blanche) : ${ip}`);
    }
    return false;
  };
  const guard = createLoginGuard();
  const sessionOf = (req) => room.byToken(sessionToken(req));

  async function join(req, res) {
    const ip = clientIp(req);
    if (guard.isLocked(ip)) return send(res, 429, { error: 'Trop d’essais, réessayez dans quelques minutes.' });
    const body = await readJson(req, 2048);
    if (!DEV && !codeMatches(body?.code)) {
      guard.fail(ip);
      return send(res, 401, { error: 'Code d’accès incorrect.' });
    }
    guard.succeed(ip);
    const name = v.cleanName(body?.name);
    const same = (o) => o.name.trim().toLocaleLowerCase('fr') === name.trim().toLocaleLowerCase('fr');
    const old = sessionOf(req); // session de ce navigateur : remplacée (en silence si c'est le même prénom)
    if (old) room.remove(old, { silent: same(old) });
    // un prénom = une personne connectée : personne ne parle (ni n'écrit dans le chat) sous le nom d'un autre présent
    // même adresse IP : c'est sans doute la même personne (nouvel onglet, PC sorti de veille) ; on remplace l'ancienne session
    const twin = room.onlineByName(name);
    if (twin && twin.ip === ip) room.remove(twin, { silent: true });
    else if (twin) return send(res, 409, { error: `« ${name} » est déjà dans la salle : choisis un autre prénom (ou ajoute une initiale).` });
    if (room.isFull()) return send(res, 503, { error: 'La salle est pleine.' });
    const l = room.join(name, ip, { quiet: (!!old && same(old)) || (!!twin && twin.ip === ip) });
    const device = allowlist && devices.onJoin(req, l.name, { ipAllowed: allowlist.allows(ip) });
    return send(res, 200, { id: l.id, name: l.name }, { 'Set-Cookie': [sessionCookie(l.token), ...(device ? [device] : [])] });
  }

  // Gérer l'accès (inviter, retirer) : depuis une adresse de la liste, ou depuis un appareil rattaché par elle
  // (l'adresse peut avoir changé depuis). Un appareil invité ne peut pas inviter à son tour.
  const isAdmin = (req) => !!allowlist && (allowlist.allows(clientIp(req)) || devices.of(req)?.via === 'IP');

  async function devicesRoute(req, res, me) {
    const admin = isAdmin(req);
    if (req.method === 'GET') return send(res, 200, { enabled: !!allowlist, admin, devices: admin ? devices.list(req) : [] });
    const body = await readJson(req, SMALL);
    if (!allowlist) return send(res, 409, { error: 'disabled' });
    if (!admin) return send(res, 403, { error: 'admin' });
    if (body?.op === 'invite') {
      const token = devices.invite(me.name);
      return token ? send(res, 200, { token }) : send(res, 429, { error: 'invites' });
    }
    if (body?.op === 'remove') return devices.remove(body.id) ? send(res, 204) : send(res, 409, { error: 'unknown' });
    return send(res, 400, { error: 'bad request' });
  }

  /** Lien d'invitation : GET montre un bouton, POST (même origine) rattache le navigateur et ouvre le site. */
  function invite(req, res, token) {
    if (!allowlist) return send(res, 302, '', { Location: '/' });
    // Referrer-Policy same-origin, pas no-referrer : avec no-referrer, le navigateur envoie « Origin: null »
    // au POST du formulaire, et sameOrigin() le refuserait.
    if (req.method === 'GET') {
      return send(res, 200, invitePage(token), { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'same-origin' });
    }
    if (req.method !== 'POST' || !sameOrigin(req)) return send(res, 403, 'Requête refusée.');
    const cookie = devices.redeem(token);
    if (!cookie) return send(res, 410, 'Lien d’invitation inconnu, déjà utilisé ou expiré : demandes-en un nouveau.');
    return send(res, 303, '', { Location: '/', 'Set-Cookie': cookie });
  }

  function events(req, res, me) {
    openSse(res);
    room.connectEvents(me, res);
    req.on('close', () => room.disconnectEvents(me, res));
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x').pathname;
    if (statics.serve(req, res, url)) return;
    if (!url.startsWith('/api/')) return send(res, 404, 'Introuvable.');
    const post = req.method === 'POST';
    if (post && !sameOrigin(req)) return send(res, 403, { error: 'origin' });
    if (post && url === '/api/join') return join(req, res);

    const me = sessionOf(req);
    if (!me) return send(res, 401, { error: 'Non connecté.', codeRequired: !DEV });

    if (req.method === 'GET' && url === '/api/me') return send(res, 200, { id: me.id, name: me.name, x: me.x, y: me.y });
    if (req.method === 'GET' && url === '/api/events') return events(req, res, me);
    if ((req.method === 'GET' || post) && url === '/api/devices') return devicesRoute(req, res, me);
    if (post && url === '/api/leave') {
      room.remove(me);
      return send(res, 200, { ok: true }, { 'Set-Cookie': clearedSessionCookie() });
    }
    const action = post && ACTIONS[url];
    if (!action) return send(res, 404, { error: 'not found' });
    const result = action.run(room, me, await readJson(req, action.limit)) || 204;
    const [status, error = url.slice(5)] = Array.isArray(result) ? result : [result];
    return status === 204 ? send(res, 204) : send(res, status, { error });
  }

  function onRequest(req, res) {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === INVITE_PATH) return invite(req, res, u.searchParams.get('t') || '');
    if (!allowed(req)) {
      return send(res, 403, `Accès réservé : ton adresse IP (${clientIp(req)}) n'est pas autorisée.
` +
        'Demande un lien d’invitation à l’administrateur de partyMusic pour rattacher ce navigateur.');
    }
    handle(req, res).catch((err) => {
      if (res.headersSent) return;
      send(res, err instanceof HttpError ? err.status : 400, { error: 'bad request' });
    });
  }

  function onUpgrade(req, socket) {
    const refuse = (status) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    const path = new URL(req.url, 'http://x').pathname;
    if (!allowed(req)) return refuse('403 Forbidden');
    if (path !== '/api/audio' && path !== '/api/screen') return refuse('404 Not Found');
    if (!sameOrigin(req)) return refuse('403 Forbidden');
    const me = sessionOf(req);
    if (!me || !acceptUpgrade(req, socket)) return refuse('401 Unauthorized');
    if (path === '/api/audio') {
      const conn = serveWebSocket(socket, {
        onMessage: (data) => room.relayAudio(me, data),
        onClose: () => room.detachAudio(me, conn),
      });
      room.attachAudio(me, conn);
      return;
    }
    // une image clé peut peser plusieurs centaines de Ko : grandes trames, et une réserve plus large
    const conn = serveWebSocket(socket, {
      onMessage: (data) => room.relayScreen(me, data),
      onClose: () => room.detachScreen(me, conn),
      maxFrame: SCREEN_PACKET_MAX,
      maxBuffered: 8 * 1024 * 1024, // qualité maximale : quelques Mo par seconde
    });
    room.attachScreen(me, conn);
  }

  return { onRequest, onUpgrade, sweep(now) {
    guard.sweep(now);
    devices.sweep(now);
    for (const [ip, t] of refused) if (now - t > 60_000) refused.delete(ip);
  } };
}
