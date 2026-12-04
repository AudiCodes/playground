import {test} from 'node:test';
import assert from 'node:assert/strict';
import {branchOf, chosen, forTutor, material, tilesFor, topicOf, typedInto, type Option, type Tile} from './tiles';

const app = tilesFor({local: false, desktop: true});
const web = tilesFor({local: false, desktop: false});
const mac = tilesFor({local: true, desktop: true});
const tile = (tiles: Tile[], id: string) => tiles.find(x => x.id === id)!;
const options = (tiles: Tile[], id: string): Option[] => { const b = branchOf(tile(tiles, id)); assert.ok(b, id); return b.options; };
const labels = (tiles: Tile[], id: string) => options(tiles, id).map(o => o.label);
const pick = (tiles: Tile[], id: string, option: string, typed = '') => chosen(tile(tiles, id), options(tiles, id).find(o => o.id === option)!, typed);
const off = (tiles: Tile[], id: string, option: string) => options(tiles, id).find(o => o.id === option)!.off;

test('a new panel offers six things, in this order', () => {
  assert.deepEqual(app.map(t => t.label), ['Chat', 'Browser', 'Video or paper', 'Document', 'Code', 'Sketch']);
  assert.deepEqual(mac.map(t => t.label), app.map(t => t.label));
  assert.deepEqual(web.map(t => t.label), app.map(t => t.label));
});

test('chat, browser and sketch open at once; material, document and code branch into options', () => {
  const direct = Object.fromEntries(app.filter(t => !branchOf(t)).map(t => [t.id, t.open]));
  assert.deepEqual(direct, {chat: {kind: 'chat'}, web: {kind: 'web'}, sketch: {kind: 'sketch'}});
  assert.deepEqual(app.filter(t => branchOf(t)).map(t => t.id), ['material', 'document', 'code']);
});

test('every option has a name, an icon and a hint to show on hover', () => {
  for (const tiles of [app, web, mac]) for (const t of tiles) for (const o of branchOf(t)?.options ?? []) {
    assert.ok(o.label && o.hint && o.Icon, `${t.id}/${o.id}`);
    assert.ok(o.off === undefined || o.off.length > 10, `${t.id}/${o.id} says why it is off`);
  }
});

test('document: Google Doc, Notion, a PDF from this Mac, or steer a browser', () => {
  for (const tiles of [app, web, mac]) assert.deepEqual(labels(tiles, 'document'), ['Google Doc', 'Notion', 'PDF or file', 'Steer a browser']);
  assert.deepEqual(pick(app, 'document', 'gdocs'), {open: {kind: 'web', src: 'https://docs.google.com/document/u/0/', title: 'Google Doc'}});
  assert.deepEqual(pick(app, 'document', 'notion'), {open: {kind: 'web', src: 'https://www.notion.so/', title: 'Notion'}});
  assert.deepEqual(pick(app, 'document', 'pdf'), {upload: 'pdf'});
  assert.deepEqual(pick(web, 'document', 'pdf'), {upload: 'pdf'});
});

test('material: arXiv, YouTube, You pick, or steer a browser', () => {
  for (const tiles of [app, web, mac]) assert.deepEqual(labels(tiles, 'material'), ['arXiv', 'YouTube', 'You pick', 'Steer a browser']);
  assert.deepEqual(pick(app, 'material', 'arxiv'), {open: {kind: 'web', src: 'https://arxiv.org/', title: 'arXiv'}});
  assert.deepEqual(pick(app, 'material', 'youtube'), {open: {kind: 'web', src: 'https://www.youtube.com/', title: 'YouTube'}});
});

test('code: no outside notebooks (Colab, Kaggle, Replit), and this Mac only on the local app', () => {
  assert.deepEqual(labels(app, 'code'), []);
  assert.deepEqual(labels(web, 'code'), []);
  assert.deepEqual(labels(mac, 'code'), ['On this Mac', 'VS Code']);
  assert.deepEqual(pick(mac, 'code', 'mac'), {open: {kind: 'code'}});
  assert.deepEqual(pick(mac, 'code', 'vscode'), {open: {kind: 'vscode'}});
});

test('outside the app a site that cannot be framed says so and cannot be picked', () => {
  for (const [id, option] of [['document', 'gdocs'], ['document', 'notion'], ['material', 'arxiv']]) {
    assert.equal(off(web, id, option), 'Mac app only', option);
    assert.equal(pick(web, id, option), null, option);
    assert.equal(off(app, id, option), undefined, option);
  }
});

test('outside the app YouTube is the video panel and its search, so it can still be picked', () => {
  assert.equal(off(web, 'material', 'youtube'), undefined);
  assert.deepEqual(pick(web, 'material', 'youtube'), {open: {kind: 'video'}});
});

