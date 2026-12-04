import {asBeats} from './ai/madeVideo';
import {VIDEOS_PER_DAY} from './clips';
import {httpRouter} from 'convex/server';
import {getAuthUserId} from '@convex-dev/auth/server';
import {httpAction, type ActionCtx} from './_generated/server';
import {internal} from './_generated/api';
import type {Id} from './_generated/dataModel';
import {auth} from './auth';
import {addAiRoutes} from './ai/routes';
import {credsFrom, describe, type Creds} from './ai/core';
import * as checkWrite from './checkWrite';
import * as lessonWrite from './lessonWrite';
import * as lineIdeas from './lineIdeas';
import {cuesIn, type Span as LineSpan} from '../src/proto/shell/lineIdeas';
import * as memory from './memory/http';
import * as drill from './drill';
import * as briefs from './briefs';
import {IMG_SEARCHES_PER_DAY, PAPER_SEARCHES_PER_DAY, YT_SEARCHES_PER_DAY} from './ai/store';
import {asTopic, BROWSER_UA, PAPERS, readingText, watchable} from './ai/reading';
import {findPapers, findReading, YT_DOWN, ytSearch} from './ai/readingSearch';
import {searchImages} from './ai/imageSearch';
import {chaptersOf, chapterSpan, cuesOf, nearChapter, pageInfo, pickStart, type Chapter, type Cue, type Part, type Start} from './ai/videoAt';
import {MAX_CUE, MAX_CUES} from './captions';
import {pickVideo} from '../src/proto/shell/offer';
import {linkOf, type Link} from '../src/proto/shell/links';
import {pageOf, postOf, videoOf, type HandIn} from './ai/handIn';
import {publicHttps} from './ai/publicHost';
import {paperOfAbsPage, papersOf} from './ai/reading';

const http = httpRouter();
auth.addHttpRoutes(http);
addAiRoutes(http);

// The memory and build routes are called from the browser, so they answer CORS like /ai/* does.
const ORIGINS = [/^http:\/\/((?:[a-z0-9-]+\.)?localhost|127\.0\.0\.1):\d+$/, /^https:\/\/playground-[a-z0-9-]+\.vercel\.app$/];
const cors = (origin: string | null): Record<string, string> =>
  origin && (ORIGINS.some(r => r.test(origin)) || origin === process.env.SITE_URL) ? {
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-pg-key, x-pg-provider, x-pg-model', Vary: 'Origin',
  } : {};

type Run = (a: {ctx: ActionCtx; userId: Id<'users'>; creds: Creds; body: Record<string, unknown>}) => Promise<unknown>;
const keyed = (run: Run) => httpAction(async (ctx, req) => {
  const headers = cors(req.headers.get('Origin'));
  let creds: Creds | undefined;
  try {
    const userId = await getAuthUserId(ctx).catch(() => null);
    if (!userId) return Response.json({error: 'Sign in again.'}, {status: 401, headers});
    creds = credsFrom(req.headers);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return Response.json(await run({ctx, userId, creds, body}), {headers});
  } catch (e) {
    const {status, message, code} = describe(e, creds);
    return Response.json({error: message, code}, {status, headers});
  }
});

const preflight = httpAction(async (_, req) => new Response(null, {status: 204, headers: cors(req.headers.get('Origin'))}));
const add = (path: string, handler: ReturnType<typeof keyed>) => {
  http.route({path, method: 'POST', handler});
  http.route({path, method: 'OPTIONS', handler: preflight});
};

// memory: see convex/memory/README.md
add('/memory/extract', keyed(memory.extract));
add('/memory/curate', keyed(memory.curate));
add('/memory/sort', keyed(memory.sort));
// a check's typed answer, graded against its key (checks.ts)
add('/check/grade', keyed(checkWrite.grade));
// a check's questions, written from his source and checked before he sees them (checkWrite.ts)
add('/check/write', keyed(checkWrite.write));
// a lesson, written from his source: its points, then its questions (lessonWrite.ts)
add('/lesson/write', keyed(lessonWrite.write));
// what each source line of a map teaches, read from the source itself right after the map is drafted (lineIdeas.ts)
add('/map/ideas', keyed(a => lineIdeas.write({...a, read: (url, part) => sourceText(a.ctx, url, part)})));
// a whiteboard's field brief, written from what is on it (briefs.ts)
add('/ai/brief', keyed(briefs.write));
// builds: the key is an argument of start only, never stored
add('/builds/start', keyed(({ctx, userId, creds, body}) =>
  ctx.runAction(internal.builds_node.start, {userId, subjectId: body.subjectId as Id<'subjects'>, ...creds})));

http.route({path: '/drill/grade', method: 'POST', handler: drill.grade});
http.route({path: '/drill/grade', method: 'OPTIONS', handler: drill.gradePreflight});

