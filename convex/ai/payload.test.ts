// What one tutor turn sends the model on the local Claude bridge, rendered whole for four kinds of chat: the rules
// (the board's own, from Convex, inside the bridge's session rules), the tool list the board's MCP server offers, and
// the turn itself (the text the bridge hands claude for the newest message). The tests hold the facts each kind must
// reach the tutor, wherever in the payload they sit.
// PAYLOAD_DUMP=<dir> also writes each payload to <dir>/<kind>.{system,turn}.txt and <kind>.tools.json, for diffing.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import * as core from './core';
import {boardNotes, memoryNotes, nowNotes, type BesidePanel, type Idea, type MapView, type Sitting} from './boardContext';
import type {LearnMap} from '../../src/proto/shell/map';
import {toPrompt, withBrowser, withoutNow} from '../../local/claude-bridge.mjs';
import {boardSystem} from '../../local/claude-sessions.mjs';
import {answer, toolsFor} from '../../local/board-tools.mjs';
import {withVscode} from '../../local/vscode-look.mjs';

const chapters = [{t: 0, title: 'Why predict the world'}, {t: 300, title: 'Latent dynamics'}, {t: 540, title: 'Planning in the model'}];
const map: LearnMap = {goal: 'Understand world models well enough to judge a startup', why: 'my mom\'s fund', budget: '3 hours', log: 'Read the survey; next is the JEPA paper', seq: 12, at: 1,
  nodes: Array.from({length: 12}, (_, i) => ({id: `n${i + 1}`, text: `Line ${i + 1} on world models`, state: i < 4 ? 'done' as const : 'open' as const,
    ...(i % 3 === 0 && {url: `https://arxiv.org/abs/2401.0000${i}`}), ...(i < 4 && {verdict: `verdict ${i + 1}`})}))};
// captions every 5 s from 5:00 to 7:00, as convex/captions.ts keeps them
const cues = Array.from({length: 25}, (_, i) => ({t: 300 + i * 5, text: `caption line at second ${300 + i * 5}`}));
const video = (now: number, spent: number): BesidePanel => ({type: 'youtube', src: 'abcdefghijk', title: 'World models, a lecture', at: 120, chapters, now, spent, heard: {cues, auto: true}});
// what the learner did in the channel of line n5, as convex/maps.ts sittingOf reads it
const T0 = 1_700_000_000_000;
const sittings: Sitting[] = [{id: 'n5', text: 'Line 5 on world models', state: 'open', sources: [{kind: 'video', title: 'A JEPA talk', now: 724, spent: 718}],
  asked: ['wait what is a latent?', 'is JEPA generative'], last: T0, digest: '## Where we left off\nWorking on: latents'}];
const paper: BesidePanel = {type: 'doc', src: 'https://arxiv.org/pdf/2401.00003', title: 'A JEPA paper', now: 4, spent: 200};

// desktop: the desktop app (and so the Browser panel) is running on the Mac
type Kind = {name: string; ctx: Omit<core.ChatContext, 'graph'>; msgs: core.ChatMsg[]; facts: string[]; desktop?: boolean};
// clock: the time of the turn, which moves between turns
// memory: what the memory extractor and the channels rewrite when the learner leaves (boardContext.ts memoryNotes)
type Memory = {learnerMd: string; digestMd: string; ideas: Idea[]};
const MEMORY: Memory = {learnerMd: '- Likes worked numbers before formulas', digestMd: 'Left off at latent dynamics.', ideas: [{name: 'Latent state', hold: 'seen'}]};
const ctxOf = (panels: BesidePanel[], view?: MapView, extra: Partial<core.ChatContext> = {}, clock = T0 + 600_000, memory: Memory = MEMORY): Omit<core.ChatContext, 'graph'> => ({
  kind: 'wander', boardMd: boardNotes(undefined, panels, undefined, view), nowMd: nowNotes(panels, view, clock), memoryMd: memoryNotes({...memory, map: view}),
  ...(view && {role: view.role, mapped: view.role === 'main' && !!view.map}), ...extra});
