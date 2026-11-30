// Page de réglage de l'adresse du serveur (premier lancement, menu, ou serveur injoignable).
'use strict';
const params = new URLSearchParams(location.search);
const input = document.getElementById('url');
const err = document.getElementById('err');
input.value = params.get('url') || '';
if (params.get('error')) err.textContent = `Serveur injoignable : ${params.get('error')}`;
document.getElementById('f').onsubmit = async (e) => {
  e.preventDefault();
  err.textContent = '';
  const r = await window.partyMusicDesktop.saveServer(input.value);
  if (r?.error) err.textContent = r.error;
};
