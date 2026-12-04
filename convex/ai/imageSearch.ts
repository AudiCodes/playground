// Web image search for the chat's image rows (the tutor's show_images tool). No key and no paid service: Bing's image
// results page is read first, Brave's when Bing gives nothing (both general web results, safe search on), and Wikimedia
// Commons last: its API always answers a server, but it only holds freely licensed pictures.

import {publicHttps} from './publicHost';

export type WebImage = {thumb: string; url: string; title: string; page: string; site: string; w?: number; h?: number};

const UA = {'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', 'Accept-Language': 'en-US,en'};
const unescapeHtml = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const https = publicHttps;  // an image, its thumbnail and its page load in the learner's browser: public https hosts only
const siteOf = (u: string) => new URL(u).hostname.replace(/^www\./, '');
const tidy = (s: unknown) => String(s ?? '').replace(/<[^>]*>/g, '').replace(/[-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);

/** One result as the chat shows it, or null when it lacks an https thumbnail, image or page, or is too small to be worth showing. */
export function webImage(r: {thumb: unknown; url: unknown; title: unknown; page: unknown; w?: unknown; h?: unknown}): WebImage | null {
  const thumb = https(r.thumb), url = https(r.url), page = https(r.page);
  if (!thumb || !url || !page || thumb.length > 1200 || url.length > 1200 || page.length > 1200) return null;
  const w = Number(r.w), h = Number(r.h), sized = Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0;
  if (sized && (w < 160 || h < 120 || w / h > 4 || h / w > 4)) return null;  // icons, banners and strips
  return {thumb, url, title: tidy(r.title), page, site: siteOf(page), ...(sized && {w: Math.round(w), h: Math.round(h)})};
}

/** The results in Bing's image page: each tile carries its data as JSON in an m="…" attribute, and its size in the link after it. */
export function bingImages(html: string): WebImage[] {
  const out: WebImage[] = [];
  for (const m of html.matchAll(/\sm="(\{[^"]*\})"/g)) {
    let d: {murl?: string; turl?: string; purl?: string; t?: string};
    try { d = JSON.parse(unescapeHtml(m[1])); } catch { continue; }
    const size = html.slice(m.index, m.index + 6000).match(/exph=(\d+)&(?:amp;)?expw=(\d+)/);  // the tile's detail link, just after it
    const img = webImage({thumb: d.turl?.replace(/^http:/, 'https:'), url: d.murl, title: d.t, page: d.purl, w: size?.[2], h: size?.[1]});
    if (img) out.push(img);
  }
  return out;
}

/** The results in Brave's image page: a script object literal, one {title, url, thumbnail:{src}, properties:{resized}} each. */
export function braveImages(html: string): WebImage[] {
  const out: WebImage[] = [];
  const str = String.raw`"((?:[^"\\]|\\.)*)"`;
  const re = new RegExp(String.raw`\{title:${str},url:${str},[\s\S]{0,700}?thumbnail:\{src:${str}[\s\S]{0,300}?\},properties:\{[\s\S]{0,200}?resized:${str}`, 'g');
  const lit = (s: string) => { try { return JSON.parse(`"${s}"`) as string; } catch { return ''; } };
  for (const m of html.matchAll(re)) {
    const img = webImage({thumb: lit(m[3]), url: lit(m[4]), title: lit(m[1]), page: lit(m[2])});  // Brave gives the thumbnail's size only, so none is kept
    if (img) out.push(img);
  }
  return out;
}

/** The results of a Wikimedia Commons file search (its API's JSON), best match first. */
export function commonsImages(json: unknown): WebImage[] {
  type P = {index?: number; title?: string; imageinfo?: {thumburl?: string; url?: string; descriptionurl?: string; width?: number; height?: number}[]};
  const pages = Object.values(((json as {query?: {pages?: Record<string, P>}})?.query?.pages) ?? {});
  return pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap(p => {
    const i = p.imageinfo?.[0];
    const img = i && webImage({thumb: i.thumburl, url: i.url, title: (p.title ?? '').replace(/^File:/, '').replace(/\.\w{3,4}$/, '').replace(/_/g, ' '), page: i.descriptionurl, w: i.width, h: i.height});
    return img ? [img] : [];
  });
}

const page = (url: string) => fetch(url, {headers: UA, signal: AbortSignal.timeout(9000)}).then(r => (r.ok ? r.text() : '')).catch(() => '');

export type ImageSource = 'bing' | 'brave' | 'commons' | 'none';

/** Up to n images for a search, one per source site, and which source answered ('none' when all three came back empty). */
export async function searchImages(query: string, n: number): Promise<{images: WebImage[]; from: ImageSource}> {
  const q = encodeURIComponent(query.trim().slice(0, 160));
  const pick = (all: WebImage[], perSite = true) => { const seen = new Set<string>(); return all.filter(i => !perSite || (!seen.has(i.site) && !!seen.add(i.site))).slice(0, n); };
  const bing = pick(bingImages(await page(`https://www.bing.com/images/search?q=${q}&form=HDRSC2&adlt=strict`)));
  if (bing.length) return {images: bing, from: 'bing'};
  const brave = pick(braveImages(await page(`https://search.brave.com/images?q=${q}&safesearch=strict`)));
  if (brave.length) return {images: brave, from: 'brave'};
  const api = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${q}%20filetype:bitmap&gsrnamespace=6&gsrlimit=12&prop=imageinfo&iiprop=url|size&iiurlwidth=480&format=json`;
  const commons = pick(commonsImages(await page(api).then(t => { try { return JSON.parse(t) as unknown; } catch { return null; } })), false);
  return {images: commons, from: commons.length ? 'commons' : 'none'};
}
