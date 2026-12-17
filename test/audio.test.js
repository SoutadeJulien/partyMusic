import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSchedule } from '../public/opus.js';
import { isProcessedMic } from '../public/devices.js';

const D = 0.02; // un paquet : 20 ms
/** Joue des paquets [heure d'arrivée, crête] ; vérifie que rien n'est programmé par-dessus autre chose. */
function play(s, packets) {
  let end = -Infinity;
  return packets.map(([now, peak]) => {
    const slot = s.place(now, D, peak);
    if (slot) {
      assert.ok(slot.at >= end - 1e-9, 'paquets superposés');
      assert.ok(slot.at >= now, 'programmé dans le passé');
      end = slot.at + D;
    }
    return slot;
  });
}
const steady = (from, n, peak = 0.3) => Array.from({ length: n }, (_, i) => [from + i * D, peak]);

test('lecteur : un flux régulier joue tout, à la suite', () => {
  const slots = play(createSchedule(0.12), steady(1, 200));
  assert.ok(slots.every(Boolean));
  assert.equal(slots.filter((s) => s.fresh).length, 1);
});

test('lecteur : après un blocage de 400 ms, toute la parole est jouée, sans superposition', () => {
  const s = createSchedule(0.12);
  play(s, steady(1, 50));
  const burst = Array.from({ length: 20 }, () => [2.4, 0.3]); // tout arrive d'un coup
  assert.ok(play(s, burst).every(Boolean));
});

test('lecteur : le retard se rattrape dans les silences', () => {
  const s = createSchedule(0.12);
  play(s, [...steady(1, 1), ...Array.from({ length: 20 }, () => [1.02, 0.3])]);
  const slots = play(s, steady(1.04, 40, 0)); // silence
  assert.ok(slots.some((x) => x === null));
  const last = s.place(1.84, D, 0.3);
  assert.ok(last.at - 1.84 < 0.2);
});

test('lecteur : réserve agrandie après une coupure en plein son, pas après une pause', () => {
  const reserve = (peak, gap) => {
    const s = createSchedule(0.12);
    const { at } = s.place(1, D, peak);
    const now = at + D + gap;
    return s.place(now, D, 0.3).at - now;
  };
  assert.ok(reserve(0.3, 0.1) > 0.17);
  assert.ok(reserve(0.001, 0.1) < 0.121); // fin de phrase
  assert.ok(reserve(0.3, 2) < 0.121);     // longue pause
});

test('micro déjà traité : reconnu à son nom', () => {
  for (const l of ['CABLE Output (VB-Audio Virtual Cable)', 'Par défaut - CABLE Output (VB-Audio Virtual Cable)', 'Microphone (NVIDIA Broadcast)', 'Voicemeeter Out B1 (VB-Audio Voicemeeter VAIO)']) assert.ok(isProcessedMic(l), l);
  for (const l of ['', 'Microphone (Realtek(R) Audio)', 'Casque (WH-1000XM4)', 'Micro 1']) assert.ok(!isProcessedMic(l), l);
});
