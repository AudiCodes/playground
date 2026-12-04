import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {arxivQueries, asTopic, BROWSER_UA, paperOfAbsPage, foundational, isTrafficStop, namesTopic, newestFirst, openAlexUrls, papersOf, postsOf, readingText, rising, splitsTopic, videosOf, watchable, worksOf, type Work} from './reading';

const entry = (id: string, title: string, published: string, authors: string[], summary = 'A summary.') => `
  <entry>
    <id>http://arxiv.org/abs/${id}</id>
    <title>${title}</title>
    <updated>2026-10-01T00:00:00Z</updated>
    <summary>${summary}</summary>
    <published>${published}</published>
    ${authors.map(a => `<author>\n      <name>${a}</name>\n    </author>`).join('\n    ')}
  </entry>`;
const feed = (...entries: string[]) => `<?xml version='1.0' encoding='UTF-8'?><feed xmlns="http://www.w3.org/2005/Atom"><title>arXiv Query: search_query=all:"world models"</title>${entries.join('')}</feed>`;

test('an arXiv answer becomes papers: id without its version, title on one line, every author, the day posted, the summary', () => {
  const [p, old] = papersOf(feed(
    entry('2603.04715v1', 'Probabilistic Dreaming\n  for World Models', '2026-03-05T01:32:40Z', ['Gavin Wong', 'Ada L.'], '"Dreaming" enables agents\n to learn &amp; plan.'),
    entry('cs/0112017v2', 'An Older Paper', '2001-12-14T10:00:00Z', ['One Author'])));
  assert.deepEqual(p, {arxivId: '2603.04715', title: 'Probabilistic Dreaming for World Models', authors: ['Gavin Wong', 'Ada L.'], published: '2026-03-05', summary: '"Dreaming" enables agents to learn & plan.'});
  assert.equal(old.arxivId, 'cs/0112017');
});

test('the feed\'s own title is not a paper, and an entry with no id is left out', () => {
  assert.deepEqual(papersOf(feed()), []);
  assert.deepEqual(papersOf(feed('<entry><title>No id</title></entry>')), []);
  assert.deepEqual(papersOf('<html>arXiv is down</html>'), []);
});

test('a topic is asked of arXiv as one phrase first, then as every word of it', () => {
  assert.deepEqual(arxivQueries('world models'), ['all:"world models"', 'all:world AND all:models']);
  assert.deepEqual(arxivQueries('transformers'), ['all:"transformers"']);  // one word: the phrase is already every word
  assert.deepEqual(arxivQueries('say "hi" \\ there'), ['all:"say hi there"', 'all:say AND all:there']);  // no quote or backslash reaches the query
  assert.deepEqual(arxivQueries('  '), []);
});

test('the papers are shown newest first, whatever order arXiv ranked them in', () => {
  const ranked = papersOf(feed(entry('1803.10122v4', 'World Models', '2018-03-27T00:00:00Z', []), entry('2606.00001v1', 'Looped World Models', '2026-06-16T00:00:00Z', []), entry('2412.00001v1', 'Navigation World Models', '2024-12-04T00:00:00Z', [])));
  assert.deepEqual(newestFirst(ranked).map(p => p.published), ['2026-06-16', '2024-12-04', '2018-03-27']);
  assert.equal(ranked[0].title, 'World Models');  // the ranked list itself is left as it was
});

const renderer = (v: object) => ({videoRenderer: v});
const page = (items: object[]) => `<html><script nonce="x">var ytInitialData = ${JSON.stringify({contents: {twoColumnSearchResultsRenderer: {primaryContents: {sectionListRenderer: {contents: [{itemSectionRenderer: {contents: items}}]}}}}})};</script></html>`;

