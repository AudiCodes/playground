// Dev-only harness: /shell-harness.html?at=<place>&theme=light|dark&school=<address>&do=<selector>|<selector>
// Mounts the real shell (App.tsx) on a made-up account held in this page's memory, with no sign-in and no server, so the
// sidebar and its pages can be checked and clicked through. `do` clicks each selector in turn once the shell has drawn.
// Groups follow the same rules as the server (groups.ts), and pgHarness.setPlan(boardId, plan) stands in for the tutor's
// set_plan tool, so a plan can be recorded and moved along from the console.
// &connectors=mac|none|failed is what the companion answers on Connections (localConnectors.ts): a Mac with Drive on, Gmail off
// and Notion not added; no companion; or a companion Claude does not answer. A switch pressed there is held in this page.
// &leftover adds a whiteboard nothing was sent on that still holds a chat and an empty video box, as old rows do.
// A chat here is answered with the words the tutor was sent, so what rides on a message unseen can be read off the screen.
// &desktop=1 (read by shell-harness.html, before the shell loads) makes the shell believe it runs in the app.
// &slow makes that answer arrive a few words at a time, so a chat can be seen mid-answer. A file added to a chat is kept in
// this page's memory, which stands in for storage. &offer answers a message that asks for something to open ("find a video on...")
// with a video, so the chat offers to open it. &nokey is a browser that holds no key, so a message cannot be answered.
// &session is the tutor on this Mac, which has whiteboard tools: it asks a question of its own (ask_learner), then asks for the test.
// &sources gives a test's chat two saved sources (its Study material card).
// &panels gives the first pin (w1) three panels with work on them: two chats, one with a side chat, and a paper. A test made
// there is not written: what the test writer would be sent is kept in pgHarness.sentTest, to be read off.
// &stall never answers whether a message asks for something to open, so a chat sits on Thinking with no request to stop.
// &sketch adds two whiteboards with a Sketch panel and a chat: w20 a new sketch, w21 one stored before the Excalidraw
// editor (strokes, notes, marks, an old bitmap). There the tutor is a stand-in for the local Claude session: a message
// "draw <fixture>" (photosynthesis, market, network, timeline, tree) is answered with a real draw_sketch action line,
// "redo <fixture>" with one that replaces, and a message with a picture is told how many pictures arrived. w22 is a lesson
// explained on a board, as the lesson page makes it; &narrow gives w20's sketch a 400px panel. With &sketch the stored
// files and those three whiteboards' panels are kept in this tab (sessionStorage), so a reload shows what was saved;
// &fresh forgets both.
// &paper adds w30, a whiteboard with a paper, a sketch and a chat. Its arXiv address is answered here with a made-up
// twelve-page PDF read in ranges, so no request leaves the page. &paper=fail2 fails the next two ranges after the first;
// &paper=down fails every one. pgHarness.paperFails(n) sets how many of the next ranges fail (0: the network is back),
// and pgHarness.paperAsked() is how many requests the paper has had (paperLog() lists them). &paper also adds w31, a real arXiv paper (the only
// thing here that asks arxiv.org, and only when w31 is opened), and w32, a web page that stays framed.
// &throw=<name> makes one part throw while it draws (Boundary.tsx Trip): a panel by its kind (sketch, doc, chat), a page
// by its kind (graph, notes), or app. pgHarness.throwOn(null) mends it, so "Try again" can be seen to work.
import './proto.css';
import '../../ui/ui.css';
import {createRoot} from 'react-dom/client';
import {ConvexProvider, type ConvexReactClient} from 'convex/react';
import {getFunctionName, type FunctionReference} from 'convex/server';
import {App} from './App';
import {cleanGroupName, joining, leaving, planHolder} from './groups';
import {cleanPlan, type StepPlan} from './steps';
import {isBlank} from './blank';
import {used} from './draft';
import {setKeyOwner} from '../../lib/keys';
import {FIXTURES, MARKET_EXPLAINER, OLD_SKETCH} from './sketchFixtures';
import {explainerSpec} from './explainer';
import {AppProblem, LastBoundary, trip} from './Boundary';

const q = new URLSearchParams(location.search);
document.documentElement.dataset.theme = q.get('theme') ?? 'dark';
if (q.get('theme')) localStorage.setItem('pg.theme', q.get('theme')!);  // what useTheme reads (the Sketch panel follows it)

type Row = {_id: string; groupId?: string; plan?: StepPlan; [field: string]: unknown};
const HOUR = 3600_000, t0 = Date.now() - 30 * 24 * HOUR;
const board = (n: number, title: string, hoursAgo: number, more: Record<string, unknown> = {}): Row =>
  ({_id: `w${n}`, _creationTime: t0 + n, userId: 'u1', title, kind: 'wander', archived: false, category: 'work', createdAt: t0 + n, updatedAt: Date.now() - hoursAgo * HOUR, ...more});
