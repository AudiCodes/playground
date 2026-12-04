// What a topic turns up: papers ranked by citations (OpenAlex; arXiv when it does not answer), videos (YouTube) and
// well-voted posts (Hacker News). Pure, and read on both sides: the server turns each site's answer into these shapes
// once (worksOf, papersOf, videosOf, postsOf), and nothing past that point looks at JSON, XML or page data.
// The tutor is the reader of all of it (readingText): it is the raw material of its answer, never a page by itself.

export type Paper = {arxivId: string; title: string; authors: string[]; /** the day it was first posted, YYYY-MM-DD */ published: string; summary: string};
export type Video = {id: string; title: string; channel: string; /** "42:52" */ length?: string; /** as YouTube says it: "3 months ago" */ published?: string};
/** What a topic turned up. A source that has not answered (it is being asked, or it failed) is absent, and is asked
 *  again the next time the list is shown; a source that answered with nothing is an empty list. */
export type ReadingList = {topic: string; papers?: Paper[]; videos?: Video[]};
export type Source = 'papers' | 'videos';

export const PAPERS = 8, VIDEOS = 6;
/** What YouTube's pages are asked as. A bare "Mozilla/5.0" stopped working on 1 Dec 2026: YouTube resets the request
 *  (an HTTP/2 stream error, not a status), which left every lookup with no videos and every video with no chapters. */
export const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
export const TOPIC_MAX = 120;
/** A topic as it is searched and shown: one line, no longer than a title. */
export const asTopic = (typed: string) => typed.replace(/\s+/g, ' ').trim().slice(0, TOPIC_MAX);

export const xmlText = (s: string) => s.replace(/\s+/g, ' ').trim()
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** The papers in an arXiv API answer (Atom), in the order arXiv gave them. An entry without an id or a title is left out. */
export function papersOf(xml: string): Paper[] {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].flatMap(([, e]) => {
    const arxivId = e.match(/<id>https?:\/\/arxiv\.org\/abs\/([^<\s]+?)(v\d+)?<\/id>/)?.[1];
    const title = e.match(/<title>([\s\S]*?)<\/title>/)?.[1];
    if (!arxivId || !title) return [];
    return [{
      arxivId, title: xmlText(title),
      authors: [...e.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)].map(a => xmlText(a[1])),
      published: e.match(/<published>(\d{4}-\d{2}-\d{2})/)?.[1] ?? '',
      summary: xmlText(e.match(/<summary>([\s\S]*?)<\/summary>/)?.[1] ?? ''),
    }];
  });
}

/** One paper as its arXiv abstract page (arxiv.org/abs/<id>) gives it in its meta tags: the backup for when the API
 *  does not answer. Null when the page carries no title. */
