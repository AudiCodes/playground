// Which pictures a chat message may carry, and what a stored blob really is. A blob's type is whatever its uploader's request
// said it was, so before a picture goes to a model its first bytes are read: a file that is not one of these is left out.

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const MAX_IMAGE = 4 * 1024 * 1024;

const starts = (b: Uint8Array, sig: number[], at = 0) => b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v);

/** The image type these bytes are (by their signature), or null when they are none of the four a message may carry. */
export function sniffImage(b: Uint8Array): string | null {
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts(b, [0x47, 0x49, 0x46, 0x38]) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return 'image/gif';
  if (starts(b, [0x52, 0x49, 0x46, 0x46]) && starts(b, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}

/** A provider's refusal that is about the pictures in a message (a model that takes no images, a picture it cannot read),
 *  not about the key, the balance or the rate. */
export function imageTrouble(e: unknown): boolean {
  const parts: string[] = [];
  for (let x: unknown = e, n = 0; x && n < 4; n++) {
    const o = x as {message?: unknown; responseBody?: unknown; statusCode?: unknown; cause?: unknown; lastError?: unknown};
    if (typeof o.statusCode === 'number' && [401, 402, 403, 429].includes(o.statusCode)) return false;
    if (typeof o.message === 'string') parts.push(o.message);
    if (typeof o.responseBody === 'string') parts.push(o.responseBody.slice(0, 2000));
    x = o.lastError ?? o.cause;
  }
  return /\bimages?\b|\bvision\b|multimodal|multi-modal|modalit|image_url|media.?type|base64/i.test(parts.join('\n'));
}
