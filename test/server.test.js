// Test d'intégration : un vrai serveur (mode hébergé, HTTP) et des participants simulés.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.HOSTED = '1';
process.env.PARTY_CODE = 'TEST-2345';
process.env.DATA_DIR = ':memory:'; // base jetable : les tests ne touchent pas data/
const { createApp } = await import('../server/app.js');
const { AUDIO, SCREEN, SPAWN, VOICE_RELAY_RANGE, BOXES, BOX_NAMES, SCREEN_MAX_PER_BOX, screenBytes } = await import('../public/shared.js');
const SCREEN_BYTES = screenBytes('std'); // qualité par défaut
/** Une position dans le box n° b (unités salle), décalée de `dx`. */
const inBox = (b, dx = 0, dy = 0) => ({ x: Math.round((BOXES[b].ux0 + BOXES[b].ux1) / 2 + dx), y: Math.round((BOXES[b].uy0 + BOXES[b].uy1) / 2 + dy) });

let app, base;
before(async () => {
  app = createApp();
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(() => {
  app.server.closeAllConnections();
  app.server.close();
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Participant simulé : cookie de session, POST avec la bonne origine, lecture du flux SSE. */
async function client(name = 'Test', code = 'test2345', ip = '10.0.0.1') {
  const res = await fetch(`${base}/api/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base, 'X-Real-IP': ip },
    body: JSON.stringify({ name, code }),
  });
  if (res.status !== 200) return { status: res.status, body: await res.json() };
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const { id } = await res.json();
  const headers = { cookie, Origin: base };
  const events = [];
  const c = {
    status: 200, id, cookie, events,
    post: (path, body) => fetch(`${base}${path}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    get: (path) => fetch(`${base}${path}`, { headers }),
    /** Attend un événement SSE (le plus ancien non consommé qui vérifie `match`). */
    async next(type, match = () => true, timeout = 2000) {
      for (const end = Date.now() + timeout; Date.now() < end; await sleep(10)) {
        const i = events.findIndex((e) => e.type === type && match(e.data));
        if (i >= 0) return events.splice(i, 1)[0].data;
      }
      throw new Error(`${name} : pas d’événement ${type}`);
    },
    async openEvents() {
      const r = await c.get('/api/events');
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      c.close = () => reader.cancel();
      (async () => {
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read().catch(() => ({ done: true }));
          if (done) return;
          buf += value;
          let k;
          while ((k = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, k);
            buf = buf.slice(k + 2);
            const type = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (type) events.push({ type, data: JSON.parse(data) });
          }
        }
      })();
      return c.next('welcome');
    },
    async openAudio(path = '/api/audio', key = 'audio') {
      const ws = new WebSocket(`${base.replace('http', 'ws')}${path}`, { headers });
      ws.binaryType = 'arraybuffer';
      const packets = [];
      ws.onmessage = (e) => packets.push(new Uint8Array(e.data));
      await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; });
      c[key] = { ws, packets };
    },
    openScreen() { return c.openAudio('/api/screen', 'screen'); },
  };
  return c;
}

test('connexion : code exigé, session ouverte, puis fermée par « Quitter »', async () => {
  assert.equal((await fetch(`${base}/api/me`)).status, 401);
  const bad = await client('Intrus', 'MAUVAIS', '10.0.0.9');
  assert.equal(bad.status, 401);
  const a = await client('Alice');
  assert.equal(a.status, 200);
  const me = await (await a.get('/api/me')).json();
  assert.equal(me.name, 'Alice');
  assert.equal(me.y, SPAWN.y);
  assert.equal((await a.post('/api/leave', {})).status, 200);
  assert.equal((await a.get('/api/me')).status, 401);
});

test('blocage après 5 codes faux depuis la même adresse', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await client('X', 'FAUX', '10.0.0.66')).status, 401);
  assert.equal((await client('X', 'test2345', '10.0.0.66')).status, 429);
  assert.equal((await client('Y', 'test2345', '10.0.0.67')).status, 200);
});