// YouTube search for a video panel and for a reading list: the first results of youtube.com/results, no API key.
// good: only videos with a running time of a minute or more (a reading list), when the page has any.
http.route({path: '/yt/search', method: 'OPTIONS', handler: preflight});
http.route({path: '/yt/search', method: 'POST', handler: httpAction(async (ctx, req) => {
  const headers = cors(req.headers.get('Origin'));
  const userId = await getAuthUserId(ctx).catch(() => null);
  if (!userId) return Response.json({error: 'Sign in again.'}, {status: 401, headers});
  const {q, good} = (await req.json().catch(() => ({}))) as {q?: unknown; good?: unknown};
  if (typeof q !== 'string' || !q.trim()) return Response.json({results: []}, {headers});
  if (!await ctx.runMutation(internal.ai.store.countYtSearch, {userId}))
    return Response.json({error: `You have used all ${YT_SEARCHES_PER_DAY} video searches for today. Paste a YouTube link instead, or try again tomorrow.`}, {status: 429, headers});
  const all = await ytSearch(q);
  if (typeof all === 'string') return Response.json({error: YT_DOWN[all]}, {status: all === 'limited' ? 429 : 502, headers});
  const kept = good === true ? watchable(all) : all;
  return Response.json({results: (kept.length ? kept : all).slice(0, 10)}, {headers});
})});

// The papers of a reading list panel made before the tutor took the topic box over (ReadingList.tsx): the same search
// the tutor's tool uses, as the rows that panel draws. It opens papers from arXiv only, so those are the ones it is sent,
// recent ones first.
http.route({path: '/papers/search', method: 'OPTIONS', handler: preflight});
http.route({path: '/papers/search', method: 'POST', handler: httpAction(async (ctx, req) => {
  const headers = cors(req.headers.get('Origin'));
  const userId = await getAuthUserId(ctx).catch(() => null);
  if (!userId) return Response.json({error: 'Sign in again.'}, {status: 401, headers});
  const {q} = (await req.json().catch(() => ({}))) as {q?: unknown};
  const topic = typeof q === 'string' ? asTopic(q) : '';
  if (!topic) return Response.json({results: []}, {headers});
  if (!await ctx.runMutation(internal.ai.store.countPaperSearch, {userId}))
    return Response.json({error: `You have used all ${PAPER_SEARCHES_PER_DAY} paper searches for today. Try again tomorrow.`}, {status: 429, headers});
  const found = await findPapers(topic);
  if ('failed' in found) return Response.json({error: 'The paper search did not answer. Try again in a moment.'}, {status: 502, headers});
  if ('unranked' in found) return Response.json({results: found.unranked}, {headers});
  const results = [...found.rising, ...found.foundational].filter(p => p.access === 'arxiv')
    .map(p => ({arxivId: p.url.replace('https://arxiv.org/abs/', ''), title: p.title, authors: p.authors, published: p.seen, summary: p.summary}));
  return Response.json({results: results.slice(0, PAPERS)}, {headers});
})});

// What a topic turns up, for the tutor's find_reading tool (reading.ts): ranked papers, videos and posts as one text.
// The caller is the signed-in learner, or the local Claude bridge acting for the owner of the whiteboard it names, as for
// /img/search. One call is one count against the day's paper searches, whatever it looks up.
http.route({path: '/reading/find', method: 'POST', handler: httpAction(async (ctx, req) => {
  const {q, board} = (await req.json().catch(() => ({}))) as {q?: unknown; board?: unknown};
  const bridge = process.env.CLAUDE_BRIDGE_TOKEN, bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '');
  const userId = bridge && bearer && typeof board === 'string' && await sameSecret(bearer, bridge)
    ? await ctx.runQuery(internal.ai.store.boardOwner, {boardId: board})
    : await getAuthUserId(ctx).catch(() => null);
  if (!userId) return Response.json({error: 'Sign in again.'}, {status: 401});
  const topic = typeof q === 'string' ? asTopic(q) : '';
  if (!topic) return Response.json({error: 'Name a topic to look up.'}, {status: 400});
  if (!await ctx.runMutation(internal.ai.store.countPaperSearch, {userId}))
    return Response.json({error: `All ${PAPER_SEARCHES_PER_DAY} topic lookups for today are used.`}, {status: 429});
  return Response.json({text: readingText(await findReading(topic))});
})});

