// État partagé de la salle : participants, DJ, titre en cours, lumières, tableau blanc, postes,
// noms des box, partages d'écran, allure des personnages et chat (salons et messages, gardés en base).
// Les entrées sont déjà validées (validate.js) : ce module ne fait que les transitions d'état et la diffusion.
import crypto from 'node:crypto';
import { emit, ssePing } from './http.js';
import { createRateLimiter } from './rate-limit.js';
import { OFFLINE_GRACE, SESSION_MAX_AGE } from './config.js';
import {
  AUDIO, SCREEN, SPAWN, DEFAULT_DANCE, DEFAULT_LIGHTS, MAX_LISTENERS, BOARD_MAX_ITEMS, BOARD_MAX_COORDS,
  BOX_NAMES, DEFAULT_BOX_THEMES, TV_OFF, SCREEN_MAX_PER_BOX, SCREEN_PACKET_MAX, DEFAULT_SCREEN_QUALITY, screenBytes, boxAt, voiceReaches,
  CHAT_HISTORY, CHAT_CHANNELS_MAX, CHAT_DEFAULT_CHANNEL, BOXES, BOX_SEAT_MAX, defaultLayout, boxSeats, sameSeat, channelTvs, boardSlots, boxBoardId,
} from '../public/shared.js';

const AUDIO_PACKET_MAX = 4000; // octets ; un paquet Opus de 20 ms en fait quelques centaines
/** Octets en attente vers un spectateur au-delà desquels il saute jusqu'à la prochaine image clé : ~1 s du débit de ce partage. */
const viewerLag = (sender) => Math.max(2 * 1024 * 1024, screenBytes(sender.screenQuality).rate * 0.8);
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
 * @property {number|null} screen  box où l'on partage son écran (null : pas de partage)
 * @property {object|null} look    allure choisie (validLook), null : tirée du prénom
 * @property {boolean} mic         micro ouvert (affiché au-dessus de la tête : barré sinon)
 * @property {boolean} deaf        son coupé (casque barré au-dessus de la tête)
 * @property {import('node:http').ServerResponse|null} sse  flux d'événements ouvert (null = hors ligne)
 * @property {{send: Function, ping: Function, close: Function}|null} ws  WebSocket audio
 * @property {{send: Function, ping: Function, close: Function}|null} screenWs  WebSocket du partage d'écran
 * @property {number} offlineSince  0 si en ligne
 * @property {Record<string, Function>} limits  anti-spam par type d'action
 */