test('steer a browser: in the app the tutor is asked, with the tile and the browser named; on the web it is off and says why', () => {
  for (const id of ['document', 'material']) {
    assert.equal(off(web, id, 'steer'), 'Mac app only');
    assert.equal(pick(web, id, 'steer', 'open my notes'), null);
    assert.equal(off(app, id, 'steer'), undefined);
  }
  assert.deepEqual(pick(app, 'document', 'steer', '  open my bio lecture notes '), {ask: {text: 'open my bio lecture notes', picking: {tile: 'Document', steer: true}}});
  const bare = pick(app, 'document', 'steer');
  assert.ok(bare && 'ask' in bare && bare.ask.text.length > 20 && bare.ask.picking.steer, 'with nothing typed it still asks something');
  assert.equal(options(app, 'code').some(o => o.id === 'steer'), false);
});

test('you pick: the tutor is asked to choose for this whiteboard by name, and is told what the whiteboard holds', () => {
  const o = options(app, 'material').find(x => x.id === 'pick')!;
  const topic = topicOf('  Essay: is free   trade fair? ', ['Chat "Why do tariffs raise prices at home?"', 'Reader "krugman.pdf"']);
  for (const tiles of [app, web]) {
    const got = chosen(tile(tiles, 'material'), o, 'ignored words', topic);
    assert.ok(got && 'ask' in got);
    assert.equal(got.ask.text, 'Pick the best video or paper on "Essay: is free trade fair?" and open it.');
    assert.deepEqual(got.ask.picking, {tile: 'Video or paper', topic});
    const told = forTutor(got.ask.text, got.ask.picking);
    assert.ok(told.includes('This whiteboard is titled "Essay: is free trade fair?".'), told);
    assert.ok(told.includes('Its other panels hold: Chat "Why do tariffs raise prices at home?"; Reader "krugman.pdf".'), told);
    assert.ok(told.endsWith(`]\n\n${got.ask.text}`));
  }
});

test('you pick on a whiteboard that was never named: what it holds stands in, and with nothing to go on the tutor asks first', () => {
  const o = options(app, 'material').find(x => x.id === 'pick')!, t = tile(app, 'material');
  assert.deepEqual(topicOf('Whiteboard 12', []), {holds: []});
  assert.deepEqual(topicOf(undefined, ['Video']), {holds: ['Video']});
  const held = chosen(t, o, '', topicOf('Whiteboard 12', ['Video "Backpropagation, step by step"']));
  assert.ok(held && 'ask' in held);
  assert.match(held.ask.text, /what is on this whiteboard/);
  assert.match(forTutor(held.ask.text, held.ask.picking), /Its other panels hold: Video "Backpropagation, step by step"\./);
  assert.doesNotMatch(forTutor(held.ask.text, held.ask.picking), /titled/);
  const bare = pick(app, 'material', 'pick');
  assert.ok(bare && 'ask' in bare);
  assert.match(bare.ask.text, /Ask me what this whiteboard is about first/);
  assert.deepEqual(bare.ask.picking, {tile: 'Video or paper'});
});

test('steer a browser with nothing typed is told the topic too; with words typed, the words are the whole request', () => {
  const o = options(app, 'material').find(x => x.id === 'steer')!, t = tile(app, 'material'), topic = topicOf('Dreamer papers', []);
  const bare = chosen(t, o, '', topic), typed = chosen(t, o, 'find the DreamerV3 paper', topic);
  assert.ok(bare && 'ask' in bare && typed && 'ask' in typed);
  assert.deepEqual(bare.ask.picking, {tile: 'Video or paper', steer: true, topic});
  assert.deepEqual(typed.ask.picking, {tile: 'Video or paper', steer: true});
});

test('a picture in the chat box is always for the tutor: an address typed beside it is asked, not opened, and a picture alone can be sent', () => {
  assert.deepEqual(typedInto(tile(app, 'material'), 'https://youtu.be/dQw4w9WgXcQ', true), {ask: {text: 'https://youtu.be/dQw4w9WgXcQ', picking: {tile: 'Video or paper'}}});
  assert.deepEqual(typedInto(tile(app, 'document'), '  ', true), {ask: {text: '', picking: {tile: 'Document'}}});
  assert.equal(typedInto(tile(app, 'document'), '  ', false), null);
});

test('words typed under a tile are asked of the tutor, as typed, with the tile they were typed under', () => {
  assert.deepEqual(typedInto(tile(app, 'document'), ' open my bio lecture notes '), {ask: {text: 'open my bio lecture notes', picking: {tile: 'Document'}}});
  assert.deepEqual(typedInto(tile(app, 'material'), 'how transformers work'), {ask: {text: 'how transformers work', picking: {tile: 'Video or paper'}}});
  assert.deepEqual(typedInto(tile(web, 'code'), 'a notebook for my stats homework'), {ask: {text: 'a notebook for my stats homework', picking: {tile: 'Code'}}});
  // an address inside a sentence is still a sentence
  assert.deepEqual(typedInto(tile(app, 'material'), 'summarise https://arxiv.org/abs/2602.16710 for me'), {ask: {text: 'summarise https://arxiv.org/abs/2602.16710 for me', picking: {tile: 'Video or paper'}}});
  assert.equal(typedInto(tile(app, 'document'), '   '), null);
});

test('the chat box suggests something to ask, worded for its tile', () => {
  assert.equal(branchOf(tile(app, 'document'))!.example, 'open my bio lecture notes');
  const examples = ['material', 'document', 'code'].map(id => branchOf(tile(app, id))!.example);
  assert.equal(new Set(examples).size, 3);
});

