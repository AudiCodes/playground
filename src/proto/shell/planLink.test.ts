import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodePlan, encodePlan, titleOf, PLAN_MAX} from './planLink';

test('a plan survives the round trip, accents and symbols included', () => {
  const p = {title: 'Deploying hardware at scale', md: '# Deploying hardware at scale\n\n1. Watch Source 1 (~1 hr) → "solved"\n2. Café ✓'};
  assert.deepEqual(decodePlan(`#plan=${encodePlan(p)}`), p);
});

test('the title falls back to the first heading, without the markdown marks', () => {
  assert.equal(titleOf('\n\n## **My** plan\nbody'), 'My plan');
  assert.equal(decodePlan(`#plan=${encodePlan({title: '', md: '# Grid niche\nstuff'})}`)?.title, 'Grid niche');
  assert.equal(titleOf('x'.repeat(80)).length, 58);
});

test('junk, an empty plan and another hash are not plans', () => {
  assert.equal(decodePlan('#plan=%%%'), null);
  assert.equal(decodePlan('#plan=bm90IGpzb24'), null);
  assert.equal(decodePlan(`#plan=${encodePlan({title: 't', md: '   '})}`), null);
  assert.equal(decodePlan('#other=1'), null);
  assert.equal(decodePlan(''), null);
});

test('a plan longer than the note allows is cut to the cap', () => {
  assert.equal(decodePlan(`#plan=${encodePlan({title: 't', md: 'y'.repeat(PLAN_MAX + 500)})}`)?.md.length, PLAN_MAX);
});

test('a link can name the Claude Code session to continue; anything that is not an id is dropped', () => {
  const session = '13ba121d-64a3-42e1-938c-49edd9038a83';
  assert.equal(decodePlan(`#plan=${encodePlan({title: 't', md: 'plan', session})}`)?.session, session);
  assert.equal(decodePlan(`#plan=${encodePlan({title: 't', md: 'plan', session: '--resume x'})}`)?.session, undefined);
});