// Where a named part of a video starts: its chapters from the watch page's description, then its captions. No API key.
// Captions come from the player endpoint as the iOS app asks for it; YouTube may refuse that from a server address,
// and then only the chapters are used. Nothing found means no start: the panel opens at the beginning.
const YT_HEADERS = {'User-Agent': BROWSER_UA, 'Accept-Language': 'en'};
const IOS_UA = 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)';
async function ytCues(id: string): Promise<Cue[]> { return (await ytTrack(id))?.cues ?? []; }
/** A video's English captions, those someone wrote before the automatic ones. {cues: []} when it has none; null when
 *  the lookup itself failed (YouTube refused, the network dropped), which says nothing about the video. */
async function ytTrack(id: string): Promise<{cues: Cue[]; auto: boolean} | null> {
  try {
    const player = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {method: 'POST', headers: {'Content-Type': 'application/json', 'User-Agent': IOS_UA},
      body: JSON.stringify({context: {client: {clientName: 'IOS', clientVersion: '20.10.4', deviceModel: 'iPhone16,2', hl: 'en'}}, videoId: id}), signal: AbortSignal.timeout(8000)}).then(r => r.json()) as
      {playabilityStatus?: {status?: string}; captions?: {playerCaptionsTracklistRenderer?: {captionTracks?: {baseUrl: string; languageCode: string; kind?: string}[]}}};
    if (player.playabilityStatus?.status !== 'OK') return null;  // refused or unplayable here: not the same as no captions
    const tracks = player.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    const en = tracks.filter(t => t.languageCode.startsWith('en'));
    const track = en.find(t => t.kind !== 'asr') ?? en[0];
    if (!track) return {cues: [], auto: false};
    if (!/^https:\/\/www\.youtube\.com\/api\/timedtext\?/.test(track.baseUrl)) return null;
    const cues = cuesOf(await fetch(`${track.baseUrl}&fmt=json3`, {headers: YT_HEADERS, signal: AbortSignal.timeout(8000)}).then(r => r.json()));
    return cues.length ? {cues, auto: track.kind === 'asr'} : null;
  } catch { return null; }
}
/** What a source says of itself, for writing its line's ideas: a video's description and captions (kept for its
 *  lessons too), a paper's abstract, else the words of its page. A line about part of a video gets what is said in that
 *  part and not the description, which speaks of the whole. Empty when nothing could be read. */
async function sourceText(ctx: ActionCtx, url: string, part?: LineSpan): Promise<string> {
  const yt = lineIdeas.youtubeId(url), ax = lineIdeas.arxivId(url);
  if (yt) {
    const [html, track] = await Promise.all([fetch(`https://www.youtube.com/watch?v=${yt}&hl=en`, {headers: YT_HEADERS, signal: AbortSignal.timeout(8000)}).then(r => r.text()).catch(() => ''), ytTrack(yt)]);
    if (track?.cues.length && !await ctx.runQuery(internal.captions.known, {videoId: yt})) await ctx.runMutation(internal.captions.keep, {videoId: yt, cues: track.cues.slice(0, MAX_CUES).map(c => ({t: c.t, text: c.text.slice(0, MAX_CUE)})), auto: track.auto});
    const said = cuesIn(track?.cues ?? [], part ?? null);
    return [!part && `Description: ${pageInfo(html).description}`, said && `What is said in it: ${said}`].filter(Boolean).join('\n');
  }
  if (ax) {
    const html = await fetch(`https://arxiv.org/abs/${ax}`, {headers: {'User-Agent': BROWSER_UA}, signal: AbortSignal.timeout(8000)}).then(r => r.text()).catch(() => '');
    return paperOfAbsPage(html, ax)?.summary ?? '';
  }
  // (each redirect is held to the public https rule, and at most 400 KB of the page is read, as readPage does)
  let at = publicHttps(url), html = '';
  try {
    for (let hop = 0; at && hop < 4; hop++) {
      const r = await fetch(at, {redirect: 'manual', headers: {'User-Agent': BROWSER_UA, Accept: 'text/html'}, signal: AbortSignal.timeout(8000)});
      const to = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
      if (to) { at = publicHttps(new URL(to, at).href); continue; }
      if (!r.ok || !/html|text/i.test(r.headers.get('content-type') ?? '') || !r.body) return '';
      const reader = r.body.getReader(), dec = new TextDecoder();
      while (html.length < 400_000) { const {done, value} = await reader.read(); if (done) break; html += dec.decode(value, {stream: true}); }
      void reader.cancel().catch(() => undefined);
      break;
    }
  } catch { return ''; }
  return html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#?\w+;/g, ' ');
}

// Web images for a row in the chat (the tutor's show_images tool, imageSearch.ts). The caller is the signed-in learner, or,
// on this Mac only, the local Claude bridge acting for the owner of the whiteboard it names (it holds the bridge's token).
// two secrets compared without telling a caller how much of a guess was right: both are hashed, and every byte is looked at
async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = (await Promise.all([a, b].map(s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))).map(d => new Uint8Array(d));
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

