// The chat box's slash commands: "/" opens a menu above the composer. A command is an action of the app (clear, model, map)
// or a skill: a named prompt the tutor runs here (test, explain-back, brief). What is typed is never itself sent. Text that starts with a slash and is no command
// ("/usr/bin/env is what?", "/model is a word I keep seeing") matches nothing here, so it goes out as an ordinary message.

import {offerOf, type Docked} from './asks';

export type Effort = 'low' | 'medium' | 'high';
export const EFFORTS: Effort[] = ['low', 'medium', 'high'];

/** Where the chat is, which decides what a skill checks or sums up.
 *  map: a main session's Map page, with the lines finished so far. source: a whiteboard with something open beside the
 *  chat (a channel's video, paper or page). chat: a chat with nothing beside it. */
export type Place =
  | {kind: 'map'; goal: string; done: {text: string; verdict?: string}[]; open: number}
  | {kind: 'source'; what: 'video' | 'paper' | 'page'; title: string; sources: number}   // sources: the papers and videos open here
  | {kind: 'chat'};

/** What running a skill comes to. tell: one message to the tutor, written by the app (the thread shows `shows`, the
 *  tutor reads `tell`). say: one line above the box and no turn, when there is nothing to work from yet. app: something
 *  the whiteboard does itself: its brief, or a check of ideas from his ledger (checks.ts), which needs the ledger read first. */
export type Turn = {tell: string} | {say: string} | {app: 'brief'} | {app: 'check'};

/** One command. It is either an action of the app (`act`, carried out in Board.tsx runItem) or a skill: a named prompt
 *  the tutor runs in this chat, shaped by where the chat is. Adding a skill is one entry in SKILLS below.
 *  hint: one line in the menu, what it does and when. takes: what may follow the name. */
type AppAct = 'clear' | 'model' | 'effort' | 'context' | 'retry' | 'help' | 'map';
type Skill = {id: string; takes?: string; hint: (p: Place) => string; turn: (p: Place, s: Scene) => Turn};
type Command = {id: string; hint: string | ((s: Scene) => string); takes?: string; act: AppAct} | Skill;

/** Where this chat sits on a map, which decides what /map does and says. main: a whiteboard that can hold a map
 *  (mapped: it has one). channel: a whiteboard opened under a main session (line: the line of the map it was opened for,
 *  under: the headings above that line). project: a project's own channel, whose steps are lines of the map. none: a
 *  test's chat or a course's whiteboard, which have no map. */
export type Seat =
  | {at: 'main'; mapped: boolean}
  | {at: 'channel'; head: {id: string; title: string}; line?: string; under?: string[]; cut?: boolean}
  | {at: 'project'; head: {id: string; title: string}; title: string; steps: number}
  | {at: 'none'};

const MAP_HINT = (s: Scene) => s.seat.at === 'main' ? (s.seat.mapped ? 'Change your map: add, cut, shorten or reorder' : 'Start a map: the tutor asks what you want, then drafts it')
  : s.seat.at === 'channel' ? 'See where this channel sits on your map, and go there'
  : s.seat.at === 'project' ? 'Show this project\'s steps, or change them' : 'A map lives on a whiteboard of its own';

/** What /map comes to here. tell: one message to the tutor, written by the app. dock: a card on the chat box, with no
 *  tutor turn. say: one line above the box. show: the map beside this chat comes back on screen first. */