test('anti-CSRF : un POST sans la bonne origine est refusé', async () => {
  const a = await client('Alice');
  const r = await fetch(`${base}/api/pos`, { method: 'POST', headers: { cookie: a.cookie, 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: '{"x":1,"y":1}' });
  assert.equal(r.status, 403);
});

test('état partagé : positions, lumières, tableau et postes arrivent aux autres', async () => {
  const a = await client('Alice');
  const b = await client('Bob');
  const welcome = await a.openEvents();
  assert.equal(welcome.id, a.id);
  await b.openEvents();

  assert.equal((await b.post('/api/pos', { x: 600, y: 400 })).status, 204);
  await a.next('peers', (list) => list.some((p) => p.id === b.id && p.x === 600 && p.y === 400));

  assert.equal((await a.post('/api/lights', { mode: 'lasers', color: '#2AD4FF' })).status, 204);
  assert.deepEqual(await b.next('lights'), { mode: 'lasers', color: '#2ad4ff', by: 'Alice' });
  assert.equal((await a.post('/api/lights', { mode: 'strobe', color: '#ffffff' })).status, 400);

  const item = { t: 'line', c: '#e63946', w: 6, p: [0.1, 0.1, 0.2, 0.2] };
  assert.equal((await a.post('/api/board', { op: 'add', item })).status, 204);
  assert.deepEqual(await b.next('board'), { op: 'add', b: 0, item });
  assert.equal((await a.post('/api/board', { op: 'add', b: 3, item })).status, 204); // tableau d'un box
  assert.deepEqual(await b.next('board'), { op: 'add', b: 3, item });
  assert.equal((await a.post('/api/board', { op: 'clear', b: 99 })).status, 400);

  assert.equal((await a.post('/api/seat', { seat: 3 })).status, 204);
  assert.equal((await b.post('/api/seat', { seat: 3 })).status, 409);
  assert.equal((await b.post('/api/seat', { seat: 4 })).status, 204);
  a.close(); b.close();
});

test('DJ : le dernier qui diffuse prend la main ; seul le DJ donne le titre', async () => {
  const a = await client('Alice');
  const b = await client('Bob');
  await a.openEvents();
  await b.openEvents();
  await a.post('/api/dj', { on: true });
  assert.equal((await b.next('dj', (d) => d?.id === a.id)).name, 'Alice');
  assert.equal((await b.post('/api/nowplaying', { title: 'Pirate' })).status, 409);
  assert.equal((await a.post('/api/nowplaying', { title: 'Morceau' })).status, 204);
  await b.next('nowplaying', (d) => d.title === 'Morceau');
  await b.post('/api/dj', { on: true });
  await a.next('dj', (d) => d?.id === b.id);
  a.close(); b.close();
});

test('audio : la musique du DJ va à tous, la voix seulement aux personnes proches', async () => {
  const dj = await client('Dj');
  const near = await client('Près');
  const far = await client('Loin');
  for (const c of [dj, near, far]) { await c.openEvents(); await c.openAudio(); }
  await dj.post('/api/pos', { x: 100, y: 100 });
  await near.post('/api/pos', { x: 150, y: 100 });
  await far.post('/api/pos', { x: 100 + VOICE_RELAY_RANGE + 50, y: 100 });

  // musique refusée tant qu'on n'est pas DJ
  near.audio.ws.send(new Uint8Array([AUDIO.MUSIC, 1, 2, 3]));
  await dj.post('/api/dj', { on: true });
  await sleep(50);
  dj.audio.ws.send(new Uint8Array([AUDIO.MUSIC, 4, 5, 6]));
  dj.audio.ws.send(new Uint8Array([AUDIO.VOICE, 7, 8]));
  await sleep(200);

  const kinds = (c) => c.audio.packets.map((p) => p[0]);
  assert.deepEqual(kinds(near), [AUDIO.MUSIC, AUDIO.VOICE]);
  assert.deepEqual(kinds(far), [AUDIO.MUSIC]);
  assert.deepEqual(kinds(dj), []); // le pirate n'a rien diffusé, et l'on ne reçoit pas son propre son
  const music = near.audio.packets[0];
  assert.equal(Buffer.from(music.subarray(1, 9)).toString('hex'), dj.id); // [type][id émetteur][opus]
  assert.deepEqual([...music.subarray(9)], [4, 5, 6]);
  for (const c of [dj, near, far]) { c.audio.ws.close(); c.close(); }
});

test('fichiers : liste blanche, compression et revalidation', async () => {
  assert.equal((await fetch(`${base}/server.js`)).status, 404);
  assert.equal((await fetch(`${base}/../server.js`)).status, 404);
  assert.equal((await fetch(`${base}/%2e%2e/server.js`)).status, 404);
  assert.equal((await fetch(`${base}/vendor/three/LICENSE.txt`)).status, 404);
  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  const etag = page.headers.get('etag');
  assert.equal((await fetch(`${base}/`, { headers: { 'If-None-Match': etag } })).status, 304);
  const shared = await fetch(`${base}/shared.js`, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(shared.headers.get('content-encoding'), 'gzip');
  assert.match(await shared.text(), /export const WORLD/);
});

test('box : tout le monde s’y entend d’un bout à l’autre ; le couloir reste en proximité', async () => {
  const a = await client('A'), b = await client('B'), out = await client('Couloir');
  for (const c of [a, b, out]) { await c.openEvents(); await c.openAudio(); }
  const b0 = BOXES[0];
  await a.post('/api/pos', { x: b0.ux0 + 10, y: b0.uy1 - 10 });  // contre la façade, côté couloir
  await b.post('/api/pos', { x: b0.ux1 - 10, y: b0.uy0 + 10 });  // à l'autre bout du box
  await out.post('/api/pos', { x: b0.ux0 + 10, y: b0.uy1 + 30 }); // de l'autre côté de la vitre, tout près de A
  a.audio.ws.send(new Uint8Array([AUDIO.VOICE, 1, 2]));
  await sleep(200);
  assert.deepEqual(b.audio.packets.map((p) => p[0]), [AUDIO.VOICE]);
  assert.deepEqual(out.audio.packets.map((p) => p[0]), [AUDIO.VOICE]); // proximité
  for (const c of [a, b, out]) { c.audio.ws.close(); c.close(); }
});

test('box : on ne le renomme que de l’intérieur, et tout le monde voit le nouveau nom', async () => {
  const a = await client('Alice'), b = await client('Bob');
  const w = await a.openEvents();
  assert.deepEqual(w.boxNames, BOX_NAMES);
  await b.openEvents();
  assert.equal((await a.post('/api/boxname', { box: 1, name: 'Salle du café' })).status, 403); // pas dedans
  await a.post('/api/pos', inBox(1));
  assert.equal((await a.post('/api/boxname', { box: 1, name: '  <b>Salle du café</b>  ' })).status, 204);
  assert.deepEqual(await b.next('boxname'), { box: 1, name: 'bSalle du café/b', by: 'Alice', byId: a.id });
  assert.equal((await a.post('/api/boxname', { box: 1, name: '' })).status, 204); // nom d'origine
  assert.equal((await b.next('boxname')).name, BOX_NAMES[1]);
  assert.equal((await a.post('/api/boxname', { box: 99, name: 'x' })).status, 400);
  a.close(); b.close();
});

test('partage d’écran : seulement dans un box, 4 au plus, relayé aux seules personnes du box', async () => {
  const people = [];
  for (let i = 0; i < SCREEN_MAX_PER_BOX + 2; i++) {
    const c = await client(`P${i}`);
    await c.openEvents();
    await c.openScreen();
    people.push(c);
  }
  const [a, viewer, ...others] = people;
  const outside = others.pop();
  assert.deepEqual(await (await a.post('/api/screen', { on: true })).json(), { error: 'box' });
  for (const c of [a, viewer, ...others]) await c.post('/api/pos', inBox(2, people.indexOf(c) * 20));
  await outside.post('/api/pos', inBox(3));
  for (const c of [a, ...others]) assert.equal((await c.post('/api/screen', { on: true })).status, 204);
  const full = await viewer.post('/api/screen', { on: true });
  assert.equal(full.status, 409);
  assert.deepEqual(await full.json(), { error: 'full' });
  await viewer.next('peers', (list) => list.find((p) => p.id === a.id)?.screen === 2);

  const big = new Uint8Array(100_000); // une image clé : bien plus grande qu'un paquet audio
  big[0] = SCREEN.VIDEO;
  a.screen.ws.send(big);
  a.screen.ws.send(new Uint8Array([SCREEN.AUDIO, 9, 9]));
  outside.screen.ws.send(new Uint8Array([SCREEN.VIDEO, 1, 2])); // ne partage pas : ignoré
  await sleep(300);
  const fromA = viewer.screen.packets.filter((p) => Buffer.from(p.subarray(1, 9)).toString('hex') === a.id);
  assert.deepEqual(fromA.map((p) => [p[0], p.length]), [[SCREEN.VIDEO, 100_000 + 8], [SCREEN.AUDIO, 3 + 8]]);
  assert.equal(outside.screen.packets.length, 0); // autre box
  assert.equal(a.screen.packets.length, 0);       // pas son propre écran

  // sortir du box arrête le partage
  await a.post('/api/pos', { x: 500, y: 500 });
  await viewer.next('peers', (list) => list.find((p) => p.id === a.id)?.screen === null);
  for (const c of people) { c.screen.ws.close(); c.close(); }
});

test('personnage : choisi par l’un, vu par les autres, retrouvé en revenant avec le même prénom', async () => {
  const look = { gender: 'women', outfit: 'Witch', head: 'Witch', skin: '#8d5a3b', hair: '#5a3fa0', top: null, bottom: null, scale: 1.02 };
  const a = await client('Zoé'), b = await client('Bob');
  await a.openEvents();
  await b.openEvents();
  assert.equal((await a.post('/api/look', { look: { ...look, outfit: 'Suitcase' } })).status, 400);
  assert.equal((await a.post('/api/look', { look })).status, 204);
  assert.deepEqual(await b.next('look'), { id: a.id, look });
  a.close();

  const again = await client('zoé'); // même prénom, autre casse, nouvelle session
  const w = await again.openEvents();
  assert.deepEqual(w.look, look);
  assert.deepEqual(await b.next('look', (d) => d.id === again.id), { id: again.id, look }); // les présents la voient arriver
  const c = await client('Chloé');
  assert.deepEqual((await c.openEvents()).looks[again.id], look); // et les nouveaux venus aussi
  assert.equal((await again.post('/api/look', { look: null })).status, 204);
  assert.deepEqual(await b.next('look', (d) => d.id === again.id), { id: again.id, look: null });
  again.close(); b.close(); c.close();
});

test('émotes : vues de tous, clé validée, débit limité', async () => {
  const a = await client('Alice'), b = await client('Bob');
  await a.openEvents();
  await b.openEvents();
  assert.equal((await a.post('/api/emote', { emote: 'wave' })).status, 204);
  assert.deepEqual(await b.next('emote'), { id: a.id, emote: 'wave' });
  assert.equal((await a.post('/api/emote', { emote: 'dab' })).status, 400);
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await a.post('/api/emote', { emote: 'clap' })).status);
  assert.ok(codes.includes(429), `rafale d'émotes : ${codes}`);
  for (const c of [a, b]) { await c.post('/api/leave', {}); c.close(); } // la salle a 50 places pour toute la suite
});

