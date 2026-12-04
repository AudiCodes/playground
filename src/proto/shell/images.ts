// Images a learner adds to a chat message: which files count, how many, and how large they are sent.

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const MAX_IMAGES = 4;       // per message
export const MAX_EDGE = 1568;      // px on the long side; a larger picture is scaled down before upload
export const MAX_BYTES = 1_500_000; // above this a scaled PNG is sent as JPEG instead

const EXT: Record<string, string> = {png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif'};

/** The image type of a file, from its own type or, when a drop carries none, its extension; null when it is not one we take. */
export function imageType(f: {type?: string; name?: string}): string | null {
  if (f.type) return IMAGE_TYPES.includes(f.type) ? f.type : null;
  return EXT[f.name?.split('.').pop()?.toLowerCase() ?? ''] ?? null;
}

/** A width and height scaled to fit the long edge, never enlarged and never below 1px. */
export function fitWithin(w: number, h: number, max = MAX_EDGE): {w: number; h: number} {
  const k = Math.min(1, max / Math.max(w, h, 1));
  return {w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k))};
}

/** Splits dropped, pasted or picked files: the images there is still room for, whether some were left out, and the rest. */
export function sortFiles<F extends {type?: string; name?: string}>(files: F[], have: number): {images: F[]; over: boolean; others: F[]} {
  const all = files.filter(f => imageType(f)), room = Math.max(0, MAX_IMAGES - have);
  return {images: all.slice(0, room), over: all.length > room, others: files.filter(f => !imageType(f))};
}

/** Whether a paste is a picture to attach. Text copied from a document app (cells from a spreadsheet, a passage from a page)
 *  also carries a picture of itself: that paste is the text. A screenshot, or an image file copied in Finder (whose only
 *  text is its file name), is the picture. */
export function pasteIsImage(images: number, types: string[], plain: string): boolean {
  if (!images) return false;
  const rich = types.some(t => t === 'text/html' || t === 'text/rtf');
  return !(plain.trim() && rich);
}