test('a link pasted under Video or paper opens at once: YouTube as a video, anything else in the reader', () => {
  const m = tile(app, 'material');
  assert.deepEqual(typedInto(m, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'), {open: {kind: 'video', src: 'dQw4w9WgXcQ'}});
  assert.deepEqual(typedInto(m, 'https://youtu.be/dQw4w9WgXcQ'), {open: {kind: 'video', src: 'dQw4w9WgXcQ'}});
  assert.deepEqual(typedInto(m, ' https://arxiv.org/abs/2602.16710 '), {open: {kind: 'doc', src: 'https://arxiv.org/abs/2602.16710', title: 'arxiv.org/abs/2602.16710'}});
  assert.deepEqual(typedInto(m, 'arxiv.org/pdf/2602.16710'), {open: {kind: 'doc', src: 'https://arxiv.org/pdf/2602.16710', title: 'arxiv.org/pdf/2602.16710'}});
  assert.deepEqual(typedInto(tile(web, 'material'), 'https://www.example.edu/notes/week3.pdf'), {open: {kind: 'doc', src: 'https://www.example.edu/notes/week3.pdf', title: 'example.edu/notes/week3.pdf'}});
});

test('a link pasted under Document opens where it is written: a Browser panel, or the reader for a PDF', () => {
  const d = tile(app, 'document');
  assert.deepEqual(typedInto(d, 'coda.io/d/abc'), {open: {kind: 'web', src: 'https://coda.io/d/abc'}});
  assert.deepEqual(typedInto(d, 'https://docs.google.com/document/d/1x/edit'), {open: {kind: 'web', src: 'https://docs.google.com/document/d/1x/edit'}});
  assert.deepEqual(typedInto(d, 'https://www.example.edu/notes/week3.pdf'), {open: {kind: 'doc', src: 'https://www.example.edu/notes/week3.pdf', title: 'example.edu/notes/week3.pdf'}});
});

test('a link pasted under Code opens in a Browser panel', () => {
  assert.deepEqual(typedInto(tile(app, 'code'), 'https://colab.research.google.com/drive/abc'), {open: {kind: 'web', src: 'https://colab.research.google.com/drive/abc'}});
});

test('an address that must never open is not opened: it goes to the tutor as words', () => {
  for (const [id, typed] of [['document', 'http://localhost:5173/'], ['code', 'http://192.168.0.1/'], ['material', 'javascript:alert(1)'], ['material', 'file:///etc/passwd'], ['document', 'file:///etc/passwd'],
    ['material', 'http://localhost:3000/paper.pdf'], ['document', 'http://192.168.1.1/x.pdf'], ['material', 'http://printer.local/a.pdf']]) {
    const got = typedInto(tile(app, id), typed);
    assert.ok(got && 'ask' in got, `${id}: ${typed}`);
  }
});

test('a file name on its own is not an address: the tutor is asked about it', () => {
  for (const [id, typed] of [['code', 'main.py'], ['code', 'hw3.ipynb'], ['document', 'notes.md'], ['document', 'notes.pdf'], ['material', 'lecture3.pdf']]) {
    assert.deepEqual(typedInto(tile(app, id), typed), {ask: {text: typed, picking: {tile: tile(app, id).label}}}, typed);
  }
  assert.deepEqual(typedInto(tile(app, 'code'), 'www.kaggle.com'), {open: {kind: 'web', src: 'https://www.kaggle.com/'}});
});

test('the tutor is told which tile the learner was choosing; the learner\'s own words are untouched', () => {
  assert.equal(forTutor('open my bio lecture notes', undefined), 'open my bio lecture notes');
  const told = forTutor('open my bio lecture notes', {tile: 'Document'});
  assert.match(told, /^\[The learner was adding a Document panel to this whiteboard/);
  assert.ok(told.endsWith(']\n\nopen my bio lecture notes'));
  assert.doesNotMatch(told, /browser_open/);
  const steered = forTutor('open my bio lecture notes', {tile: 'Document', steer: true});
  assert.match(steered, /Steer a browser/);
  for (const tool of ['browser_open', 'browser_read', 'browser_click', 'browser_type']) assert.ok(steered.includes(tool), tool);
  assert.ok(steered.endsWith(']\n\nopen my bio lecture notes'));
});

test('material read on its own: a YouTube link is a video, any other link is a paper, words find a video', () => {
  assert.deepEqual(material('https://youtu.be/dQw4w9WgXcQ'), {kind: 'video', src: 'dQw4w9WgXcQ'});
  assert.deepEqual(material('https://www.example.edu/notes/week3.pdf'), {kind: 'doc', src: 'https://www.example.edu/notes/week3.pdf', title: 'example.edu/notes/week3.pdf'});
  assert.deepEqual(material('how transformers work'), {kind: 'video', asked: 'how transformers work'});
  assert.equal(material('   '), null);
  assert.equal(material('javascript:alert(1)'), null);
  assert.equal(material('file:///etc/passwd'), null);
});