const thread = (last: string): core.ChatMsg[] => [{who: 'me', text: 'hi'}, {who: 'ai', text: '<plan>\nGreeting\n- say hi\n</plan>\nHello.'}, {who: 'me', text: last}];

export const KINDS = (videoAt = 365, spent = 300, clock = T0 + 600_000): Kind[] => [
  {name: 'fresh-main', ctx: ctxOf([], {role: 'main', map: null}), msgs: [{who: 'me', text: 'I want to learn about world models'}],
    facts: ['has no Map yet', 'Likes worked numbers before formulas', 'I want to learn about world models']},
  {name: 'main-map', ctx: ctxOf([paper], {role: 'main', map, sittings}, {}, clock), msgs: thread('I have only 2 hours now'),
    facts: [...map.nodes.map(n => n.text), map.goal, 'Time they have: 3 hours', 'Last sitting: Read the survey', 'You are here: next is [n7]', 'A JEPA paper',
      'page 4 in view', 'been reading it for about 3 min', 'so they have had this source', 'I have only 2 hours now',
      'What the learner did in the channels opened from this map', 'Video "A JEPA talk": played 12 min, stopped at 12:04', 'They asked 2 questions there', '"is JEPA generative"',
      'Where that channel left off: Working on: latents', '[n5] 10 min ago']},
  {name: 'channel-video', ctx: ctxOf([video(videoAt, spent)], {role: 'channel', head: 'World models', map, on: {id: 'n2', text: 'Line 2 on world models', path: []}}), msgs: thread('what does he mean here?'),
    facts: ['a channel of the learner\'s main session "World models"', 'the map\'s line "Line 2 on world models"', 'you are on that line', 'World models, a lecture', 'opened at 2:00',
      '5:00 Latent dynamics', '9:00 Planning in the model', 'at 6:05 now', 'in the chapter "Latent dynamics" (5:00 to 9:00)', 'played about 5 min', 'so they have had this source', 'what does he mean here?',
      'What the captions say around 6:05 (YouTube\'s automatic captions', '[6:05] caption line at second 365']},
  {name: 'builder', ctx: ctxOf([{type: 'web', src: 'https://canvas.example.edu/courses/1'}], undefined, {builder: {school: 'https://canvas.example.edu', sources: [{title: 'Week 3 slides', kind: 'material', words: 900}]}}),
    msgs: [{who: 'me', text: 'Midterm for ECON 101, from my Canvas'}], desktop: true,
    facts: ['This chat makes a test', 'https://canvas.example.edu', 'Week 3 slides', 'You can see and use it: browser_read', 'Midterm for ECON 101']},
];

/** One turn as the bridge would hand it to claude: the system prompt, the newest message, and the tools listed. */
export async function payload(k: Kind) {
  const instructions = core.chatInstructions({...k.ctx, graph: false});
  const messages = core.withNow(core.toMessages(k.msgs), core.turnHead(k.ctx));  // as routes.ts /ai/chat builds them
  // the shape the AI SDK sends the bridge: the instructions as the system message, then the thread
  const body = [{role: 'system', content: instructions}, ...messages.map(m => ({role: m.role, content: typeof m.content === 'string' ? m.content : (m.content as {type: string; text?: string}[]).map(p => p.text ?? '').join('')}))];
  const {system} = toPrompt(body);
  const users = body.filter(m => m.role === 'user').map(m => m.content as string);
  // as the bridge decides them (claude-bridge.mjs): the chat's kind from the backend, and whether the desktop app runs
  const names = toolsFor({kind: core.chatKind(k.ctx), desktop: !!k.desktop}).map(t => t.name).join(',');
  const listed = await answer({jsonrpc: '2.0', id: 1, method: 'tools/list'}, {env: {PG_TOOLS: names}});
  const tools = (listed && 'result' in listed ? listed.result.tools : []) as {name: string}[];
  return {system: boardSystem(k.desktop ? withBrowser(withVscode(system)) : withVscode(system), '', ''), turn: users.at(-1)!, tools};
}

