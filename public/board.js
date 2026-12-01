// Tableaux blancs partagés (celui du hall, un par box) : rendu des éléments (traits, textes)
// et éditeur plein écran, ouvert sur un tableau à la fois.
// Les coordonnées sont normalisées (0..1) pour être indépendantes de la résolution.
import { setModalOpen } from './common.js';
import { api } from './api.js';
import {
  BOARD_W, BOARD_H, BOARD_COUNT, BOARD_BG, BOARD_COLORS, BOARD_PEN_SIZES, BOARD_TEXT_SIZES, BOARD_ERASER_W, BOARD_TEXT_MAX, BOARD_LINE_MAX,
} from './shared.js';

export function drawBoard(g, items) {
  const { width: w, height: h } = g.canvas;
  g.fillStyle = BOARD_BG;
  g.fillRect(0, 0, w, h);
  for (const it of items) drawItem(g, it);
}

function drawItem(g, it) {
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
 * Tableaux partagés : garde la liste des éléments de chacun, la synchronise avec le serveur
 * et gère l'éditeur. onChange(b, items) est appelé à chaque modification du tableau b (texture 3D).
 */
export function createBoard({ onChange }) {
  let lists = Array.from({ length: BOARD_COUNT }, () => []);
  let active = 0; // tableau ouvert dans l'éditeur
  let color = BOARD_COLORS[0], size = 6, tool = 'pen';

  // ---------- éditeur ----------
  const overlay = document.createElement('div');
  overlay.className = 'board-overlay hidden';
  overlay.innerHTML = `
    <div class="board-panel">
      <div class="board-tools row"></div>
      <div class="board-wrap">
        <canvas class="board-canvas" width="${BOARD_W}" height="${BOARD_H}"></canvas>
        <input type="text" class="board-text hidden" maxlength="${BOARD_TEXT_MAX}" placeholder="Écris puis Entrée">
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
  const sizeBtns = BOARD_PEN_SIZES.map(([label, s]) => [s, btn(label, () => { size = s; refresh(); })]);
  const toolBtns = [['pen', 'Feutre'], ['text', 'Texte'], ['eraser', 'Gomme']].map(([t, label]) => [t, btn(label, () => { tool = t; refresh(); })]);
  btn('Tout effacer', () => {
    if (!confirm('Effacer le tableau pour tout le monde ?')) return;
    apply({ op: 'clear', b: active });
    api.board({ op: 'clear', b: active });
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
    apply({ op: 'add', b: active, item });
    api.board({ op: 'add', b: active, item });
  }

  let current = null;
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const [x, y] = toBoard(e);
    if (tool === 'text') return openText(e, x, y);
    canvas.setPointerCapture(e.pointerId);
    current = { t: 'line', c: tool === 'eraser' ? BOARD_BG : color, w: tool === 'eraser' ? BOARD_ERASER_W : size, p: [x, y] };
    drawItem(g, current);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!current) return;
    const [x, y] = toBoard(e);
    const p = current.p, lx = p[p.length - 2], ly = p[p.length - 1];
    if (Math.hypot(x - lx, (y - ly) * (BOARD_H / BOARD_W)) < 0.002) return;
    p.push(x, y);
    drawItem(g, { ...current, p: [lx, ly, x, y] });
    if (p.length >= BOARD_LINE_MAX) { // trait très long : on l'envoie en morceaux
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
    if (text && textPos) send({ t: 'text', c: color, s: BOARD_TEXT_SIZES[size], x: textPos[0], y: textPos[1], text });
  });
  input.addEventListener('blur', () => input.classList.add('hidden'));

  addEventListener('keydown', (e) => {
    if (isOpen() && e.key === 'Escape' && e.target !== input) close();
  });

  function isOpen() { return !overlay.classList.contains('hidden'); }
  function open(b = 0) {
    active = b;
    current = null;
    overlay.classList.remove('hidden');
    setModalOpen(true);
    drawBoard(g, lists[active]);
  }
  function close() {
    overlay.classList.add('hidden');
    input.classList.add('hidden');
    setModalOpen(false);
  }

  // ---------- synchronisation ----------
  function apply(msg) {
    const b = msg.b ?? 0;
    if (!lists[b]) return;
    if (msg.op === 'clear') lists[b] = [];
    else if (msg.op === 'add' && msg.item) lists[b].push(msg.item);
    if (isOpen() && b === active) {
      if (msg.op === 'add' && msg.item) drawItem(g, msg.item);
      else drawBoard(g, lists[b]);
    }
    onChange(b, lists[b]);
  }

  return {
    open, close, isOpen,
    /** Contenu de tous les tableaux (arrivée dans la salle). */
    setAll(all) {
      lists = Array.from({ length: BOARD_COUNT }, (_, b) => (Array.isArray(all?.[b]) ? all[b].slice() : []));
      if (isOpen()) drawBoard(g, lists[active]);
      lists.forEach((items, b) => onChange(b, items));
    },
    /** Message venant du serveur (autre personne). */
    remote(msg) { apply(msg); },
  };
}