test('micro et son coupé : montrés à tous dans la liste des présents', async () => {
  const a = await client('Alice'), b = await client('Bob');
  await a.openEvents();
  await b.openEvents();
  await b.next('peers', (list) => list.some((p) => p.id === a.id && p.mic === false && p.deaf === false)); // micro coupé à l'arrivée
  assert.equal((await a.post('/api/voicestate', { mic: true, deaf: false })).status, 204);
  await b.next('peers', (list) => list.some((p) => p.id === a.id && p.mic === true));
  assert.equal((await a.post('/api/voicestate', { mic: false, deaf: true })).status, 204);
  await b.next('peers', (list) => list.some((p) => p.id === a.id && p.mic === false && p.deaf === true));
  assert.equal((await a.post('/api/voicestate', { mic: 'oui', deaf: false })).status, 400);
  a.close(); b.close();
});

test('partage d’écran : un envoi anormal est plafonné en octets, pas un partage normal', async () => {
  const a = await client('Flot'), viewer = await client('Spectateur');
  for (const c of [a, viewer]) { await c.openEvents(); await c.openScreen(); await c.post('/api/pos', inBox(4, c === a ? 0 : 40)); }
  assert.equal((await a.post('/api/screen', { on: true })).status, 204);
  await sleep(100);
  // 10 Mo en 1,2 s (images clés de 500 Ko, étalées pour que le spectateur suive : seul le plafond joue)
  const size = 500_000, gap = 60, n = 20;
  for (let i = 0; i < n; i++) {
    const big = new Uint8Array(size);
    big[0] = SCREEN.VIDEO;
    big[1] = 1; // image clé
    a.screen.ws.send(big);
    await sleep(gap);
  }
  await sleep(500);
  const got = viewer.screen.packets.length;
  const max = Math.floor((SCREEN_BYTES.burst + SCREEN_BYTES.rate * (n * gap + 300) / 1000) / size) + 1; // réserve + ce qui revient pendant l'envoi
  assert.ok(got >= SCREEN_BYTES.burst / size - 1 && got <= max && got < n, `${got} paquets relayés`);

  // un partage normal (~0,25 Mo/s, en paquets de 20 Ko) passe en entier une fois la réserve revenue
  await sleep(3000);
  viewer.screen.packets.length = 0;
  for (let i = 0; i < 12; i++) {
    const frame = new Uint8Array(20_000);
    frame[0] = SCREEN.VIDEO;
    a.screen.ws.send(frame);
    await sleep(80);
  }
  await sleep(300);
  assert.equal(viewer.screen.packets.length, 12);
  for (const c of [a, viewer]) { c.screen.ws.close(); c.close(); }
});

