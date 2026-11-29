/**
 * Seau à jetons : `rate` actions par seconde en moyenne, rafales jusqu'à `burst`.
 * Renvoie une fonction qui dit si l'action est permise (et la décompte).
 */
export function createRateLimiter(rate, burst = rate) {
  let tokens = burst;
  let last = null;
  return (now = Date.now()) => {
    if (last !== null) tokens = Math.min(burst, tokens + ((now - last) / 1000) * rate);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}
