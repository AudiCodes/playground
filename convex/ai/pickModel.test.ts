import test from 'node:test';
import assert from 'node:assert/strict';
import {pickModel, PROVIDERS, PROVIDER_IDS} from './models';
import {credsFrom} from './core';

test('the app picks: chat on the everyday model, making on the strongest, small jobs on the fast one', () => {
  assert.equal(pickModel('anthropic', 'chat'), 'claude-sonnet-5-5');
  assert.equal(pickModel('anthropic', 'make'), 'claude-opus-5-5');
  assert.equal(pickModel('anthropic', 'fast'), 'claude-haiku-5-5');
  assert.equal(pickModel('openrouter', 'make'), 'anthropic/claude-opus-5.5');
  for (const p of PROVIDER_IDS) assert.ok(PROVIDERS[p].models.some(m => m.id === PROVIDERS[p].strong), `${p}: strong is one it lists`);
});

test('a model the person picked (their own key, or the trial) stands for chat and making; small jobs stay fast', () => {
  assert.equal(pickModel('openrouter', 'make', 'deepseek/deepseek-v4.1-flash'), 'deepseek/deepseek-v4.1-flash');
  assert.equal(pickModel('openrouter', 'chat', 'deepseek/deepseek-v4.1-flash'), 'deepseek/deepseek-v4.1-flash');
  assert.equal(pickModel('openrouter', 'fast', 'deepseek/deepseek-v4.1-flash'), 'anthropic/claude-haiku-5.5');
});

test('the browser sends an empty model when nobody picked, and the server reads that as the app picking', () => {
  const none = credsFrom(new Headers({'x-pg-provider': 'anthropic', 'x-pg-key': 'k', 'x-pg-model': ''}));
  assert.deepEqual(none, {provider: 'anthropic', key: 'k', model: 'claude-sonnet-5-5'});
  const own = credsFrom(new Headers({'x-pg-provider': 'anthropic', 'x-pg-key': 'k', 'x-pg-model': 'claude-haiku-5-5'}));
  assert.deepEqual(own, {provider: 'anthropic', key: 'k', model: 'claude-haiku-5-5', chosen: 'claude-haiku-5-5'});
});
