// Mises à jour de l'appli, depuis les releases GitHub du dépôt (public : aucun jeton).
//   - Windows (installeur NSIS) et Linux (AppImage) : téléchargement en arrière-plan (electron-updater), puis
//     proposition de redémarrer ; sinon, la mise à jour s'installe à la prochaine fermeture de l'appli.
//   - macOS (appli non signée : Apple refuse la mise à jour automatique) et Linux .deb : on compare la version à
//     celle de la dernière release et on propose d'ouvrir la page de téléchargement.
// Vérification au démarrage puis toutes les 4 heures ; menu « Rechercher une mise à jour ».
'use strict';
const { app, dialog, shell, BrowserWindow } = require('electron');

const OWNER = 'SoutadeJulien', REPO = 'partyMusic';
const RELEASES = `https://github.com/${OWNER}/${REPO}/releases/latest`;
const EVERY = 4 * 3600 * 1000;

/** L'installation sait-elle se remplacer elle-même ? */
const selfUpdating = () => process.platform === 'win32' || (process.platform === 'linux' && !!process.env.APPIMAGE);

/** « 1.2.10 » > « 1.2.9 » (pré-versions ignorées : « 1.3.0-beta » compte comme 1.3.0). */
function newer(a, b) {
  const p = (v) => String(v).replace(/^v/, '').split(/[-+]/)[0].split('.').map((n) => Number(n) || 0);
  const [x, y] = [p(a), p(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

const parent = () => BrowserWindow.getAllWindows()[0];

function setupUpdates() {
  if (!app.isPackaged) return { check: () => {} }; // en développement (npm start) : rien à mettre à jour
  let asked = false; // une seule proposition par lancement, même si la vérification se répète
  let manual = false;

  async function checkManually() {
    const r = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    const { tag_name: tag, html_url: url } = await r.json();
    if (!newer(tag, app.getVersion())) return false;
    if (asked && !manual) return true;
    asked = true;
    const { response } = await dialog.showMessageBox(parent(), {
      type: 'info', buttons: ['Télécharger', 'Plus tard'], defaultId: 0, cancelId: 1,
      title: 'Mise à jour disponible',
      message: `partyMusic ${tag.replace(/^v/, '')} est disponible (tu as la ${app.getVersion()}).`,
      detail: process.platform === 'darwin'
        ? 'Télécharge le .dmg de ton Mac (arm64 : Apple Silicon, x64 : Intel), puis remplace l’appli dans Applications.'
        : 'Télécharge la nouvelle version et installe-la par-dessus.',
    });
    if (response === 0) shell.openExternal(url?.startsWith('https://github.com/') ? url : RELEASES);
    return true;
  }

  let updater = null;
  let ready = null; // version déjà téléchargée, installée à la fermeture
  /** Propose de redémarrer pour installer la version téléchargée. */
  async function offerRestart(version) {
    const { response } = await dialog.showMessageBox(parent(), {
      type: 'info', buttons: ['Redémarrer maintenant', 'Plus tard'], defaultId: 0, cancelId: 1,
      title: 'Mise à jour prête',
      message: `partyMusic ${version} est téléchargé.`,
      detail: 'Redémarrer pour l’installer (quelques secondes), ou plus tard : elle s’installera à la fermeture de l’appli.',
    });
    if (response === 0) setImmediate(() => updater.quitAndInstall());
  }
  if (selfUpdating()) {
    ({ autoUpdater: updater } = require('electron-updater'));
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true; // « Plus tard » : installée à la prochaine fermeture
    updater.on('update-downloaded', async ({ version }) => {
      console.log(`mise à jour : ${version} téléchargée`);
      ready = version;
      if (asked) return;
      asked = true;
      await offerRestart(version);
    });
    updater.on('error', (e) => console.warn('mise à jour', e?.message || e));
    updater.on('checking-for-update', () => console.log('mise à jour : vérification'));
    updater.on('update-available', ({ version }) => console.log(`mise à jour : ${version} disponible, téléchargement`));
    updater.on('update-not-available', () => console.log('mise à jour : déjà à jour'));
  }

  async function check(fromMenu = false) {
    manual = fromMenu;
    try {
      if (updater && fromMenu && ready) await offerRestart(ready); // déjà téléchargée : on repropose de redémarrer
      else if (updater) {
        const r = await updater.checkForUpdates();
        const available = r && newer(r.updateInfo?.version, app.getVersion());
        if (fromMenu && !available) await dialog.showMessageBox(parent(), { type: 'info', message: `partyMusic est à jour (version ${app.getVersion()}).` });
        else if (fromMenu && available) await dialog.showMessageBox(parent(), { type: 'info', message: `Version ${r.updateInfo.version} en cours de téléchargement : l’appli proposera de redémarrer.` });
      } else {
        const found = await checkManually();
        if (fromMenu && !found) await dialog.showMessageBox(parent(), { type: 'info', message: `partyMusic est à jour (version ${app.getVersion()}).` });
      }
    } catch (e) {
      console.warn('mise à jour', e?.message || e);
      if (fromMenu) dialog.showMessageBox(parent(), { type: 'warning', message: 'Impossible de vérifier les mises à jour (pas de connexion à GitHub ?).' });
    } finally {
      manual = false;
    }
  }

  setTimeout(() => check(), 10_000); // laisse la salle s'ouvrir d'abord
  setInterval(() => check(), EVERY);
  return { check };
}

module.exports = { setupUpdates, newer };
