// partyMusic — serveur web + relais audio.
//
// Ce que le serveur expose, et rien d'autre (détail dans server/routes.js) :
//   - les fichiers de public/ (liste blanche figée au démarrage) ;
//   - une API JSON + un flux d'événements (SSE) pour l'état partagé de la salle ;
//   - un WebSocket /api/audio qui relaie l'audio compressé (Opus) : la musique du DJ vers tout
//     le monde, la voix de chacun vers les personnes assez proches pour l'entendre.
//
// Deux modes (server/config.js) :
//   - local (par défaut) : HTTPS avec certificat auto-signé ;
//   - hébergé (AlwaysData…) : HTTP derrière le proxy HTTPS de l'hébergeur, vraie IP lue dans X-Forwarded-For.
import { PORT, HOSTED, BIND_IP, CERT_DIR, ACCESS_CODE, ACCESS_CODE_FROM_ENV, prettyCode, ALLOWLIST, DEV } from './server/config.js';
import { ensureCert, lanIPv4s } from './server/cert.js';
import { createApp } from './server/app.js';

const tls = HOSTED ? null : ensureCert(CERT_DIR);
const { server } = createApp({ tls });

const allowlistLine = () => {
  if (!ALLOWLIST) return 'Liste blanche d’IP : aucune (PARTY_ALLOWED_IPS vide), tout le monde peut voir le site';
  const bad = ALLOWLIST.invalid.length ? ` ; IGNORÉES car invalides : ${ALLOWLIST.invalid.join(', ')}` : '';
  return `Liste blanche d’IP : ${ALLOWLIST.size} entrée(s) (PARTY_ALLOWED_IPS)${bad}`;
};

server.listen(PORT, BIND_IP, () => {
  if (HOSTED) {
    console.log(`partyMusic (mode hébergé) écoute sur ${BIND_IP}:${PORT}`);
    console.log(`Code d'accès : ${ACCESS_CODE_FROM_ENV ? 'variable PARTY_CODE' : `${prettyCode(ACCESS_CODE)} (aléatoire : définissez PARTY_CODE)`}`);
    console.log(allowlistLine());
    if (ACCESS_CODE_FROM_ENV && ACCESS_CODE.length < 8) console.warn('ATTENTION : PARTY_CODE fait moins de 8 caractères (lettres et chiffres) : facile à deviner, allonge-le.');
    return;
  }
  const line = '─'.repeat(64);
  console.log(`\n${line}\n  partyMusic est lancé\n${line}`);
  console.log('  Adresse (pour vous et vos collègues) :');
  console.log(`      https://localhost:${PORT}/   (sur ce PC)`);
  for (const ip of lanIPv4s()) console.log(`      https://${ip}:${PORT}/`);
  console.log(`  Code d'accès : ${DEV ? 'aucun (npm run dev : le prénom suffit)' : prettyCode(ACCESS_CODE)}`);
  console.log(`  ${allowlistLine()}`);
  console.log(`  Empreinte du certificat (SHA-256) :\n      ${tls.fingerprint}`);
  console.log(`${line}\n`);
});