export type MapRun = ({tell: string} | {dock: Docked} | {say: string}) & {show?: true};
const short = (t: string, max = 70) => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);
export function mapRun(s: Scene): MapRun {
  const seat = s.seat;
  if (seat.at === 'none') return {say: 'A map lives on a whiteboard of its own. Open one and run /map there.'};
  if (seat.at === 'main') return seat.mapped
    ? {show: true, dock: offerOf({id: 'map-change', why: 'act', header: 'Map', prompt: 'What do you want to change on your map?', no: 'Nothing', options: [
        {label: 'Add something', hint: 'A topic, a source or a link', act: {do: 'type', hint: 'What should go on your map?'}},
        {label: 'Make it shorter', act: {do: 'tell', text: 'Make my map shorter: keep what matters most for my goal.'}},
        {label: 'Change the order', act: {do: 'type', hint: 'Which lines should move, and where?'}}]})}
    : {tell: `[The learner ran /map: they want a map for what they are working on in this chat. ${s.hasThread
        ? 'Take what they want to learn from this chat and follow the rules for the opening while there is no map: ask what you still need in one ask_learner call ("no" as "Skip, just draft it") and end the answer there.'
        : 'They have not said what they want to learn yet. Write one short line saying you will draft a map with them, then ask with ask_learner: one typed question, header "Topic", prompt "What do you want to learn?". End the answer there.'} Never write a question in the answer itself.]`};
  if (seat.at === 'channel') {
    const on = seat.under?.length ? `, under "${short(seat.under[seat.under.length - 1], 50)}"` : '';
    const prompt = !seat.line ? `This channel is under "${short(seat.head.title)}", and is not a line on its map.`
      : seat.cut ? `"${short(seat.line)}" was cut from your map. Go to the map?` : `"${short(seat.line)}" is a line on your map${on}. Go to it there?`;
    return {dock: offerOf({id: 'map-where', why: 'act', header: 'Map', prompt, no: 'Stay here', options: [{label: 'Go to the map', hint: short(seat.head.title, 60), act: {do: 'go', boardId: seat.head.id}}]})};
  }
  if (!seat.steps) return {show: true, tell: `[The learner ran /map in this project, "${seat.title}". It has no steps yet. Draft them, by the rules for a project.]`};
  return {show: true, dock: offerOf({id: 'map-steps', why: 'act', header: 'Steps', prompt: 'What do you want to change in the steps?', no: 'Nothing', options: [
    {label: 'Add a step', act: {do: 'type', hint: 'What is the step?'}},
    {label: 'Redo the steps', hint: 'What you finished stays', act: {do: 'tell', text: 'Redraft the steps of this project. Keep what I finished.'}},
    {label: 'Go to the main map', hint: short(seat.head.title, 60), act: {do: 'go', boardId: seat.head.id}}]})};
}
export type CommandId = AppAct;

const covered = (p: Place) => p.kind === 'map' ? 'the lines you finished' : p.kind === 'source' ? `this ${p.what}` : 'this chat';
// what the tutor is told the check or the summary is on
const ground = (p: Place) => p.kind === 'map'
  ? `the lines of their map they have finished (goal: "${p.goal}"):\n${p.done.map(d => `- "${d.text}"${d.verdict ? ` (their own line on it: "${d.verdict}")` : ''}`).join('\n')}\nNothing from lines they have not finished.`
  : p.kind === 'source' ? `the ${p.what} open beside this chat, "${p.title}", and only as far as they have got in it (for a video, up to where they are now; for a paper or a page, what they have read or asked about here).`
  : 'what this chat has covered so far.';
// nothing to work from yet: one line, no turn
const nothingYet = (p: Place, s: Scene, id: string): string | null =>
  p.kind === 'map' && !p.done.length ? `Nothing on your map is finished yet. Finish a line, then /${id} has something to work from.`
  : p.kind === 'chat' && !s.hasThread ? `Nothing here yet for /${id} to work from. Ask or open something first.` : null;
/** The knowledge checks and the brief. Each is a skill: its prompt rides on one message, so the system prompt never changes. */
export const SKILLS: Skill[] = [
  // /test is a check from his ledger: five questions on ideas he met, the missed and the due first. Nothing to set up,
  // no clock, and he can skip, say "I don't know" or stop. What may follow it: a number, "all", or words (checks.ts testArgs).
  {id: 'test', takes: 'number | all | words', hint: p => `A test on ${covered(p)}, kept under Tests`, turn: () => ({app: 'check'})},
  {id: 'explain-back', hint: () => 'You explain one idea, the tutor corrects it',
    turn: (p, s) => { const none = nothingYet(p, s, 'explain-back'); return none ? {say: none} : {tell: `[The learner ran /explain-back. Pick the one idea that matters most in ${ground(p)}\nAsk them, in one line, to explain it in their own words as they would to a friend. No choices and no hints: they type it. When they answer, say in one line what they got right, then correct what is off or missing in two or three plain lines. Only if something important was wrong, ask them to say that part back once. Do not offer a test or open anything.]`}; }},
  {id: 'brief', hint: p => p.kind === 'map' ? 'A short brief of your map so far, in this chat' : p.kind === 'source' && p.sources < 2 ? `A short brief of this ${p.what}, in this chat` : 'A one-page brief of what you opened and asked here',
    // (the whiteboard's own brief sets sources against each other, so it needs two; one source is briefed in the chat)
    turn: p => p.kind === 'source' && p.sources < 2 ? {tell: `[The learner ran /brief. Write a short brief of ${ground(p)}\nFour short parts with a bold label each: what it is and who is speaking, the two or three ideas that matter for their goal, what to be skeptical of, and one open question to carry forward. Under 180 words, plain. Say in one line what the brief rests on if you have not read or heard the whole thing. Do not open anything or offer a test.]`}
      : p.kind !== 'map' ? {app: 'brief'}
      : !p.done.length ? {say: 'Nothing on your map is finished yet, so there is nothing to brief. Finish a line first.'}
      : {tell: `[The learner ran /brief on their map. Write a short brief of the map so far, here in the chat, from ${ground(p)}\n${p.open} ${p.open === 1 ? 'line is' : 'lines are'} still open. Give the goal in one line, then each finished line with the one idea it gave them (their own words where they left a line on it), then what is still open in one line and the one line to do next. Under 200 words, plain. Do not change the map and do not open anything.]`}},
];

