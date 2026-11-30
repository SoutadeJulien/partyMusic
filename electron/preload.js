// Pont minimal entre les pages locales de l'appli (réglage de l'adresse, choix de l'écran) et le processus principal.
// Exposé seulement aux pages locales (file:) : la page du serveur n'y a pas accès (et le processus principal
// vérifie aussi l'expéditeur).
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

if (location.protocol === 'file:') contextBridge.exposeInMainWorld('partyMusicDesktop', {
  saveServer: (url) => ipcRenderer.invoke('setup:save', url),
  pickerSources: () => ipcRenderer.invoke('picker:sources'),
  choose: (choice) => ipcRenderer.send('picker:choose', choice),
});