test('box : on n’en change le décor que de l’intérieur, et tout le monde le voit', async () => {
  const { DEFAULT_BOX_THEMES } = await import('../public/shared.js');
  const a = await client('Déco'), b = await client('Voisin');
  const w = await a.openEvents();
  assert.deepEqual(w.boxThemes, DEFAULT_BOX_THEMES);
  await b.openEvents();
  assert.equal((await a.post('/api/boxtheme', { box: 5, theme: 'space' })).status, 403); // pas dedans
  await a.post('/api/pos', inBox(5));
  assert.equal((await a.post('/api/boxtheme', { box: 5, theme: 'atlantide' })).status, 400);
  assert.equal((await a.post('/api/boxtheme', { box: 5, theme: 'space' })).status, 204);
  assert.deepEqual(await b.next('boxtheme'), { box: 5, theme: 'space', by: 'Déco', byId: a.id });
  const c = await client('Arrivant');
  assert.equal((await c.openEvents()).boxThemes[5], 'space');
  a.close(); b.close(); c.close();
});

test('box : l’aménagement se change de l’intérieur, est validé, et fait lever ceux dont la place a disparu', async () => {
  const { BOX_SEAT_MAX } = await import('../public/shared.js');
  const a = await client('Archi'), b = await client('Assis');
  const w = await a.openEvents();
  assert.deepEqual(w.boxLayouts, [null, null, null, null, null, null]);
  await b.openEvents();
  const seat = 2 * BOX_SEAT_MAX + 19; // dernière place d'origine du box 2 (le poste contre la cloison est)
  assert.equal((await b.post('/api/seat', { seat })).status, 204);
  const layout = { items: [{ k: 'table', u: 3, w: 3, r: 2, c: 4 }, { k: 'sofa', u: 8.123, w: 6, r: 0 }], decor: false, walls: { m: 'paper', p: 'brick' } };
  assert.equal((await a.post('/api/boxlayout', { box: 2, layout })).status, 403); // pas dedans
  await a.post('/api/pos', inBox(2));
  assert.equal((await a.post('/api/boxlayout', { box: 2, layout: { ...layout, items: [{ k: 'licorne', u: 1, w: 1, r: 0 }] } })).status, 400);
  assert.equal((await a.post('/api/boxlayout', { box: 2, layout: { ...layout, items: [{ k: 'sofa', u: 30, w: 1, r: 0 }] } })).status, 400); // hors du box
  assert.equal((await a.post('/api/boxlayout', { box: 2, layout: { ...layout, items: Array(30).fill({ k: 'sofaLong', u: 1, w: 1, r: 0 }) } })).status, 400); // trop de places
  assert.equal((await a.post('/api/boxlayout', { box: 2, layout })).status, 204);
  const got = await b.next('boxlayout');
  assert.equal(got.box, 2);
  assert.equal(got.layout.items[1].u, 8.12);
  assert.deepEqual(got.layout.walls, { m: 'paper', p: 'brick' });
  await b.next('peers', (list) => list.some((p) => p.id === b.id && p.seat === null)); // levé : sa place n'existe plus
  assert.equal((await b.post('/api/seat', { seat })).status, 409);                    // 4 + 2 places désormais
  assert.equal((await b.post('/api/seat', { seat: 2 * BOX_SEAT_MAX + 5 })).status, 204);
  const c = await client('Arrivant');
  assert.equal((await c.openEvents()).boxLayouts[2].items.length, 2);
  assert.equal((await a.post('/api/boxlayout', { box: 2, layout: null })).status, 204); // retour à l'origine
  a.close(); b.close(); c.close();
});

