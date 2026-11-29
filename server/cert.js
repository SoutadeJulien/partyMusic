// Certificat TLS auto-signé pour le mode local, généré avec openssl au premier lancement.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

export function lanIPv4s() {
  return Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
}

// openssl du PATH, sinon celui fourni avec Git pour Windows.
const OPENSSL = ['openssl', 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe', 'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe'];

/** Lit (ou crée) certs/key.pem et certs/cert.pem. Quitte le processus si openssl est introuvable. */
export function ensureCert(dir) {
  const keyFile = path.join(dir, 'key.pem');
  const certFile = path.join(dir, 'cert.pem');
  if (!fs.existsSync(keyFile) || !fs.existsSync(certFile)) {
    fs.mkdirSync(dir, { recursive: true });
    const san = ['DNS:localhost', 'IP:127.0.0.1', ...lanIPv4s().map((ip) => `IP:${ip}`)];
    if (/^[A-Za-z0-9-]+$/.test(os.hostname())) san.push(`DNS:${os.hostname()}`);
    const args = [
      'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
      '-days', '825', '-keyout', keyFile, '-out', certFile,
      '-subj', '/CN=partyMusic', '-addext', `subjectAltName=${san.join(',')}`,
    ];
    const ok = OPENSSL.some((bin) => {
      try { execFileSync(bin, args, { stdio: 'ignore' }); return true; } catch { return false; }
    });
    if (!ok) {
      console.error('Impossible de générer le certificat : openssl introuvable.');
      console.error(`Installez Git pour Windows, ou placez key.pem et cert.pem dans ${dir}`);
      process.exit(1);
    }
    console.log('Certificat TLS généré dans', dir);
  }
  const cert = fs.readFileSync(certFile);
  return { key: fs.readFileSync(keyFile), cert, fingerprint: new crypto.X509Certificate(cert).fingerprint256 };
}
