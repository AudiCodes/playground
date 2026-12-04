import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MockLanguageModelV4} from 'ai/test';
import {cleanField, fieldKey, foldField, MAX_FIELDS, nextBatch, planSort, sameField, SORT_BATCH} from './memory/fields';
import {extractNodes, sortIdeas} from './memory/llm';

// the learner's memory as the sorter sees it, and a plan carried out on it the way convex/memory/sorter.ts does
type Store = {fields: {id: string; name: string}[]; nodes: {id: string; name: string; fieldIds?: string[]}[]};
const store = (names: string[], fields: string[] = []): Store =>
  ({fields: fields.map((name, i) => ({id: `f${i}`, name})), nodes: names.map((name, i) => ({id: `n${i}`, name}))});
function sort(s: Store, wants: {id: string; names: string[]}[]): number {
  const plan = planSort(s.fields, s.nodes, wants);
  const made = plan.create.map(name => { const f = {id: `f${s.fields.length}`, name}; s.fields.push(f); return f.id; });
  for (const x of plan.set) s.nodes.find(n => n.id === x.id)!.fieldIds = x.fields.map(f => typeof f === 'number' ? made[f] : f);
  return plan.set.length;
}
const named = (s: Store, id: string) => s.nodes.find(n => n.id === id)!.fieldIds?.map(f => s.fields.find(x => x.id === f)!.name);

test('a name the learner already has is reused, however it was spelled this time', () => {
  const s = store(['a', 'b', 'c', 'd'], ['World models', 'Robotics']);
  sort(s, [{id: 'n0', names: ['World models']}, {id: 'n1', names: ['world model']}, {id: 'n2', names: ['  WORLD-MODELS. ']}, {id: 'n3', names: ['robotics']}]);
  assert.deepEqual(s.fields.map(f => f.name), ['World models', 'Robotics'], 'no new subject was made');
  assert.deepEqual(['n0', 'n1', 'n2', 'n3'].map(id => named(s, id)), [['World models'], ['World models'], ['World models'], ['Robotics']]);
});

test('a name no subject has yet makes one, once, and the next idea that names it reuses it', () => {
  const s = store(['a', 'b', 'c'], ['World models']);
  sort(s, [{id: 'n0', names: ['Physical AI']}, {id: 'n1', names: ['physical ai', 'World models']}]);
  assert.deepEqual(s.fields.map(f => f.name), ['World models', 'Physical AI']);
  assert.deepEqual(named(s, 'n1'), ['Physical AI', 'World models']);
  sort(s, [{id: 'n2', names: ['Physical AI']}]);
  assert.equal(s.fields.length, 2, 'a later batch finds the subject the earlier one made');
});

test(`an idea carries at most ${MAX_FIELDS} subjects, each once, and an idea with no usable name stays unsorted`, () => {
  const s = store(['a', 'b', 'c']);
  const n = sort(s, [{id: 'n0', names: ['Robotics', 'robotic', 'Physical AI', 'Python']}, {id: 'n1', names: ['', '  ', '<!-- -->']}, {id: 'nope', names: ['Robotics']}]);
  assert.equal(n, 1);
  assert.deepEqual(named(s, 'n0'), ['Robotics', 'Physical AI']);
  assert.equal(named(s, 'n1'), undefined, 'left for the next run, not marked as sorted into nothing');
  assert.deepEqual(s.fields.map(f => f.name), ['Robotics', 'Physical AI'], 'a name only an unknown idea asked for makes no subject');
});

test('the backfill is idempotent: the same answers a second time change nothing', () => {
  const s = store(['a', 'b'], ['World models']);
  const wants = [{id: 'n0', names: ['World models']}, {id: 'n1', names: ['Microeconomics']}];
  assert.equal(sort(s, wants), 2);
  const after = JSON.stringify(s);
  assert.equal(sort(s, wants), 0, 'nothing sorted the second time');
  assert.equal(sort(s, [{id: 'n0', names: ['Robotics']}]), 0, 'an idea that is sorted keeps its subjects');
  assert.equal(JSON.stringify(s), after);
});

// a run of the backfill as the shell drives it (memory.ts useFieldSort): batches by cursor until none lie past the last.
// place: the subjects the model gives an idea, none when it cannot place it
function run(s: Store, place: (name: string) => string[], stopAfter = Infinity): number {
  let calls = 0, after: string | undefined;
  for (;;) {
    const {ideas, more} = nextBatch(s.nodes, after);
    if (!ideas.length || calls >= stopAfter) break;
    calls++;
    sort(s, ideas.map(n => ({id: n.id, names: place(n.name)})));
    if (!more) break;
    after = ideas[ideas.length - 1].id;
  }
  return calls;
}
const unsorted = (s: Store) => s.nodes.filter(n => n.fieldIds === undefined).length;