test('box : « ne pas déranger » se met de l’intérieur et s’éteint quand le box se vide', async () => {
  const a = await client('Réunion'), b = await client('Couloir');
  assert.deepEqual((await a.openEvents()).boxDnd, [false, false, false, false, false, false]);
  await b.openEvents();
  assert.equal((await a.post('/api/boxdnd', { box: 4, on: true })).status, 403); // pas dedans
  await a.post('/api/pos', inBox(4));
  assert.equal((await a.post('/api/boxdnd', { box: 4, on: 'oui' })).status, 400);
  assert.equal((await a.post('/api/boxdnd', { box: 4, on: true })).status, 204);
  assert.deepEqual(await b.next('boxdnd'), { box: 4, on: true, by: 'Réunion', byId: a.id });
  const c = await client('Arrivant');
  assert.equal((await c.openEvents()).boxDnd[4], true);
  await a.post('/api/pos', inBox(0)); // dernier à sortir : la lampe s'éteint
  assert.deepEqual(await b.next('boxdnd'), { box: 4, on: false, by: '', byId: '' });
  a.close(); b.close(); c.close();
});

test('box : chaque télé posée a sa chaîne, choisie de l’intérieur pour tout le box ; tout s’éteint quand il se vide', async () => {
  const a = await client('Zappeur'), b = await client('Voisin');
  try {
    assert.deepEqual((await a.openEvents()).boxTv, [[], [], [], [], [], []]); // aménagement d'origine : pas de télé de chaînes
    await b.openEvents();
    await a.post('/api/pos', inBox(3));
    assert.equal((await a.post('/api/boxtv', { box: 3, tv: 0, channel: 2 })).status, 403); // pas de télé dans ce box
    const tvs = [{ k: 'tv', u: 5, w: 4, r: 0 }, { k: 'sofa', u: 2, w: 6, r: 0 }, { k: 'tvWall', u: 5, w: 0.04, r: 0 }];
    assert.equal((await a.post('/api/boxlayout', { box: 3, layout: { items: tvs, decor: true, walls: { m: 'glass' } } })).status, 204);
    await b.next('boxtv', (d) => d.box === 3 && d.channels.length === 2); // deux télés, éteintes
    for (const body of [{ tv: 0, channel: -2 }, { tv: 0, channel: 1.5 }, { tv: -1, channel: 2 }, { tv: 0, channel: 1e7 }]) {
      assert.equal((await a.post('/api/boxtv', { box: 3, ...body })).status, 400);
    }
    assert.equal((await a.post('/api/boxtv', { box: 3, tv: 2, channel: 2 })).status, 403); // pas de troisième télé
    assert.equal((await a.post('/api/boxtv', { box: 3, tv: 1, channel: 4 })).status, 204);
    assert.deepEqual(await b.next('boxtv', (d) => d.tv === 1), { box: 3, channels: [-1, 4], tv: 1, channel: 4, by: 'Zappeur', byId: a.id });
    assert.deepEqual((await b.openEvents()).boxTv[3], [-1, 4]); // arrivée (ou reconnexion) : les chaînes en cours
    // la première télé enlevée : il en reste une, qui garde la chaîne de la première place
    assert.equal((await a.post('/api/boxlayout', { box: 3, layout: { items: tvs.slice(1), decor: true, walls: { m: 'glass' } } })).status, 204);
    assert.deepEqual((await b.next('boxtv', (d) => d.box === 3 && d.channels.length === 1)).channels, [-1]);
    assert.equal((await a.post('/api/boxtv', { box: 3, tv: 0, channel: 4 })).status, 204);
    await a.post('/api/pos', inBox(0)); // dernier à sortir : tout s'éteint
    assert.deepEqual(await b.next('boxtv', (d) => d.by === ''), { box: 3, channels: [-1], tv: -1, channel: -1, by: '', byId: '' });
    await a.post('/api/pos', inBox(3));
    assert.equal((await a.post('/api/boxlayout', { box: 3, layout: null })).status, 204); // retour à l'origine
  } finally {
    for (const c of [a, b]) { await c.post('/api/leave', {}); c.close(); } // la salle a 50 places pour toute la suite
  }
});

test('box : un tableau blanc enlevé de l’aménagement emporte sa page ; les autres gardent la leur', async () => {
  const { boxBoardId } = await import('../public/shared.js');
  const a = await client('Peintre'), b = await client('Lecteur');
  try {
    await a.openEvents();
    await b.openEvents();
    await a.post('/api/pos', inBox(2));
    const board = (n, w) => ({ k: 'whiteboard', u: 0.04, w, r: 2, n });
    const walls = { m: 'glass' };
    assert.equal((await a.post('/api/boxlayout', { box: 2, layout: { items: [board(0, 2.5), board(2, 6)], decor: true, walls } })).status, 204);
    const item = { t: 'line', c: '#e63946', w: 6, p: [0.1, 0.1, 0.2, 0.2] };
    for (const n of [0, 2]) assert.equal((await a.post('/api/board', { op: 'add', b: boxBoardId(2, n), item })).status, 204);
    assert.equal(boxBoardId(2, 0), 3); // l'emplacement 0 garde le numéro de l'ancien tableau fixe (1 + b)
    // le tableau de l'emplacement 2 enlevé : sa page s'efface pour tous ; celle de l'emplacement 0 reste
    assert.equal((await a.post('/api/boxlayout', { box: 2, layout: { items: [board(0, 2.5)], decor: true, walls } })).status, 204);
    assert.deepEqual(await b.next('board', (d) => d.op === 'clear'), { op: 'clear', b: boxBoardId(2, 2) });
    const { boards } = await b.openEvents();
    assert.equal(boards[boxBoardId(2, 0)].length, 1);
    assert.equal(boards[boxBoardId(2, 2)].length, 0);
    assert.equal((await a.post('/api/boxlayout', { box: 2, layout: null })).status, 204); // retour à l'origine (emplacement 0)
  } finally {
    for (const c of [a, b]) { await c.post('/api/leave', {}); c.close(); }
  }
});

