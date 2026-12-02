// Assemble le serveur : fichiers statiques, état de la salle, routes, tâches périodiques.
// Séparé de server.js (démarrage) pour pouvoir lancer un serveur complet dans les tests.
import http from 'node:http';
import https from 'node:https';
import { PUBLIC_DIR, DATA_DIR } from './config.js';
import { createStatic } from './static.js';
import { createRoom } from './room.js';
import { createRoutes } from './routes.js';
import { createStore } from './store.js';
import { createDevices } from './devices.js';

const PEERS_EVERY = 100;   // ms : liste des participants (positions) au plus 10 fois par seconde
const SWEEP_EVERY = 20_000; // ms : ménage et pings (certains proxys coupent après 60 s de silence)

/**
 * @param {object} [o]
 * @param {{key: Buffer, cert: Buffer}|null} [o.tls]  HTTPS si fourni, HTTP sinon (derrière un proxy)
 * @param {string} [o.dataDir]  dossier des données gardées (DATA_DIR par défaut)
 * @param {ReturnType<import('./allowlist.js').parseAllowlist>} [o.allowlist]  liste blanche d'IP (PARTY_ALLOWED_IPS par défaut)
 */
export function createApp({ tls = null, dataDir = DATA_DIR, allowlist } = {}) {
  const store = createStore(dataDir);
  const room = createRoom({ store });
  const statics = createStatic(PUBLIC_DIR);
  const routes = createRoutes({ room, statics, devices: createDevices(store), ...(allowlist !== undefined && { allowlist }) });

  const server = tls
    ? https.createServer({ key: tls.key, cert: tls.cert, minVersion: 'TLSv1.2' }, routes.onRequest)
    : http.createServer(routes.onRequest);
  server.headersTimeout = 10_000;
  server.on('upgrade', routes.onUpgrade);

  const timers = [
    setInterval(() => room.flushPeers(), PEERS_EVERY),
    setInterval(() => { const now = Date.now(); room.sweep(now); routes.sweep(now); }, SWEEP_EVERY),
  ];
  server.on('close', () => { timers.forEach(clearInterval); store.close(); });

  return { server, room };
}
