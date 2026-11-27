// Code partagé entre la page hôte et la page auditeur.

export const WORLD = 1000;
export const SPEAKER = { x: WORLD / 2, y: WORLD / 2 };
export const R_FULL = 175;   // en dessous : volume max (juste devant les enceintes)
export const R_SILENT = 640; // au-delà : silence (fond du bar et du carré VIP : très bas)
// Limites où l'on peut marcher : le club (0..1000) + l'open space à l'est (jusqu'à 2750).
export const BOUNDS = { x0: 0, x1: 2750, y0: 0, y1: 1000 };
// Voix : pleine à moins de 1,6 m, inaudible au-delà de 12 m.
export const V_FULL = 80, V_SILENT = 600;
export function voiceVolumeAt(d) {
  if (d <= V_FULL) return 1;
  if (d >= V_SILENT) return 0;
  const t = (d - V_FULL) / (V_SILENT - V_FULL);
  return (1 - t) * (1 - t);
}

// Volume perçu selon la distance à l'enceinte (0..1).
export function volumeAt(d) {
  if (d <= R_FULL) return 1;
  if (d >= R_SILENT) return 0;
  const t = (d - R_FULL) / (R_SILENT - R_FULL);
  return (1 - t) * (1 - t);
}

// Les POST sont envoyés en série pour que l'offre arrive toujours avant ses candidats ICE.
let queue = Promise.resolve();
export function post(url, body) {
  const p = queue.then(() =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
    }),
  );
  queue = p.catch(() => {});
  return p;
}

// Opus en stéréo haute qualité (par défaut WebRTC le règle pour la voix).
export function tuneOpus(sdp) {
  const m = sdp.match(/a=rtpmap:(\d+) opus\/48000\/2/i);
  if (!m) return sdp;
  const pt = m[1];
  return sdp.replace(new RegExp(`a=fmtp:${pt} (.*)`), (line, params) => {
    const p = params.split(';').filter((x) => !/^(stereo|sprop-stereo|maxaveragebitrate|usedtx)=/.test(x.trim()));
    p.push('stereo=1', 'sprop-stereo=1', 'maxaveragebitrate=256000', 'usedtx=0');
    return `a=fmtp:${pt} ${p.join(';')}`;
  });
}

export const $ = (s) => document.querySelector(s);
