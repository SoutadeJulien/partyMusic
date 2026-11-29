// État partagé de la salle : participants, DJ, titre en cours, lumières, tableau blanc, postes.
// Les entrées sont déjà validées (validate.js) : ce module ne fait que les transitions d'état et la diffusion.
import crypto from 'node:crypto';
import { emit, ssePing } from './http.js';
import { createRateLimiter } from './rate-limit.js';
import { OFFLINE_GRACE } from './config.js';
import {
  AUDIO, SPAWN, DEFAULT_DANCE, DEFAULT_LIGHTS, VOICE_RELAY_RANGE, MAX_LISTENERS, BOARD_MAX_ITEMS, BOARD_MAX_COORDS,
} from '../public/shared.js';

const AUDIO_PACKET_MAX = 4000; // octets ; un paquet Opus de 20 ms en fait quelques centaines
const ID_BYTES = 8;
const coordsOf = (item) => item.p?.length ?? 2;

/**
 * @typedef {object} Listener
 * @property {string} id      identifiant public (16 caractères hexadécimaux)
 * @property {string} token   jeton de session (cookie), secret
 * @property {string} name
 * @property {number} x
 * @property {number} y
 * @property {{style: string, power: number}} dance
 * @property {number|null} seat
 * @property {import('node:http').ServerResponse|null} sse  flux d'événements ouvert (null = hors ligne)
 * @property {{send: Function, ping: Function, close: Function}|null} ws  WebSocket audio
 * @property {number} offlineSince  0 si en ligne
 * @property {Record<string, Function>} limits  anti-spam par type d'action
 */

export function createRoom() {
  /** @type {Map<string, Listener>} */
  const listeners = new Map();
  const byToken = new Map();
  let dj = null; // id du participant qui diffuse
  let nowPlaying = '';
  let lights = { ...DEFAULT_LIGHTS };
  let board = [];
  let boardCoords = 0;
  let peersDirty = false;

  const online = () => [...listeners.values()].filter((l) => l.sse);
  function broadcast(event, data, exceptId = null) {
    for (const l of listeners.values()) if (l.sse && l.id !== exceptId) emit(l.sse, event, data);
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

  function remove(l) {
    listeners.delete(l.id);
    byToken.delete(l.token);
    l.sse?.end();
    l.ws?.close();
    if (dj === l.id) setDj(null);
    peersDirty = true;
  }

  return {
    isFull: () => listeners.size >= MAX_LISTENERS,
    byToken: (token) => byToken.get(token),
    remove,

    /** Nouveau participant (hors ligne tant que son flux d'événements n'est pas ouvert). */
    join(name) {
      /** @type {Listener} */
      const l = {
        id: crypto.randomBytes(ID_BYTES).toString('hex'),
        token: crypto.randomBytes(32).toString('base64url'),
        name,
        x: SPAWN.x + (Math.random() - 0.5) * SPAWN.spread,
        y: SPAWN.y,
        dance: { ...DEFAULT_DANCE },
        seat: null,
        sse: null,
        ws: null,
        offlineSince: Date.now(),
        limits: {
          lights: createRateLimiter(3, 3),
          board: createRateLimiter(25, 50),
          audio: createRateLimiter(150, 300),
        },
      };
      listeners.set(l.id, l);
      byToken.set(l.token, l);
      return l;
    },

    /** Flux d'événements ouvert : on envoie tout l'état d'un coup (événement « welcome »). */
    connectEvents(l, res) {
      l.sse?.end();
      l.sse = res;
      l.offlineSince = 0;
      emit(res, 'welcome', {
        id: l.id, name: l.name, x: l.x, y: l.y, dance: l.dance, seat: l.seat,
        nowPlaying, lights, board, dj: djInfo(),
      });
      peersDirty = true;
    },
    disconnectEvents(l, res) {
      if (l.sse !== res) return; // un flux plus récent a déjà pris le relais
      l.sse = null;
      l.offlineSince = Date.now();
      if (dj === l.id) setDj(null);
      peersDirty = true;
    },

    /** Prendre la main (sans demander) ou la rendre. */
    claimDj(l, on) {
      if (on) setDj(l.id);
      else if (dj === l.id) setDj(null);
    },
    /** false si l n'est pas le DJ. */
    setNowPlaying(l, title) {
      if (dj !== l.id) return false;
      nowPlaying = title;
      broadcast('nowplaying', { title });
      return true;
    },

    move(l, { x, y }) { l.x = x; l.y = y; peersDirty = true; },
    setDance(l, dance) { l.dance = dance; peersDirty = true; },

    /** Un poste ne peut être occupé que par une personne connectée à la fois. false si déjà pris. */
    takeSeat(l, seat) {
      if (seat !== null && online().some((o) => o.seat === seat && o.id !== l.id)) return false;
      l.seat = seat;
      peersDirty = true;
      return true;
    },

    /** Changement des lumières pour tous (ignoré silencieusement en cas de rafale). */
    setLights(l, next) {
      if (!l.limits.lights()) return;
      lights = { ...next, by: l.name };
      broadcast('lights', lights);
    },

    /** Opération sur le tableau, diffusée à tous sauf à son auteur. false si trop rapide. */
    boardOp(l, op) {
      if (!l.limits.board()) return false;
      if (op.op === 'clear') {
        board = [];
        boardCoords = 0;
      } else {
        board.push(op.item);
        boardCoords += coordsOf(op.item);
        // trop d'éléments ou de coordonnées : les plus anciens disparaissent d'abord
        while (board.length > 1 && (board.length > BOARD_MAX_ITEMS || boardCoords > BOARD_MAX_COORDS)) boardCoords -= coordsOf(board.shift());
      }
      broadcast('board', op, l.id);
      return true;
    },

    attachAudio(l, conn) {
      l.ws?.close();
      l.ws = conn;
    },
    detachAudio(l, conn) { if (l.ws === conn) l.ws = null; },

    /**
     * Paquet audio reçu : client -> serveur [type][opus] ; serveur -> clients [type][id émetteur][opus].
     * La musique part vers tout le monde (DJ seulement), la voix vers les personnes assez proches.
     */
    relayAudio(from, data) {
      if (data.length < 2 || data.length > AUDIO_PACKET_MAX) return;
      const kind = data[0];
      if (kind === AUDIO.MUSIC ? dj !== from.id : kind !== AUDIO.VOICE) return;
      if (!from.limits.audio()) return;
      const out = Buffer.concat([Buffer.from([kind]), Buffer.from(from.id, 'hex'), data.subarray(1)]);
      for (const l of listeners.values()) {
        if (!l.ws || l.id === from.id) continue;
        if (kind === AUDIO.VOICE && Math.hypot(l.x - from.x, l.y - from.y) > VOICE_RELAY_RANGE) continue;
        l.ws.send(out);
      }
    },

    /** Diffuse la liste des participants si elle a changé (appelé 10 fois par seconde). */
    flushPeers() {
      if (!peersDirty) return;
      peersDirty = false;
      broadcast('peers', online().map(({ id, name, x, y, dance, seat }) => ({ id, name, x, y, dance, seat, dj: id === dj })));
    },

    /** Ménage périodique : sessions hors ligne trop longtemps, et pings pour garder les connexions à travers les proxys. */
    sweep(now = Date.now()) {
      for (const l of listeners.values()) {
        if (!l.sse && now - l.offlineSince > OFFLINE_GRACE) { remove(l); continue; }
        ssePing(l.sse);
        l.ws?.ping();
      }
    },
  };
}