for (const k of KINDS()) test(`${k.name}: every fact the tutor needs reaches it`, async () => {
  const p = await payload(k), all = `${p.system}\n${p.turn}`;
  for (const f of k.facts) assert.ok(all.includes(f), `${k.name} lost "${f}"`);
  if (process.env.PAYLOAD_DUMP) {
    mkdirSync(process.env.PAYLOAD_DUMP, {recursive: true});
    writeFileSync(join(process.env.PAYLOAD_DUMP, `${k.name}.system.txt`), p.system);
    writeFileSync(join(process.env.PAYLOAD_DUMP, `${k.name}.turn.txt`), p.turn);
    writeFileSync(join(process.env.PAYLOAD_DUMP, `${k.name}.tools.json`), JSON.stringify(p.tools));
  }
});

test('a playing video and a moving clock change only the turn: the rules and the tool list stay byte for byte the same', async () => {
  // ten seconds of video, and on the main session an hour more since the learner was last in the channel
  for (const name of ['channel-video', 'main-map']) {
    const before = await payload(KINDS(365, 300).find(k => k.name === name)!), after = await payload(KINDS(375, 310, T0 + 3_600_000 * 2).find(k => k.name === name)!);
    assert.equal(after.system, before.system, `${name}: the rules changed`);
    assert.deepEqual(after.tools, before.tools);
  }
  const a = await payload(KINDS(365, 300)[2]), b = await payload(KINDS(375, 310)[2]);
  assert.match(a.turn, /at 6:05 now[\s\S]*What the captions say around 6:05[\s\S]*\[6:05\] caption line at second 365/);
  assert.match(b.turn, /at 6:15 now[\s\S]*What the captions say around 6:15[\s\S]*\[6:15\] caption line at second 375/);
  assert.doesNotMatch(a.system, /caption line|6:05/);
  // the channel's activity is in the memory block of the turn, and when they were last there in its <now> block
  const m1 = await payload(KINDS()[1]), m2 = await payload(KINDS(365, 300, T0 + 3_600_000 * 2)[1]);
  assert.match(m1.turn, /<memory>[\s\S]*stopped at 12:04[\s\S]*<\/memory>/);
  assert.doesNotMatch(m1.system, /stopped at 12:04/);
  assert.doesNotMatch(m1.system, /\d+ (min|h|days) ago|just now/);
  assert.match(m1.turn, /^<now>\n[\s\S]*\[n5\] 10 min ago\.\n<\/now>\n\n<memory>\n[\s\S]*\n<\/memory>\n\nI have only 2 hours now$/);
  assert.match(m2.turn, /\[n5\] 2 h ago/);
});

test('a channel\'s memory holds no log the app writes from that channel\'s own activity, which moves with every save', async () => {
  const at = (log: string) => payload({...KINDS()[2], ctx: ctxOf([video(365, 300)], {role: 'channel', head: 'World models', map: {...map, log}, on: {id: 'n2', text: 'Line 2 on world models', path: []}})});
  const a = await at('In "Line 2 on world models": watched 5 min, stopped at 6:05; asked 1 question'), b = await at('In "Line 2 on world models": watched 5 min, stopped at 6:15; asked 2 questions');
  assert.equal(a.system, b.system);
  assert.equal(memoryOf(a.turn), memoryOf(b.turn), 'the memory block the bridge compares stays the same');
  assert.doesNotMatch(a.turn, /stopped at 6:05; asked/);
  // the tutor's own log stays
  assert.match((await at('Read the survey; next is the JEPA paper')).turn, /Last sitting: Read the survey/);
});

const memoryOf = (turn: string) => turn.match(/<memory>\n[\s\S]*?\n<\/memory>/)?.[0] ?? '';