/** @param {{store: ReturnType<import('./store.js').createStore>}} o */
export function createRoom({ store }) {
  /** @type {Map<string, Listener>} */
  const listeners = new Map();
  const byToken = new Map();
  let dj = null; // id du participant qui diffuse
  let nowPlaying = '';
  let lights = { ...DEFAULT_LIGHTS };
  // 0 : hall, 1 + b : box b ; relus en base (store.js) : un redémarrage n'efface pas les tableaux
  const boards = store.boardItems().map((items) => ({ items, coords: items.reduce((n, it) => n + coordsOf(it), 0) }));
  const saved = store.boxNames(); // noms gardés en base (store.js)
  const boxNames = BOX_NAMES.map((name, b) => saved.get(b)?.name ?? name);
  const savedThemes = store.boxThemes();
  const boxThemes = DEFAULT_BOX_THEMES.map((theme, b) => savedThemes.get(b)?.theme ?? theme);
  const savedLayouts = store.boxLayouts();
  const boxLayouts = BOXES.map((_, b) => savedLayouts.get(b)?.layout ?? null); // null : aménagement d'origine
  const layoutOf = (b) => boxLayouts[b] ?? defaultLayout(BOXES[b].side);
  // places de chaque box : son aménagement, puis les fauteuils et canapés du décor de son thème (shared.js)
  const seatCounts = BOXES.map((_, b) => boxSeats(layoutOf(b), boxThemes[b]).length);
  /**
   * L'aménagement ou le thème du box b vient de changer (before : ses anciennes places) : ceux qui y sont assis gardent
   * la place qui est au même endroit (son numéro peut changer), les autres se lèvent. Même calcul chez eux (room.js).
   */
  function reseat(b, before) {
    const after = boxSeats(layoutOf(b), boxThemes[b]);
    seatCounts[b] = after.length;
    for (const o of listeners.values()) {
      if (o.seat === null || Math.floor(o.seat / BOX_SEAT_MAX) !== b) continue;
      const j = sameSeat(before, after, o.seat % BOX_SEAT_MAX);
      o.seat = j < 0 ? null : b * BOX_SEAT_MAX + j;
      peersDirty = true;
    }
  }
  const boxDnd = BOXES.map(() => false); // « ne pas déranger » : lampe rouge à la porte ; s'éteint quand le box se vide
  // Chaîne de chaque télé de chaînes d'un box (rang dans tv-channels.json ; la télé : rang dans channelTvs de son aménagement) ; tout s'éteint
  // quand le box se vide. Le tableau suit le nombre de télés de l'aménagement (fitTvs).
  const boxTv = BOXES.map((_, b) => channelTvs(layoutOf(b)).map(() => TV_OFF));
  const tvOn = (box) => boxTv[box].some((c) => c !== TV_OFF);
  /** Le nombre de télés du box a pu changer : les chaînes des télés restantes sont gardées, dans l'ordre. */
  function fitTvs(box) {
    const n = channelTvs(layoutOf(box)).length, cur = boxTv[box];
    if (n === cur.length) return;
    boxTv[box] = Array.from({ length: n }, (_, i) => cur[i] ?? TV_OFF);
    broadcast('boxtv', { box, channels: boxTv[box], tv: -1, channel: TV_OFF, by: '', byId: '' });
  }
  let peersDirty = false;
  // Sessions gardées en base après un départ (onglet fermé depuis plus de OFFLINE_GRACE) : jeton -> ouverture.
  // À leur retour, l'arrivée est de nouveau annoncée (au contraire d'une session relue après un redémarrage).
  const away = new Map();

  const online = () => [...listeners.values()].filter((l) => l.sse);
  /** Salons et derniers messages de chacun (arrivée dans la salle). */
  const chatState = () => {
    const channels = store.chatChannels();
    return { channels, messages: channels.flatMap((c) => store.chatHistory(c.id, CHAT_HISTORY)) };
  };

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

  /**
   * Retire un participant. silent : il revient aussitôt sous une nouvelle session (nouvel onglet, reconnexion) :
   * pas d'annonce de départ. keepSession : la session reste en base (parti en fermant l'onglet, pas en quittant
   * la salle) : il revient sans ressaisir le code tant qu'elle n'a pas expiré.
   */
  function remove(l, { silent = false, keepSession = false } = {}) {
    if (!listeners.has(l.id)) return;
    if (l.announced && !silent) broadcast('presence', { op: 'leave', id: l.id, name: l.name }, l.id);
    listeners.delete(l.id);
    byToken.delete(l.token);
    if (keepSession) away.set(l.token, l.since);
    else store.deleteSession(l.token);
    l.sse?.end();
    l.ws?.close();
    l.screenWs?.close();
    if (dj === l.id) setDj(null);
    peersDirty = true;
    releaseEmpty();
  }

  /** Efface un tableau pour tout le monde (tableau enlevé de l'aménagement). */
  function clearBoard(b) {
    if (!boards[b].items.length) return;
    boards[b].items = [];
    boards[b].coords = 0;
    store.clearBoard(b);
    broadcast('board', { op: 'clear', b });
  }

  /**
   * Les box où il n'y a plus personne de connecté repassent en accès libre (« ne pas déranger ») et leur télé
   * s'éteint : personne ne la regarde, et celui qui entre ne tombe pas sur une chaîne laissée là.
   */
  function releaseEmpty() {
    BOXES.forEach((_, box) => {
      if (!boxDnd[box] && !tvOn(box)) return;
      if (online().some((o) => boxAt(o.x, o.y) === box)) return;
      if (boxDnd[box]) { boxDnd[box] = false; broadcast('boxdnd', { box, on: false, by: '', byId: '' }); }
      if (tvOn(box)) {
        boxTv[box] = boxTv[box].map(() => TV_OFF);
        broadcast('boxtv', { box, channels: boxTv[box], tv: -1, channel: TV_OFF, by: '', byId: '' });
      }
    });
  }

  const self = {
    isFull: () => listeners.size >= MAX_LISTENERS,
    /**
     * Session de ce jeton, si elle n'a pas dépassé SESSION_MAX_AGE (le cookie expire aussi côté navigateur).
     * Inconnue en mémoire (le serveur a redémarré) : relue en base, la personne revient sans ressaisir le code.
     */
    byToken(token, now = Date.now()) {
      if (!token) return undefined;
      const fresh = (since) => now - since <= SESSION_MAX_AGE * 1000;
      const l = byToken.get(token);
      if (l) return fresh(l.since) ? l : undefined;
      const s = store.session(token);
      if (!s) return undefined;
      // expirée, salle pleine, ou prénom repris entre-temps par quelqu'un d'autre : il faut se reconnecter
      if (!fresh(s.since) || self.isFull() || self.onlineByName(s.name)) { store.deleteSession(token); away.delete(token); return undefined; }
      const quiet = !away.delete(token); // de retour après être parti : son arrivée est annoncée
      return self.join(s.name, s.ip, { quiet, restore: { ...s, token } });
    },
    /** Participant connecté (flux ouvert) qui porte ce prénom, casse et espaces ignorés. */
    onlineByName: (name) => {
      const key = String(name).trim().toLocaleLowerCase('fr');
      return online().find((o) => o.name.trim().toLocaleLowerCase('fr') === key);
    },
    remove,

    /** Nouveau participant (hors ligne tant que son flux d'événements n'est pas ouvert). */
    /** quiet : remplace une session de la même personne (pas d'annonce d'arrivée). */
    /** restore : session relue en base après un redémarrage ({ id, token, since }). */
    join(name, ip = '', { quiet = false, restore = null } = {}) {
      /** @type {Listener} */
      const l = {
        id: restore?.id ?? crypto.randomBytes(ID_BYTES).toString('hex'),
        token: restore?.token ?? crypto.randomBytes(32).toString('base64url'),
        since: restore?.since ?? Date.now(), // ouverture de la session (expire après SESSION_MAX_AGE)
        ip,                // adresse à la connexion (un même prénom depuis la même adresse remplace l'ancienne session)
        announced: quiet,  // arrivée déjà annoncée aux autres (ou à taire : simple reconnexion)
        name,
        x: SPAWN.x + (Math.random() - 0.5) * SPAWN.spread,
        y: SPAWN.y,
        dance: { ...DEFAULT_DANCE },
        seat: null,
        screen: null,
        look: store.lookOf(name),
        mic: false,
        deaf: false,
        sse: null,
        ws: null,
        screenWs: null,
        offlineSince: Date.now(),
        limits: {
          lights: createRateLimiter(3, 3),
          emote: createRateLimiter(1, 3),       // émotes : diffusées à tous
          board: createRateLimiter(25, 50),
          audio: createRateLimiter(150, 300),
          screen: createRateLimiter(150, 300), // jusqu'à 60 images + 50 paquets de son par seconde
          screenBytes: null, // octets : plafond selon la qualité du partage (setScreen)
          boxName: createRateLimiter(1, 5),
          boxTheme: createRateLimiter(1, 4),
          boxTv: createRateLimiter(2, 8),       // zapper : diffusé à tous
          boxLayout: createRateLimiter(0.5, 4), // aménagement enregistré : diffusé à tous
          look: createRateLimiter(1, 5),
          voiceState: createRateLimiter(5, 10),
          dj: createRateLimiter(0.5, 3),        // prendre / rendre la main : diffusé à tous
          nowPlaying: createRateLimiter(1, 5),  // titre en cours : diffusé à tous
          chat: createRateLimiter(2, 8),        // messages : 2 par seconde, rafales de 8
          channels: createRateLimiter(0.2, 5),  // salons créés, renommés, supprimés : 1 toutes les 5 s, rafales de 5
        },
      };
      listeners.set(l.id, l);
      byToken.set(l.token, l);
      if (!restore) store.saveSession(l.token, l);
      return l;
    },

    /** Flux d'événements ouvert : on envoie tout l'état d'un coup (événement « welcome »). */
    connectEvents(l, res) {
      l.sse?.end();
      l.sse = res;
      l.offlineSince = 0;
      emit(res, 'welcome', {
        id: l.id, name: l.name, x: l.x, y: l.y, dance: l.dance, seat: l.seat,
        nowPlaying, lights, boards: boards.map((b) => b.items), dj: djInfo(), boxNames, boxThemes, boxLayouts, boxDnd, boxTv, look: l.look,
        chat: chatState(),
        // allures des autres : envoyées à part, pas dans « peers » qui part 10 fois par seconde
        looks: Object.fromEntries(online().filter((o) => o.look && o.id !== l.id).map((o) => [o.id, o.look])),
      });
      if (l.look) broadcast('look', { id: l.id, look: l.look }, l.id);
      if (!l.announced) { // première connexion du flux : on annonce l'arrivée (son chez les autres)
        l.announced = true;
        broadcast('presence', { op: 'join', id: l.id, name: l.name }, l.id);
      }
      peersDirty = true;
    },
    disconnectEvents(l, res) {
      if (l.sse !== res) return; // un flux plus récent a déjà pris le relais
      l.sse = null;
      l.offlineSince = Date.now();
      l.screen = null;
      l.mic = false; // la page fermée, son micro l'est aussi
      if (dj === l.id) setDj(null);
      peersDirty = true;
      releaseEmpty();
    },

    /** Prendre la main (sans demander) ou la rendre. */
    /** false : trop rapide. */
    claimDj(l, on) {
      if (!l.limits.dj()) return false;
      if (on) setDj(l.id);
      else if (dj === l.id) setDj(null);
      return true;
    },
    /** false si l n'est pas le DJ. */
    setNowPlaying(l, title) {
      if (dj !== l.id || !l.limits.nowPlaying()) return false;
      nowPlaying = title;
      broadcast('nowplaying', { title });
      return true;
    },

    move(l, { x, y }) {
      const was = boxAt(l.x, l.y);
      l.x = x; l.y = y;
      if (was >= 0 && (boxDnd[was] || tvOn(was)) && boxAt(x, y) !== was) releaseEmpty(); // sorti d'un box en « ne pas déranger » ou télé allumée
      if (l.screen !== null && boxAt(x, y) !== l.screen) l.screen = null; // sorti du box : le partage s'arrête
      peersDirty = true;
    },
    setDance(l, dance) { l.dance = dance; peersDirty = true; },
    /** Joue une émote (EMOTES), vue de tous. false si trop rapide. */
    emote(l, emote) {
      if (!l.limits.emote()) return false;
      broadcast('emote', { id: l.id, emote });
      return true;
    },

    /** Un poste ne peut être occupé que par une personne connectée à la fois. false si déjà pris. */
    takeSeat(l, seat) {
      // place d'un box : elle doit exister dans son aménagement actuel
      if (seat !== null && seat < BOXES.length * BOX_SEAT_MAX && seat % BOX_SEAT_MAX >= seatCounts[Math.floor(seat / BOX_SEAT_MAX)]) return false;
      if (seat !== null && online().some((o) => o.seat === seat && o.id !== l.id)) return false;
      l.seat = seat;
      peersDirty = true;
      return true;
    },

    /**
     * Partager son écran dans le box où l'on est (avec sa qualité, SCREEN_QUALITIES), ou arrêter.
     * Rappelé en cours de partage pour changer de qualité. 'box' : pas dans un box ; 'full' : déjà
     * SCREEN_MAX_PER_BOX partages dans ce box.
     */
    setScreen(l, on, quality = DEFAULT_SCREEN_QUALITY) {
      if (!on) { l.screen = null; peersDirty = true; return true; }
      const box = boxAt(l.x, l.y);
      if (box < 0) return 'box';
      if (l.screen !== box && online().filter((o) => o.screen === box).length >= SCREEN_MAX_PER_BOX) return 'full';
      if (l.screenQuality !== quality || !l.limits.screenBytes) {
        const cap = screenBytes(quality);
        l.limits.screenBytes = createRateLimiter(cap.rate, cap.burst);
        l.screenQuality = quality;
      }
      l.screen = box;
      peersDirty = true;
      return true;
    },

    /** Micro ouvert / son coupé, montrés aux autres au-dessus de la tête. false si trop rapide. */
    setVoiceState(l, { mic, deaf }) {
      if (!l.limits.voiceState()) return false;
      l.mic = mic;
      l.deaf = deaf;
      peersDirty = true;
      return true;
    },

    /** Change son personnage (null : celui tiré du prénom), gardé en base pour ce prénom. false si trop rapide. */
    setLook(l, look) {
      if (!l.limits.look()) return false;
      l.look = look;
      store.setLook(l.name, look);
      broadcast('look', { id: l.id, look });
      return true;
    },

    /**
     * Change la décoration d'un box (seulement depuis l'intérieur), gardée en base. false si refusé.
     * Ceux qui étaient assis sur un fauteuil du décor se lèvent, sauf s'il y en a un au même endroit (reseat).
     */
    setBoxTheme(l, { box, theme }) {
      if (boxAt(l.x, l.y) !== box || !l.limits.boxTheme()) return false;
      const before = boxSeats(layoutOf(box), boxThemes[box]);
      boxThemes[box] = theme;
      reseat(box, before); // les fauteuils du décor changent ; les postes et la table restent
      store.setBoxTheme(box, theme === DEFAULT_BOX_THEMES[box] ? null : theme, l.name);
      broadcast('boxtheme', { box, theme, by: l.name, byId: l.id });
      return true;
    },

    /**
     * Change l'aménagement d'un box (seulement depuis l'intérieur), gardé en base ; null : celui d'origine.
     * Les places du box changent : ceux qui y étaient assis restent sur leur place si elle n'a pas bougé (reseat).
     */
    setBoxLayout(l, { box, layout }) {
      if (boxAt(l.x, l.y) !== box || !l.limits.boxLayout()) return false;
      const before = boxSeats(layoutOf(box), boxThemes[box]);
      const slotsBefore = boardSlots(layoutOf(box)), slotsAfter = boardSlots(layout ?? defaultLayout(BOXES[box].side));
      boxLayouts[box] = layout;
      store.setBoxLayout(box, layout, l.name);
      reseat(box, before);
      peersDirty = true;
      broadcast('boxlayout', { box, layout, by: l.name, byId: l.id });
      fitTvs(box);
      // un tableau blanc enlevé emporte sa page : un tableau reposé à cet emplacement repart d'une page blanche
      for (const n of slotsBefore) if (!slotsAfter.has(n)) clearBoard(boxBoardId(box, n));
      return true;
    },

    /** « Ne pas déranger » pour un box (seulement depuis l'intérieur), pour tout le monde. false si refusé. */
    setBoxDnd(l, { box, on }) {
      if (boxAt(l.x, l.y) !== box || !l.limits.boxTheme()) return false;
      if (boxDnd[box] === on) return true;
      boxDnd[box] = on;
      broadcast('boxdnd', { box, on, by: l.name, byId: l.id });
      return true;
    },

    /** Chaîne de la télé tv d'un box (seulement depuis l'intérieur), pour tout le monde. false si refusé. */
    setBoxTv(l, { box, tv, channel }) {
      if (boxAt(l.x, l.y) !== box || tv >= boxTv[box].length || !l.limits.boxTv()) return false;
      if (boxTv[box][tv] === channel) return true;
      boxTv[box][tv] = channel;
      broadcast('boxtv', { box, channels: boxTv[box], tv, channel, by: l.name, byId: l.id });
      return true;
    },

    /** Renomme un box (seulement depuis l'intérieur). Nom vide : nom d'origine. false si refusé. */
    renameBox(l, { box, name }) {
      if (boxAt(l.x, l.y) !== box || !l.limits.boxName()) return false;
      boxNames[box] = name || BOX_NAMES[box];
      store.setBoxName(box, name && name !== BOX_NAMES[box] ? name : null, l.name);
      broadcast('boxname', { box, name: boxNames[box], by: l.name, byId: l.id });
      return true;
    },

    /** Changement des lumières pour tous (ignoré silencieusement en cas de rafale). */
    /** Message de chat (validChatMessage). false : trop rapide ou salon inconnu. */
    sendChat(l, { channel, text }) {
      if (!store.chatChannels().some((c) => c.id === channel) || !l.limits.chat()) return false;
      const m = store.addMessage(channel, l.name, text, Date.now());
      broadcast('chat', { ...m, authorId: l.id });
      return true;
    },
    /** Créer, renommer, supprimer un salon (validChannelOp). Renvoie true, ou un motif d'erreur. */
    channelOp(l, op) {
      const channels = store.chatChannels();
      if (op.op !== 'create' && !channels.some((c) => c.id === op.id)) return 'unknown';
      if (op.op !== 'create' && op.id === CHAT_DEFAULT_CHANNEL) return 'default'; // « général » reste tel quel
      if (op.op === 'create' && channels.length >= CHAT_CHANNELS_MAX) return 'full';
      if (!l.limits.channels()) return 'slow';
      if (op.op === 'create') store.addChannel(op.name, l.name);
      else if (op.op === 'rename') store.renameChannel(op.id, op.name, l.name);
      else store.deleteChannel(op.id);
      broadcast('channels', { channels: store.chatChannels(), op: op.op, id: op.id ?? null, by: l.name });
      return true;
    },
    setLights(l, next) {
      if (!l.limits.lights()) return;
      lights = { ...next, by: l.name };
      broadcast('lights', lights);
    },

    /** Opération sur un tableau (op.b), diffusée à tous sauf à son auteur. false si trop rapide. */
    boardOp(l, op) {
      if (!l.limits.board()) return false;
      const board = boards[op.b];
      if (op.op === 'clear') {
        board.items = [];
        board.coords = 0;
        store.clearBoard(op.b);
      } else {
        board.items.push(op.item);
        board.coords += coordsOf(op.item);
        store.addBoardItem(op.b, op.item);
        // trop d'éléments ou de coordonnées : les plus anciens disparaissent d'abord
        const { items } = board;
        let dropped = 0;
        while (items.length > 1 && (items.length > BOARD_MAX_ITEMS || board.coords > BOARD_MAX_COORDS)) { board.coords -= coordsOf(items.shift()); dropped++; }
        if (dropped) store.dropBoardItems(op.b, dropped);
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
        if (kind === AUDIO.VOICE && !voiceReaches(from, l)) continue;
        l.ws.send(out);
      }
    },

    attachScreen(l, conn) {
      l.screenWs?.close();
      l.screenWs = conn;
    },
    detachScreen(l, conn) { if (l.screenWs === conn) l.screenWs = null; },

    /**
     * Paquet du partage d'écran (image ou son), relayé aux seules personnes du box de l'émetteur.
     * client -> serveur [type][données] ; serveur -> clients [type][id émetteur][données].
     */
    relayScreen(from, data) {
      if (data.length < 2 || data.length > SCREEN_PACKET_MAX) return;
      const kind = data[0];
      if (kind === SCREEN.KEY_REQUEST) { // un spectateur demande une image clé à quelqu'un qui partage dans son box
        if (data.length !== 9 || !from.limits.screen()) return;
        const target = listeners.get(data.subarray(1).toString('hex'));
        if (target?.screenWs && target.screen !== null && target.screen === boxAt(from.x, from.y)) {
          target.screenWs.send(Buffer.concat([Buffer.from([kind]), Buffer.from(from.id, 'hex')]));
        }
        return;
      }
      if ((kind !== SCREEN.VIDEO && kind !== SCREEN.AUDIO) || from.screen === null) return;
      const now = Date.now();
      if (!from.limits.screen(now) || !from.limits.screenBytes?.(now, data.length)) return; // trop de paquets ou d'octets
      const out = Buffer.concat([Buffer.from([kind]), Buffer.from(from.id, 'hex'), data.subarray(1)]);
      const key = kind === SCREEN.VIDEO && (data[1] & 1) === 1;
      for (const l of listeners.values()) {
        if (!l.screenWs || l.id === from.id || boxAt(l.x, l.y) !== from.screen) continue;
        if (kind === SCREEN.VIDEO) {
          // Spectateur qui reçoit trop lentement : plutôt que d'accumuler des secondes de retard, on saute ses images
          // jusqu'à la prochaine image clé (lui seul : les autres continuent normalement), demandée tout de suite.
          l.screenLag ??= new Set();
          const lag = viewerLag(from);
          if (!l.screenLag.has(from.id) && l.screenWs.buffered() > lag) {
            l.screenLag.add(from.id);
            from.screenWs?.send(Buffer.concat([Buffer.from([SCREEN.KEY_REQUEST]), Buffer.from(l.id, 'hex')]));
          }
          if (l.screenLag.has(from.id)) {
            if (!key || l.screenWs.buffered() > lag) continue;
            l.screenLag.delete(from.id);
          }
        }
        l.screenWs.send(out);
      }
    },

    /** Diffuse la liste des participants si elle a changé (appelé 10 fois par seconde). */
    flushPeers() {
      if (!peersDirty) return;
      peersDirty = false;
      broadcast('peers', online().map(({ id, name, x, y, dance, seat, screen, mic, deaf }) => ({ id, name, x, y, dance, seat, screen, mic, deaf, dj: id === dj })));
    },

    /** Ménage périodique : sessions hors ligne trop longtemps, et pings pour garder les connexions à travers les proxys. */
    sweep(now = Date.now()) {
      store.deleteSessionsBefore(now - SESSION_MAX_AGE * 1000); // sessions gardées en base jamais revenues
      for (const [token, since] of away) if (now - since > SESSION_MAX_AGE * 1000) away.delete(token);
      for (const l of listeners.values()) {
        if (!l.sse && now - l.offlineSince > OFFLINE_GRACE) { remove(l, { keepSession: true }); continue; }
        if (now - l.since > SESSION_MAX_AGE * 1000) { remove(l); continue; } // session expirée : il faut ressaisir le code
        ssePing(l.sse);
        l.ws?.ping();
        l.screenWs?.ping();
      }
    },
  };
  return self;
}