test('partage d’écran : la qualité choisie fixe le plafond de débit ; une qualité inconnue est refusée', async () => {
  const a = await client('Qualité'), viewer = await client('Regard');
  for (const c of [a, viewer]) { await c.openEvents(); await c.openScreen(); await c.post('/api/pos', inBox(1, c === a ? 0 : 40)); }
  assert.equal((await a.post('/api/screen', { on: true, quality: '8k' })).status, 400);
  assert.equal((await a.post('/api/screen', { on: true, quality: 'max' })).status, 204);
  await sleep(100);
  const size = 500_000, n = 20; // 10 Mo : passe la réserve de la qualité standard (4 Mo), pas celle de la qualité maximale (12 Mo)
  for (let i = 0; i < n; i++) { const big = new Uint8Array(size); big[0] = SCREEN.VIDEO; big[1] = 1; a.screen.ws.send(big); await sleep(60); }
  await sleep(500);
  assert.ok(viewer.screen.packets.length >= n - 1, `${viewer.screen.packets.length} paquets relayés`);
  for (const c of [a, viewer]) { c.screen.ws.close(); c.close(); }
});

test('partage d’écran : un spectateur du box peut demander une image clé à celui qui partage', async () => {
  const sharer = await client('Partage'), viewer = await client('Spectatrice'), outside = await client('Dehors');
  for (const c of [sharer, viewer, outside]) { await c.openEvents(); await c.openScreen(); }
  await sharer.post('/api/pos', inBox(4));
  await viewer.post('/api/pos', inBox(4, 40));
  await outside.post('/api/pos', inBox(5));
  assert.equal((await sharer.post('/api/screen', { on: true })).status, 204);
  await sleep(100);
  const ask = (c) => c.screen.ws.send(new Uint8Array([SCREEN.KEY_REQUEST, ...Buffer.from(sharer.id, 'hex')]));
  ask(viewer);
  ask(outside); // autre box : ignoré
  await sleep(300);
  const got = sharer.screen.packets.filter((p) => p[0] === SCREEN.KEY_REQUEST).map((p) => Buffer.from(p.subarray(1, 9)).toString('hex'));
  assert.deepEqual(got, [viewer.id]);
  for (const c of [sharer, viewer, outside]) { c.screen.ws.close(); c.close(); }
});

