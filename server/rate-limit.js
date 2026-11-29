/**
 * Seau à jetons : `rate` jetons par seconde en moyenne, rafales jusqu'à `burst`.
 * Renvoie une fonction qui dit si l'action est permise (et la décompte). Une action coûte 1 jeton,
 * ou `cost` (par exemple sa taille en octets, pour un plafond de débit).
 */
export function createRateLimiter(rate, burst = rate) {
  let tokens = burst;
  let last = null;
  return (now = Date.now(), cost = 1) => {
    if (last !== null) tokens = Math.min(burst, tokens + ((now - last) / 1000) * rate);
    last = now;
    if (tokens < cost) return false;
    tokens -= cost;
    return true;
  };
}