export const COMMANDS: Command[] = [
  {id: 'map', act: 'map', hint: MAP_HINT},
  ...SKILLS,
  {id: 'clear', act: 'clear', hint: 'Clear this chat and start fresh'},
  // (no /model and no /effort: the app picks the model, src/lib/pickModel.ts)
  {id: 'context', act: 'context', hint: 'Tell the tutor your goal for this whiteboard'},
  {id: 'retry', act: 'retry', hint: 'Ask your last message again'},
  {id: 'help', act: 'help', hint: 'List these commands'},
];
const hintOf = (c: Command, s: Scene) => (typeof c.hint === 'string' ? c.hint : 'act' in c ? c.hint(s) : c.hint(s.place));
const runOf = (c: Command, arg?: string): Run => ('act' in c ? {do: c.act} : {do: 'skill', id: c.id, ...(arg && {arg})});

/** What a skill comes to in this chat right now. Null for a name that is no skill. */
export const turnOf = (id: string, s: Scene): Turn | null => SKILLS.find(k => k.id === id)?.turn(s.place, s) ?? null;
/** The commands worth naming in an empty chat: the map, the checks and the brief. */
export const STARTERS = ['map', 'explain-back', 'brief'];

export type ModelOption = {id: string; label: string};
/** What the chat is in right now: decides which commands show, which are held back, and what /model and /effort list. */
export type Scene = {
  streaming: boolean;        // an answer is being written
  hasThread: boolean;        // there is something to clear
  hasAsked: boolean;         // there is a learner message to ask again
  models: ModelOption[];     // the active provider's models; empty when the chat has no model to pick
  model: string;             // the id this chat answers on now
  defaultModel: string;      // the id from Settings
  canEffort: boolean;        // the provider takes a thinking effort
  effort: Effort | null;     // null: the provider's own default
  place: Place;              // where this chat is: what a skill works from
  seat: Seat;                // where it sits on a map: what /map does
};

export type Run =
  | {do: CommandId}                              // clear, context, retry, help, map; model and effort with no argument open their list
  | {do: 'skill'; id: string; arg?: string}      // a turn the tutor runs (turnOf); arg: what was typed after /test
  | {do: 'set-model'; id: string}
  | {do: 'set-effort'; effort: Effort | null};

export type Item = {key: string; label: string; hint: string; run: Run; disabled?: string; current?: boolean};

/** "/name" or "/name argument" on one line; null for anything else (a path, a second line, a slash further in). */
export function parseCommand(text: string): {name: string; arg: string | null} | null {
  const m = /^\/([a-z][a-z-]*|)(?:([ \t]+)(.*))?$/i.exec(text);
  if (!m) return null;
  return {name: m[1].toLowerCase(), arg: m[2] === undefined ? null : m[3].trim().toLowerCase()};
}

/** Runs when typed in full and is never listed: /test makes a kept test, which is asked for in words or from the plus. */
const QUIET = new Set(['test']);
const offered = (s: Scene): Command[] => COMMANDS.filter(c => (c.id !== 'model' || s.models.length > 0) && (c.id !== 'effort' || s.canEffort));

const held = (id: string, s: Scene): string | undefined =>
  SKILLS.some(k => k.id === id) || id === 'map' ? (s.streaming ? 'Wait for the answer, or stop it' : undefined)
  : id === 'clear' ? (s.streaming ? 'Wait for the answer, or stop it' : !s.hasThread ? 'Nothing to clear yet' : undefined)
  : id === 'retry' ? (s.streaming ? 'Wait for the answer, or stop it' : !s.hasAsked ? 'Nothing to ask again yet' : undefined)
  : undefined;