http.route({path: '/img/search', method: 'OPTIONS', handler: preflight});
http.route({path: '/img/search', method: 'POST', handler: httpAction(async (ctx, req) => {
  const headers = cors(req.headers.get('Origin'));
  const {q, n, board} = (await req.json().catch(() => ({}))) as {q?: unknown; n?: unknown; board?: unknown};
  // CLAUDE_BRIDGE_URL and CLAUDE_BRIDGE_TOKEN must only ever be set on the owner's own local deployment: where they are
  // set, the Claude subscription provider answers for whoever is signed in there
  const bridge = process.env.CLAUDE_BRIDGE_TOKEN, bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '');
  const userId = bridge && bearer && typeof board === 'string' && await sameSecret(bearer, bridge)
    ? await ctx.runQuery(internal.ai.store.boardOwner, {boardId: board})
    : await getAuthUserId(ctx).catch(() => null);
  if (!userId) return Response.json({error: 'Sign in again.'}, {status: 401, headers});
  if (typeof q !== 'string' || !q.trim()) return Response.json({images: [], from: 'none'}, {headers});
  if (!await ctx.runMutation(internal.ai.store.countImgSearch, {userId}))
    return Response.json({error: `All ${IMG_SEARCHES_PER_DAY} image searches for today are used.`}, {status: 429, headers});
  const count = Math.min(4, Math.max(1, Math.floor(Number(n)) || 3));
  return Response.json(await searchImages(q, count), {headers});
})});

// A video made for the chat (ai/madeVideo.ts). Only the local Claude bridge can ask, acting for the owner of the whiteboard
// it names: the tutor wrote the beats, this Mac's voice service reads each line, and the audio is stored with the video.
http.route({path: '/video/make', method: 'POST', handler: httpAction(async (ctx, req) => {
  const {board, title, beats: raw} = (await req.json().catch(() => ({}))) as {board?: unknown; title?: unknown; beats?: unknown};
  const bridge = process.env.CLAUDE_BRIDGE_TOKEN, url = process.env.CLAUDE_BRIDGE_URL, bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '');
  const userId = bridge && url && bearer && typeof board === 'string' && await sameSecret(bearer, bridge) ? await ctx.runQuery(internal.ai.store.boardOwner, {boardId: board}) : null;
  if (!userId || !bridge || !url || typeof board !== 'string') return Response.json({error: 'Videos can only be made on the owner\'s own Mac.'}, {status: 401});
  const got = asBeats(raw);
  if ('error' in got) return Response.json({error: got.error}, {status: 400});
  if (!await ctx.runMutation(internal.clips.reserve, {userId})) return Response.json({error: `${VIDEOS_PER_DAY} videos have been asked for today, which is the limit.`}, {status: 429});
  const speak = async (say: string) => {
    const r = await fetch(`${url.replace(/\/$/, '')}/speech`, {method: 'POST', signal: AbortSignal.timeout(60_000), headers: {'Content-Type': 'application/json', Authorization: `Bearer ${bridge}`}, body: JSON.stringify({text: say})});
    const j = (await r.json().catch(() => ({}))) as {audio?: string; ms?: number};
    if (!r.ok || !j.audio || !j.ms) throw new Error('voice');
    const bytes = Uint8Array.from(atob(j.audio), c => c.charCodeAt(0));
    return {audio: await ctx.storage.store(new Blob([bytes], {type: 'audio/mp4'})), ms: j.ms};
  };
  // four lines at a time. The first line that cannot be spoken stops the rest from starting; every worker is waited for,
  // and then whatever was stored is removed, so a failed video costs no more and leaves nothing behind.
  const done: ({audio: Id<'_storage'>; ms: number} | undefined)[] = [];
  const queue = got.beats.map((_, i) => i);
  const name = typeof title === 'string' && title.trim() ? title.trim() : 'Video';
  const ran = await Promise.allSettled([0, 1, 2, 3].map(async () => {
    for (let i = queue.shift(); i !== undefined; i = queue.shift()) { try { done[i] = await speak(got.beats[i].say); } catch (e) { queue.length = 0; throw e; } }
  }));
  const drop = async () => { for (const d of done) if (d) await ctx.storage.delete(d.audio).catch(() => undefined); };
  if (ran.some(r => r.status === 'rejected') || got.beats.some((_, i) => !done[i])) { await drop(); return Response.json({error: 'The voice for the video could not be made.'}, {status: 502}); }
  try {
    const id = await ctx.runMutation(internal.clips.save, {userId, boardId: board, title: name, beats: got.beats.map((b, i) => ({...b, audio: done[i]!.audio, ms: done[i]!.ms}))});
    return Response.json({id, title: name.slice(0, 120), secs: Math.round(done.reduce((s, d) => s + d!.ms, 0) / 1000), beats: got.beats.length});
  } catch { await drop(); return Response.json({error: 'The video could not be saved.'}, {status: 500}); }
})});

