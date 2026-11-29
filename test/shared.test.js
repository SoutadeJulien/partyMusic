import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  musicVolumeAt, voiceVolumeAt, toUnits, toMeters, MUSIC_FULL, MUSIC_SILENT, VOICE_FULL, VOICE_SILENT, VOICE_RELAY_RANGE,
  BOARD_PEN_SIZES, BOARD_TEXT_SIZES, DANCES, DEFAULT_DANCE, DEFAULT_LIGHTS, LIGHT_COLORS, LIGHT_MODES,
} from '../public/shared.js';

test('les courbes de volume vont de 1 (près) à 0 (loin), sans jamais remonter', () => {
  for (const [volumeAt, full, silent] of [[musicVolumeAt, MUSIC_FULL, MUSIC_SILENT], [voiceVolumeAt, VOICE_FULL, VOICE_SILENT]]) {
    assert.equal(volumeAt(0), 1);
    assert.equal(volumeAt(full), 1);
    assert.equal(volumeAt(silent), 0);
    assert.equal(volumeAt(silent * 2), 0);
    let prev = 1;
    for (let d = 0; d <= silent; d += 5) {
      const v = volumeAt(d);
      assert.ok(v <= prev && v >= 0, `volume ${v} à ${d}`);
      prev = v;
    }
  }
});

test('le serveur relaie les voix au moins jusqu’à la distance où elles deviennent inaudibles', () => {
  assert.ok(VOICE_RELAY_RANGE >= VOICE_SILENT);
});

test('mètres et unités salle se convertissent dans les deux sens', () => {
  for (const m of [-10, 0, 3.7, 45]) assert.ok(Math.abs(toMeters(toUnits(m)) - m) < 1e-9);
  assert.equal(toUnits(0), 500); // centre du club
});

test('chaque épaisseur de feutre a sa taille de texte', () => {
  for (const [, w] of BOARD_PEN_SIZES) assert.ok(BOARD_TEXT_SIZES[w] > 0, `épaisseur ${w}`);
});

test('les valeurs par défaut font partie des choix possibles', () => {
  assert.ok(DANCES.some(([k]) => k === DEFAULT_DANCE.style));
  assert.ok(LIGHT_MODES.some(([k]) => k === DEFAULT_LIGHTS.mode));
  assert.ok(LIGHT_COLORS.includes(DEFAULT_LIGHTS.color));
});