test('leaving and coming back changes only the turn\'s memory block: the rules stay byte for byte the same, on a main session and in a channel', async () => {
  // what a leave rewrites: the digest, the ideas, learner.md, what was done in a channel, the map's log and a line finished there
  const after: Memory = {learnerMd: '- Likes worked numbers before formulas\n- Prefers short videos', digestMd: '## Where we left off\nWorking on: latents\nNext step: the JEPA paper',
    ideas: [{name: 'Latent state', hold: 'yours', words: 'a squeezed summary of the frame'}, {name: 'JEPA', hold: 'seen'}]};
  const moved: LearnMap = {...map, log: 'In "Line 5 on world models": watched 12 min, stopped at 12:04; asked 2 questions', nodes: map.nodes.map(n => n.id === 'n5' ? {...n, state: 'done' as const, verdict: 'ok'} : n)};
  const sat: Sitting[] = [{...sittings[0], asked: [...sittings[0].asked, 'and the decoder?'], digest: after.digestMd}];
  const kinds = (memory: Memory, m: LearnMap, s: Sitting[]) => [
    {...KINDS()[1], ctx: ctxOf([paper], {role: 'main', map: m, sittings: s}, {}, T0 + 600_000, memory)},
    {...KINDS()[2], ctx: ctxOf([video(365, 300)], {role: 'channel', head: 'World models', map: m, on: {id: 'n2', text: 'Line 2 on world models', path: []}}, {}, T0 + 600_000, memory)},
  ];
  const [mainBefore, chanBefore] = await Promise.all(kinds(MEMORY, map, sittings).map(payload));
  const [mainAfter, chanAfter] = await Promise.all(kinds(after, moved, sat).map(payload));
  assert.equal(mainAfter.system, mainBefore.system, 'main session: the rules changed on return');
  assert.equal(chanAfter.system, chanBefore.system, 'channel: the rules changed on return');
  for (const p of [mainAfter, chanAfter]) {
    assert.match(memoryOf(p.turn), /Prefers short videos[\s\S]*Next step: the JEPA paper/);
    assert.match(memoryOf(p.turn), /a squeezed summary of the frame/);
    assert.doesNotMatch(p.system, /Prefers short videos|Next step: the JEPA paper|squeezed summary|Latent state/);
  }
  assert.match(memoryOf(mainAfter.turn), /and the decoder\?/);
  assert.notEqual(memoryOf(mainAfter.turn), memoryOf(mainBefore.turn));
});

test('the bridge matches a thread to its session on the learner\'s own words, without the turn\'s <now> block', async () => {
  const p = await payload(KINDS()[2]);
  assert.ok(p.turn.startsWith('<now>\n'));
  assert.equal(withoutNow(p.turn), 'what does he mean here?');
  assert.equal(withoutNow('<now>\nnot a block'), '<now>\nnot a block');
});

test('the hosted path sends the same order: the rules as the system prompt, unchanged by a playing video, and where the learner is in the newest message', async () => {
  const { MockLanguageModelV4 } = await import('ai/test');
  const prompts: unknown[] = [];
  const model = new MockLanguageModelV4({doStream: async ({prompt}) => {
    prompts.push(prompt);
    return {stream: new ReadableStream({start(c) {
      c.enqueue({type: 'text-start', id: 't'}); c.enqueue({type: 'text-delta', id: 't', delta: 'ok'}); c.enqueue({type: 'text-end', id: 't'});
      c.enqueue({type: 'finish', finishReason: {unified: 'stop', raw: undefined}, usage: {inputTokens: {total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined}, outputTokens: {total: 1, text: 1, reasoning: undefined}}});
      c.close();
    }})};
  }});
  for (const [at, spent] of [[365, 300], [375, 310]]) {
    const k = KINDS(at, spent)[2];
    // as routes.ts /ai/chat calls it
    await new Response(core.chatStream({model, instructions: core.chatInstructions({...k.ctx, graph: false}), messages: core.withNow(core.toMessages(k.msgs), core.turnHead(k.ctx)),
      onEnd: async () => 'id', describe: () => ({message: 'x'})})).text();
  }
  type Msg = {role: string; content: string | {type: string; text?: string}[]};
  const [a, b] = prompts as Msg[][];
  assert.equal(a[0].role, 'system');
  assert.equal(a[0].content, b[0].content);
  const last = (p: Msg[]) => (p.at(-1)!.content as {text: string}[]).map(x => x.text).join('');
  assert.match(last(a), /^<now>\n[\s\S]*at 6:05 now[\s\S]*<\/now>\n\n<memory>\n[\s\S]*<\/memory>\n\nwhat does he mean here\?$/);
  assert.match(last(b), /at 6:15 now/);
  // earlier turns carry no block: the app never stores one
  assert.ok(a.slice(1, -1).every(m => !JSON.stringify(m.content).includes('<now>')));
});

