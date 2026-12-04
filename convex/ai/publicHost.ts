// Which hosts a link in a tutor's answer may point at: public names only. An address the tutor names can come from a web
// page it read, so a link to this Mac, the home network or a bare IP is never opened, fetched or loaded as an image.
// (local/public-host.mjs is the same rule for the local bridge's tools, which cannot import TypeScript.)

/** A public DNS name: has a dot, is not an IP literal, and is not a local or private-use name. */
export function publicHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (!h || h.length > 253 || h.includes(':') || h.startsWith('[') || !h.includes('.')) return false;  // IPv6 literal, single label
  if (/^[\d.]+$/.test(h) || /^0x[\da-f]+(\.|$)/.test(h)) return false;  // IPv4 literal in any spelling the URL parser leaves
  if (/(^|\.)(localhost|local|internal|lan|home|corp|intranet|onion|arpa)$/.test(h)) return false;
  return /^[a-z\d]([a-z\d-]*[a-z\d])?(\.[a-z\d]([a-z\d-]*[a-z\d])?)+$/.test(h);
}

/** The URL when it is https on a public host, else null. */
export function publicHttps(u: unknown): string | null {
  try { const x = new URL(String(u)); return x.protocol === 'https:' && !x.username && !x.password && publicHost(x.hostname) ? x.href : null; } catch { return null; }
}
