import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasNotes, notedMarks} from './notes';

const mark = (id: string, note: string) => ({id, on: 'p1', quote: 'a passage', note, at: 1});

test('a panel holds notes only when one of its highlights carries a note', () => {
  assert.equal(hasNotes({marks: [mark('a', 'why this matters')]}), true);
  assert.equal(hasNotes({marks: [mark('a', ''), mark('b', '   ')]}), false);  // bare highlights are not notes
  assert.equal(hasNotes({}), false);
  assert.equal(hasNotes(null), false);
  assert.deepEqual(notedMarks({marks: [mark('a', ''), mark('b', 'kept')]}).map(m => m.id), ['b']);
});