// One source a test-builder chat gathered (gathered.ts), from the tutor's save_source tool. Only the local Claude bridge
// can ask, acting for the owner of the whiteboard it names. The text was read on the learner's Mac (their own browser, the
// web, or what they pasted); this keeps it, cut to the cap.
http.route({path: '/sources/save', method: 'POST', handler: httpAction(async (ctx, req) => {
  const {board, ...source} = (await req.json().catch(() => ({}))) as {board?: unknown} & Record<string, unknown>;
  const bridge = process.env.CLAUDE_BRIDGE_TOKEN, bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '');
  const userId = bridge && bearer && typeof board === 'string' && await sameSecret(bearer, bridge) ? await ctx.runQuery(internal.ai.store.boardOwner, {boardId: board}) : null;
  if (!userId || typeof board !== 'string') return Response.json({error: 'Sources can only be saved from the owner\'s own Mac.'}, {status: 401});
  const r = await ctx.runMutation(internal.gathered.save, {userId, boardId: board, source});
  return 'error' in r ? Response.json({error: r.error}, {status: 409}) : Response.json(r);
})});

// The plan under a pin (plans.ts), from the tutor's set_plan tool. Only the local Claude bridge can ask, acting for the
// owner of the whiteboard it names.
http.route({path: '/plan/set', method: 'POST', handler: httpAction(async (ctx, req) => {
  const {board, ...plan} = (await req.json().catch(() => ({}))) as {board?: unknown} & Record<string, unknown>;
  const bridge = process.env.CLAUDE_BRIDGE_TOKEN, bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '');
  const userId = bridge && bearer && typeof board === 'string' && await sameSecret(bearer, bridge) ? await ctx.runQuery(internal.ai.store.boardOwner, {boardId: board}) : null;
  if (!userId || typeof board !== 'string') return Response.json({error: 'A plan can only be recorded from the owner\'s own Mac.'}, {status: 401});
  const r = await ctx.runMutation(internal.plans.set, {userId, boardId: board, plan});
  return 'error' in r ? Response.json({error: r.error}, {status: 409}) : Response.json(r);
})});

// What can be read of a link the learner handed in (ai/handIn.ts) without a login: a video's title, channel and
// chapters, an arXiv paper's abstract, the words of a post on X (its public embed; x.com itself shows a post to no one
// who is not signed in). Each site is sent the link's own address and nothing about who asked. A site that does not
// answer leaves its fields out: the tutor is then told the source could not be read, never a guess.
const publicJson = (url: string): Promise<unknown> => fetch(url, {signal: AbortSignal.timeout(8000), headers: {Accept: 'application/json'}}).then(r => (r.ok ? r.json() : null)).catch(() => null);
async function readLink(link: Link): Promise<HandIn> {
  if (link.kind === 'video' && link.id) {
    const [embed, part] = await Promise.all([publicJson(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${link.id}`)}`), videoPart(link.id, {}).catch(() => null)]);
    return {link, ...videoOf(embed), ...(part?.length && {length: part.length}), ...(part?.chapters.length && {chapters: part.chapters})};
  }
  if (link.kind === 'paper' && link.id) {
    const xml = await fetch(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(link.id)}`, {signal: AbortSignal.timeout(8000)}).then(r => (r.ok ? r.text() : '')).catch(() => '');
    // (the API turned away, as it does when a network has asked too often: the paper's own page says the same things)
    const [p = xml ? null : paperOfAbsPage(await fetch(`https://arxiv.org/abs/${encodeURIComponent(link.id)}`, {signal: AbortSignal.timeout(8000), headers: {Accept: 'text/html'}}).then(r => (r.ok ? r.text() : '')).catch(() => ''), link.id)] = papersOf(xml);
    return p ? {link, title: p.title, authors: p.authors, published: p.published, summary: p.summary} : {link};
  }
  if (link.kind === 'post') {
    const post = postOf(await publicJson(`https://publish.x.com/oembed?omit_script=1&dnt=1&url=${encodeURIComponent(link.url)}`));
    return post ? {link, post} : {link};
  }
  if (link.kind === 'page') return {link, ...await readPage(link.url)};
  return {link};
}

