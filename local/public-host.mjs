// Local only: which pages the whiteboard's tools may look at (board-tools.mjs). A URL the tutor names can come from a web
// page it read, so the check that a page can be shown in a panel must never reach this Mac or the network it sits on.
// publicHost is the same rule as convex/ai/publicHost.ts (the app's side); privateAddress is for the address a name resolves to.
import {isIP} from 'node:net';

/** A public DNS name: has a dot, is not an IP literal, and is not a local or private-use name. */
export function publicHost(hostname) {
  const h = String(hostname ?? '').toLowerCase().replace(/\.$/, '');
  if (!h || h.length > 253 || h.includes(':') || h.startsWith('[') || !h.includes('.')) return false;
  if (/^[\d.]+$/.test(h) || /^0x[\da-f]+(\.|$)/.test(h)) return false;
  if (/(^|\.)(localhost|local|internal|lan|home|corp|intranet|onion|arpa)$/.test(h)) return false;
  return /^[a-z\d]([a-z\d-]*[a-z\d])?(\.[a-z\d]([a-z\d-]*[a-z\d])?)+$/.test(h);
}

const v4 = a => { const p = a.split('.').map(Number); return p.length === 4 && p.every(n => Number.isInteger(n) && n >= 0 && n <= 255) ? p : null; };

/** An address that is not on the public internet: loopback, private, link-local, carrier NAT, unique-local, multicast, or not an address at all. */
export function privateAddress(address) {
  const a = String(address ?? '').toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  if (isIP(a) === 4) {
    const [x, y] = v4(a);
    return x === 0 || x === 10 || x === 127 || (x === 100 && y >= 64 && y <= 127) || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31)
      || (x === 192 && y === 168) || (x === 192 && y === 0) || (x === 198 && (y === 18 || y === 19)) || x >= 224;
  }
  if (isIP(a) !== 6) return true;
  const mapped = a.match(/^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);  // an IPv4 address carried in an IPv6 one
  if (mapped) return privateAddress(mapped[1]);
  if (a === '::' || a === '::1' || /^::ffff:/.test(a) || /^64:ff9b:/.test(a)) return true;
  const first = parseInt(a.split(':')[0] || '0', 16);
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00 || first === 0x2002 || (first === 0x2001 && /^2001:(0?db8|0{0,4}):/.test(a));
}