test('liste blanche d’IP : une adresse inconnue ne voit ni la page, ni l’API, ni les WebSocket', async () => {
  const { parseAllowlist } = await import('../server/allowlist.js');
  const guarded = createApp({ allowlist: parseAllowlist('10.1.0.0/16') });
  await new Promise((r) => guarded.server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${guarded.server.address().port}`;
  try {
    const as = (ip, path, init = {}) => fetch(`${url}${path}`, { ...init, headers: { ...init.headers, 'X-Real-IP': ip } });
    assert.equal((await as('10.1.2.3', '/')).status, 200);
    const page = await as('192.168.9.9', '/');
    assert.equal(page.status, 403);
    assert.match(await page.text(), /192\.168\.9\.9/);
    const join = { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ name: 'X', code: 'test2345' }) };
    assert.equal((await as('192.168.9.9', '/api/join', join)).status, 403);
    assert.equal((await as('10.1.2.3', '/api/join', join)).status, 200);
    const { connect } = await import('node:net');
    const reply = await new Promise((resolve, reject) => {
      const head = ['GET /api/audio HTTP/1.1', 'Host: 127.0.0.1', 'Connection: Upgrade', 'Upgrade: websocket', `Origin: ${url}`,
        'X-Real-IP: 192.168.9.9', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version: 13', '', ''].join('\r\n');
      const sock = connect(guarded.server.address().port, '127.0.0.1', () => sock.write(head));
      let data = '';
      sock.on('data', (d) => { data += d; });
      sock.on('close', () => resolve(data));
      sock.on('error', reject);
    });
    assert.match(reply, /^HTTP\/1\.1 403/);
  } finally {
    guarded.server.closeAllConnections();
    guarded.server.close();
  }
});

test('adresse du visiteur : X-Real-IP (posé par le proxy), jamais X-Forwarded-For (falsifiable)', async () => {
  const { parseAllowlist } = await import('../server/allowlist.js');
  const guarded = createApp({ allowlist: parseAllowlist('10.1.0.0/16') });
  await new Promise((r) => guarded.server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${guarded.server.address().port}`;
  try {
    // X-Forwarded-For autorisé mais vraie adresse (X-Real-IP) refusée : refusé
    assert.equal((await fetch(`${url}/`, { headers: { 'X-Forwarded-For': '10.1.2.3', 'X-Real-IP': '192.168.9.9' } })).status, 403);
    // sans X-Real-IP : l'adresse de la connexion (le proxy, 127.0.0.1), plus admise d'office en hébergé
    assert.equal((await fetch(`${url}/`, { headers: { 'X-Forwarded-For': '10.1.2.3' } })).status, 403);
    assert.equal((await fetch(`${url}/`)).status, 403);
  } finally {
    guarded.server.closeAllConnections();
    guarded.server.close();
  }
});

test('chat : messages relayés à tous, salons créés, renommés, supprimés ; « général » protégé', async () => {
  const a = await client('Alice', 'test2345', '10.0.5.1');
  const b = await client('Bob', 'test2345', '10.0.5.2');
  const welcome = await a.openEvents();
  assert.ok(welcome.chat.channels.some((c) => c.id === 1 && c.name === 'général'));
  await b.openEvents();

  assert.equal((await a.post('/api/chat', { channel: 1, text: '  Salut <b>tout le monde</b>\n\n\n\n\nfin ' })).status, 204);
  const m = await b.next('chat');
  assert.equal(m.author, 'Alice');
  assert.equal(m.authorId, a.id);
  assert.equal(m.text, 'Salut <b>tout le monde</b>\n\n\nfin'); // affiché en texte (textContent) : pas de HTML interprété
  assert.equal((await a.post('/api/chat', { channel: 1, text: '   ' })).status, 400);
  assert.equal((await a.post('/api/chat', { channel: 999, text: 'perdu' })).status, 429);

  assert.equal((await a.post('/api/channel', { op: 'create', name: '  projet\tX  ' })).status, 204);
  const created = await b.next('channels', (d) => d.op === 'create');
  const ch = created.channels.find((c) => c.name === 'projet X');
  assert.ok(ch);
  assert.equal((await b.post('/api/chat', { channel: ch.id, text: 'dans le salon' })).status, 204);
  await a.next('chat', (x) => x.channel === ch.id);

  assert.equal((await b.post('/api/channel', { op: 'rename', id: ch.id, name: 'projet Y' })).status, 204);
  assert.ok((await a.next('channels', (d) => d.op === 'rename')).channels.some((c) => c.id === ch.id && c.name === 'projet Y'));
  const def = await a.post('/api/channel', { op: 'delete', id: 1 });
  assert.equal(def.status, 409);
  assert.deepEqual(await def.json(), { error: 'default' });
  assert.equal((await a.post('/api/channel', { op: 'rename', id: 1, name: 'autre' })).status, 409);
  assert.equal((await a.post('/api/channel', { op: 'delete', id: ch.id })).status, 204);
  assert.ok(!(await b.next('channels', (d) => d.op === 'delete')).channels.some((c) => c.id === ch.id));

  // nouvel arrivant : il reçoit l'historique
  const c = await client('Chloé', 'test2345', '10.0.5.3');
  const w = await c.openEvents();
  assert.ok(w.chat.messages.some((x) => x.channel === 1 && x.author === 'Alice'));
  assert.ok(!w.chat.messages.some((x) => x.channel === ch.id)); // messages du salon supprimé effacés
  a.close(); b.close(); c.close();
});

test('chat : débit limité', async () => {
  const a = await client('Bavard', 'test2345', '10.0.5.9');
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await a.post('/api/chat', { channel: 1, text: `msg ${i}` })).status);
  assert.ok(codes.includes(429));
});

test('sécurité : un prénom présent ne peut pas être pris depuis une autre adresse ; depuis la même, il remplace', async () => {
  const a = await client('Usurpé', 'test2345', '10.0.7.1');
  await a.openEvents();
  const intrus = await client('usurpé ', 'test2345', '10.0.7.2');
  assert.equal(intrus.status, 409);
  const again = await client('Usurpé', 'test2345', '10.0.7.1'); // même personne, autre onglet
  assert.equal(again.status, 200);
  assert.equal((await a.get('/api/me')).status, 401); // l'ancienne session est fermée
  again.close?.();
});

test('sécurité : prendre la main comme DJ est limité en débit', async () => {
  const a = await client('Spammeur', 'test2345', '10.0.7.3');
  const codes = [];
  for (let i = 0; i < 8; i++) codes.push((await a.post('/api/dj', { on: i % 2 === 0 })).status);
  assert.ok(codes.includes(429));
  assert.equal((await a.post('/api/dj', { on: 'oui' })).status, 400);
});

test('sécurité : une session expire côté serveur après SESSION_MAX_AGE', async () => {
  const { SESSION_MAX_AGE } = await import('../server/config.js');
  const a = await client('Ancien', 'test2345', '10.0.7.4');
  const token = a.cookie.split('=')[1];
  assert.ok(app.room.byToken(token));
  assert.equal(app.room.byToken(token, Date.now() + SESSION_MAX_AGE * 1000 + 1000), undefined);
});

test('présence : arrivée et départ annoncés aux autres, pas une simple reconnexion', async () => {
  const a = await client('Témoin', 'test2345', '10.0.8.1');
  await a.openEvents();
  const b = await client('Arrivant', 'test2345', '10.0.8.2');
  await b.openEvents();
  assert.deepEqual(await a.next('presence', (d) => d.id === b.id), { op: 'join', id: b.id, name: 'Arrivant' });

  // même personne, nouvel onglet (même adresse) : ni départ ni arrivée annoncés
  const b2 = await client('Arrivant', 'test2345', '10.0.8.2');
  await b2.openEvents();
  await sleep(150);
  assert.ok(!a.events.some((e) => e.type === 'presence' && (e.data.id === b.id || e.data.id === b2.id)));

  assert.equal((await b2.post('/api/leave', {})).status, 200);
  assert.deepEqual(await a.next('presence', (d) => d.id === b2.id), { op: 'leave', id: b2.id, name: 'Arrivant' });
  a.close(); b.close?.(); b2.close?.();
});

