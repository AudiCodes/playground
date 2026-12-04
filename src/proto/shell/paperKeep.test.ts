import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pagesOfText} from './paperKeep';
import {pagePassages} from '../../../convex/memory/lessons';
import {sourceLine, spanFor} from '../../../convex/memory/span';

const sentence = 'Fault tolerant quantum computers use many noisy physical qubits to make one reliable logical qubit. ';
const text = `[Page 1]\nAbstract. ${sentence.repeat(2)}\n\n[Page 2]\n${sentence.repeat(9)}`;

test('the pages pdf.js read come back as numbered pages', () => {
  const pages = pagesOfText(text);
  assert.deepEqual(pages.map(p => p.page), [1, 2]);
  assert.ok(pages[1].text.startsWith('Fault tolerant'));
  assert.deepEqual(pagesOfText('no page headings here'), []);
});

test('a paper page is a passage that names the paper and its page', () => {
  const ps = pagePassages({title: 'Eisert and Preskill', pages: pagesOfText(text), panelId: 'p1'});
  assert.ok(ps.length >= 2);
  assert.ok(ps.every(p => p.kind === 'page' && p.text.length < 1200));
  assert.equal(ps[0].label, 'page 1 of Eisert and Preskill');
});

test('a question on an idea from a paper quotes the paper, not the chat', () => {
  const idea = {name: 'Logical qubit', statement: 'many noisy physical qubits make one reliable logical qubit', aliases: []};
  const pages = pagesOfText(text).map(g => ({title: 'Eisert and Preskill', text: g.text, page: g.page, panelId: 'p1', boardId: 'b'}));
  const chat = [{id: 'm1', text: 'Fault tolerance is where many noisy physical qubits make one reliable logical qubit. '.repeat(3)}];
  const got = spanFor(idea, {pages, chat});
  assert.equal(got?.kind, 'page');
  assert.match(sourceLine(got!, got!.text.slice(0, 60)), /^From page \d of Eisert and Preskill: "/);
});
