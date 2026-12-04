import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicHost, publicHttps} from './publicHost';

test('public names pass; local names, single labels and IP literals do not', () => {
  for (const h of ['en.wikipedia.org', 'sre.google', 'a-b.example.com', 'tse1.mm.bing.net', 'EXAMPLE.Com.']) assert.equal(publicHost(h), true, h);
  for (const h of ['localhost', 'printer', 'mac.local', 'db.internal', 'router.lan', 'x.localhost', '127.0.0.1', '192.168.1.1', '10.0.0.5', '169.254.169.254', '2130706433', '0x7f.0.0.1', '[::1]', '::1', 'fe80::1', '', 'a..b', '-a.com', '1.1.1.1.']) assert.equal(publicHost(h), false, h);
});

test('only https links to public hosts are kept', () => {
  assert.equal(publicHttps('https://en.wikipedia.org/wiki/X'), 'https://en.wikipedia.org/wiki/X');
  for (const u of ['http://en.wikipedia.org/', 'https://127.0.0.1/x.png', 'https://192.168.1.1/', 'https://localhost/', 'https://[::1]/', 'https://2130706433/', 'https://0x7f000001/', 'https://user:pw@site.example.org/', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'https://nas/', 42, null]) assert.equal(publicHttps(u), null, String(u));
});

test('image results and page actions on local or bare addresses are dropped', async () => {
  const {webImage} = await import('./imageSearch');
  const {asAction} = await import('../../src/proto/shell/actions');
  const ok = {thumb: 'https://t.example.org/1.jpg', url: 'https://i.example.org/1.jpg', title: 'A', page: 'https://s.example.org/a'};
  assert.ok(webImage(ok));
  for (const bad of ['https://192.168.1.1/x.png', 'https://127.0.0.1/x.png', 'https://10.0.0.5/', 'https://localhost/x.png', 'https://nas.local/x.png', 'https://[::1]/x.png'])
    for (const k of ['thumb', 'url', 'page'] as const) assert.equal(webImage({...ok, [k]: bad}), null, `${k} ${bad}`);
  for (const url of ['http://127.0.0.1/', 'http://127.0.0.1:8795/v1/sessions', 'https://192.168.1.1/', 'http://example.org/', 'https://localhost:3210/', 'https://router.lan/'])
    assert.equal(asAction({do: 'open_page', url}), null, url);
  assert.deepEqual(asAction({do: 'open_page', url: 'https://example.org/a'}), {do: 'open_page', url: 'https://example.org/a'});
});

test('a stored answer keeps at most six image rows and no image twice', async () => {
  const {withoutActions, answerParts, MAX_ROWS} = await import('./shownImages');
  const img = (n: number) => ({thumb: `https://t.example.org/${n}.jpg`, url: `https://i.example.org/${n}.jpg`, title: `T${n}`, page: `https://s.example.org/${n}`, site: 's.example.org'});
  const row = (q: string, ...ns: number[]) => `<pg-action>${JSON.stringify({do: 'show_images', query: q, images: ns.map(img)})}</pg-action>`;
  const text = Array.from({length: 9}, (_, i) => `Part ${i}.\n\n${row(`q${i}`, i, i + 100)}`).join('\n\n');
  const rows = answerParts(withoutActions(text, true)).filter(p => typeof p !== 'string');
  assert.equal(rows.length, MAX_ROWS);
  assert.ok(withoutActions(text, true).includes('Part 8.'));  // the prose is all kept
  const twice = answerParts(withoutActions(`${row('a', 1, 2)}\n\n${row('b', 2, 3)}`, true)).filter(p => typeof p !== 'string') as {images: {thumb: string}[]}[];
  assert.deepEqual(twice.map(r => r.images.map(i => i.thumb.slice(-5))), [['1.jpg', '2.jpg'], ['3.jpg']]);
});
