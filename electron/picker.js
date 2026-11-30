// Choix de l'écran ou de la fenêtre à partager (getDisplayMedia dans l'appli de bureau).
'use strict';
const list = document.getElementById('list');
const ok = document.getElementById('ok');
const audio = document.getElementById('audio');
let sources = [], kind = 'screen', selected = null;

function render() {
  list.replaceChildren(...sources.filter((s) => s.screen === (kind === 'screen')).map((s) => {
    const card = document.createElement('div');
    card.className = `src${s.id === selected ? ' sel' : ''}`;
    const img = document.createElement('img');
    img.src = s.thumb;
    img.alt = '';
    const name = document.createElement('span');
    name.textContent = s.name;
    card.append(img, name);
    card.onclick = () => { selected = s.id; ok.disabled = false; render(); };
    card.ondblclick = () => { selected = s.id; choose(); };
    return card;
  }));
}
const choose = () => window.partyMusicDesktop.choose({ id: selected, audio: audio.checked });

document.querySelectorAll('nav button').forEach((b) => {
  b.onclick = () => {
    kind = b.dataset.kind;
    document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('on', x === b));
    render();
  };
});
ok.onclick = choose;
document.getElementById('cancel').onclick = () => window.partyMusicDesktop.choose(null);
addEventListener('keydown', (e) => { if (e.key === 'Escape') window.partyMusicDesktop.choose(null); });

window.partyMusicDesktop.pickerSources().then(({ platform, sources: s }) => {
  sources = s;
  // le son du PC n'est capturable que sous Windows (limite d'Electron)
  if (platform !== 'win32') document.getElementById('audioRow').style.visibility = 'hidden';
  render();
});