test('withNow leaves a thread with nothing to add alone, and puts the block before pictures that have no words', () => {
  const msgs = core.toMessages([{who: 'me', text: 'hi'}]);
  assert.equal(core.withNow(msgs, ''), msgs);
  const pic = core.withNow([{role: 'user', content: [{type: 'image', image: new Uint8Array([1]), mediaType: 'image/png'}]}], '<now>\nx\n</now>');
  assert.deepEqual((pic[0].content as {type: string}[]).map(p => p.type), ['text', 'image']);
});

test('each chat kind is offered the tools it can use, and every tool its rules name', async () => {
  const want: Record<string, string[]> = {
    'fresh-main': ['set_map', 'find_reading', 'open_video', 'seek_video', 'show_images', 'draw_sketch', 'make_test'],
    'main-map': ['set_map', 'find_reading', 'open_page'],
    'channel-video': ['seek_video', 'find_reading', 'open_video', 'finish_line'],
    builder: ['save_source', 'make_test_from_sources', 'ask_learner', 'browser_read', 'browser_open', 'browser_click', 'browser_type'],
  };
  const never: Record<string, string[]> = {'fresh-main': ['save_source', 'browser_read', 'finish_line'], 'main-map': ['make_test_from_sources', 'finish_line'], 'channel-video': ['set_map', 'save_source', 'browser_open', 'set_plan'], builder: ['set_map', 'find_reading', 'finish_line']};
  for (const k of KINDS()) {
    const p = await payload(k), names = p.tools.map(t => t.name);
    for (const n of want[k.name]) assert.ok(names.includes(n), `${k.name} lacks ${n}`);
    for (const n of never[k.name]) assert.ok(!names.includes(n), `${k.name} has ${n}`);
    // a tool the rules tell the tutor to call by name is one it has
    for (const n of ['set_map', 'save_source', 'make_test_from_sources', 'browser_read', 'find_reading', 'finish_line']) {
      // ("written with set_map on their main session" tells a channel where the Map is written, not to write it)
      const told = new RegExp(`(call|calls|with|use) ${n}\\b(?! on their main session)`).test(p.system);
      if (told && !names.includes(n)) assert.fail(`${k.name}: the rules tell the tutor to use ${n}, which it lacks`);
    }
  }
});

test('the route names the chat\'s kind to the bridge in a header', async () => {
  const { MockLanguageModelV4 } = await import('ai/test');
  let seen: Record<string, string | undefined> | undefined;
  const model = new MockLanguageModelV4({doStream: async ({headers}) => {
    seen = headers;
    return {stream: new ReadableStream({start(c) { c.enqueue({type: 'text-start', id: 't'}); c.enqueue({type: 'text-delta', id: 't', delta: 'ok'}); c.enqueue({type: 'text-end', id: 't'}); c.close(); }})};
  }});
  await new Response(core.chatStream({model, instructions: 'x', messages: [{role: 'user', content: 'hi'}], headers: {'x-pg-chat': core.chatKind({role: 'channel'})}, onEnd: async () => 'id', describe: () => ({message: 'x'})})).text();
  assert.equal(seen?.['x-pg-chat'], 'channel');
  assert.deepEqual(KINDS().map(k => core.chatKind(k.ctx)), ['main', 'main', 'channel', 'builder']);
  assert.equal(core.chatKind({}), 'plain');
});

test('a main session with no map is never told it is a map page or how to put a source on a map; with a map it is', async () => {
  const [fresh, mapped] = await Promise.all([payload(KINDS()[0]), payload(KINDS()[1])]);
  assert.doesNotMatch(fresh.system, /Want these on your map|### The map page/);
  assert.match(fresh.system, /never offer to add a link or a source to their map/);
  assert.match(mapped.system, /### The map page\n\nThis main session has a map, so this whiteboard is the map page/);
  assert.match(mapped.system, /Every source opens in a channel/);
  assert.doesNotMatch((await payload(KINDS()[2])).system, /### The map page/);
});
