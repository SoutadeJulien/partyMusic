// Génère public/tv-channels.json : les chaînes des télés des box (tv.js), du monde entier, lisibles depuis la page.
// Source : la base d'iptv-org (https://github.com/iptv-org/api, domaine public) ; chaque flux est testé comme le ferait
// le navigateur (HTTPS, en-têtes CORS sur la liste, une variante et un segment), depuis le poste qui lance le script
// (les flux réservés à un pays suivent celui de ce poste).
// Sont écartés : les chaînes pour adultes, fermées ou retirées par iptv-org (blocklist) ; les flux en HTTP (refusés par
// une page HTTPS) ou qui exigent un User-Agent ou un Referer (qu'un navigateur ne peut pas imposer) ; les rediffusions
// non officielles (PIRATE_HOSTS, PIRATE_NAMES : chaînes payantes ou de la TNT reprises par des inconnus).
// Une seule entrée par chaîne (la meilleure définition qui marche).
// Les flux changent souvent d'adresse : relancer de temps en temps (npm run channels, une quinzaine de minutes),
// puis commiter le fichier. Le numéro d'une chaîne est son rang dans le fichier : client et serveur lisent le même.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'public', 'tv-channels.json');
const API = 'https://iptv-org.github.io/api';
const PARALLEL = 64;
const ORIGIN = 'https://partymusic.example'; // une page d'une autre origine que le flux : c'est ce que vérifie le CORS
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';

/** Hébergeurs de rediffusions non officielles (CDN anonymes, proxys, dépôts de listes) : partie de nom d'hôte. */
const PIRATE_HOSTS = ['cdn-redge.media', 'raw.githubusercontent.com', 'workers.dev', 'freem3u', 'playtv4k', 'streambox.fr',
  'filegear', 'vavoo', 'jmp2.uk', 'tvpass', 'moveonjoy'];
/**
 * Marques de chaînes payantes, ou gratuites sans flux public officiel : un flux qui les diffuse vient d'un tiers.
 * Comparées au nom de la chaîne, sans accents ni casse. PIRATE_NAMES_FR : seulement pour les chaînes françaises (des
 * noms comme « Action » ou « Animaux » existent ailleurs).
 */
