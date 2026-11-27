// Détection du tempo à partir du son : on repère les coups de basse, on en déduit le BPM,
// puis on fait avancer une « horloge de temps » (beat) calée sur ces coups.
// beat est un nombre continu : chaque entier correspond à un temps de la musique.

export function createBeatTracker() {
  let bpm = 120;
  let beat = 0;
  let last = null;
  let avg = 0;
  let lastOnset = -10;
  const intervals = [];
  let bins = null;

  return {
    get bpm() { return bpm; },
    /**
     * @param {number} t                 temps en secondes
     * @param {AnalyserNode|null} analyser
     * @returns {number} position en temps (beats)
     */
    update(t, analyser) {
      const dt = last === null ? 0 : Math.min(0.1, t - last);
      last = t;
      beat += (dt * bpm) / 60;
      if (!analyser) return beat;

      if (!bins || bins.length !== analyser.frequencyBinCount) bins = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(bins);
      // énergie des basses (≈ 40 à 300 Hz selon la fréquence d'échantillonnage)
      const hz = analyser.context.sampleRate / analyser.fftSize;
      const from = Math.max(1, Math.floor(40 / hz)), to = Math.max(from + 1, Math.ceil(300 / hz));
      let e = 0;
      for (let i = from; i <= to; i++) e += bins[i];
      e /= (to - from + 1) * 255;

      avg += (e - avg) * (1 - Math.exp(-dt / 0.5));
      if (e > avg * 1.25 && e > 0.2 && t - lastOnset > 0.27) {
        const iv = t - lastOnset;
        lastOnset = t;
        if (iv < 2) {
          // on ramène l'intervalle dans 80..160 BPM (les croches et les mesures comptent aussi)
          let f = iv;
          while (f < 0.375) f *= 2;
          while (f > 0.75) f /= 2;
          intervals.push(f);
          if (intervals.length > 24) intervals.shift();
          const sorted = [...intervals].sort((a, b) => a - b);
          const target = 60 / sorted[Math.floor(sorted.length / 2)];
          bpm += (target - bpm) * 0.15;
        }
        // recalage de la phase : le coup de basse tombe sur un temps
        beat -= (beat - Math.round(beat)) * 0.35;
      }
      return beat;
    },
  };
}