// A page's own title and whether it refuses a frame, from its first 200 KB. Only public https addresses are asked, and
// each redirect is held to the same rule (never followed blindly to a private host).
async function readPage(url: string): Promise<{title?: string; noFrame?: true}> {
  let at = publicHttps(url);
  try {
    for (let hop = 0; at && hop < 4; hop++) {
      const r = await fetch(at, {redirect: 'manual', signal: AbortSignal.timeout(8000), headers: {Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 (compatible; PlaygroundReader/1.0)'}});
      const to = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
      if (to) { at = publicHttps(new URL(to, at).href); continue; }
      const head = {xfo: r.headers.get('x-frame-options'), csp: r.headers.get('content-security-policy')};
      // (a page that turned the reader away, a bot check or a paywall, has no title of its own: "Just a moment..." is the check's)
      if (!r.ok || !/html/i.test(r.headers.get('content-type') ?? '') || !r.body) return pageOf('', head);
      const reader = r.body.getReader(), dec = new TextDecoder();
      let html = '';
      while (html.length < 200_000) { const {done, value} = await reader.read(); if (done) break; html += dec.decode(value, {stream: true}); }
      void reader.cancel().catch(() => undefined);
      return pageOf(html, head);
    }
  } catch { /* a site that does not answer: nothing is known of it */ }
  return {};
}

http.route({path: '/handin', method: 'OPTIONS', handler: preflight});
http.route({path: '/handin', method: 'POST', handler: httpAction(async (ctx, req) => {
  const headers = cors(req.headers.get('Origin'));
  if (!await getAuthUserId(ctx).catch(() => null)) return Response.json({error: 'Sign in again.'}, {status: 401, headers});
  const {url} = (await req.json().catch(() => ({}))) as {url?: unknown};
  const link = typeof url === 'string' && url.length <= 2000 ? linkOf(url) : null;
  if (!link) return Response.json({error: 'That is not a public link.'}, {status: 400, headers});
  return Response.json(await readLink(link), {headers});
})});

// A main session's Map (maps.ts), from the tutor's set_map tool. Only the local Claude bridge can ask, acting for the owner
// of the whiteboard it names. (The hosted chat calls the same mutation from its own tool, ai/routes.ts.)
http.route({path: '/map/set', method: 'POST', handler: httpAction(async (ctx, req) => {
  const {board, ...raw} = (await req.json().catch(() => ({}))) as {board?: unknown} & Record<string, unknown>;
  const bridge = process.env.CLAUDE_BRIDGE_TOKEN, bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '');
  const userId = bridge && bearer && typeof board === 'string' && await sameSecret(bearer, bridge) ? await ctx.runQuery(internal.ai.store.boardOwner, {boardId: board}) : null;
  if (!userId || typeof board !== 'string') return Response.json({error: 'A map can only be written from the owner\'s own Mac.'}, {status: 401});
  const r = await ctx.runMutation(internal.maps.write, {userId, boardId: board, raw});
  return 'error' in r ? Response.json({error: r.error}, {status: 409}) : Response.json(r);
})});

// Which tab the main session's map shows and how much to offer on it (maps.ts view), from the tutor's map_view tool. Only the local
// Claude bridge can ask, as for /map/set. (The hosted chat calls the same mutation from its own tool, ai/routes.ts.)
http.route({path: '/map/view', method: 'POST', handler: httpAction(async (ctx, req) => {
  const {board, ...raw} = (await req.json().catch(() => ({}))) as {board?: unknown} & Record<string, unknown>;
  const bridge = process.env.CLAUDE_BRIDGE_TOKEN, bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '');
  const userId = bridge && bearer && typeof board === 'string' && await sameSecret(bearer, bridge) ? await ctx.runQuery(internal.ai.store.boardOwner, {boardId: board}) : null;
  if (!userId || typeof board !== 'string') return Response.json({error: 'A map can only be changed from the owner\'s own Mac.'}, {status: 401});
  const r = await ctx.runMutation(internal.maps.view, {userId, boardId: board, raw});
  return 'error' in r ? Response.json({error: r.error}, {status: 409}) : Response.json(r);
})});

// An idea the tutor explained or a wrong idea it corrected, kept for his next test (practice.ts taught), from the tutor's
// note_taught tool. Only the local Claude bridge can ask. (The hosted chat calls the same mutation from its own tool.)
http.route({path: '/practice/taught', method: 'POST', handler: httpAction(async (ctx, req) => {
  const {board, idea, wrong} = (await req.json().catch(() => ({}))) as {board?: unknown; idea?: unknown; wrong?: unknown};
  const bridge = process.env.CLAUDE_BRIDGE_TOKEN, bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '');
  const userId = bridge && bearer && typeof board === 'string' && await sameSecret(bearer, bridge) ? await ctx.runQuery(internal.ai.store.boardOwner, {boardId: board}) : null;
  if (!userId || typeof board !== 'string' || typeof idea !== 'string') return Response.json({error: 'Only the owner\'s own Mac can note this.'}, {status: 401});
  const r = await ctx.runMutation(internal.practice.taught, {userId, boardId: board, idea, ...(typeof wrong === 'string' && wrong.trim() && {wrong})});
  return 'error' in r ? Response.json({error: r.error}, {status: 409}) : Response.json(r);
})});