const PIRATE_NAMES_FR = [
  // TNT et câble français
  /^tf1\b/, /^tfx\b/, /^tmc\b/, /^lci\b/, /^m6\b/, /^w9\b/, /^6ter\b/, /^gulli\b/, /^c8\b/, /^cstar\b/, /^cnews\b/,
  /^france [2345]\b/, /^france 3 /, /^franceinfo/, /^nrj ?12\b/, /^cherie 25\b/, /^rmc sport/, /^paris premiere\b/,
  /^teva\b/, /^serie club\b/, /^rtl ?9\b/, /^ab1\b/, /^action\b/, /^animaux\b/, /^automoto\b/, /^chasse ?& ?peche/,
  /^crime district\b/, /^histoire tv\b/, /^toute l'histoire\b/, /^ushuaia tv\b/, /^science ?& ?vie/, /^mangas\b/,
  /^melody\b/, /^novo ?19\b/, /^equidia\b/, /^tv breizh\b/, /^comedie\+/, /^ocs\b/, /^cine\+/, /^canal ?\+/, /^canal plus/,
  /^lcp\b/, /^public senat\b/, /^europe 1 tv\b/, /^bfm ?tv\b/, /^rmc (decouverte|story|life)\b/, /^comedy central\b/,
];
const PIRATE_NAMES = [
  // grands réseaux payants
  /\bbein\b/, /^eurosport/, /^dazn/, /^sky (sport|cinema|atlantic|one|showcase)/, /^espn/, /^hbo\b/, /^cinemax/,
  /^showtime/, /^starz/, /^tnt sports?\b/, /^fox sports?\b/, /^bt sport/, /^premier sports?\b/, /^setanta/,
  /^disney (channel|junior|xd)\b/, /^nickelodeon\b/, /^nick (jr|junior)\b/, /^nicktoons\b/, /^cartoon network\b/,
  /^boomerang\b/, /^mtv\b/, /^comedy central\b/, /^discovery\b/, /^national geographic\b/, /^nat ?geo\b/,
  /^history( channel)?\b/, /^amc\b/, /^paramount\b/, /^syfy\b/, /^universal (tv|channel)\b/, /^tlc\b/,
  /^animal planet\b/, /^investigation discovery\b/, /^movistar/, /^supersport/, /^star (sports|movies|plus|gold)\b/,
  /^sony (ten|six|max|set)\b/, /^osn\b/, /^mbc\b(?! (masr|news))/, /^rotana (cinema|aflam)/, /^digi sport/, /^arena sport/,
  /^sport ?tv ?\d/, /^eleven sports?/, /^canal\+? sport/, /^astro\b/, /^hotstar/,
];
/** Chaînes vérifiées à la main (flux officiels) gardées même si iptv-org ne les a pas, ou les a sous une autre adresse. */
const EXTRA = [
  ['France 24', 'FR', 'fra', 'news', 'https://live.france24.com/hls/live/2037179/F24_FR_HI_HLS/master_5000.m3u8'],
  ['Arte', 'FR', 'fra', 'culture', 'https://artesimulcast.akamaized.net/hls/live/2031003/artelive_fr/index.m3u8'],
  ['Euronews', 'FR', 'fra', 'news', 'https://2f6c5bf4.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmxheHhUVi1ldV9FdXJvbmV3c0ZyYW5jYWlzX0hMUw/playlist.m3u8'],
  ['BFM2', 'FR', 'fra', 'news', 'https://d1ib1gsg71oarf.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-scp7wda722jph/BFM2_FR.m3u8'],
  ["L'Équipe", 'FR', 'fra', 'sports', 'https://dq37unyetkpcz.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-m04j89j7k5gtp/LEquipe_FR.m3u8'],
  ['RMC Découverte', 'FR', 'fra', 'documentary', 'https://d16zzycxcd0m0r.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-hixvx5kymecr9/RMC_Decouverte_FR.m3u8'],
  ['RMC Story', 'FR', 'fra', 'documentary', 'https://d15aro46bnpfm8.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-fqkqiax1078up/RMC_Story_FR.m3u8'],
  ['RMC Life', 'FR', 'fra', 'entertainment', 'https://d3dcdjv6dx07iz.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-eaaww2dyp3iih/RMC_Life_FR.m3u8'],
];

const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const isPirate = (name, url, country) => {
  const host = new URL(url).hostname, n = plain(name);
  return PIRATE_HOSTS.some((h) => host.includes(h)) || /^\d+\.\d+\.\d+\.\d+$/.test(host)
    || PIRATE_NAMES.some((re) => re.test(n)) || (country === 'FR' && PIRATE_NAMES_FR.some((re) => re.test(n)));
};

async function get(url, ms = 9000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { headers: { Origin: ORIGIN, 'User-Agent': UA }, signal: ac.signal, redirect: 'follow' });
    const cors = r.headers.get('access-control-allow-origin');
    const text = /m3u8|mpegurl|vnd\.apple/i.test(`${url} ${r.headers.get('content-type')}`);
    const body = text ? await r.text() : (await r.arrayBuffer(), '');
    return { status: r.status, cors, body, final: r.url };
  } catch { return { status: 0 }; } finally { clearTimeout(t); }
}
const corsOk = (c) => c === '*' || c === ORIGIN;
const uris = (body) => body.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
/** Le flux se lit-il depuis une page d'une autre origine ? (liste, variante, dernier segment) */
async function playable(url) {
  const m = await get(url);
  if (m.status !== 200 || !corsOk(m.cors) || !m.body.includes('#EXTM3U')) return false;
  let media = m;
  if (m.body.includes('#EXT-X-STREAM-INF')) {
    media = await get(new URL(uris(m.body)[0], m.final).href);
    if (media.status !== 200 || !corsOk(media.cors)) return false;
  }
  const segs = uris(media.body);
  if (!media.body.includes('#EXTINF') || !segs.length) return false;
  const s = await get(new URL(segs[segs.length - 1], media.final).href, 12000);
  return (s.status === 200 || s.status === 206) && corsOk(s.cors);
}

const languageName = new Intl.DisplayNames('fr', { type: 'language' });
/**
 * Homonymes d'un même pays (versions d'une chaîne, iptv-org les compte à part) : une seule par langue, et le nom de la
 * langue ajouté quand il en reste plusieurs (« DW (anglais) »).
 */
