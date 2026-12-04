/** An arXiv id as it appears in a link: 2602.16710, 2602.16710v2, or an old-style hep-th/9901001. */
export const arxivId = (s: string) => s.match(/^(\d{4}\.\d{4,5}(v\d+)?|[a-z-]+(\.[A-Z]{2})?\/\d{7}(v\d+)?)$/)?.[0] ?? null;

const link = (url: string, kinds: string) => { const m = url.trim().match(new RegExp(`^https?://(?:www\\.)?arxiv\\.org/(?:${kinds})/([^?#\\s]+?)(?:\\.pdf)?/?(?:[?#].*)?$`)); return m ? arxivId(m[1]) : null; };

/** The id in an arxiv.org abs or html link (a pdf link is already the PDF). */
export const arxivIdOf = (url: string) => link(url, 'abs|html');

/** The id of the paper any arxiv.org link points at: its abstract page, its HTML view or its PDF. */
export const arxivPaper = (url: string) => link(url, 'abs|html|pdf');

/** How many device pixels per CSS pixel a page is drawn at: the screen's own density, held to `max`, and lowered further
 *  when the page is so large (a wide panel, zoomed in) that its canvas would pass `area` pixels. */
export function pageDensity(w: number, h: number, screen: number, max = 2, area = 8_000_000): number {
  const d = Math.min(Math.max(screen || 1, 1), max);
  return w * h * d * d > area ? Math.max(Math.sqrt(area / (w * h)), 0.5) : d;
}

/** The page being read: the last one whose top is above the upper third of the view. `tops` rise. */
export function pageAt(tops: number[], scrollTop: number, viewHeight: number): number {
  const line = scrollTop + viewHeight / 3;
  let lo = 0, hi = tops.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (tops[mid] <= line) lo = mid; else hi = mid - 1; }
  return lo + 1;
}
