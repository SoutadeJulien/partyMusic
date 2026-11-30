// partyMusic en application de bureau : une fenêtre qui ouvre le site (AlwaysData ou un serveur local).
// Le serveur ne change pas : la page est la même que dans le navigateur. Ce que l'appli ajoute :
//   - une fenêtre à part, qui continue de jouer le son réduite ou en arrière-plan ;
//   - le choix de l'écran ou de la fenêtre à partager (Electron n'a pas le sélecteur du navigateur),
//     avec le son du PC (Spotify Desktop…) : Windows, Linux, macOS 14.2 et plus ;
//   - l'adresse du serveur : figée au build (app-config.json, variable PARTYMUSIC_URL de la CI)
//     ou demandée au premier lancement, modifiable par le menu ;
//   - un certificat auto-signé (serveur local) accepté seulement après confirmation de son empreinte ;
//   - les mises à jour, depuis les releases GitHub (updater.js).
'use strict';
const { app, BrowserWindow, Menu, session, desktopCapturer, dialog, shell, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { setupUpdates } = require('./updater.js');
let updates = { check: () => {} };

/**
 * Le son du PC peut-il être capturé ici (audio: 'loopback') ?
 *   Windows : oui ;
 *   Linux : oui, Chromium enregistre le « monitor » de la sortie son par défaut (PulseAudio, ou PipeWire
 *     par sa couche PulseAudio) ;
 *   macOS : à partir de 14.2 (Darwin 23.2), par l'API CoreAudio Tap ; macOS demande alors l'autorisation
 *     « Enregistrement audio du système » (clé NSAudioCaptureUsageDescription, voir package.json).
 */
function systemAudioSupported() {
  if (process.platform !== 'darwin') return process.platform === 'win32' || process.platform === 'linux';
  const [major, minor] = os.release().split('.').map(Number);
  return major > 23 || (major === 23 && minor >= 2);
}

const configFile = () => path.join(app.getPath('userData'), 'config.json');
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
const userConfig = () => readJson(configFile());
const saveConfig = (patch) => {
  fs.mkdirSync(path.dirname(configFile()), { recursive: true });
  fs.writeFileSync(configFile(), JSON.stringify({ ...userConfig(), ...patch }, null, 2));
};
/** Adresse du serveur : choisie par l'utilisateur, sinon celle du build. */
const serverUrl = () => userConfig().url || readJson(path.join(__dirname, 'app-config.json')).url || '';

/** Adresse saisie -> origine https://hôte[:port], ou null si invalide. */
function normalizeUrl(input) {
  let s = String(input || '').trim();
  if (!s) return null;
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    const local = /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return null; // https obligatoire (micro, cookie Secure)
    return u.origin;
  } catch { return null; }
}

let win = null;
/** Message venu d'une page locale de l'appli (et non de la page du serveur) ? */
const fromLocalPage = (e) => String(e.senderFrame?.url || '').startsWith('file:');

function openSetup() {
  win.loadFile(path.join(__dirname, 'setup.html'), { query: { url: serverUrl() } });
}
function openServer() {
  const url = serverUrl();
  if (!url) return openSetup();
  win.loadURL(`${url}/`).catch(() => {}); // erreur réseau : did-fail-load affiche la page de réglage
}

ipcMain.handle('setup:save', (e, input) => {
  if (!fromLocalPage(e)) return { error: 'refusé' };
  const url = normalizeUrl(input);
  if (!url) return { error: 'Adresse invalide : https://… attendu.' };
  saveConfig({ url });
  openServer();
  return { ok: true };
});

/** Seule la page du serveur choisi a droit au micro et au partage d'écran. */
const isServer = (origin) => {
  try { return !!origin && new URL(origin).origin === serverUrl(); } catch { return false; }
};

// ---------- partage d'écran : sélecteur maison ----------