test('appareils rattachés : depuis une adresse autorisée ou par invitation, ils passent la liste blanche ailleurs', async () => {
  const { parseAllowlist } = await import('../server/allowlist.js');
  const guarded = createApp({ allowlist: parseAllowlist('10.1.0.0/16') });
  await new Promise((r) => guarded.server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${guarded.server.address().port}`;
  const cookieOf = (res, name) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(';')[0];
  const as = (ip, path, init = {}) => fetch(`${url}${path}`, { redirect: 'manual', ...init, headers: { Origin: url, ...init.headers, 'X-Real-IP': ip } });
  const join = (ip, name, cookie = '') => as(ip, '/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify({ name, code: 'test2345' }) });
  try {
    // connexion depuis une adresse autorisée : l'appareil est rattaché (cookie pm_device, Lax, tout le site)
    const first = await join('10.1.2.3', 'Alice');
    assert.equal(first.status, 200);
    const raw = first.headers.getSetCookie().find((c) => c.startsWith('pm_device='));
    assert.match(raw, /HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=34560000/);
    const device = cookieOf(first, 'pm_device');
    const session = cookieOf(first, 'pm_session');
    // l'adresse change : le même navigateur passe encore, un autre non
    assert.equal((await as('192.168.9.9', '/', { headers: { cookie: device } })).status, 200);
    assert.equal((await as('192.168.9.9', '/')).status, 403);
    assert.equal((await as('192.168.9.9', '/', { headers: { cookie: 'pm_device=faux' } })).status, 403);
    // une adresse hors liste ne rattache rien à la connexion
    const outsider = await join('192.168.9.9', 'Zoé', device);
    assert.equal(outsider.status, 200);
    assert.equal(cookieOf(outsider, 'pm_device'), device); // l'appareil connu est seulement renouvelé

    // invitation : créée par un connecté, page avec bouton (GET ne consomme pas), POST rattache, une seule fois
    const both = `${device}; ${session}`;
    const inv = await as('10.1.2.3', '/api/devices', { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: both }, body: '{"op":"invite"}' });
    const { token } = await inv.json();
    const page = await as('172.16.0.5', `/rattacher?t=${token}`);
    // no-referrer ferait envoyer « Origin: null » au POST du formulaire, refusé : la page doit laisser passer l'origine
    assert.equal(page.headers.get('referrer-policy'), 'same-origin');
    assert.equal((await as('172.16.0.5', `/rattacher?t=${token}`, { method: 'POST', headers: { Origin: 'null' } })).status, 403);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<form method="post"/);
    assert.equal((await as('172.16.0.5', `/rattacher?t=${token}`, { method: 'POST', headers: { Origin: 'https://ailleurs.example' } })).status, 403);
    const ok = await as('172.16.0.5', `/rattacher?t=${token}`, { method: 'POST' });
    assert.equal(ok.status, 303);
    const invited = cookieOf(ok, 'pm_device');
    assert.ok(invited);
    assert.equal((await as('172.16.0.5', '/', { headers: { cookie: invited } })).status, 200);
    // un appareil invité n'invite pas, ne voit pas la liste ; l'appareil rattaché par IP garde la main ailleurs
    const bob = cookieOf(await join('172.16.0.5', 'Bob', invited), 'pm_session');
    const asBob = { 'Content-Type': 'application/json', cookie: `${invited}; ${bob}` };
    assert.equal((await as('172.16.0.5', '/api/devices', { method: 'POST', headers: asBob, body: '{"op":"invite"}' })).status, 403);
    assert.deepEqual(await (await as('172.16.0.5', '/api/devices', { headers: asBob })).json(), { enabled: true, admin: false, devices: [] });
    const elsewhere = await as('192.168.9.9', '/api/devices', { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: both }, body: '{"op":"invite"}' });
    assert.equal(elsewhere.status, 200);
    assert.equal((await as('172.16.0.6', `/rattacher?t=${token}`, { method: 'POST' })).status, 410); // déjà servi
    assert.equal((await as('172.16.0.6', '/rattacher?t=inconnu', { method: 'POST' })).status, 410);

    // liste et retrait : l'appareil retiré est refusé aussitôt
    const listed = await (await as('10.1.2.3', '/api/devices', { headers: { cookie: both } })).json();
    assert.equal(listed.enabled, true);
    assert.equal(listed.admin, true);
    assert.deepEqual(listed.devices.map((d) => [d.via, d.label, d.mine]), [['IP', 'Zoé', true], ['Alice', 'Bob', false]]);
    const rm = await as('10.1.2.3', '/api/devices', { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: both },
      body: JSON.stringify({ op: 'remove', id: listed.devices[1].id }) });
    assert.equal(rm.status, 204);
    assert.equal((await as('172.16.0.5', '/', { headers: { cookie: invited } })).status, 403);
  } finally {
    guarded.server.closeAllConnections();
    guarded.server.close();
  }
});
