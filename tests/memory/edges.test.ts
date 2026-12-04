import {test} from 'node:test';
import assert from 'node:assert/strict';
import {edgeFits, leanOrder, needsOf} from '../../convex/memory/graph';

// prompts/memory-extractor.md: "requires" means you cannot understand "to" without "from". So "from" is what "to" leans on.
const qubit = 'qubit', sup = 'superposition', ent = 'entanglement';
const edges = [{from: qubit, to: sup, kind: 'requires' as const}, {from: sup, to: ent, kind: 'requires' as const}, {from: qubit, to: ent, kind: 'supports' as const}];

test('an idea needs what it leans on, not what leans on it', () => {
  const needs = needsOf(edges, new Set([qubit, sup, ent]));
  assert.deepEqual(needs.get(sup), [qubit]);
  assert.deepEqual(needs.get(ent), [sup]);
  assert.equal(needs.get(qubit), undefined, 'the first idea needs nothing');
});

test('only the ideas in scope get a needs list', () => {
  assert.deepEqual([...needsOf(edges, new Set([ent])).keys()], [ent]);
});

test('an edge that reverses one already there, or closes a loop, is refused', () => {
  const have = edges.filter(e => e.kind === 'requires');
  assert.equal(edgeFits(have, sup, qubit), false, 'reversed pair');
  assert.equal(edgeFits(have, ent, qubit), false, 'closes a loop through superposition');
  assert.equal(edgeFits(have, qubit, qubit), false, 'itself');
  assert.equal(edgeFits(have, qubit, ent), true, 'a shortcut that keeps the direction');
  assert.equal(edgeFits(have, 'grover', ent), true);
});

test('ideas are put in an order where none comes before one it leans on, otherwise as given', () => {
  assert.deepEqual(leanOrder([ent, 'grover', sup, qubit], edges), ['grover', qubit, sup, ent]);
  assert.deepEqual(leanOrder(['a', 'b'], []), ['a', 'b']);
});