test('a YouTube results page becomes videos: title, channel, running time and age, in the page\'s order', () => {
  const vs = videosOf(page([
    renderer({videoId: 'ECWC-YlAk1o', title: {runs: [{text: 'World Models explained in 10min..'}]}, ownerText: {runs: [{text: 'Caleb Writes Code'}]}, lengthText: {simpleText: '9:52'}, publishedTimeText: {simpleText: '3 months ago'}}),
    {gridShelfViewModel: {contents: [{shortsLockupViewModel: {entityId: 'x'}}]}},
    renderer({videoId: '72Xj8k5WQX4', title: {runs: [{text: 'Yann LeCun: '}, {text: 'World Models'}]}, ownerText: {runs: [{text: 'ETH Zurich'}]}}),
    renderer({videoId: 'too-short', title: {runs: [{text: 'not an id'}]}}),
  ]));
  assert.deepEqual(vs, [
    {id: 'ECWC-YlAk1o', title: 'World Models explained in 10min..', channel: 'Caleb Writes Code', length: '9:52', published: '3 months ago'},
    {id: '72Xj8k5WQX4', title: 'Yann LeCun: World Models', channel: 'ETH Zurich'},
  ]);
});

test('the other shape YouTube draws a result in reads the same: title, channel, running time and age', () => {
  const lockup = (id: string, title: string, channel: string, length: string, age: string, contentType = 'LOCKUP_CONTENT_TYPE_VIDEO') => ({lockupViewModel: {
    contentId: id, contentType,
    contentImage: {thumbnailViewModel: {overlays: [{thumbnailBottomOverlayViewModel: {badges: [{thumbnailBadgeViewModel: {text: length}}]}}]}},
    metadata: {lockupMetadataViewModel: {title: {content: title}, metadata: {contentMetadataViewModel: {metadataRows: [
      {metadataParts: [{avatarStack: {avatarStackViewModel: {text: {content: channel}}}}, {text: {content: '128K'}}, {text: {content: age}}]},
      {metadataParts: [{text: {content: 'A description that ends in ago'}}]}]}}}},
  }});
  assert.deepEqual(videosOf(page([
    lockup('ECWC-YlAk1o', 'World Models explained in 10min..', 'Caleb Writes Code', '9:52', '9mo ago'),
    lockup('PLxxxxxxxxx', 'A playlist', 'Someone', '12 videos', '', 'LOCKUP_CONTENT_TYPE_PLAYLIST'),
    lockup('72Xj8k5WQX4', 'Yann LeCun: World Models', 'ETH Zurich', '58:54', '5mo ago'),
  ])), [
    {id: 'ECWC-YlAk1o', title: 'World Models explained in 10min..', channel: 'Caleb Writes Code', length: '9:52', published: '9mo ago'},
    {id: '72Xj8k5WQX4', title: 'Yann LeCun: World Models', channel: 'ETH Zurich', length: '58:54', published: '5mo ago'},
  ]);
});

test('a page without its data still gives ids and titles, as the video panel always read them', () => {
  const old = '{"videoRenderer":{"videoId":"dQw4w9WgXcQ","thumbnail":{},"title":{"runs":[{"text":"Never \\"Gonna\\" Give"}]}}}';
  assert.deepEqual(videosOf(old), [{id: 'dQw4w9WgXcQ', title: 'Never "Gonna" Give', channel: ''}]);
});

test('a page that is not a results page is YouTube not answering, never "no video matches"', () => {
  assert.equal(videosOf('<html>Before you continue to YouTube</html>'), null);
  assert.deepEqual(videosOf(page([])), []);  // a results page with nothing on it: no video matches
});

test('a reading list keeps videos that have a running time of a minute or more', () => {
  const v = (id: string, length?: string) => ({id, title: id, channel: 'c', ...(length && {length})});
  assert.deepEqual(watchable([v('live'), v('short', '0:42'), v('talk', '58:03'), v('long', '1:02:10'), v('ten', '10:00')]).map(x => x.id), ['talk', 'long', 'ten']);
});

test('a topic is one line of at most a title\'s length', () => {
  assert.equal(asTopic('  world \n models  '), 'world models');
  assert.equal(asTopic('x'.repeat(300)).length, 120);
  assert.equal(asTopic(' \n '), '');
});

