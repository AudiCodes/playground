import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HOME, MAX_TABS, shutLine, shutOf, tabName, tabsOf, toAddress, toUrl} from './browse';
import {linkOf} from './links';

test('the address bar opens an address and searches for anything else', () => {
  assert.equal(toAddress('youtube.com'), 'https://youtube.com/');
  assert.equal(toAddress('https://www.kaggle.com/learn'), 'https://www.kaggle.com/learn');
  assert.equal(toAddress('kaggle.com/learn?x=1'), 'https://kaggle.com/learn?x=1');
  assert.equal(toAddress('world models'), 'https://www.google.com/search?q=world%20models');
  assert.equal(toAddress('transformers'), 'https://www.google.com/search?q=transformers');
  assert.equal(toAddress('what is 3.5 + 2'), 'https://www.google.com/search?q=what%20is%203.5%20%2B%202');
  assert.equal(toAddress(''), null);
});

test('this Mac and other schemes are never opened, by the bar or from a stored panel', () => {
  for (const t of ['localhost:5173', 'http://127.0.0.1:8795/', 'http://localhost:5173/__vscode/', 'file:///etc/passwd', 'javascript:alert(1)']) assert.equal(toAddress(t), null, t);
  assert.equal(toUrl('http://[::1]:5173/'), null);
  for (const t of ['http://[::ffff:7f00:1]:5173/', 'http://localhost.:5173/', 'http://192.168.1.1/', 'http://169.254.169.254/', 'http://printer.local/', 'https://user:pw@example.com/']) assert.equal(toUrl(t), null, t);
  assert.deepEqual(tabsOf({tabs: [{src: 'file:///etc/passwd'}, {src: 'http://localhost:5173/'}]}), {tabs: [{src: HOME}], tab: 0});
});

test('a stored panel opens with its tabs, an old one-page panel with that page, a new one with the home page', () => {
  assert.deepEqual(tabsOf({}), {tabs: [{src: HOME}], tab: 0});
  assert.deepEqual(tabsOf({src: 'https://a.test/', title: 'A'}), {tabs: [{src: 'https://a.test/', title: 'A'}], tab: 0});
  const two = {tabs: [{src: 'https://a.test/'}, {src: 'https://b.test/', title: 'B'}], tab: 1};
  assert.deepEqual(tabsOf(two), {tabs: [{src: 'https://a.test/', title: undefined}, {src: 'https://b.test/', title: 'B'}], tab: 1});
  assert.equal(tabsOf({...two, tab: 9}).tab, 0);
  // a dropped tab before the one that showed does not move which one shows
  assert.deepEqual(tabsOf({tabs: [{src: 'file:///x'}, {src: 'https://a.test/'}, {src: 'https://b.test/'}], tab: 2}), {tabs: [{src: 'https://a.test/', title: undefined}, {src: 'https://b.test/', title: undefined}], tab: 1});
  assert.equal(tabsOf({tabs: Array.from({length: 40}, (_, i) => ({src: `https://s${i}.test/`}))}).tabs.length, MAX_TABS);
  assert.equal(tabName({src: 'https://www.youtube.com/watch?v=1'}), 'youtube.com');
  assert.equal(tabName({src: 'https://a.test/', title: ' Page '}), 'Page');
});

test('a page known to draw nothing in a frame is named as such, and anything else is framed', () => {
  assert.equal(shutOf(linkOf('https://en.wikipedia.org/wiki/Qubit'), {}), null);
  assert.equal(shutOf(linkOf('https://en.wikipedia.org/wiki/Qubit')), null);
  assert.equal(shutOf(linkOf('https://github.com/Qiskit/qiskit'), {noFrame: true}), 'refuses');
  assert.equal(shutOf(linkOf('https://x.com/someone/status/1234567890')), 'refuses');
  assert.equal(shutOf(linkOf('https://arxiv.org/pdf/1706.03762')), 'paper');
  assert.equal(shutOf(linkOf('https://arxiv.org/abs/1706.03762')), 'paper');
  assert.equal(shutOf(linkOf('https://example.org/notes/lecture1.pdf')), 'paper');
  assert.equal(shutOf(linkOf('https://www.youtube.com/watch?v=JhHMJCUmq28')), 'video');
  assert.equal(shutOf(linkOf('https://www.youtube.com/embed/JhHMJCUmq28')), null);
  assert.equal(shutOf(null, {noFrame: true}), null);
  assert.equal(shutLine('refuses'), 'This site does not let itself be shown inside another page.');
});
