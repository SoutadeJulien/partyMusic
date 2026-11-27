// Tableau blanc partagé : rendu des éléments (traits, textes) et éditeur plein écran.
// Les coordonnées sont normalisées (0..1) pour être indépendantes de la résolution.
import { post } from '/common.js';

export const BOARD_W = 2048, BOARD_H = 922;
export const BOARD_COLORS = ['#111111', '#e63946', '#1d4ed8', '#15803d', '#f59e0b'];
export const BOARD_BG = '#fbfbf8';
const SIZES = [['Fin', 3], ['Moyen', 6], ['Épais', 12]];
const TEXT_SIZES = { 3: 28, 6: 44, 12: 72 };
const ERASER_W = 40;

export function drawBoard(g, items) {
  const { width: w, height: h } = g.canvas;
  g.fillStyle = BOARD_BG;
  g.fillRect(0, 0, w, h);
  for (const it of items) drawItem(g, it);
}

export function drawItem(g, it) {
  const { width: w, height: h } = g.canvas;
  const k = w / 1000;
  if (it.t === 'line') {
    g.strokeStyle = it.c;
    g.fillStyle = it.c;
    g.lineWidth = it.w * k;
    g.lineCap = g.lineJoin = 'round';
    const p = it.p;
    if (p.length === 2) {
      g.beginPath();
      g.arc(p[0] * w, p[1] * h, (it.w * k) / 2, 0, Math.PI * 2);
      g.fill();
      return;
    }
    g.beginPath();
    g.moveTo(p[0] * w, p[1] * h);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] * w, p[i + 1] * h);
    g.stroke();
  } else if (it.t === 'text') {
    g.fillStyle = it.c;
    g.font = `600 ${it.s * k}px system-ui, sans-serif`;
    g.textBaseline = 'top';
    g.fillText(it.text, it.x * w, it.y * h);
  }
}

const r4 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000;

/**
 * Tableau partagé : garde la liste des éléments, la synchronise avec le serveur
 * et gère l'éditeur. onChange(items) est appelé à chaque modification (texture 3D).
 */
export function createBoard({ postUrl, onChange }) {
  let items = [];
  let color = BOARD_COLORS[0], size = 6, tool = 'pen';

  // ---------- éditeur ----------
  const overlay = document.createElement('div');
  overlay.className = 'board-overlay hidden';
  overlay.innerHTML = `
    <div class="board-panel">
      <div class="board-tools row"></div>
      <div class="board-wrap">
        <canvas class="board-canvas" width="${BOARD_W}" height="${BOARD_H}"></canvas>
        <input type="text" class="board-text hidden" maxlength="120" placeholder="Écris puis Entrée">
      </div>
      <p class="note">Tout le monde voit le tableau en direct. Échap pour fermer.</p>
    </div>`;
  document.body.append(overlay);
  const canvas = overlay.querySelector('canvas');
  const g = canvas.getContext('2d');
  const input = overlay.querySelector('.board-text');
  const tools = overlay.querySelector('.board-tools');

  const btn = (label, onClick, cls = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (cls) b.className = cls;
    b.onclick = onClick;
    tools.append(b);
    return b;
  };
  const colorBtns = BOARD_COLORS.map((c) => {
    const b = btn('', () => { color = c; if (tool === 'eraser') tool = 'pen'; refresh(); }, 'swatch');
    b.style.background = c;
    b.title = c;
    return [c, b];
  });
  const sizeBtns = SIZES.map(([label, s]) => [s, btn(label, () => { size = s; refresh(); })]);
  const toolBtns = [['pen', 'Feutre'], ['text', 'Texte'], ['eraser', 'Gomme']].map(([t, label]) => [t, btn(label, () => { tool = t; refresh(); })]);
  btn('Tout effacer', () => {
    if (!confirm('Effacer le tableau pour tout le monde ?')) return;
    apply({ op: 'clear' });
    post(postUrl, { op: 'clear' }).catch(() => {});
  });
  btn('Fermer', close, 'primary');

  function refresh() {
    for (const [c, b] of colorBtns) b.classList.toggle('on', tool !== 'eraser' && c === color);
    for (const [s, b] of sizeBtns) b.classList.toggle('on', s === size);
    for (const [t, b] of toolBtns) b.classList.toggle('on', t === tool);
    canvas.style.cursor = tool === 'text' ? 'text' : 'crosshair';
  }
  refresh();

  const toBoard = (e) => {
    const r = canvas.getBoundingClientRect();
    return [r4((e.clientX - r.left) / r.width), r4((e.clientY - r.top) / r.height)];
  };

  function send(item) {
    apply({ op: 'add', item });
    post(postUrl, { op: 'add', item }).catch(() => {});
  }

  let current = null;
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const [x, y] = toBoard(e);
    if (tool === 'text') return openText(e, x, y);
    canvas.setPointerCapture(e.pointerId);
    current = { t: 'line', c: tool === 'eraser' ? BOARD_BG : color, w: tool === 'eraser' ? ERASER_W : size, p: [x, y] };
    drawItem(g, current);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!current) return;
    const [x, y] = toBoard(e);
    const p = current.p, lx = p[p.length - 2], ly = p[p.length - 1];
    if (Math.hypot(x - lx, (y - ly) * (BOARD_H / BOARD_W)) < 0.002) return;
    p.push(x, y);
    drawItem(g, { ...current, p: [lx, ly, x, y] });
    if (p.length >= 1000) { // trait très long : on l'envoie en morceaux
      send(current);
      current = { ...current, p: [x, y] };
    }
  });
  const end = () => {
    if (current) send(current);
    current = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  let textPos = null;
  function openText(e, x, y) {
    textPos = [x, y];
    const wrap = canvas.getBoundingClientRect();
    input.style.left = `${e.clientX - wrap.left}px`;
    input.style.top = `${e.clientY - wrap.top}px`;
    input.style.color = color;
    input.value = '';
    input.classList.remove('hidden');
    setTimeout(() => input.focus(), 0);
  }
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { input.classList.add('hidden'); return; }
    if (e.key !== 'Enter') return;
    const text = input.value.trim();
    input.classList.add('hidden');
    if (text && textPos) send({ t: 'text', c: color, s: TEXT_SIZES[size], x: textPos[0], y: textPos[1], text });
  });
  input.addEventListener('blur', () => input.classList.add('hidden'));

  addEventListener('keydown', (e) => {
    if (isOpen() && e.key === 'Escape' && e.target !== input) close();
  });

  function isOpen() { return !overlay.classList.contains('hidden'); }
  function open() {
    overlay.classList.remove('hidden');
    document.body.classList.add('modal-open');
    drawBoard(g, items);
  }
  function close() {
    overlay.classList.add('hidden');
    input.classList.add('hidden');
    document.body.classList.remove('modal-open');
  }

  // ---------- synchronisation ----------
  function apply(msg) {
    if (msg.op === 'clear') items = [];
    else if (msg.op === 'add' && msg.item) items.push(msg.item);
    if (isOpen()) {
      if (msg.op === 'add' && msg.item) drawItem(g, msg.item);
      else drawBoard(g, items);
    }
    onChange(items);
  }

  return {
    open, close, isOpen,
    setAll(list) {
      items = Array.isArray(list) ? list.slice() : [];
      if (isOpen()) drawBoard(g, items);
      onChange(items);
    },
    /** Message venant du serveur (autre personne). */
    remote(msg) { apply(msg); },
  };
}
