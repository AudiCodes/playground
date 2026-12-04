import {test} from 'node:test';
import assert from 'node:assert/strict';
import {arxivId, arxivIdOf, arxivPaper, pageAt, pageDensity} from './arxiv';

test('arxiv ids and links', () => {
  assert.equal(arxivId('2602.16710v1'), '2602.16710v1');
  assert.equal(arxivId('hep-th/9901001'), 'hep-th/9901001');
  assert.equal(arxivId('../../etc'), null);
  assert.equal(arxivId('2602.16710v1/../x'), null);
  assert.equal(arxivIdOf('https://arxiv.org/html/2602.16710v1'), '2602.16710v1');
  assert.equal(arxivIdOf('https://arxiv.org/abs/2602.16710#sec'), '2602.16710');
  assert.equal(arxivIdOf('https://arxiv.org/pdf/2602.16710'), null);
  assert.equal(arxivIdOf('https://evil.example/arxiv.org/abs/2602.16710'), null);
});

test('any arxiv link names its paper, a pdf link too', () => {
  assert.equal(arxivPaper('https://arxiv.org/pdf/2602.16710v1'), '2602.16710v1');
  assert.equal(arxivPaper('https://arxiv.org/pdf/2602.16710v1.pdf'), '2602.16710v1');
  assert.equal(arxivPaper('https://arxiv.org/pdf/2602.16710#view=FitH&navpanes=0'), '2602.16710');
  assert.equal(arxivPaper('https://www.arxiv.org/html/2602.16710v1'), '2602.16710v1');
  assert.equal(arxivPaper('https://arxiv.org/abs/hep-th/9901001'), 'hep-th/9901001');
  assert.equal(arxivPaper('https://arxiv.org/list/cs.RO/recent'), null);
  assert.equal(arxivPaper('https://example.com/paper.pdf'), null);
  assert.equal(arxivPaper('https://evil.example/?u=https://arxiv.org/pdf/2602.16710'), null);
});

test('page density follows the screen up to 2 and drops for a very large page', () => {
  assert.equal(pageDensity(700, 906, 1), 1);
  assert.equal(pageDensity(700, 906, 2), 2);
  assert.equal(pageDensity(700, 906, 3), 2);
  assert.equal(pageDensity(700, 906, 0), 1);
  const d = pageDensity(2400, 3106, 2);
  assert.ok(d < 2 && Math.abs(2400 * 3106 * d * d - 8_000_000) < 1);
  assert.equal(pageDensity(9000, 12000, 2), 0.5);
});

test('the page being read is the last one above the upper third of the view', () => {
  const tops = [12, 930, 1848, 2766];
  assert.equal(pageAt(tops, 0, 900), 1);
  assert.equal(pageAt(tops, 620, 900), 1);
  assert.equal(pageAt(tops, 640, 900), 2);
  assert.equal(pageAt(tops, 5000, 900), 4);
  assert.equal(pageAt([], 0, 900), 1);
});
