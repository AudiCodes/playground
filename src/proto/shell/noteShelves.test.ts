import {test} from 'node:test';
import assert from 'node:assert/strict';
import {noteShelves, searchNotes, whereOf, OTHER} from './noteShelves';

const note = (id: string, boardId: string, at: number, text = id) => ({id, boardId, board: `stored ${boardId}`, note: text, quote: 'the words it is on', panel: 'Chat', at});
const boards = [
  {id: 'main', title: 'i want to learn world models', groupId: 'g1'},
  {id: 'video', title: 'World Models explained in 10min', groupId: 'g1'},
  {id: 'paper', title: 'Survey: Is Sora a World Simulator?', groupId: 'g1'},
  {id: 'project', title: 'build a tiny world model', groupId: 'g1'},
  {id: 'solo', title: 'a map with no channel yet'},
  {id: 'loose', title: 'eigenvalues'},
  {id: 'pinned', title: 'thesis', groupId: 'g2'},
];
const groups = [{id: 'g1', name: 'world models', head: 'main'}, {id: 'g2', name: 'made by hand'}];
const ways = [
  {boardId: 'main', lines: [{boardId: 'paper', url: 'https://arxiv.org/abs/2405.03520'}, {url: 'https://example.com/unopened'}, {boardId: 'video', url: 'https://www.youtube.com/watch?v=abcdefghijk'}]},
  {boardId: 'solo', lines: []},
];
// newest first, as notes.list returns them
const notes = [note('n8', 'loose', 80), note('n7', 'project', 70), note('n6', 'video', 60), note('n5', 'main', 50), note('n4', 'paper', 40), note('n3', 'video', 30), note('n2', 'solo', 20), note('n1', 'pinned', 10), note('n0', 'gone', 5)];

test('notes are shelved by map, most recently added to first, with whiteboards of no map on one shelf at the end', () => {
  const shelves = noteShelves(notes, boards, groups, ways);
  assert.deepEqual(shelves.map(s => [s.id, s.title, s.count, s.last]), [
    ['main', 'i want to learn world models', 5, 70],
    ['solo', 'a map with no channel yet', 1, 20],
    [OTHER, 'Other whiteboards', 3, 80],  // last although it holds the newest note
  ]);
});

test('a map holds its own notes apart, then its channels in map order, then channels that are no line of it', () => {
  const [map] = noteShelves(notes, boards, groups, ways);
  assert.deepEqual(map.own.map(n => n.id), ['n5']);
  assert.deepEqual(map.places.map(p => [p.id, p.title, p.notes.map(n => n.id), p.source]), [
    ['paper', 'Survey: Is Sora a World Simulator?', ['n4'], 'paper'],
    ['video', 'World Models explained in 10min', ['n6', 'n3'], 'video'],
    ['project', 'build a tiny world model', ['n7'], undefined],
  ]);
});

test('a whiteboard in a group made by hand, a loose one and one no longer listed all go under Other whiteboards', () => {
  const other = noteShelves(notes, boards, groups, ways).at(-1)!;
  assert.deepEqual(other.own, []);
  assert.deepEqual(other.places.map(p => [p.id, p.title]), [['loose', 'eigenvalues'], ['pinned', 'thesis'], ['gone', 'stored gone']]);
});

test('with no notes there are no shelves, and a map with none is not listed', () => {
  assert.deepEqual(noteShelves([], boards, groups, ways), []);
  assert.deepEqual(noteShelves([note('a', 'loose', 1)], boards, groups, ways).map(s => s.id), [OTHER]);
});

test('a note is found by its shelf and place', () => {
  const shelves = noteShelves(notes, boards, groups, ways);
  assert.deepEqual([whereOf(shelves, notes[2])?.shelf.id, whereOf(shelves, notes[2])?.place?.id], ['main', 'video']);
  assert.deepEqual([whereOf(shelves, notes[3])?.shelf.id, whereOf(shelves, notes[3])?.place], ['main', undefined]);
});

test('search matches every word typed, in the note, its quote or the name of what it is on', () => {
  const all = [note('a', 'video', 2, 'Latent state is the compressed picture'), note('b', 'paper', 1, 'Sora is not a simulator')];
  assert.deepEqual(searchNotes(all, 'latent PICTURE').map(n => n.id), ['a']);
  assert.deepEqual(searchNotes(all, 'stored paper').map(n => n.id), ['b']);
  assert.deepEqual(searchNotes(all, 'words').map(n => n.id), ['a', 'b']);
  assert.deepEqual(searchNotes(all, 'latent sora'), []);
  assert.deepEqual(searchNotes(all, '   '), []);
});