test('the backfill can stop anywhere: a later run takes only what is left, and a run with nothing left makes no call', () => {
  const s = store(Array.from({length: SORT_BATCH * 2 + 5}, (_, i) => `idea ${i}`));
  const place = (name: string) => [Number(name.slice(5)) % 2 ? 'Robotics' : 'World models'];
  assert.equal(run(s, place, 1), 1);
  assert.equal(unsorted(s), SORT_BATCH + 5, 'stopped after one batch');
  assert.equal(run(s, place), 2, 'the batch already done is not repeated: three calls in all for 85 ideas');
  assert.equal(unsorted(s), 0);
  assert.equal(run(s, place), 0);
  assert.equal(s.fields.length, 2);
});

test('ideas the model cannot place do not hold up the ones behind them, and are tried again on the next run', () => {
  const s = store(Array.from({length: SORT_BATCH * 3}, (_, i) => `idea ${i}`));
  const stuck = (name: string) => Number(name.slice(5)) < SORT_BATCH + 10;  // more than a whole batch of them, at the front
  assert.equal(run(s, name => stuck(name) ? [] : ['Robotics']), 3);
  assert.equal(unsorted(s), SORT_BATCH + 10, 'everything behind the stuck ideas was sorted');
  assert.equal(run(s, () => ['World models']), 2, 'the next run goes back for them');
  assert.equal(unsorted(s), 0);
});

test('names are stored clean and compared loosely', () => {
  assert.equal(cleanField('  "World   models".  '), 'World models');
  assert.equal(cleanField('A very long subject name that goes on and on and on forever'), 'A very long subject name that goes on');
  assert.equal(fieldKey('Physical AI'), fieldKey('physical-ai'));
  assert.notEqual(fieldKey('Microeconomics'), fieldKey('Macroeconomics'));
});

test('merging: every idea of one subject becomes an idea of the other, once', () => {
  assert.deepEqual(foldField(['a'], 'a', 'b'), ['b']);
  assert.deepEqual(foldField(['a', 'b'], 'a', 'b'), ['b'], 'an idea that had both keeps one');
  assert.deepEqual(foldField(['c', 'a'], 'a', 'b'), ['c', 'b']);
  assert.equal(foldField(['c'], 'a', 'b'), null, 'an idea of neither is not touched');
  assert.equal(foldField(undefined, 'a', 'b'), null);
});

test('renaming onto a name another subject has is found as that subject, and its own name is not', () => {
  const fields = [{id: 'a', name: 'World models'}, {id: 'b', name: 'World model learning'}];
  assert.equal(sameField(fields, 'world model', 'b')?.id, 'a');
  assert.equal(sameField(fields, 'World Models', 'a'), undefined, 'changing only the capitals of its own name is a rename');
});

const reply = (text: string) => new MockLanguageModelV4({
  doGenerate: async () => ({
    content: [{type: 'text', text}], finishReason: {unified: 'stop', raw: 'stop'}, warnings: [],
    usage: {inputTokens: {total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0}, outputTokens: {total: 1, text: 1, reasoning: 0}},
  }),
});
const promptOf = (m: MockLanguageModelV4) => JSON.stringify(m.doGenerateCalls[0].prompt);

test('the sorter is shown the subjects the learner has, and its answer comes back by idea', async () => {
  const m = reply('{"ideas":[{"id":"i1","subjects":["World models"]},{"id":"[i2]","subjects":["Robotics","World models"]},{"id":"i9","subjects":["Made up"]}]}');
  const out = await sortIdeas(m, {fields: [{name: 'World models', count: 12}], ideas: [{id: 'nodeA', name: 'Latent state', statement: 's1'}, {id: 'nodeB', name: 'Sim to real', statement: 's2'}]});
  assert.deepEqual(out, [{id: 'nodeA', names: ['World models']}, {id: 'nodeB', names: ['Robotics', 'World models']}], 'an id the model made up is dropped');
  assert.ok(promptOf(m).includes('World models (12)') && promptOf(m).includes('[i2] Sim to real: s2'));
});

test('the extractor is shown the subjects the learner has, and hands back the ones it named', async () => {
  const m = reply('{"nodes":[{"name":"Latent state","statement":"s","subjects":["World models"]},{"name":"Bare","statement":"s"}]}');
  const out = await extractNodes(m, {goal: '', known: [], messages: [{id: 'm1', who: 'me', text: 'hi'}], fields: ['World models', 'Robotics']});
  assert.deepEqual(out.nodes.map(n => n.subjects), [['World models'], []]);
  assert.ok(/World models\\nRobotics/.test(promptOf(m)));
});
