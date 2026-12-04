import {useMutation} from 'convex/react';
import {api} from '../../convex/_generated/api';
import type {Id} from '../../convex/_generated/dataModel';
import {fitWithin, imageType, MAX_BYTES} from '../proto/shell/images';

const errText = (e: unknown) => (e instanceof Error ? e.message.replace(/^.*Uncaught Error: /s, '').split('\n')[0] : 'The upload failed.');

// uploads a file to Convex storage; the caller claims it in the same flow so the hourly sweep keeps it
export function useUpload() {
  const uploadUrl = useMutation(api.files.uploadUrl);
  return async (blob: Blob) => {
    const r = await fetch(await uploadUrl(), {method: 'POST', headers: {'Content-Type': blob.type || 'application/octet-stream'}, body: blob});
    if (!r.ok) throw new Error('The upload failed. Try again.');
    return ((await r.json()) as {storageId: Id<'_storage'>}).storageId;
  };
}

// a PDF from the file picker or a drop: stored, claimed, and opened from its storage URL so it survives a reload
export function usePdfUpload() {
  const upload = useUpload();
  const claim = useMutation(api.files.claimPdf);
  return async (f: File): Promise<{title: string; src: string} | {error: string}> => {
    if (f.size > 20 * 1024 * 1024) return {error: 'Files can be at most 20 MB.'};
    const blob = f.type || !/\.pdf$/i.test(f.name) ? f : new Blob([f], {type: 'application/pdf'});  // some drops carry no type
    try { return {title: f.name, src: await claim({storageId: await upload(blob), name: f.name})}; }
    catch (e) { return {error: errText(e)}; }
  };
}

// the picture as it is sent: scaled to MAX_EDGE on its long side, PNG unless that stays heavy, then JPEG. A small one goes as it is.
async function shrink(f: File, type: string): Promise<Blob> {
  const bmp = await createImageBitmap(f).catch(() => null);
  if (!bmp) throw new Error('That image could not be read.');
  const {w, h} = fitWithin(bmp.width, bmp.height);
  if (w === bmp.width && f.size <= MAX_BYTES && type !== 'image/gif') { bmp.close(); return f.type ? f : new Blob([f], {type}); }
  const canvas = Object.assign(document.createElement('canvas'), {width: w, height: h});
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const as = (t: string, q?: number) => new Promise<Blob | null>(r => canvas.toBlob(r, t, q));
  const png = type === 'image/jpeg' ? null : await as('image/png');
  const out = png && png.size <= MAX_BYTES ? png : await as('image/jpeg', 0.85);
  if (!out) throw new Error('That image could not be read.');
  return out;
}

// an image for a chat message: scaled down in the browser, stored, claimed; id is what the chat sends, src what the thread shows
export function useImageUpload() {
  const upload = useUpload();
  const claim = useMutation(api.files.claimImage);
  const release = useMutation(api.files.releaseImage);
  return async (f: File): Promise<{id: string; src: string} | {error: string}> => {
    const type = imageType(f);
    if (!type) return {error: 'Only PNG, JPEG, WebP and GIF images can go in a message.'};
    if (f.size > 20 * 1024 * 1024) return {error: 'Images can be at most 20 MB.'};
    let gaveUp = false;
    // an upload that finishes after we stopped waiting is given back: nothing on screen holds it any more
    const claimed = async (held: File) => { const r = await claim({storageId: await upload(await shrink(held, type)), name: f.name || 'image'}); if (gaveUp) void release({storageId: r.id}).catch(() => undefined); return r; };
    try {
      const held = await inMemory(f, type);
      return await within(claimed(held), UPLOAD_MS, 'The image took too long to upload. Remove it and try again.');
    } catch (e) { gaveUp = true; return {error: errText(e)}; }
  };
}

const READ_MS = 4000, READ_TRIES = 5, UPLOAD_MS = 45_000;
/** A promise that gives up with `why` after `ms` (the work behind it is left to finish on its own). */
export function within<T>(work: Promise<T>, ms: number, why: string): Promise<T> {
  return new Promise((done, fail) => { const t = setTimeout(() => fail(new Error(why)), ms); work.then(v => { clearTimeout(t); done(v); }, e => { clearTimeout(t); fail(e); }); });
}
/** The file's bytes, held in memory. A screenshot dragged from the corner preview is handed over before macOS has written
 *  it, so a read can fail, come back empty, or never answer: each try is given a few seconds, then it is read again. */
export async function inMemory(f: File, type: string, tries = READ_TRIES, ms = READ_MS, gap = 600): Promise<File> {
  for (let i = 0; i < tries; i++) {
    const buf = await within(f.arrayBuffer(), ms, 'slow').catch(() => null);
    if (buf?.byteLength) return new File([buf], f.name || 'image', {type});
    if (i < tries - 1) await new Promise(r => setTimeout(r, gap));
  }
  throw new Error('That image could not be read. Paste it instead, or drop the saved file.');
}
