// The lookups behind a reading (reading.ts): each site is asked once and its answer parsed there. No AI key is used.
// OpenAlex gives the papers their citation counts. Without a key it allows one network address about fifty topics a day
// (two searches a topic); OPENALEX_API_KEY, a free key, gives this deployment its own allowance of ten times that.
import {arxivSearch} from './core';
import {arxivQueries, BROWSER_UA, foundational, namesTopic, isTrafficStop, newestFirst, openAlexUrls, PAPERS, POSTS, postsOf, RISING, rising, START_HERE, VIDEOS, videosOf, watchable, worksOf, type Reading, type Video} from './reading';

/** Why a video search has no results page: YouTube is holding back searches from this address, or it did not answer. */
export type YtDown = 'limited' | 'unreachable';
export const YT_DOWN: Record<YtDown, string> = {
  limited: 'YouTube is holding back searches from this network for a moment. Try again in a minute.',
  unreachable: 'YouTube did not answer. Try again in a moment.',
};
/** The videos on YouTube's results page for these words, in its order. */
export async function ytSearch(q: string): Promise<Video[] | YtDown> {
  // (the cookie answers the consent page YouTube puts in front of a first visit from Europe, which carries no results)
  const page = async (): Promise<string | YtDown> => {
    try {
      let url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q.trim().slice(0, 200))}`;
      for (let hop = 0; hop < 4; hop++) {
        const r = await fetch(url, {headers: {'User-Agent': BROWSER_UA, 'Accept-Language': 'en', Cookie: 'SOCS=CAI; CONSENT=YES+1'}, redirect: 'manual', signal: AbortSignal.timeout(8000)});
        const to = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
        if (isTrafficStop(to)) return 'limited';
        if (!to) return r.ok ? await r.text() : 'unreachable';
        url = new URL(to, url).href;
      }
    } catch { /* timed out or refused: unreachable */ }
    return 'unreachable';
  };
  const html = await page();
  if (html === 'limited' || html === 'unreachable') return html;
  // now and then YouTube answers with a page that is not a results page: asked once more before saying so
  const all = videosOf(html);
  if (all !== null) return all;
  const again = await page();
  return again === 'limited' || again === 'unreachable' ? again : videosOf(again) ?? 'unreachable';
}

type Got = {json: unknown} | {status: number};
const getJson = (url: string, ms: number): Promise<Got> => fetch(url, {signal: AbortSignal.timeout(ms), headers: {Accept: 'application/json'}})
  .then(async r => r.ok ? {json: await r.json() as unknown} : {status: r.status}).catch(() => ({status: 0}));

/** A topic's papers: ranked from OpenAlex, or arXiv's own when OpenAlex does not answer. */
export async function findPapers(topic: string, today = new Date().toISOString().slice(0, 10)): Promise<Reading['papers']> {
  const urls = openAlexUrls(topic, today, process.env.OPENALEX_API_KEY);
  // (ten seconds here and arXiv's worst case after it stay inside the 45 the local tool waits and the 90 a silent model is given)
  const [start, recent] = await Promise.all([getJson(urls.start, 10_000), getJson(urls.recent, 10_000)]);
  if ('json' in start && 'json' in recent) {
    const late = worksOf(recent.json);
    // a paper a journal printed lately but whose preprint is older is in the recent answer and too old for it: it is a candidate to start from
    return {foundational: foundational([...worksOf(start.json), ...late.filter(w => namesTopic(w.title, topic))], topic, today, START_HERE), rising: rising(late, today, RISING)};
  }
  const spent = [start, recent].some(g => 'status' in g && g.status === 429);
  for (const query of arxivQueries(topic)) {
    const {papers: found, failed} = await arxivSearch(query, PAPERS);
    if (failed) return {failed: 'Neither OpenAlex nor arXiv answered, so there are no papers. Say so, and offer to look again in a minute.'};
    if (found.length) return {unranked: newestFirst(found), why: `${spent ? 'OpenAlex\'s free allowance for today is used up' : 'OpenAlex did not answer'}, so these are arXiv's most relevant, newest first, with no citation counts`};
  }
  return {unranked: [], why: 'OpenAlex did not answer, and arXiv found nothing for these words'};
}

async function posts(topic: string): Promise<Reading['posts']> {
  const got = await getJson(`https://hn.algolia.com/api/v1/search?${new URLSearchParams({query: `"${topic.replace(/"/g, ' ')}"`, tags: 'story', hitsPerPage: '40', numericFilters: 'points>20'})}`, 8000);
  return 'json' in got ? postsOf(got.json).slice(0, POSTS) : {failed: 'Hacker News did not answer, so there are no posts.'};
}

/** Everything a topic turns up, each source asked at the same time and failing by itself. */
export async function findReading(topic: string, today = new Date().toISOString().slice(0, 10)): Promise<Reading> {
  const [p, v, b] = await Promise.all([findPapers(topic, today), ytSearch(topic), posts(topic)]);
  return {topic, papers: p, videos: typeof v === 'string' ? {failed: `${YT_DOWN[v]} There are no videos this time.`} : watchable(v).slice(0, VIDEOS), posts: b};
}