export function tidy(entries) {
  const groups = new Map();
  for (const e of entries) {
    const key = `${plain(e.name)}|${e.country}`;
    (groups.get(key) ?? groups.set(key, []).get(key)).push(e);
  }
  const out = [];
  for (const group of groups.values()) {
    const byLang = new Map();
    for (const e of group) if (!byLang.has(e.langs)) byLang.set(e.langs, e);
    const kept = [...byLang.values()];
    for (const e of kept) {
      const lang = e.langs.split(';')[0];
      let label = lang;
      try { label = languageName.of(lang) ?? lang; } catch { /* code inconnu : tel quel */ }
      out.push(kept.length > 1 && lang ? { ...e, name: `${e.name} (${label})` } : e);
    }
  }
  return out;
}

const json = async (name) => (await fetch(`${API}/${name}.json`)).json();
const [streams, channels, feeds, blocklist] = await Promise.all(['streams', 'channels', 'feeds', 'blocklist'].map(json));
const channelOf = new Map(channels.map((c) => [c.id, c]));
const feedOf = new Map(feeds.map((f) => [`${f.channel}@${f.id}`, f]));
const blocked = new Set(blocklist.map((b) => b.channel));
const quality = (q) => parseInt(q, 10) || 0;

// candidats : un par flux, regroupés par chaîne (la meilleure définition d'abord)
const groups = new Map();
for (const s of streams) {
  if (!s.url.startsWith('https://') || s.user_agent || s.referrer) continue;
  const ch = channelOf.get(s.channel);
  if (ch?.is_nsfw || ch?.closed || blocked.has(s.channel)) continue;
  const name = ch?.name ?? s.title;
  if (!name || isPirate(name, s.url, ch?.country)) continue;
  const feed = feedOf.get(`${s.channel}@${s.feed}`);
  const key = s.channel ? `${s.channel}@${s.feed ?? ''}` : `?${plain(name)}`;
  const entry = { name, country: ch?.country ?? '', langs: (feed?.languages ?? []).join(';'), cats: (ch?.categories ?? []).join(';'), url: s.url, q: quality(s.quality) };
  (groups.get(key) ?? groups.set(key, []).get(key)).push(entry);
}
for (const [name, country, langs, cats, url] of EXTRA) groups.set(`!${plain(name)}`, [{ name, country, langs, cats, url, q: 9999 }]);
const queue = [...groups.values()].map((list) => list.sort((a, b) => b.q - a.q));
console.log(`${queue.length} chaînes candidates, ${queue.reduce((n, l) => n + l.length, 0)} flux`);

const kept = [];
let done = 0;
async function worker() {
  while (queue.length) {
    const list = queue.shift();
    for (const e of list) if (await playable(e.url)) { kept.push(e); break; }
    if (++done % 250 === 0) console.log(`${done} chaînes testées, ${kept.length} lisibles`);
  }
}
await Promise.all(Array.from({ length: PARALLEL }, worker));

// une chaîne vérifiée à la main remplace son homonyme d'iptv-org ; tri par pays puis nom
const extra = new Set(EXTRA.map(([n]) => plain(n)));
const seen = new Set(); // un flux sous deux noms (vérifié à la main et chez iptv-org) : une seule entrée, la nôtre d'abord
const list = tidy(kept.filter((e) => e.q === 9999 || !extra.has(plain(e.name))).sort((a, b) => b.q - a.q)
  .filter((e) => !seen.has(e.url) && seen.add(e.url)))
  .sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name, 'fr'));
fs.writeFileSync(OUT, JSON.stringify({
  generated: new Date().toISOString().slice(0, 10),
  source: 'iptv-org (https://github.com/iptv-org/api), testé par scripts/build-channels.js',
  // [nom, pays (ISO 3166), langues (ISO 639-3, « ; »), thèmes (catégories iptv-org, « ; »), adresse du flux HLS]
  channels: list.map((e) => [e.name, e.country, e.langs, e.cats, e.url]),
}));
console.log(`public/tv-channels.json : ${list.length} chaînes (${(fs.statSync(OUT).size / 1024).toFixed(0)} Ko)`);