// The answers below are what the sites sent on 2026-11-30, cut to a few records each; the records are untouched.
const recorded = (name: string) => JSON.parse(readFileSync(new URL(`../../tests/fixtures/reading/${name}.json`, import.meta.url), 'utf8')) as unknown;
const TODAY = '2026-11-30';
const work = (o: Partial<Work>): Work => ({title: 't', authors: [], seen: '2026-01-01', cited: 0, survey: false, summary: '', url: 'https://arxiv.org/abs/2601.00001', access: 'arxiv', vetted: true, ...o});

test('an OpenAlex answer becomes papers: where each can be read, who wrote it and where, its citations and its abstract', () => {
  const works = worksOf(recorded('openalex-rising-quantum-error-correction'));
  const shor = works.find(w => w.title.startsWith('Shor\'s algorithm'))!;
  assert.deepEqual({url: shor.url, access: shor.access, seen: shor.seen, cited: shor.cited, institution: shor.institution, vetted: shor.vetted},
    {url: 'https://arxiv.org/abs/2603.28627', access: 'arxiv', seen: '2026-03-30', cited: 183, institution: 'California Institute of Technology', vetted: true});
  assert.ok(shor.authors.length > 1 && shor.summary.length > 100 && shor.summary.length <= 600);
  assert.deepEqual(worksOf({results: [{title: 'No date or link'}, {publication_date: '2026-01-01', ids: {doi: 'https://doi.org/10.1/x'}}]}), []);
  assert.deepEqual(worksOf('<html>down</html>'), []);
});

test('a paper a journal dated long after its preprint first appeared when the preprint did', () => {
  const works = worksOf(recorded('openalex-rising-quantum-error-correction'));
  assert.equal(works.find(w => w.title.startsWith('Magic state cultivation'))!.seen, '2025-12');  // the journal says 2026-10-15
  assert.equal(works.find(w => w.title.startsWith('A tweezer array'))!.seen, '2024-03');  // the journal says 2025-09-24
});