export function paperOfAbsPage(html: string, arxivId: string): Paper | null {
  const meta = (name: string) => [...html.matchAll(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`, 'g'))].map(m => xmlText(m[1]));
  const [title] = meta('citation_title');
  if (!title) return null;
  // ("Acharya, Rajeev" is written as the API writes it: "Rajeev Acharya")
  const authors = meta('citation_author').map(a => { const [last, first] = a.split(/,\s*/); return first ? `${first} ${last}` : a; });
  return {arxivId, title, authors, published: (meta('citation_date')[0] ?? '').replace(/\//g, '-'), summary: meta('og:description')[0] ?? ''};
}

/** arXiv's search for a topic, as the two forms it is asked in: the topic as one phrase anywhere in the paper's record,
 *  then (when the phrase finds nothing) every word of it. */
export function arxivQueries(topic: string): string[] {
  const phrase = topic.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim();
  const words = topic.match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return [...(phrase ? [`all:"${phrase}"`] : []), ...(words.length > 1 ? [words.map(w => `all:${w}`).join(' AND ')] : [])];
}

/** Newest first. arXiv is asked for the most relevant papers; inside that set the latest work leads. */
export const newestFirst = (papers: Paper[]): Paper[] => [...papers].sort((a, b) => b.published.localeCompare(a.published));

type Json = null | boolean | number | string | Json[] | {[k: string]: Json};
type Obj = {[k: string]: Json};
const isObj = (v: Json | undefined): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const at = (v: Json | undefined, ...path: (string | number)[]): Json | undefined => {
  for (const k of path) { if (v === null || typeof v !== 'object') return undefined; v = (v as Record<string | number, Json>)[k]; }
  return v;
};
const str = (v: Json | undefined) => (typeof v === 'string' ? v : '');
const textOf = (v: Json | undefined): string => {
  if (!isObj(v)) return '';
  if (typeof v.simpleText === 'string') return v.simpleText;
  return Array.isArray(v.runs) ? v.runs.map(r => str(at(r, 'text'))).join('') : '';
};
// every value stored under one of these keys, anywhere in the page's data, in the page's order
function found(v: Json, keys: readonly string[], out: {key: string; v: Obj}[] = []): {key: string; v: Obj}[] {
  if (Array.isArray(v)) for (const x of v) found(x, keys, out);
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) { if (keys.includes(k) && isObj(x)) out.push({key: k, v: x}); else found(x, keys, out); }
  return out;
}
const video = (id: string, title: string, channel: string, length: string, published: string): Video[] =>
  /^[\w-]{11}$/.test(id) && title ? [{id, title, channel, ...(length && {length}), ...(published && {published})}] : [];
// YouTube draws a result in one of two shapes, and which one a request gets changes from one request to the next
const SHAPES: Record<string, (r: Obj) => Video[]> = {
  videoRenderer: r => video(str(r.videoId), textOf(r.title), textOf(r.ownerText), textOf(r.lengthText), textOf(r.publishedTimeText)),
  lockupViewModel: r => {
    if (r.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') return [];  // (a playlist or a channel sits in the same shape)
    const meta = at(r, 'metadata', 'lockupMetadataViewModel');
    const row = at(meta, 'metadata', 'contentMetadataViewModel', 'metadataRows', 0, 'metadataParts'), parts = Array.isArray(row) ? row : [];
    const said = parts.map(p => str(at(p, 'text', 'content')));
    const channel = str(at(parts[0], 'avatarStack', 'avatarStackViewModel', 'text', 'content')) || said.find(t => t && !/\bago$|^[\d.,]+[KMB]?( views)?$/.test(t)) || '';
    const length = found(r.contentImage ?? null, ['thumbnailBadgeViewModel']).map(b => str(b.v.text)).find(t => /^\d+(:\d\d)+$/.test(t)) ?? '';
    return video(str(r.contentId), str(at(meta, 'title', 'content')), channel, length, said.find(t => /\bago$/.test(t)) ?? '');
  },
};

/** The videos on a YouTube results page, in the page's order: read from the page's own data, and when that is not there
 *  (YouTube changed the page) from the ids and titles in its text, which is all the old reader ever took.
 *  null: this is not a results page at all (a consent wall, a "confirm you are not a robot" page), which is YouTube
 *  not answering, never "no video matches". */
export function videosOf(html: string): Video[] | null {
  const data = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/)?.[1];
  let page: Json = null;
  try { if (data) page = JSON.parse(data) as Json; } catch { /* not the page's data: the fallback below reads the text */ }
  const rich = found(page, Object.keys(SHAPES)).flatMap(r => SHAPES[r.key](r.v));
  if (rich.length) return rich;
  const plain = [...html.matchAll(/"videoRenderer":\{"videoId":"([\w-]{11})".{0,1500}?"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/g)]
    .flatMap(m => { try { return [{id: m[1], title: JSON.parse(`"${m[2]}"`) as string, channel: ''}]; } catch { return []; } });
  return plain.length || page !== null ? plain : null;
}

/** Whether a redirect from YouTube is Google's "unusual traffic" page. Searches made in a burst from one address get it
 *  for under a minute, and it sends the request straight back to YouTube, which sends it there again: followed, the two
 *  pass one request back and forth until it times out. */
export const isTrafficStop = (location: string | null) => !!location && /^https:\/\/www\.google\.com\/sorry\//.test(location);

/** The videos a reading list shows: ones with a running time (a live stream or a premiere has none), and not the
 *  under-a-minute clips a results page mixes in. */
export const watchable = (videos: Video[]): Video[] => videos.filter(v => !!v.length && !/^0:\d\d$/.test(v.length));

// ---- papers with citation data (OpenAlex)

/** How a paper can be read: arXiv's own PDF, another open PDF, or only its publisher's page (the text is paywalled). */
export type Access = 'arxiv' | 'pdf' | 'paywalled';
/** A paper as OpenAlex gave it. seen: when it first appeared, YYYY-MM-DD, or YYYY-MM when only its arXiv id says so (a
 *  journal dates a paper long after its preprint). vetted: on arXiv or another preprint server, or in a journal OpenAlex
 *  counts as core. A journal outside that set can be one that trades citations, and citations are what ranks here. */
export type Work = {title: string; authors: string[]; institution?: string; seen: string; cited: number; survey: boolean; summary: string; url: string; access: Access; vetted: boolean};
/** A paper picked for the tutor. perMonth: citations a month since it first appeared, on the recent ones only. */
export type Pick = Omit<Work, 'vetted'> & {perMonth?: number};

const SURVEY = /\b(survey|review|tutorial|introduction|primer|roadmap|perspectives?|overview)\b/i;
const SUMMARY_MAX = 600;
// arXiv ids carry the month of posting: 2506.21539 is June 2025, quant-ph/9705052 is May 1997
const arxivMonth = (id: string) => { const m = id.match(/(?:^|\/)(\d\d)(\d\d)[.\d]/); return m && +m[2] >= 1 && +m[2] <= 12 ? `${+m[1] >= 91 ? 19 : 20}${m[1]}-${m[2]}` : ''; };
// OpenAlex stores an abstract as each word's positions
const abstractOf = (index: Json | undefined) => !isObj(index) ? '' : Object.entries(index)
  .flatMap(([word, at]) => (Array.isArray(at) ? at : []).map(i => [Number(i), word] as const)).sort((a, b) => a[0] - b[0]).map(x => x[1]).join(' ');

/** The papers in an OpenAlex works answer, in its order. One with no title, or with nowhere to read it or about it, is left out. */
export function worksOf(json: unknown): Work[] {
  const results = at(json as Json, 'results');
  return (Array.isArray(results) ? results : []).flatMap(w => {
    const title = xmlText(str(at(w, 'title'))), date = str(at(w, 'publication_date'));
    const arxivId = str(at(w, 'ids', 'arxiv')).match(/arxiv\.org\/abs\/(.+?)(?:v\d+)?$/)?.[1];
    const pdf = str(at(w, 'best_oa_location', 'pdf_url')), page = str(at(w, 'ids', 'doi')) || str(at(w, 'primary_location', 'landing_page_url'));
    const url = arxivId ? `https://arxiv.org/abs/${arxivId}` : pdf || page;
    if (!title || !/^https?:\/\//.test(url) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
    const posted = arxivId ? arxivMonth(arxivId) : '';
    const by = at(w, 'authorships'), authorships = Array.isArray(by) ? by : [];
    const places = authorships.map(a => str(at(a, 'institutions', 0, 'display_name')).replace(/ \([^)]*\)$/, ''));
    const institution = places[0] || places.find(Boolean);
    const source = at(w, 'primary_location', 'source');
    return [{
      title, authors: authorships.map(a => str(at(a, 'author', 'display_name')) || str(at(a, 'raw_author_name'))).filter(Boolean),
      ...(institution && {institution}), seen: posted && posted < date.slice(0, 7) ? posted : date,
      cited: Number(at(w, 'cited_by_count')) || 0, survey: at(w, 'type') === 'review' || SURVEY.test(title),
      summary: xmlText(abstractOf(at(w, 'abstract_inverted_index'))).slice(0, SUMMARY_MAX),
      url, access: arxivId ? 'arxiv' : pdf ? 'pdf' : 'paywalled',
      vetted: !!arxivId || at(source, 'is_core') === true || at(source, 'type') === 'repository',
    }];
  });
}