// A channel's own line finished from the channel (maps.ts finish), from the tutor's finish_line tool. Only the local
// Claude bridge can ask, as for /map/set. (The hosted chat calls the same mutation from its own tool, ai/routes.ts.)
http.route({path: '/map/finish', method: 'POST', handler: httpAction(async (ctx, req) => {
  const {board, verdict} = (await req.json().catch(() => ({}))) as {board?: unknown; verdict?: unknown};
  const bridge = process.env.CLAUDE_BRIDGE_TOKEN, bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '');
  const userId = bridge && bearer && typeof board === 'string' && await sameSecret(bearer, bridge) ? await ctx.runQuery(internal.ai.store.boardOwner, {boardId: board}) : null;
  if (!userId || typeof board !== 'string') return Response.json({error: 'A line can only be finished from the owner\'s own Mac.'}, {status: 401});
  const r = await ctx.runMutation(internal.maps.finish, {userId, boardId: board, ...(typeof verdict === 'string' && {verdict: verdict.slice(0, 1000)})});
  return 'error' in r ? Response.json({error: r.error}, {status: 409}) : Response.json(r);
})});

// A channel's change to the map in the learner's words (maps.ts moveLine), from the tutor's change_line tool. Only the
// local Claude bridge can ask, as for /map/set. (The hosted chat calls the same mutation from its own tool, ai/routes.ts.)
http.route({path: '/map/line', method: 'POST', handler: httpAction(async (ctx, req) => {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>, board = b.board;
  const bridge = process.env.CLAUDE_BRIDGE_TOKEN, bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '');
  const userId = bridge && bearer && typeof board === 'string' && await sameSecret(bearer, bridge) ? await ctx.runQuery(internal.ai.store.boardOwner, {boardId: board}) : null;
  if (!userId || typeof board !== 'string') return Response.json({error: 'The map can only be changed from the owner\'s own Mac.'}, {status: 401});
  const r = await ctx.runMutation(internal.maps.moveLine, {userId, boardId: board, taking: true, move: {do: b.do, said: b.said, url: b.url, title: b.title, mins: b.mins}});
  return 'error' in r ? Response.json({error: r.error}, {status: 409}) : Response.json(r);
})});

// A project's steps written from its own channel (maps.ts writeSteps), from the tutor's set_steps tool. Only the local
// Claude bridge can ask, as for /map/set. (The hosted chat calls the same mutation from its own tool, ai/routes.ts.)
http.route({path: '/map/steps', method: 'POST', handler: httpAction(async (ctx, req) => {
  const {board, ...raw} = (await req.json().catch(() => ({}))) as {board?: unknown} & Record<string, unknown>;
  const bridge = process.env.CLAUDE_BRIDGE_TOKEN, bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '');
  const userId = bridge && bearer && typeof board === 'string' && await sameSecret(bearer, bridge) ? await ctx.runQuery(internal.ai.store.boardOwner, {boardId: board}) : null;
  if (!userId || typeof board !== 'string') return Response.json({error: 'Steps can only be written from the owner\'s own Mac.'}, {status: 401});
  const r = await ctx.runMutation(internal.maps.writeSteps, {userId, boardId: board, raw});
  return 'error' in r ? Response.json({error: r.error}, {status: 409}) : Response.json(r);
})});

// A code step and a project's goal from the tutor's set_code_step and set_code_goal (code.ts). Only the local bridge can
// ask: it runs a new step's proofs in real Python between the first call (the proofs come back) and the second (with their results).
for (const path of ['/code/step', '/code/goal'] as const) http.route({path, method: 'POST', handler: httpAction(async (ctx, req) => {
  const {board, results, ...raw} = (await req.json().catch(() => ({}))) as {board?: unknown; results?: unknown} & Record<string, unknown>;
  const bridge = process.env.CLAUDE_BRIDGE_TOKEN, bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '');
  const userId = bridge && bearer && typeof board === 'string' && await sameSecret(bearer, bridge) ? await ctx.runQuery(internal.ai.store.boardOwner, {boardId: board}) : null;
  if (!userId || typeof board !== 'string') return Response.json({error: 'Code steps can only be written from the owner\'s own Mac.'}, {status: 401});
  const r = path === '/code/step' ? await ctx.runMutation(internal.code.setStep, {userId, boardId: board, raw, ...(results !== undefined && {results})})
    : await ctx.runMutation(internal.code.setGoal, {userId, boardId: board, raw});
  return 'error' in r ? Response.json({error: r.error}, {status: 409}) : Response.json(r);
})});

