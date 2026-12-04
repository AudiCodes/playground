import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkFact, kindOf, lintItem, numbersIn, toItem, type Draft} from '../../convex/memory/items';

test('a typed fact is marked by code: numbers within the tolerance, words when the answer says them', () => {
  assert.deepEqual(numbersIn('about 10,000 qubits, not 1.5 million or 20k'), [10000, 1.5e6, 20000]);
  const n = {accept: ['10,000'], tol: 0.1};
  assert.ok(checkFact('about 10k physical qubits', n) && checkFact('9500', n) && !checkFact('20,000', n) && !checkFact('I am not sure', n));
  const w = {accept: ['logical qubit', 'error-corrected qubit']};
  assert.ok(checkFact('a logical qubit', w) && checkFact('Error corrected qubits', w) && !checkFact('physical qubit', w));
  assert.ok(!checkFact('it could be a logical qubit or a physical one or something else entirely maybe', w));
  assert.ok(!checkFact('between 3 and 900', {accept: ['3 layers']}) && checkFact('3 layers', {accept: ['3 layers']}) && checkFact('GPT-4', {accept: ['4']}));
  assert.deepEqual(numbersIn('2019-2020, 10 m'), [2019, 2020, 10]);
});

test('a fact draft must have its answer in the quote and keep it out of the stem; it is stored without choices', () => {
  const d: Draft = {quote: 'Breaking the curve takes as few as 10,000 reconfigurable atomic qubits.', model: 'About 10,000.', why: 'That is the count new codes bring it down to.',
    stem: 'An engineer budgeting a neutral atom machine for breaking a 256 bit elliptic curve asks how many physical qubits to plan for. How many?', accept: ['10,000'], tol: 0.1};
  const ctx = {form: 'tap' as const, format: 'apply' as const, fact: true, passage: d.quote + ' Other things follow.', idea: {id: 'n1', name: 'Qubit count', aliases: []}};
  assert.deepEqual(lintItem(d, ctx).filter(f => f.rule === 'L12'), []);
  assert.ok(lintItem({...d, accept: ['20,000']}, ctx).some(f => f.rule === 'L12'));
  assert.equal(kindOf(toItem({...d, key: 'a', wrong: []}, 'tap', 'apply')), 'pick');
  const item = toItem(d, 'tap', 'apply', undefined, true);
  assert.equal(kindOf(item), 'fact');
  assert.equal(item.choices, undefined);
});
