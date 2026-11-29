// Test d'intégration : un vrai serveur (mode hébergé, HTTP) et des participants simulés.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.HOSTED = '1';
process.env.PARTY_CODE = 'TEST-2345';
const { createApp } = await import('../server/app.js');
const { AUDIO, SPAWN, VOICE_RELAY_RANGE } = await import('../public/shared.js');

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
    headers: { 'Content-Type': 'application/json', Origin: base, 'X-Forwarded-For': ip },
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
    async openAudio() {
      const ws = new WebSocket(`${base.replace('http', 'ws')}/api/audio`, { headers });
      ws.binaryType = 'arraybuffer';
      const packets = [];
      ws.onmessage = (e) => packets.push(new Uint8Array(e.data));
      await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; });
      c.audio = { ws, packets };
    },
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
  assert.deepEqual(await b.next('board'), { op: 'add', item });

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