/** Recent work is what first appeared inside this many months; older work is what "start here" is drawn from. */
export const RECENT_MONTHS = 18;
// A paper days old with a handful of citations must not outrank a year of steady ones: its age counts as at least this.
const YOUNGEST_MONTHS = 3;
const monthsBetween = (seen: string, today: string) => (Date.parse(today) - Date.parse(seen.length === 7 ? `${seen}-15` : seen)) / (30.44 * 86_400_000);
/** The day RECENT_MONTHS before `today`, as OpenAlex's date filters take it. */
export const recentFrom = (today: string) => { const d = new Date(`${today}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - RECENT_MONTHS); return d.toISOString().slice(0, 10); };
const pick = ({vetted: _, ...w}: Work, perMonth?: number): Pick => ({...w, ...(perMonth !== undefined && {perMonth})});

/** The recent papers being cited fastest: citations a month since each first appeared, so new important work leads
 *  older popular work. Only vetted papers, and only ones that first appeared in the last RECENT_MONTHS. */
export function rising(works: Work[], today: string, n: number): Pick[] {
  return works.flatMap(w => {
    const age = monthsBetween(w.seen, today);
    return w.vetted && age <= RECENT_MONTHS ? [pick(w, Math.round(10 * w.cited / Math.max(age, YOUNGEST_MONTHS)) / 10)] : [];
  }).sort((a, b) => b.perMonth! - a.perMonth! || b.cited - a.cited).slice(0, n);
}

// "Open-World Models" is about open-world models, not world models: a hyphen binds tighter than a space, so a title
// whose every use of the topic's first word ends a hyphenated compound does not name the topic. ("All-solid-state
// batteries" does: there the compound runs on through the topic's own words.)
export function splitsTopic(title: string, topic: string): boolean {
  const [first, second] = topic.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!first || !second) return false;
  const uses = [...title.matchAll(new RegExp(`(.?)(?<![\\p{L}\\p{N}])${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\p{L}\\p{N}]*(.?)`, 'giu'))];
  return uses.length > 0 && uses.every(m => m[1] === '-' && m[2] !== '-');
}

const wordsOf = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(w => w.length > 3 ? w.replace(/(ies|es|s)$/, '') : w);
/** Whether a title has every word of the topic, plural or not. */
export const namesTopic = (title: string, topic: string) => { const has = new Set(wordsOf(title)); return wordsOf(topic).every(w => has.has(w)); };

/** Where to start: the most cited older papers that name the topic in their title, with the most cited survey among
 *  them when there is one. `works` are title matches; one listed twice counts once. */
export function foundational(works: Work[], topic: string, today: string, n: number): Pick[] {
  const old = [...new Map(works.map(w => [w.url, w])).values()].filter(w => w.vetted && monthsBetween(w.seen, today) > RECENT_MONTHS && !splitsTopic(w.title, topic)).sort((a, b) => b.cited - a.cited);
  const top = old.slice(0, n), survey = old.find(w => w.survey);
  return (survey && !top.includes(survey) ? [...top.slice(0, n - 1), survey] : top).map(w => pick(w));
}

/** The two searches OpenAlex is asked for a topic: older papers with the topic in the title, and recent ones with it in
 *  the title or abstract, each most cited first. The topic is asked as one phrase. */
export function openAlexUrls(topic: string, today: string, key?: string): {start: string; recent: string} {
  const phrase = `"${topic.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim()}"`, from = recentFrom(today);
  const ask = (search: string, filter: string, n: number) => `https://api.openalex.org/works?${new URLSearchParams({[search]: phrase, filter, sort: 'cited_by_count:desc', 'per-page': String(n),
    select: 'title,publication_date,cited_by_count,ids,type,primary_location,best_oa_location,authorships,abstract_inverted_index', ...(key && {api_key: key})})}`;
  return {start: ask('search.title', `to_publication_date:${from}`, 50), recent: ask('search.title_and_abstract', `from_publication_date:${from}`, 100)};
}

// ---- posts (Hacker News)

/** A page people on Hacker News voted up. site: its host without www. */
export type Post = {title: string; url: string; site: string; points: number; comments: number; /** YYYY-MM-DD */ posted: string};
// papers and videos have their own lists
const NOT_A_POST = /(^|\.)(arxiv\.org|doi\.org|youtube\.com|youtu\.be)$/;
/** The linked pages in a Hacker News search answer (hn.algolia.com), most voted first. A text-only post has no page. */
export function postsOf(json: unknown): Post[] {
  const hits = at(json as Json, 'hits');
  return (Array.isArray(hits) ? hits : []).flatMap(h => {
    const title = str(at(h, 'title')), url = str(at(h, 'url'));
    let site = ''; try { site = new URL(url).hostname.replace(/^www\./, ''); } catch { return []; }
    if (!title || !/^https?:$/.test(new URL(url).protocol) || NOT_A_POST.test(site)) return [];
    return [{title, url, site, points: Number(at(h, 'points')) || 0, comments: Number(at(h, 'num_comments')) || 0, posted: str(at(h, 'created_at')).slice(0, 10)}];
  }).sort((a, b) => b.points - a.points);
}

// ---- what the tutor is given

/** The tutor's lookup tool, as both of its paths declare it: the hosted chat (ai/routes.ts) and the local Claude
 *  session (local/board-tools.mjs, which cannot import this file and repeats the words). */
export const FIND_READING = {
  name: 'find_reading',
  description: 'Look up what there is to read and watch on a topic: the most cited foundational papers, the recent papers being cited fastest (each with its date, citation count, first institution and abstract), videos, and well-voted blog posts and essays. Call it when the learner wants to get up to speed on a field or asks for the latest research on something, before you recommend anything. The result is search results you have not read: choose from them, do not recite them.',
  topic: 'The field or technology as the short noun phrase a paper title would use: "world models", "housing economics", "quantum error correction". Not the learner\'s whole sentence.',
} as const;

export const START_HERE = 5, RISING = 8, POSTS = 6;
/** What a topic turned up, each source by itself: its rows, or one plain line saying why it has none. Papers come
 *  ranked from OpenAlex; when it does not answer they are arXiv's most relevant, newest first, with no citation data. */
export type Reading = {
  topic: string;
  papers: {foundational: Pick[]; rising: Pick[]} | {unranked: Paper[]; why: string} | {failed: string};
  videos: Video[] | {failed: string};
  posts: Post[] | {failed: string};
};

const names = (authors: string[]) => authors.length > 3 ? `${authors.slice(0, 3).join(', ')} and ${authors.length - 3} more` : authors.join(', ');
const READ: Record<Access, string> = {arxiv: 'opens in the reader', pdf: 'open PDF, opens in the reader', paywalled: 'paywalled: only the publisher\'s page opens, not the paper'};
const paperLine = (p: Pick) => [
  `- "${p.title}" ${p.url}`,
  `  ${[names(p.authors), p.institution, `first appeared ${p.seen}`, `cited ${p.cited} times${p.perMonth !== undefined ? ` (${p.perMonth} a month)` : ''}`, p.survey && 'a survey', READ[p.access]].filter(Boolean).join(' · ')}`,
  ...(p.summary ? [`  Abstract: ${p.summary}`] : []),
].join('\n');
const part = (name: string, rows: string[]) => `${name}\n${rows.length ? rows.join('\n') : '(nothing found)'}`;

/** A reading as the tutor reads it. Every line is what a site returned: nothing here has been opened or read. */
export function readingText(r: Reading): string {
  const papers = 'failed' in r.papers ? [`PAPERS\n${r.papers.failed}`]
    : 'unranked' in r.papers ? [part(`PAPERS (${r.papers.why})`, r.papers.unranked.map(p => `- "${p.title}" https://arxiv.org/abs/${p.arxivId}\n  ${[names(p.authors), `posted ${p.published}`, 'opens in the reader'].filter(Boolean).join(' · ')}${p.summary ? `\n  Abstract: ${p.summary.slice(0, SUMMARY_MAX)}` : ''}`))]
    : [part('FOUNDATIONAL PAPERS (the most cited older papers with the topic in their title; counts are OpenAlex\'s)', r.papers.foundational.map(paperLine)),
       part(`RECENT AND RISING PAPERS (first appeared in the last ${RECENT_MONTHS} months, ordered by citations a month, fastest first)`, r.papers.rising.map(paperLine))];
  const videos = 'failed' in r.videos ? `VIDEOS\n${r.videos.failed}`
    : part('VIDEOS (YouTube\'s own order for the topic)', r.videos.map(v => `- "${v.title}" https://youtu.be/${v.id}\n  ${[v.channel, v.length, v.published].filter(Boolean).join(' · ')}`));
  const posts = 'failed' in r.posts ? `POSTS\n${r.posts.failed}`
    : part('POSTS (pages voted up on Hacker News, most points first: blog posts, essays and news)', r.posts.map(p => `- "${p.title}" ${p.url}\n  ${p.site} · ${p.points} points, ${p.comments} comments · ${p.posted}`));
  return [`Candidates for "${r.topic}". These are search results: you have not read any of them.`, ...papers, videos, posts].join('\n\n');
}