/** A model fits what was typed when that is the start of its label, of a word in its label, or of its id ("opus", "son", "claude-h"). */
export const fitsModel = (m: ModelOption, arg: string) => !arg
  || m.label.toLowerCase().startsWith(arg) || m.id.toLowerCase().startsWith(arg)
  || m.label.toLowerCase().split(/[\s/-]+/).some(w => w.startsWith(arg)) || m.id.toLowerCase().split(/[\s/:-]+/).some(w => w.startsWith(arg));

const modelItems = (s: Scene, arg: string): Item[] => s.models.filter(m => fitsModel(m, arg)).map(m => ({
  key: `model:${m.id}`, label: m.label, hint: m.id === s.defaultModel ? 'Your default' : '', run: {do: 'set-model', id: m.id}, current: m.id === s.model,
}));

const EFFORT_HINT: Record<Effort, string> = {low: 'Fastest answers', medium: 'A balance', high: 'Thinks longest'};
const effortItems = (s: Scene, arg: string): Item[] => [
  ...EFFORTS.map(e => ({key: `effort:${e}`, label: e[0].toUpperCase() + e.slice(1), hint: EFFORT_HINT[e], run: {do: 'set-effort', effort: e} as Run, current: s.effort === e})),
  {key: 'effort:default', label: 'Default', hint: 'Let the model decide', run: {do: 'set-effort', effort: null} as Run, current: s.effort === null},
].filter(i => !arg || i.label.toLowerCase().startsWith(arg));

/** The menu for what is typed: the commands a bare "/cl" could become, or the choices of "/model " and "/effort ".
 *  Empty when the text is no command, which closes the menu and leaves the text to be sent as a message. */
export function menuFor(text: string, s: Scene): Item[] {
  const p = parseCommand(text);
  if (!p) return [];
  const cmds = offered(s);
  if (p.arg === null) return cmds.filter(c => c.id.startsWith(p.name) && (!QUIET.has(c.id) || c.id === p.name)).map(c => ({key: c.id, label: `/${c.id}`, hint: hintOf(c, s), run: runOf(c), disabled: held(c.id, s)}));
  const cmd = cmds.find(c => c.id === p.name);
  if (!cmd) return [];
  if (cmd.id === 'model') return modelItems(s, p.arg);
  if (cmd.id === 'effort') return effortItems(s, p.arg);
  // a skill that takes something (/test 10, /test decoherence): one row, which runs it with what was typed
  if (!('act' in cmd) && cmd.takes && p.arg) return [{key: cmd.id, label: `/${cmd.id} ${p.arg}`, hint: hintOf(cmd, s), run: runOf(cmd, p.arg), disabled: held(cmd.id, s)}];
  // a command that takes nothing, with nothing after it but spaces
  return p.arg ? [] : [{key: cmd.id, label: `/${cmd.id}`, hint: hintOf(cmd, s), run: runOf(cmd), disabled: held(cmd.id, s)}];
}

/** What Enter does with a typed line when the menu is closed (dismissed with Escape): a whole command still runs and is
 *  not sent; anything short of one ("/cle", "/model zzz") is a message. */
export function exactCommand(text: string, s: Scene): Item | null {
  const p = parseCommand(text);
  if (!p) return null;
  if (!p.arg) {
    const cmd = offered(s).find(c => c.id === p.name);
    return cmd ? {key: cmd.id, label: `/${cmd.id}`, hint: hintOf(cmd, s), run: runOf(cmd), disabled: held(cmd.id, s)} : null;
  }
  const items = menuFor(text, s);
  return items.length === 1 ? items[0] : items.find(i => i.label.toLowerCase() === p.arg) ?? null;
}

/** The line /help shows. */
export const helpLines = (s: Scene) => offered(s).filter(c => !QUIET.has(c.id)).map(c => ({name: `/${c.id}${c.takes ? ` ${c.takes}` : ''}`, hint: hintOf(c, s)}));

/** Which row of the open list Enter would run: the one chosen with the arrows or the pointer, else the first that can
 *  run. On a bare "/" nothing is marked (-1) until one is chosen: the slash only opened the list, and Enter there must
 *  not start a test. peek: the list was opened by its button over a draft, which is an ask to pick. */
export const markedAt = (text: string, chosen: number | null, items: Item[], peek: boolean) =>
  chosen !== null ? Math.min(chosen, items.length - 1) : text.trim() === '/' && !peek ? -1 : Math.max(0, items.findIndex(i => !i.disabled));
/** The mark after an arrow key: down from nothing marked is the first row, up from it the last. */
export const stepMark = (at: number, by: 1 | -1, n: number) => (at < 0 ? (by > 0 ? 0 : n - 1) : (at + by + n) % n);