let picking = null;
function pickSource(sources) {
  return new Promise((resolve) => {
    const picker = new BrowserWindow({
      parent: win, modal: true, width: 760, height: 560, resizable: true, minimizable: false, title: 'Que partager ?',
      autoHideMenuBar: true, backgroundColor: '#15151c',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
    });
    let done = false;
    const finish = (choice) => {
      if (done) return;
      done = true;
      resolve(choice);
      if (!picker.isDestroyed()) picker.close();
    };
    picking = { finish, sources };
    picker.on('closed', () => { picking = null; finish(null); });
    picker.loadFile(path.join(__dirname, 'picker.html'));
  });
}
ipcMain.handle('picker:sources', (e) => (!fromLocalPage(e) ? { sources: [] } : {
  platform: process.platform,
  systemAudio: systemAudioSupported(),
  sources: (picking?.sources ?? []).map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL(), screen: s.id.startsWith('screen:') })),
}));
ipcMain.on('picker:choose', (e, choice) => { if (fromLocalPage(e)) picking?.finish(choice); });

function setupSession() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const ok = isServer(details.requestingUrl) && ['media', 'display-capture', 'fullscreen', 'clipboard-sanitized-write', 'pointerLock'].includes(permission);
    callback(ok);
  });
  ses.setPermissionCheckHandler((_wc, permission, origin) => isServer(origin) && ['media', 'display-capture', 'fullscreen', 'pointerLock'].includes(permission));
  ses.setDisplayMediaRequestHandler(async (request, callback) => {
    if (!isServer(request.securityOrigin) || picking) return callback(null);
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } });
      const choice = await pickSource(sources);
      const source = choice && sources.find((s) => s.id === choice.id);
      if (!source) return callback(null);
      // son du PC : si la case est cochée et que le système le permet
      const audio = request.audioRequested && choice.audio && systemAudioSupported() ? 'loopback' : undefined;
      callback({ video: source, ...(audio && { audio }) });
    } catch (e) {
      console.error('partage', e);
      callback(null);
    }
  });
}

// ---------- certificat auto-signé (serveur local) ----------

app.on('certificate-error', (event, wc, url, error, certificate, callback) => {
  if (!isServer(url)) return callback(false);
  const trusted = userConfig().trustedCerts ?? {};
  const host = new URL(url).host;
  if (trusted[host] === certificate.fingerprint) { event.preventDefault(); return callback(true); }
  event.preventDefault();
  const answer = dialog.showMessageBoxSync(win, {
    type: 'warning',
    buttons: ['Faire confiance', 'Annuler'],
    defaultId: 1, cancelId: 1,
    title: 'Certificat non reconnu',
    message: `Le certificat de ${host} n'est pas signé par une autorité reconnue (${error}).`,
    detail: `Vérifie que son empreinte est celle affichée par la console du serveur :\n\n${certificate.fingerprint}\n\nElle sera retenue pour ce serveur.`,
  });
  if (answer === 0) saveConfig({ trustedCerts: { ...trusted, [host]: certificate.fingerprint } });
  callback(answer === 0);
});

// ---------- fenêtre et menu ----------

function buildMenu() {
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    {
      label: 'partyMusic',
      submenu: [
        { label: 'Adresse du serveur…', click: openSetup },
        { label: `Rechercher une mise à jour… (version ${app.getVersion()})`, click: () => updates.check(true) },
        { label: 'Recharger', accelerator: 'CmdOrCtrl+R', click: () => openServer() },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Plein écran' },
        { role: 'resetZoom', label: 'Taille normale' },
        { role: 'zoomIn', label: 'Agrandir' },
        { role: 'zoomOut', label: 'Réduire' },
        { type: 'separator' },
        { role: 'toggleDevTools', label: 'Outils de développement' },
        { type: 'separator' },
        { role: 'quit', label: 'Quitter' },
      ],
    },
    { role: 'editMenu', label: 'Édition' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 800, minHeight: 500, backgroundColor: '#0b0f22', title: 'partyMusic',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false, // musique, voix et partage d'écran continuent fenêtre réduite
    },
  });
  // liens externes : dans le navigateur ; navigation hors du serveur : refusée
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!isServer(url) && !url.startsWith('file:')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });
  win.webContents.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (!isMain || code === -3 || url.startsWith('file:')) return; // -3 : navigation annulée (rechargement)
    win.loadFile(path.join(__dirname, 'setup.html'), { query: { url: serverUrl(), error: `${desc} (${code})` } });
  });
  win.on('page-title-updated', (e) => e.preventDefault());
  openServer();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    setupSession();
    buildMenu();
    createWindow();
    updates = setupUpdates();
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
}

module.exports = { normalizeUrl }; // pour les tests
