// Liste blanche d'adresses IP (variable PARTY_ALLOWED_IPS) : seules ces adresses voient le site.
// Format : adresses ou plages CIDR séparées par des virgules, des points-virgules ou des espaces,
// IPv4 ou IPv6, ex. « 82.64.12.34, 10.0.0.0/8, 2a01:e0a:12::/48 ». Vide : tout le monde est admis.
// La machine elle-même (127.0.0.1, ::1) est toujours admise, pour le développement.
import net from 'node:net';

/**
 * @param {string} [spec]
 * @returns {{ allows: (ip: string) => boolean, size: number, invalid: string[] } | null}  null : pas de liste
 */
export function parseAllowlist(spec) {
  const items = String(spec ?? '').split(/[\s,;]+/).filter(Boolean);
  if (!items.length) return null;
  const list = new net.BlockList();
  const invalid = [];
  let size = 0;
  for (const item of items) {
    const [addr, bits, extra] = item.split('/');
    const type = net.isIPv4(addr) ? 'ipv4' : net.isIPv6(addr) ? 'ipv6' : null;
    const prefix = bits === undefined ? null : Number(bits);
    const max = type === 'ipv4' ? 32 : 128;
    if (!type || extra !== undefined || (prefix !== null && !(Number.isInteger(prefix) && prefix >= 0 && prefix <= max))) {
      invalid.push(item);
      continue;
    }
    if (prefix === null) list.addAddress(addr, type);
    else list.addSubnet(addr, prefix, type);
    size++;
  }
  list.addAddress('127.0.0.1', 'ipv4');
  list.addAddress('::1', 'ipv6');
  return {
    size,
    invalid,
    allows(ip) {
      const a = String(ip || '').replace(/^::ffff:(?=\d+\.)/, ''); // IPv4 vue en IPv6 par le système
      if (net.isIPv4(a)) return list.check(a, 'ipv4');
      if (net.isIPv6(a)) return list.check(a, 'ipv6');
      return false;
    },
  };
}