http.route({path: '/yt/at', method: 'OPTIONS', handler: preflight});
http.route({path: '/yt/at', method: 'POST', handler: httpAction(async (ctx, req) => {
  const headers = cors(req.headers.get('Origin'));
  const userId = await getAuthUserId(ctx).catch(() => null);
  if (!userId) return Response.json({error: 'Sign in again.'}, {status: 401, headers});
  const {id, speaker, topic} = (await req.json().catch(() => ({}))) as {id?: unknown; speaker?: unknown; topic?: unknown};
  if (typeof id !== 'string' || !/^[\w-]{11}$/.test(id)) return Response.json({chapters: []}, {headers});
  const part = {speaker: typeof speaker === 'string' ? speaker.slice(0, 80) : undefined, topic: typeof topic === 'string' ? topic.slice(0, 120) : undefined};
  // only a lookup for one part of the video (which may read its captions) counts against the daily allowance; chapters alone do not
  if ((part.speaker?.trim() || part.topic?.trim()) && !await ctx.runMutation(internal.ai.store.countYtSearch, {userId})) return Response.json({failed: true}, {headers});
  // the first time any panel shows a video, its captions are kept for the tutor (captions.ts); this is not a lookup the
  // learner asked for, so it is not counted against the allowance
  const keepCaptions = async () => {
    if (await ctx.runQuery(internal.captions.known, {videoId: id})) return;
    const track = await ytTrack(id);
    if (track) await ctx.runMutation(internal.captions.keep, {videoId: id, cues: track.cues.slice(0, MAX_CUES).map(c => ({t: c.t, text: c.text.slice(0, MAX_CUE)})), auto: track.auto});
  };
  const [found] = await Promise.all([videoPart(id, part), keepCaptions().catch(() => undefined)]);
  return Response.json(found ? {chapters: found.chapters, start: found.start, length: found.length} : {failed: true}, {headers});
})});

// a video's chapters and where the named part of it starts; null when its page could not be read
async function videoPart(id: string, part: Part): Promise<{chapters: Chapter[]; start?: Start; length?: number} | null> {
  const html = await fetch(`https://www.youtube.com/watch?v=${id}&hl=en`, {headers: YT_HEADERS}).then(r => r.text()).catch(() => '');
  if (!html) return null;
  const {description, length} = pageInfo(html);
  const chapters = chaptersOf(description, length || Infinity).slice(0, 60);
  let start = pickStart(part, chapters);
  if (!start && (part.speaker?.trim() || part.topic?.trim())) start = pickStart(part, chapters, await ytCues(id));
  if (!start) start = nearChapter(part, chapters);  // (whoever was named: the tutor names a one-person video's channel as its speaker)
  return {chapters, start: start ?? undefined, length: length || undefined};
}

// The same lookup for the tutor's open_video tool, before the panel exists (local/board-tools.mjs): which video the
// whiteboard will open for this title (the search and the pick the app itself makes), where the named part starts, and
// that chapter's end, so the tutor can tell the learner what to watch in the answer that opens it. Bridge token only.
http.route({path: '/yt/part', method: 'POST', handler: httpAction(async (ctx, req) => {
  const {board, title, speaker, part} = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const bridge = process.env.CLAUDE_BRIDGE_TOKEN, bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '');
  const userId = bridge && bearer && typeof board === 'string' && await sameSecret(bearer, bridge) ? await ctx.runQuery(internal.ai.store.boardOwner, {boardId: board}) : null;
  if (!userId) return Response.json({error: 'Sign in again.'}, {status: 401});
  const named = typeof title === 'string' ? title.trim().slice(0, 200) : '', who = typeof speaker === 'string' ? speaker.trim().slice(0, 80) : '';
  if (!named) return Response.json({error: 'Name the video.'}, {status: 400});
  // (not counted against the day's video searches: the app's own search for the same video, made a moment later, is)
  const query = [named, who].filter(Boolean).join(' '), all = await ytSearch(query);
  const hit = typeof all === 'string' ? undefined : pickVideo({title: named, query}, all.slice(0, 10));  // the ten the app's own search is handed (/yt/search)
  if (!hit) return Response.json({error: 'The video was not found.'}, {status: 404});
  const found = await videoPart(hit.id, {speaker: who || undefined, topic: typeof part === 'string' ? part.slice(0, 120) : undefined});
  const span = found?.start && chapterSpan(found.chapters, found.start.t);
  return Response.json({id: hit.id, title: hit.title, chapters: found?.chapters ?? [], length: found?.length,
    ...(found?.start && {at: found.start.t, ...(span && {chapter: span.title, until: span.to ?? found.length})})});
})});

export default http;
