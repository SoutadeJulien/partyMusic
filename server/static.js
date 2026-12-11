// Fichiers statiques de public/ : liste blanche figée au démarrage (aucune navigation possible dans le disque).
// Les fichiers sont gardés en mémoire, compressés (brotli ou gzip) et relus seulement s'ils ont changé :
// en local, une modification du front est visible au rechargement de la page, sans redémarrer.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { SECURITY_HEADERS } from './http.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm', // réduction de bruit du micro (noiseCanceller)
  '.json': 'application/json; charset=utf-8', // chaînes de la télé (tv-channels.json)
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.svg', '.glb', '.wasm', '.json']);
const MIN_COMPRESS = 1024;
// Brotli au maximum (qualité 11) prend des secondes sur un gros fichier (les modèles 3D) et bloquerait le relais
// audio : au-delà de BIG, qualité 5 (dix fois plus rapide, à peine plus gros).
const BIG = 512 * 1024;
const VENDOR_CACHE = 'public, max-age=86400'; // bibliothèques tierces : ne changent qu'avec une mise à jour
const APP_CACHE = 'no-cache';                 // code de l'appli : revalidé à chaque chargement (réponse 304 si inchangé)

/** URL -> chemin, pour tous les fichiers servables de `dir` (fichiers cachés exclus). */
function listFiles(dir, prefix = '') {
  const out = new Map();
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const rel = `${prefix}/${e.name}`;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) for (const [u, f] of listFiles(full, rel)) out.set(u, f);
    else if (TYPES[path.extname(e.name)]) out.set(rel === '/index.html' ? '/' : rel, full);
  }
  return out;
}

export function createStatic(publicDir) {
  const files = listFiles(publicDir);
  const cache = new Map(); // url -> { mtimeMs, body, etag, br?, gzip? }

  function load(url) {
    const file = files.get(url);
    const { mtimeMs } = fs.statSync(file);
    let entry = cache.get(url);
    if (!entry || entry.mtimeMs !== mtimeMs) {
      const body = fs.readFileSync(file);
      entry = { mtimeMs, body, etag: `"${crypto.createHash('sha1').update(body).digest('base64url').slice(0, 20)}"` };
      cache.set(url, entry);
    }
    return entry;
  }

  /** Corps à envoyer selon Accept-Encoding (compressé une seule fois, puis gardé). */
  function encoded(entry, ext, acceptEncoding) {
    if (!COMPRESSIBLE.has(ext) || entry.body.length < MIN_COMPRESS) return [entry.body, null];
    if (/\bbr\b/.test(acceptEncoding)) {
      entry.br ??= zlib.brotliCompressSync(entry.body, { params: {
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: entry.body.length,
        ...(entry.body.length > BIG && { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 }),
      } });
      return [entry.br, 'br'];
    }
    if (/\bgzip\b/.test(acceptEncoding)) {
      entry.gzip ??= zlib.gzipSync(entry.body, { level: 9 });
      return [entry.gzip, 'gzip'];
    }
    return [entry.body, null];
  }

  return {
    urls: () => [...files.keys()],
    /** Sert le fichier si l'URL est dans la liste blanche ; renvoie false sinon. */
    serve(req, res, url) {
      if ((req.method !== 'GET' && req.method !== 'HEAD') || !files.has(url)) return false;
      let entry;
      try { entry = load(url); } catch { return false; } // fichier supprimé depuis le démarrage
      const ext = path.extname(files.get(url));
      const headers = {
        ...SECURITY_HEADERS,
        'Content-Type': TYPES[ext],
        'Cache-Control': url.startsWith('/vendor/') ? VENDOR_CACHE : APP_CACHE,
        ETag: entry.etag,
        Vary: 'Accept-Encoding',
      };
      if (req.headers['if-none-match'] === entry.etag) {
        res.writeHead(304, headers);
        res.end();
        return true;
      }
      const [body, encoding] = encoded(entry, ext, String(req.headers['accept-encoding'] || ''));
      if (encoding) headers['Content-Encoding'] = encoding;
      headers['Content-Length'] = body.length;
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : body);
      return true;
    },
  };
}
