// Routes HTTP et WebSocket. Toutes les routes POST exigent la même origine (anti-CSRF) ;
// toutes sauf /api/join exigent une session (cookie pm_session).
//
//   POST /api/join        { name, code }       -> 200 { id, name } + cookie   | 401 code faux | 409 prénom déjà présent | 429 bloqué | 503 salle pleine
//   POST /api/leave       {}                   -> 200, cookie effacé
//   GET  /api/me                               -> 200 { id, name, x, y }      | 401 sans session
//   GET  /api/events      flux SSE : welcome (tout l'état), peers, dj, nowplaying, lights, board, boxname, boxtheme, boxlayout, boxdnd, look, chat, channels,
//                         presence ({ op: 'join' | 'leave', id, name } : arrivée ou départ, pas pour une simple reconnexion)
//   POST /api/pos         { x, y }             position en unités salle
//   POST /api/dance       { style, power }
//   POST /api/lights      { mode, color }      pour tout le monde
//   POST /api/seat        { seat | null }      -> 409 si le poste est pris
//   POST /api/board       { op: 'add', b, item } | { op: 'clear', b } (b : tableau, 0 = hall)  -> 429 si trop rapide
//   POST /api/dj          { on: boolean }      prendre la main / la rendre -> 429 si trop rapide
//   POST /api/nowplaying  { title }            -> 409 si l'on n'est pas le DJ (ou trop rapide)
//   POST /api/boxname     { box, name }        renommer le box où l'on est (nom vide : nom d'origine) -> 403 sinon
//   POST /api/boxtheme    { box, theme }       décoration du box où l'on est (BOX_THEMES) -> 403 sinon
//   POST /api/boxlayout   { box, layout|null } aménagement du box où l'on est (shared.js ; null : d'origine) -> 403 sinon
//   POST /api/boxdnd      { box, on }          « ne pas déranger » du box où l'on est (s'éteint quand il se vide) -> 403 sinon
//   POST /api/screen      { on, quality? }     partager son écran dans son box (qualité : SCREEN_QUALITIES) -> 409 { error: 'box' | 'full' }
//   POST /api/look        { look | null }      son personnage (null : celui tiré du prénom) -> 429 si trop rapide
//   POST /api/voicestate  { mic, deaf }        micro ouvert, son coupé (affichés au-dessus de la tête) -> 429 si trop rapide
//   POST /api/chat        { channel, text }    message dans un salon -> 429 trop rapide ou salon inconnu (événement chat)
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

const SMALL = 256; // octets : la plupart des messages tiennent largement

/**
 * Routes authentifiées « simples » : corps JSON validé -> statut HTTP.
 * run(room, me, body) renvoie true / undefined (204) ou un code d'erreur.
 */
const ACTIONS = {
  '/api/pos': { limit: SMALL, run: (room, me, body) => { const p = v.validPos(body); if (!p) return 400; room.move(me, p); } },
  '/api/dance': { limit: SMALL, run: (room, me, body) => { const d = v.validDance(body); if (!d) return 400; room.setDance(me, d); } },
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

export function createRoutes({ room, statics, allowlist = ALLOWLIST }) {
  // Liste blanche d'IP : une adresse inconnue ne voit rien du site (pas même la page de connexion).
  const refused = new Map(); // ip -> dernier refus journalisé (une ligne par minute et par adresse)
  const allowed = (req) => {
    if (!allowlist) return true;
    const ip = clientIp(req);
    if (allowlist.allows(ip)) return true;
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
    return send(res, 200, { id: l.id, name: l.name }, { 'Set-Cookie': sessionCookie(l.token) });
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
    if (!allowed(req)) return send(res, 403, `Accès réservé : ton adresse IP (${clientIp(req)}) n'est pas autorisée.`);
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
    for (const [ip, t] of refused) if (now - t > 60_000) refused.delete(ip);
  } };
}