test('a paper is open on arXiv, open as a PDF somewhere else, or paywalled with only its publisher\'s page', () => {
  const by = Object.fromEntries(worksOf(recorded('openalex-rising-solid-state-batteries')).map(w => [w.title.slice(0, 9), w]));
  assert.equal(by['A ductile'].access, 'paywalled');
  assert.match(by['A ductile'].url, /^https:\/\/doi\.org\//);
  assert.equal(by['Mechanica'].access, 'pdf');
  assert.match(by['Mechanica'].url, /^https:\/\/.+/);
});

test('recent papers are ordered by citations a month, not by how many they have', () => {
  const picks = rising(worksOf(recorded('openalex-rising-quantum-error-correction')), TODAY, 8);
  assert.deepEqual(picks.slice(0, 3).map(p => [p.title.slice(0, 24), p.cited, p.perMonth]), [
    ['A fault-tolerant neutral', 430, 24.6], ['Shor\'s algorithm is poss', 183, 22.7], ['Towards Ultra-High-Rate ', 61, 8.2]]);
  // 501 citations, the most of any, but it first appeared 32 months ago: it is not recent work
  assert.ok(!picks.some(p => p.title.startsWith('A tweezer array')));
});

test('a journal OpenAlex does not count as core is left out of the ranking, however fast its papers are cited', () => {
  const works = worksOf(recorded('openalex-rising-quantum-error-correction')), mill = works.find(w => w.title.startsWith('Topological Quantum Error Correction with Tensor'))!;
  assert.equal(mill.vetted, false);  // 94 citations in under six months, in a journal outside the core set
  assert.ok(!rising(works, TODAY, 8).some(p => p.title === mill.title));
});

test('a paper days old is not ranked on a handful of citations: its age counts as three months at least', () => {
  const [first, second] = rising([work({title: 'new', seen: '2026-11-20', cited: 9}), work({title: 'steady', seen: '2026-01-30', cited: 50})], TODAY, 2);
  assert.deepEqual([first.title, first.perMonth, second.title, second.perMonth], ['steady', 5, 'new', 3]);
});

test('where to start is the most cited older papers that name the topic, with the most cited survey among them', () => {
  const picks = foundational(worksOf(recorded('openalex-start-world-models')), 'world models', TODAY, 4);
  assert.deepEqual(picks.map(p => [p.title, p.cited, p.survey]), [
    ['Mastering diverse control tasks through world models', 2692, false], ['World Models', 2482, false],
    ['Mastering Atari with Discrete World Models', 1546, false], ['Deep learning, reinforcement learning, and world models', 745, true]]);
  assert.equal(picks[0].seen, '2023-01');  // Nature printed it in 2025; the preprint is from January 2023
});

test('a title about "open-world models" does not name the topic "world models"; "all-solid-state batteries" does name "solid state batteries"', () => {
  assert.equal(splitsTopic('Grounded SAM: Assembling Open-World Models for Diverse Visual Tasks', 'world models'), true);
  assert.equal(splitsTopic('High-power all-solid-state batteries using sulfide superionic conductors', 'solid state batteries'), false);
  assert.equal(splitsTopic('DriveDreamer: Towards Real-World-Drive World Models', 'world models'), false);
  assert.equal(splitsTopic('Vision-Transformers at scale', 'transformers'), false);  // one word has nothing to split
});

test('OpenAlex is asked for the topic as one phrase: older papers by title, recent ones by title or abstract, most cited first', () => {
  const {start, recent} = openAlexUrls('world "models"', TODAY), s = new URL(start).searchParams, r = new URL(recent).searchParams;
  assert.deepEqual([s.get('search.title'), s.get('filter'), s.get('sort')], ['"world models"', 'to_publication_date:2025-05-30', 'cited_by_count:desc']);
  assert.deepEqual([r.get('search.title_and_abstract'), r.get('filter'), r.get('api_key')], ['"world models"', 'from_publication_date:2025-05-30', null]);
  assert.equal(new URL(openAlexUrls('x', TODAY, 'k').recent).searchParams.get('api_key'), 'k');
});

test('a Hacker News answer becomes posts, most voted first; a paper, a video and a post with no page are not posts', () => {
  const posts = postsOf(recorded('hn-quantum-error-correction'));
  assert.deepEqual(posts[0], {title: 'Understanding Google\'s Quantum Error Correction Breakthrough', url: 'https://www.quantum-machines.co/blog/understanding-googles-quantum-error-correction-breakthrough/', site: 'quantum-machines.co', points: 183, comments: 98, posted: '2024-11-22'});
  assert.deepEqual(posts.map(p => p.points), [...posts.map(p => p.points)].sort((a, b) => b - a));
  assert.deepEqual(postsOf({hits: [{title: 'Ask HN: x', url: null}, {title: 'A paper', url: 'https://arxiv.org/abs/1'}, {title: 'A talk', url: 'https://www.youtube.com/watch?v=x'}, {title: 'bad', url: 'javascript:1'}]}), []);
});

test('the tutor is told each source by itself: ranked papers with their numbers, and a source that failed in one plain line', () => {
  const text = readingText({topic: 'quantum error correction',
    papers: {foundational: [], rising: rising(worksOf(recorded('openalex-rising-quantum-error-correction')), TODAY, 2)},
    videos: {failed: 'YouTube did not answer.'}, posts: postsOf(recorded('hn-quantum-error-correction')).slice(0, 1)});
  assert.match(text, /^Candidates for "quantum error correction"\. These are search results: you have not read any of them\./);
  assert.match(text, /FOUNDATIONAL PAPERS[^\n]*\n\(nothing found\)/);
  assert.match(text, /- "A fault-tolerant neutral-atom architecture for universal quantum computation" https:\/\/arxiv\.org\/abs\/2506\.\d+\n  .*California Institute of Technology · first appeared 2025-06 · cited 430 times \(24\.6 a month\) · opens in the reader\n  Abstract: /);
  assert.match(text, /VIDEOS\nYouTube did not answer\./);
  assert.match(text, /- "Understanding Google's Quantum Error Correction Breakthrough" https:\/\/www\.quantum-machines\.co\S+\n  quantum-machines\.co · 183 points, 98 comments · 2024-11-22/);
});

test('when the citation source does not answer the tutor is told why the papers carry no numbers', () => {
  const text = readingText({topic: 'x', papers: {unranked: [{arxivId: '1803.10122', title: 'World Models', authors: ['David Ha'], published: '2018-03-27', summary: 's'}], why: 'OpenAlex did not answer, so these are arXiv\'s most relevant, newest first, with no citation counts'}, videos: [], posts: []});
  assert.match(text, /PAPERS \(OpenAlex did not answer, so these are arXiv's most relevant, newest first, with no citation counts\)\n- "World Models" https:\/\/arxiv\.org\/abs\/1803\.10122\n  David Ha · posted 2018-03-27/);
  assert.match(readingText({topic: 'x', papers: {failed: 'Neither OpenAlex nor arXiv answered.'}, videos: [], posts: []}), /PAPERS\nNeither OpenAlex nor arXiv answered\./);
});

test('YouTube sending a search to Google\'s "unusual traffic" page is told from any other redirect', () => {
  // what the backend was sent on 2026-11-30 after twelve searches in a few seconds
  assert.equal(isTrafficStop('https://www.google.com/sorry/index?continue=https://www.youtube.com/results%3Fsearch_query%3Dneutral%2520atoms&q=EgQfzaKf'), true);
  assert.equal(isTrafficStop('https://consent.youtube.com/m?continue=https://www.youtube.com/results'), false);
  assert.equal(isTrafficStop(null), false);
});

test('a paper printed lately whose preprint is older than the recent window is a candidate to start from, once', () => {
  // 501 citations, printed 2025-09-24, on arXiv since March 2024: too old for the recent list
  const late = worksOf(recorded('openalex-rising-quantum-error-correction')), tweezer = late.find(w => w.title.startsWith('A tweezer array'))!;
  assert.equal(namesTopic(tweezer.title, 'quantum error correction'), false);  // it does not name the topic, so it is not offered as a start
  assert.equal(namesTopic('Mastering Atari with Discrete World Models', 'world models'), true);
  assert.equal(namesTopic('High-power all-solid-state batteries using sulfide superionic conductors', 'solid state batteries'), true);
  const old = work({title: 'World models from video', seen: '2024-11', cited: 600, url: 'https://arxiv.org/abs/2411.04983'});
  assert.deepEqual(foundational([old, old, work({title: 'New world models', seen: '2026-06-01', cited: 900})], 'world models', TODAY, 3).map(p => p.title), ['World models from video']);
});

test('YouTube is asked as a whole browser, since it resets a request that says only "Mozilla/5.0"', () => {
  // (seen live on 1 Dec 2026 from the local backend: results and watch pages threw an HTTP/2 stream error with the bare
  // token and answered 200 with this one, so lookups had no videos and no video had chapters)
  assert.match(BROWSER_UA, /^Mozilla\/5\.0 \(.+\) AppleWebKit\/.+ Chrome\/\d+.* Safari\//);
  for (const f of ['readingSearch.ts', '../http.ts']) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /'User-Agent': 'Mozilla\/5\.0'/, f);
});

test('a paper is still read from its arXiv page when arXiv\'s API turns the request away', () => {
  // (live on 1 Dec 2026: export.arxiv.org answered 403, the paper opened beside the chat, and the tutor briefed it "from
  // its address alone" and said it could not read it)
  const html = '<head><meta name="citation_title" content="Quantum error correction below the surface code threshold" /><meta name="citation_author" content="Acharya, Rajeev" /><meta name="citation_author" content="Aghababaie-Beni, Laleh" />'
    + '<meta name="citation_date" content="2024/08/24" /><meta property="og:description" content="Quantum error correction provides a path &amp; a threshold." /></head>';
  assert.deepEqual(paperOfAbsPage(html, '2408.13687'), {arxivId: '2408.13687', title: 'Quantum error correction below the surface code threshold',
    authors: ['Rajeev Acharya', 'Laleh Aghababaie-Beni'], published: '2024-08-24', summary: 'Quantum error correction provides a path & a threshold.'});
  assert.equal(paperOfAbsPage('<html><title>403</title></html>', '2408.13687'), null);
});