let boards: Row[] = q.has('empty') ? [] : [
  board(1, 'Training a small GPT from scratch', 2, {tier: 'project', plan: {steps: ['Read the transformer paper', 'Build micrograd by hand', 'Write the tokenizer', 'Train on Tiny Shakespeare', 'Fine-tune on the keynote transcripts', 'Write up what broke'], at: 2}}),
  board(2, 'Essay: is free trade fair?', 30, {tier: 'project'}),
  board(3, 'Six Sigma for the operations quiz', 200, {tier: 'done'}),
  board(4, 'Linear algebra refresher', 500, {tier: 'done'}),
  board(5, 'Why do tariffs raise prices at home?', 5),
  board(6, 'How does backpropagation work?', 26, {tier: 'chat'}),
  board(7, 'Customs unions and common markets', 80),
  board(8, 'International business from my classes', 50, {purpose: 'test'}),
  board(9, 'World models: the Dreamer papers', 3, {groupId: 'g1'}),
  board(10, 'JEPA and why it predicts in latent space', 20, {groupId: 'g1'}),
];
let groups: Row[] = q.has('empty') ? [] : [{_id: 'g1', userId: 'u1', name: 'World models', category: 'work', tier: 'project', createdAt: t0}];
const panels = new Map<string, {tree: unknown; panes: Row[]}>();
// a whiteboard that is listed only for what was said on it holds that conversation here too (draft.ts)
for (const b of boards) if (!used(b, [], 0)) panels.set(b._id, {tree: 1, panes: [{_id: `p-${b._id}`, id: 1, kind: 'chat', panelId: `chat-${b._id}`, msgs: [{id: `m-${b._id}`, who: 'me', text: b.title as string, at: b.updatedAt}]}]});
// ?clutter: whiteboards left behind from before drafts were discarded (a chat opened and never used, a browser on its
// start page, the tile picker alone), and one that only looks empty: its title was never changed, and its chat holds a message
if (q.has('clutter')) {
  boards.push(board(12, 'Whiteboard 12', 90), board(13, 'Whiteboard 13', 70), board(14, 'Whiteboard 14', 60), board(15, 'Whiteboard 15', 40));
  panels.set('w12', {tree: 1, panes: [{_id: 'p1', id: 1, kind: 'chat', msgs: []}]});
  panels.set('w13', {tree: 1, panes: [{_id: 'p1', id: 1, kind: 'web', src: 'https://www.google.com/', tabs: [{src: 'https://www.google.com/', title: 'Google'}], tab: 0}]});
  panels.set('w15', {tree: 1, panes: [{_id: 'p1', id: 1, kind: 'chat', panelId: 'chat-w15', msgs: [{id: 'm1', who: 'me', text: 'what is a tariff?', at: Date.now() - 40 * HOUR}]}]});
}
if (q.has('leftover')) {
  const left = board(11, 'Whiteboard 11', 0);
  left.updatedAt = left.createdAt;
  boards.push(left);
  panels.set('w11', {tree: {dir: 'row', ratio: .5, a: 1, b: 2}, panes: [{_id: 'p1', id: 1, kind: 'chat', msgs: []}, {_id: 'p2', id: 2, kind: 'video'}]});
}
if (q.has('panels')) {
  const say = (n: number, who: 'me' | 'ai', text: string, minsAgo: number) => ({_id: '', id: `h${n}`, who, text, at: Date.now() - minsAgo * 60_000});
  panels.set('w1', {tree: {dir: 'row', ratio: .36, a: 1, b: {dir: 'row', ratio: .5, a: 2, b: 3}}, panes: [
    {_id: 'p1', id: 1, panelId: 'p1', kind: 'chat', title: 'Attention, step by step', msgs: [
      say(1, 'me', 'Why does attention divide by the square root of the key size?', 50),
      say(2, 'ai', 'Dot products grow with the number of dimensions. Large values push the softmax to its flat ends, where the gradient is tiny. Dividing by the square root of the key size keeps the values in the range where the softmax still learns.', 49),
      say(3, 'me', 'So without it training would stall?', 40),
      say(4, 'ai', 'It would crawl. With 512 dimensions the unscaled products are about 22 times larger, and most attention weights saturate at 0 or 1.', 39)]},
    {_id: 'p2', id: 2, panelId: 'p2', kind: 'chat', title: 'Tokenizer questions', msgs: [
      say(5, 'me', 'How big should the vocabulary be for Tiny Shakespeare?', 30),
      say(6, 'ai', 'Character level is enough: 65 symbols. A byte-pair vocabulary of a few thousand only pays off on larger text.', 29)]},
    {_id: 'p3', id: 3, panelId: 'p3', kind: 'doc', title: 'Attention Is All You Need', src: 'https://arxiv.org/abs/1706.03762'},
    {_id: 'p4', id: 4, panelId: 'p4', kind: 'chat', under: 1, title: 'What is a softmax?', msgs: [
      say(7, 'me', 'What is a softmax?', 45),
      say(8, 'ai', 'It turns a list of scores into shares that add up to 1, so the largest score gets the largest share.', 44)]},
  ]});
}
const SKETCH = q.has('sketch'), KEPT = 'pg.harness.sketch';
type Kept = {panels: [string, {tree: unknown; panes: Row[]}][]; files: Record<string, string>};
let keptFiles: Record<string, string> = {};
const keep = () => { if (SKETCH) sessionStorage.setItem(KEPT, JSON.stringify({panels: [...panels].filter(([id]) => id === 'w20' || id === 'w21' || id === 'w22'), files: Object.fromEntries(stored)} satisfies Kept)); };
if (SKETCH) {
  if (q.has('fresh')) sessionStorage.removeItem(KEPT);
  boards.push(board(20, 'Sketch: a new one', 1), board(21, 'Sketch: saved before the new editor', 1), board(22, 'Sketch: a lesson explained', 1));
  // the old bitmap: a scribble drawn here, as one picture, the way a sketch stored its ink before strokes existed
  const c = Object.assign(document.createElement('canvas'), {width: 360, height: 200}), g = c.getContext('2d')!;
  g.strokeStyle = '#e9e7e2'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath();
  for (let i = 0; i < 80; i++) g.lineTo(20 + i * 4, 100 + Math.sin(i / 6) * 60 * Math.cos(i / 17));
  g.stroke(); g.font = '28px sans-serif'; g.fillStyle = '#e9e7e2'; g.fillText('old ink', 200, 180);
  const chat = (on: number): Row => ({_id: `c${on}`, id: 2, kind: 'chat', panelId: `chat-w${on}`, msgs: []});  // (each its own stored panel: the stand-in tutor's answer is filed by it)
  panels.set('w22', {tree: {dir: 'row', ratio: .62, a: 1, b: 2}, panes: [{_id: 's1', id: 1, kind: 'sketch', title: MARKET_EXPLAINER.title, draw: [{n: 1, spec: explainerSpec(MARKET_EXPLAINER), prose: true}]}, chat(22)]});
  panels.set('w20', {tree: {dir: 'row', ratio: q.has('narrow') ? .394 : .62, a: 1, b: 2}, panes: [{_id: 's1', id: 1, kind: 'sketch'}, chat(20)]});
  panels.set('w21', {tree: {dir: 'row', ratio: .62, a: 1, b: 2}, panes: [{_id: 's1', id: 1, kind: 'sketch', ...OLD_SKETCH, ink: c.toDataURL('image/png')}, chat(21)]});
  const kept = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null') as Kept | null;
  for (const [id, v] of kept?.panels ?? []) panels.set(id, v);
  keptFiles = kept?.files ?? {};
}
// A PDF made here: `pages` pages of one line each, every page padded so the file spans several ranges of the reader.
function stubPaper(pages = 12, pad = 150_000): Uint8Array {
  const body: string[] = [], at = (i: number) => 4 + i * 2;
  body[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  body[2] = `<< /Type /Pages /Kids [${Array.from({length: pages}, (_, i) => `${at(i)} 0 R`).join(' ')}] /Count ${pages} >>`;
  // F1 is one of the standard fonts. F2 is a Japanese font named by a predefined character map, which pdf.js has to
  // fetch (cMapUrl) before it can draw the two characters on page 1.
  body[3] = '<< /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> /F2 << /Type /Font /Subtype /Type0 /BaseFont /HeiseiMin-W3 /Encoding /UniJIS-UCS2-H /DescendantFonts [<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiMin-W3 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor << /Type /FontDescriptor /FontName /HeiseiMin-W3 /Flags 6 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >> >>] >> >>';
  for (let i = 0; i < pages; i++) {
    const text = `BT /F1 28 Tf 72 700 Td (Stub paper, page ${i + 1} of ${pages}) Tj ET\n${i ? '' : 'BT /F2 28 Tf 72 640 Td <65E5672C> Tj ET\n'}` + `%${'.'.repeat(78)}\n`.repeat(Math.ceil(pad / 80));
    body[at(i)] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font 3 0 R >> /Contents ${at(i) + 1} 0 R >>`;
    body[at(i) + 1] = `<< /Length ${text.length} >>\nstream\n${text}endstream`;
  }
  let out = '%PDF-1.4\n';
  const offs: number[] = [];
  // every page's own object comes first, as a real paper keeps them together: the reader finds a page without fetching the pages before it
  const order = body.map((_, n) => n).filter(n => n > 0).sort((a, b) => Number(body[a].includes('stream')) - Number(body[b].includes('stream')) || a - b);
  for (const n of order) { offs[n] = out.length; out += `${n} 0 obj\n${body[n]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${body.length}\n0000000000 65535 f \n${offs.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${body.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}
const PAPER = q.has('paper'), STUB_PDF = 'https://arxiv.org/pdf/2607.24744';
const paper = {bytes: PAPER ? stubPaper() : new Uint8Array(), fails: q.get('paper') === 'fail2' ? 2 : q.get('paper') === 'down' ? Infinity : 0, asked: [] as string[]};
if (PAPER) {
  boards.push(board(30, 'Essay: world models', 1), board(31, 'A real arXiv paper', 1), board(32, 'A framed web page', 1));
  const chat = (on: number): Row => ({_id: `c${on}`, id: 2, kind: 'chat', panelId: `chat-w${on}`, msgs: []});
  panels.set('w30', {tree: {dir: 'row', ratio: .4, a: 1, b: {dir: 'row', ratio: .5, a: 3, b: 2}}, panes: [{_id: 'd1', id: 1, kind: 'doc', src: 'https://arxiv.org/abs/2607.24744', title: 'Stub paper'}, chat(30), {_id: 's1', id: 3, kind: 'sketch'}]});
  panels.set('w31', {tree: {dir: 'row', ratio: .6, a: 1, b: 2}, panes: [{_id: 'd1', id: 1, kind: 'doc', src: 'https://arxiv.org/abs/1706.03762', title: 'Attention Is All You Need'}, chat(31)]});
  panels.set('w32', {tree: {dir: 'row', ratio: .6, a: 1, b: 2}, panes: [{_id: 'd1', id: 1, kind: 'doc', src: 'https://example.com/', title: 'Example Domain'}, chat(32)]});
}
// the made-up paper's server: a HEAD with its length, and ranges, of which the first always arrives and the next `fails` do not
function paperAnswer(init?: RequestInit): Response {
  const range = new Headers(init?.headers).get('range') ?? '';
  paper.asked.push(init?.method === 'HEAD' ? 'HEAD' : range);
  if (init?.method === 'HEAD') return new Response(null, {headers: {'content-length': String(paper.bytes.length)}});
  const m = /bytes=(\d+)-(\d+)/.exec(range);
  if (!m) return new Response(paper.bytes.slice());
  if (m[1] !== '0' && paper.fails > 0) { paper.fails--; throw new TypeError('Failed to fetch'); }
  return new Response(paper.bytes.slice(Number(m[1]), Number(m[2]) + 1), {status: 206});
}
const profile = {userId: 'u1', name: 'Ada', onboarding: {step: 9, done: true}, ...(q.get('school') && {connected: {school: q.get('school')}})};

// whose plan a whiteboard shows, as plans.ts planHome decides it
const holder = (b: Row): Row => planHolder(b, groups.find(g => g._id === b.groupId));
const patchBoard = (id: unknown, patch: object) => { boards = boards.map(b => b._id === id ? {...b, ...patch} : b); };
const patchGroup = (id: unknown, patch: object) => { groups = groups.map(g => g._id === id ? {...g, ...patch} : g); };
function leave(id: unknown, deleted = false) {
  const b = boards.find(x => x._id === id), g = b && groups.find(x => x._id === b.groupId);
  if (!b || !g) return;
  const w = leaving(g, boards.filter(x => x.groupId === g._id && x._id !== id).length);
  if (!deleted) patchBoard(id, w.board);
  if (w.dropGroup) groups = groups.filter(x => x._id !== g._id);
}
function join(id: unknown, groupId: unknown) {
  if (boards.find(x => x._id === id)?.groupId === groupId) return;
  leave(id);
  const b = boards.find(x => x._id === id), g = groups.find(x => x._id === groupId);
  if (!b || !g) return;
  const w = joining(b, g as Row & {category: string}, g._id);
  patchBoard(id, w.board); patchGroup(groupId, w.group);
}

// draft.ts, asked of the rows here the way whiteboards.ts asks it of the stored ones
const isDraft = (b: Row) => { const panes = panels.get(b._id)?.panes ?? [];
  return !used(b, panes.map(({kind, msgs: _, _id: __, id: ___, ...state}) => ({type: (kind as string | null) ?? 'empty', state})), panes.reduce((n, p) => n + ((p.msgs as unknown[] | undefined)?.length ?? 0), 0)); };
const reads: Record<string, (a: {id?: string}) => unknown> = {
  'whiteboards:listLoose': () => [...boards].sort((a, b) => (b._creationTime as number) - (a._creationTime as number)).map(b => ({...b, plan: holder(b).plan,
    blank: isBlank(b as Row & {createdAt: number; updatedAt: number}, (panels.get(b._id)?.panes ?? []).map(x => (x.kind as string | null) ?? 'empty')), draft: isDraft(b)})),
  'groups:list': () => groups,
  'whiteboards:get': ({id}) => { const b = boards.find(x => x._id === id); return b ? {board: b, tree: panels.get(b._id)?.tree ?? null, panes: panels.get(b._id)?.panes ?? []} : null; },
  'profiles:get': () => ({email: 'ada@example.com', profile}),
  'gathered:list': () => q.has('sources') ? [{id: 'g1', title: 'Week 3 slides: trade theory', kind: 'material', words: 2140, site: 'canvas.school.edu', url: 'https://canvas.school.edu/courses/1042/files/3', cut: false, first: 'Why countries trade: absolute and comparative advantage.'}, {id: 'g2', title: '2023 midterm', kind: 'paper', words: 1210, site: 'canvas.school.edu', cut: false}] : [],
  'subjects:list': () => [], 'tests:list': () => [], 'mocks:list': () => [], 'notes:list': () => [], 'drill:evidence': () => [],
  'memory/graphView:all': () => ({nodes: [], edges: []}),
};
let made = 100;
const UPLOAD = 'https://harness.invalid/upload', FILE = 'https://harness.invalid/file/', stored = new Map<string, string>();  // storage id to the address the file is shown from
for (const [id, url] of Object.entries(keptFiles)) stored.set(id, url);
const writes: Record<string, (a: Record<string, unknown>) => unknown> = {
  'whiteboards:create': ({title, category, purpose, named}) => { const b = board(++made, title as string, 0, {category, ...(purpose ? {purpose} : {}), ...(named ? {named} : {})}); b.updatedAt = b.createdAt; boards = [...boards, b]; return b._id; },
  'whiteboards:update': ({id, tier, ...patch}) => { boards = boards.map(b => b._id === id ? {...b, ...patch, ...(tier !== undefined && {tier: tier ?? undefined})} : b); },
  // a saved panel has a row of its own, as on the server, and its messages are kept there, not in what the page saves
  // (a thread is merged as the server merges it: what the page sends is put in by id, and a row it does not mention stays)
  'whiteboards:save': ({id, tree, panes}) => { const had = panels.get(id as string)?.panes ?? []; panels.set(id as string, {tree, panes: (panes as Row[]).map(p => {
    const old = (had.find(x => x.id === p.id)?.msgs as Row[] | undefined) ?? [], sent = (p.msgs as Row[] | undefined) ?? [], ids = new Set(old.map(m => m.id));
    return {...p, panelId: p.panelId ?? `p${p.id}`, msgs: p.msgs ? [...old.map(m => sent.find(x => x.id === m.id) ?? m), ...sent.filter(m => !ids.has(m.id))] : old};
  })});  keep(); },
  'messages:remove': ({panelId, ids}) => { for (const b of panels.values()) for (const p of b.panes) if (p.panelId === panelId) p.msgs = ((p.msgs as Row[] | undefined) ?? []).filter(m => !(ids as string[]).includes(m.id as string)); },
  'messages:update': ({id, text, meta}) => { for (const b of panels.values()) for (const p of b.panes) p.msgs = ((p.msgs as Row[] | undefined) ?? []).map(m => m.id === id ? {...m, ...(text !== undefined && {text: text as string}), ...(meta as object)} : m); },
  'whiteboards:remove': ({id}) => { leave(id, true); boards = boards.filter(b => b._id !== id); },
  'whiteboards:discard': ({ids}) => { const gone = boards.filter(b => (ids as string[]).includes(b._id) && isDraft(b)); for (const b of gone) panels.delete(b._id); boards = boards.filter(b => !gone.includes(b)); return gone.length; },
  'groups:create': ({boardId, name}) => { const b = boards.find(x => x._id === boardId)!, id = `g${++made}`; groups = [...groups, {_id: id, userId: 'u1', name: cleanGroupName(name as string), category: (b.category as string) ?? 'work', tier: 'project', createdAt: Date.now()}]; join(boardId, id); return id; },
  'groups:add': ({id, boardId}) => join(boardId, id),
  'groups:removeMember': ({boardId}) => leave(boardId),
  'groups:update': ({id, name, tier}) => patchGroup(id, {...(name !== undefined && {name: cleanGroupName(name as string)}), ...(tier ? {tier} : {})}),
  'files:uploadUrl': () => UPLOAD,
  // (a sketch's image gets an address, as file storage gives one; a chat's picture gets what an <img> here can show)
  'files:claimImage': ({storageId, name}) => ({id: storageId, src: String(name).startsWith('sketch-image') ? `${FILE}${String(storageId)}` : stored.get(storageId as string)}),
  'files:claimPdf': ({storageId}) => stored.get(storageId as string),
  'files:releaseImage': ({storageId}) => { stored.delete(storageId as string); },
  'groups:remove': ({id}) => { for (const b of boards.filter(x => x.groupId === id).sort((a, b) => (b.createdAt as number) - (a.createdAt as number))) leave(b._id); },
};

let connectors = [
  {id: 'drive', name: 'Google Drive', does: 'A chat can search your Drive and read the documents, slides and PDFs it finds.', add: '', state: 'connected', on: true},
  {id: 'calendar', name: 'Google Calendar', does: 'A chat can read your calendars and events, such as when an exam or a class is.', add: '', state: 'needs-auth', on: true},
  {id: 'notion', name: 'Notion', does: 'A chat can search your Notion and read the pages and databases it finds.', add: 'In a terminal, run: claude mcp add --transport http notion https://mcp.notion.com/mcp , then run claude, type /mcp and sign in.', state: 'absent', on: true},
  {id: 'gmail', name: 'Gmail', does: 'A chat can search your mail and read the messages it finds. It can never send, draft, label or delete.', add: '', state: 'connected', on: false},
];

// the few things convex/react asks of a client: a watch per query, and mutations that run against the rows above
const listeners = new Set<() => void>();
let version = 0;
const cache = new Map<string, {version: number; value: unknown}>();
const client = {
  watchQuery(ref: FunctionReference<'query'>, args: Record<string, unknown> = {}) {
    const name = getFunctionName(ref), key = `${name}:${JSON.stringify(args)}`;
    return {
      onUpdate(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; },
      localQueryResult() {
        const hit = cache.get(key);
        if (hit?.version === version) return hit.value;
        const value = reads[name]?.(args);
        cache.set(key, {version, value});
        return value;
      },
      journal: () => undefined,
    };
  },
  async mutation(ref: FunctionReference<'mutation'>, args: Record<string, unknown> = {}) {
    const name = getFunctionName(ref), out = writes[name]?.(args);
    console.info('[shell harness] mutation', name, JSON.stringify(args).slice(0, 200));
    version++;
    for (const f of [...listeners]) f();
    return out;
  },
  async action(ref: FunctionReference<'action'>, args: Record<string, unknown> = {}) {
    const name = getFunctionName(ref);
    if (name.startsWith('localBrowser:')) return realBrowser(name === 'localBrowser:act' ? String(args.do) : undefined);
    if (!name.startsWith('localConnectors:')) throw new Error('The shell harness has no server.');
    if (name === 'localConnectors:set') connectors = connectors.map(c => c.id === args.id ? {...c, on: args.on === true} : c);
    const kind = q.get('connectors') ?? 'mac';
    return kind === 'none' ? null : kind === 'failed' ? 'failed' : {connectors, others: ['treg', 'ink-notes', 'claude.ai Microsoft 365']};
  },
  connectionState: () => ({hasInflightRequests: false, isWebSocketConnected: true}),
  subscribeToConnectionState: () => () => {},
} as unknown as ConvexReactClient;

// &realbrowser=unpaired|paired|working|paused|offline is what the companion says of the learner's own browser
// (localBrowser.ts); left out, there is no companion. The buttons work: a code is made, Stop pauses, Resume resumes.
let realCode: string | undefined, realPaused = q.get('realbrowser') === 'paused', realGone = false;
function realBrowser(act?: string) {
  const kind = q.get('realbrowser');
  if (!kind) return null;
  if (act === 'pair') realCode = 'K7QM-3XWD';
  if (act === 'stop') realPaused = true;
  if (act === 'resume') realPaused = false;
  if (act === 'unpair') realGone = true;
  const paired = kind !== 'unpaired' && !realGone, working = kind === 'working' && !realPaused, now = Date.now();
  return {
    paired, connected: paired && kind !== 'offline', browser: paired ? {name: 'Google Chrome', version: '157'} : null, pairedAt: now - 86_400_000,
    paused: paired && realPaused, pausedBy: paired && realPaused ? 'app' : null,
    tabs: working ? [{id: 11, url: 'https://canvas.school.edu/courses/1042/modules', title: 'Modules: International Business', busy: false}, {id: 12, url: 'https://canvas.school.edu/courses/1042/pages/week-3-trade-theory', title: 'Week 3: Trade theory', busy: true}] : [],
    pending: working ? [{site: 'library.school.edu', kind: 'site'}] : [], sites: paired ? ['canvas.school.edu'] : [],
    log: kind === 'working' ? [
      {at: now - 95_000, verb: 'open', where: 'canvas.school.edu/courses/1042/modules', outcome: 'ok'},
      {at: now - 93_000, verb: 'read', where: 'canvas.school.edu/courses/1042/modules', outcome: 'ok'},
      {at: now - 60_000, verb: 'open', where: 'canvas.school.edu/courses/1042/quizzes/5521/take', outcome: 'graded', note: 'a quiz'},
      {at: now - 41_000, verb: 'open', where: 'canvas.school.edu/courses/1042/pages/week-3-trade-theory', outcome: 'ok'},
      {at: now - 40_000, verb: 'read', where: 'canvas.school.edu/courses/1042/pages/week-3-trade-theory', outcome: 'ok'},
      {at: now - 12_000, verb: 'open', where: 'library.school.edu/reserves/econ101', outcome: 'needs_permission'},
    ] : [],
    last: kind === 'working' ? {title: 'Week 3: Trade theory', url: 'https://canvas.school.edu/courses/1042/pages/week-3-trade-theory', at: now - 40_000} : null,
    extensionDir: '/Users/ada/playground/extension', ...(!paired && realCode && {code: realCode, expires: now + 300_000}),
  };
}

// the tutor's set_plan, by hand: the same check, written to the same holder
function setPlan(boardId: string, raw: unknown) {
  const b = boards.find(x => x._id === boardId), plan = cleanPlan(raw);
  if (!b || 'error' in plan) return plan;
  const home = holder(b);
  (home === b ? patchBoard : patchGroup)(home._id, {plan});
  version++;
  for (const f of [...listeners]) f();
  return plan;
}
const pgHarness: {setPlan: typeof setPlan; sentTest?: unknown; [more: string]: unknown} = {setPlan, paperFails: (n: number) => { paper.fails = n; }, paperAsked: () => paper.asked.length, paperLog: () => paper.asked, throwOn: (at: string | null) => { trip.at = at; }};
(window as unknown as {pgHarness: object}).pgHarness = pgHarness;

if (q.has('nokey')) localStorage.removeItem('pg.keys.u1');
else if (q.has('session') || SKETCH) localStorage.setItem('pg.keys.u1', JSON.stringify({provider: 'claude', keys: {claude: 'local'}, models: {}}));
else localStorage.setItem('pg.keys.u1', JSON.stringify({provider: 'openrouter', keys: {openrouter: 'harness'}, models: {}}));
setKeyOwner('u1');
const realFetch = window.fetch.bind(window);
// the stand-in tutor's answer to the newest message, as the local session's stream would carry it
function tutorSays(msgs: {who: string; text: string; images?: string[]}[]): string {
  const last = msgs.filter(m => m.who === 'me').at(-1), said = (last?.text ?? '').toLowerCase();
  const line = (spec: unknown, replace = false) => `<pg-action>${JSON.stringify({do: 'draw_sketch', spec, replace})}</pg-action>`;
  const name = Object.keys(FIXTURES).find(k => said.includes(k));
  if (last?.images?.length) return `I can see ${last.images.length} picture${last.images.length === 1 ? '' : 's'} with your message.`;
  if (name) return `I drew it on the sketch.\n\n${line(FIXTURES[name].spec, said.includes('redo'))}\n\n${FIXTURES[name].name}: start at the top.`;
  return 'The stand-in tutor only draws: say "draw tree" or "redo market".';
}
const dataUrl = (b: Blob) => new Promise<string>(r => { const f = new FileReader(); f.onload = () => r(f.result as string); f.readAsDataURL(b); });
window.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (PAPER && url === STUB_PDF) return paperAnswer(input instanceof Request ? {method: input.method, headers: input.headers} : init);
  if (url.endsWith('/ai/chat')) {
    const asked = JSON.parse(String(init?.body)) as {panelId: string; msgs: {who: string; text: string; images?: string[]}[]};
    const sent = asked.msgs.at(-1)?.text ?? '';
    // the server stores the thread with its answer, which is what lets the chat settle (Board.tsx settle)
    const store = (answer: string) => {
      const row = [...panels.values()].flatMap(b => b.panes).find(x => x.panelId === asked.panelId);
      if (!row) return;
      row.msgs = [...((row.msgs as Row[] | undefined) ?? []), {_id: '', id: `a${++made}`, who: 'ai', text: answer, at: Date.now()}];
      version++;
      for (const f of [...listeners]) f();
    };
    console.info('[shell harness] the tutor was sent', sent);
    await new Promise(r => setTimeout(r, 400));  // a real answer never lands before the chat has drawn the question
    // &session: a tutor with whiteboard tools. It asks one question of its own once the first answers are in, asks for the
    // test once that is answered, and offers a test on the conversation when told "test me".
    const act = (a: object) => `<pg-action>${JSON.stringify(a)}</pg-action>`;
    const tooled = !q.has('session') ? null
      : /^\[The learner answered[^\n]*\n(?:.*\n)*?Section \(/.test(sent) || sent.includes('changed an answer') ? `Saved the official practice test and the format page.\n${act({do: 'build_test', title: 'ACT Math', goal: 'The ACT, in 1 to 2 weeks', parts: 'both', mode: 'easy'})}`
      : sent.startsWith('[The learner answered') ? `The ACT has four sections, and an optional essay.\n${act({do: 'ask', questions: [{id: 'section', header: 'Section', prompt: 'Which part of the ACT?', options: [{label: 'English'}, {label: 'Math'}, {label: 'Reading'}, {label: 'Science'}, {label: 'All of it', preset: true}], skip: true}]})}`
      : /test me/i.test(sent) ? `Here is a test on what we covered.\n${act({do: 'make_test', source: 'whiteboard', asked: true})}`
      // the tutor's own idea, offered far too soon: the whiteboard drops it (offer.ts)
      : /what is a latent/i.test(sent) ? `A latent is the compressed code the encoder writes for one frame.\n${act({do: 'make_test', source: 'whiteboard', asked: false})}` : null;
    const said = SKETCH ? tutorSays(asked.msgs) : tooled ?? `The harness has no tutor. This is what it would have been sent:\n\n${sent}`;
    if (!q.has('slow')) { setTimeout(() => store(said), 300); return new Response(`${JSON.stringify({delta: said})}\n${JSON.stringify({done: true})}\n`); }
    const words = said.split(/(?<= )/), enc = new TextEncoder();
    return new Response(new ReadableStream({async start(c) {
      let out = '';
      for (const w of words) { if (init?.signal?.aborted) break; out += w; c.enqueue(enc.encode(`${JSON.stringify({delta: w})}\n`)); await new Promise(r => setTimeout(r, 450)); }
      store(out);
      c.enqueue(enc.encode(`${JSON.stringify({done: true})}\n`)); c.close();
    }}));
  }
  // (with &sketch a stored file is kept as its own bytes, so it outlives a reload, and a sketch's image is fetched back by its address)
  if (url === UPLOAD) { const id = `s${++made}`; stored.set(id, SKETCH ? await dataUrl(init!.body as Blob) : URL.createObjectURL(init!.body as Blob)); keep(); return Response.json({storageId: id}); }
  if (url.startsWith(FILE)) { const hit = stored.get(url.slice(FILE.length)); return hit ? realFetch(hit) : new Response(null, {status: 404}); }
  if (url.endsWith('/ai/intent') && q.has('stall')) return new Promise<Response>(() => {});
  if (url.endsWith('/ai/intent')) return Response.json({intent: q.has('offer') ? {kind: 'youtube', title: 'Tariffs, explained', url: 'https://youtu.be/dQw4w9WgXcQ'} : null});
  if (url.endsWith('/ai/test')) { pgHarness.sentTest = JSON.parse(String(init?.body)); await new Promise(r => setTimeout(r, 300)); return Response.json({id: 't1', title: 'Harness test', lessons: 3}); }
  if (url.endsWith('/ai/title')) return Response.json({title: 'Harness chat'});
  return realFetch(input, init);
};

createRoot(document.getElementById('root')!).render(<LastBoundary what="app" fallback={() => <AppProblem />}><ConvexProvider client={client}><App firstBoard={false} /></ConvexProvider></LastBoundary>);

const steps = (q.get('do') ?? '').split('|').filter(Boolean);
(async () => {
  for (const sel of steps) {
    await new Promise(r => setTimeout(r, 350));
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) { console.error('[shell harness] nothing matches', sel); document.title = `MISSING ${sel}`; return; }
    el.click();
  }
  await new Promise(r => setTimeout(r, 500));
  document.documentElement.dataset.ready = '1';
})();
