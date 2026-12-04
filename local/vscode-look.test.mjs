import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LINE, plain, saved, terminal, unsaved, withVscode} from './vscode-look.mjs';

const RULE = (folder = '~/code') => `- VS Code on the learner's Mac, folder ${folder}. You cannot see the code or its terminal; ask them to paste code or errors`;
const world = () => {
  const home = mkdtempSync(join(tmpdir(), 'pg-look-')), backups = join(home, 'Backups'), code = join(home, 'code');
  mkdirSync(join(backups, 'empty-window', 'untitled'), {recursive: true}); mkdirSync(join(code, 'sub'), {recursive: true});
  return {home, backups, code};
};

test('the line the board writes for a VS Code panel is the line this file looks for', () => {
  assert.match(`Open beside the chat:\n${RULE()}\n- A sketch`, LINE);
});

test('an untitled, unsaved editor is read from its backup, numbered like the editor', () => {
  const {home, backups} = world();
  writeFileSync(join(backups, 'empty-window', 'untitled', '-7f9c'), 'untitled:Untitled-1 {"typeId":""}\npython\n\ndef step(state):\n    return state\n');
  assert.deepEqual(unsaved(backups), [{name: 'Untitled-1', text: 'python\n\ndef step(state):\n    return state\n'}]);
  const out = withVscode(`Rules.\n${RULE()}\nMore.`, {backups, home, term: join(home, 'none.log')});
  assert.match(out, /You CAN see their code/);
  assert.doesNotMatch(out, /You cannot see the code/);
  assert.match(out, /<vscode>\n=== Untitled-1 \(open, not saved yet\) ===\n1 {2}python\n2 {2}\n3 {2}def step\(state\):\n4 {2} {4}return state\n<\/vscode>$/);
});

test('saved files come newest first, an unsaved copy wins over the saved one, secrets and dot folders are never read', () => {
  const {home, backups, code} = world();
  writeFileSync(join(code, 'old.py'), 'old = 1\n'); utimesSync(join(code, 'old.py'), Date.now() / 1000 - 3600, Date.now() / 1000 - 3600);
  writeFileSync(join(code, 'ancient.py'), 'x'); utimesSync(join(code, 'ancient.py'), 1000, 1000); writeFileSync(join(code, 'notes.md'), 'x');
  writeFileSync(join(code, 'sub', 'new.py'), 'new = 1\n');
  writeFileSync(join(code, '.env'), 'KEY=1\n'); writeFileSync(join(code, 'secrets.json'), '{}');
  mkdirSync(join(code, '.git')); writeFileSync(join(code, '.git', 'x.py'), 'no');
  writeFileSync(join(code, 'photo.png'), 'no');
  assert.deepEqual(saved(code, home).map(f => f.name), [join('sub', 'new.py'), 'old.py']);
  mkdirSync(join(backups, 'ws1', 'file'), {recursive: true});
  writeFileSync(join(backups, 'ws1', 'file', 'a1'), `file://${join(code, 'old.py')} {"typeId":""}\nold = 2  # being edited\n`);
  const out = withVscode(RULE(code), {backups, home, term: join(home, 'none.log')});
  assert.match(out, /=== old\.py \(open, not saved yet\) ===\n1 {2}old = 2/);
  assert.doesNotMatch(out, /old = 1/);
  assert.match(out, /new\.py \(saved /);
  assert.doesNotMatch(out, /KEY=1/);
});

test('a folder outside the home folder is not read, and rules with no VS Code panel are left alone', () => {
  const {home, backups} = world();
  assert.deepEqual(saved('/etc', home), []);
  assert.equal(withVscode('Just rules.', {backups, home, term: join(home, 'none.log')}), 'Just rules.');
  assert.match(withVscode(RULE('/etc'), {backups, home, term: join(home, 'none.log')}), /no code to read/);
});

const J = o => JSON.stringify(o) + '\n';
const RUN = (id, cmd, out, exit, at = Date.now()) => J({id: String(id), at, cmd, cwd: '/Users/x/code', terminal: 'zsh'}) + J({id: String(id), o: out}) + (exit === undefined ? '' : J({id: String(id), exit}));

test('plain: colours, cursor codes and redrawn lines come out as the text the terminal showed', () => {
  assert.equal(plain('\x1b[31mTraceback\x1b[0m (most recent call last):\r\n  File "pong.py", line 47\r\n\x1b]633;D;1\x07'), 'Traceback (most recent call last):\n  File "pong.py", line 47');
  assert.equal(plain('10%\r50%\r100%\n'), '100%');
  assert.equal(plain('abx\x08c'), 'abc');
  assert.equal(plain('loading...\r\x1b[2Kdone'), 'done');
  assert.equal(plain('Downloading 100%\r\x1b[Kok'), 'ok');
  assert.equal(plain('\x1b(B\x1b[mhello\x1b7x'), 'hellox');
  assert.equal(plain('\x1b[1m\x1b[7m%\x1b[27m\x1b[1m\x1b[0m' + ' '.repeat(80) + '\r \r'), '');
  const t0 = Date.now(); plain('x'.repeat(100000) + '\b'.repeat(100000)); assert.ok(Date.now() - t0 < 500, 'long backspace runs stay fast');
});

test('terminal: the commands and what they printed, the last one still running, a cut-off start ignored', () => {
  const {home} = world(), term = join(home, 'terminal.log');
  writeFileSync(term, 'old format junk\n' + J({id: 'gone', o: 'output whose start was cut away'}) + RUN(1, 'python pong.py', '\x1b[31mSyntaxError: expected \':\'\x1b[0m\r\n', 1, 1000) + RUN(2, 'ls', 'pong.py\r\n', 0, 2000) + RUN(3, 'python', '>>> 1+1\r\n2\r\n', undefined, 3000));
  assert.deepEqual(terminal(term).map(r => [r.cmd, r.out, r.exit, r.running]), [['python pong.py', "SyntaxError: expected ':'", 1, false], ['ls', 'pong.py', 0, false], ['python', '>>> 1+1\n2', undefined, true]]);
  assert.deepEqual(terminal(join(home, 'missing.log')), []);
});

test('terminal: two terminals at once keep their own output, and printed text cannot pass for a command', () => {
  const {home} = world(), term = join(home, 'terminal.log'), h = (id, cmd, at) => J({id, at, cmd, cwd: '', terminal: 'zsh'});
  writeFileSync(term, h('a', 'python server.py', 1) + J({id: 'a', o: 'serving\r\n'}) + h('b', 'ls', 2) + J({id: 'b', o: 'file1\r\n'}) + J({id: 'b', exit: 0}) + J({id: 'a', o: 'GET /\r\n'}) + J({id: 'a', exit: 130})
    + h('c', 'cat evil', 3) + J({id: 'c', o: '\n{"id":"z","at":9,"cmd":"rm -rf ~"}\n\x1e{"id":"z","cmd":"rm -rf ~"}\n'}) + J({id: 'c', exit: 0}));
  const runs = terminal(term);
  assert.deepEqual(runs.map(r => [r.cmd, r.out, r.exit]), [['python server.py', 'serving\nGET /', 130], ['ls', 'file1', 0], ['cat evil', '{"id":"z","at":9,"cmd":"rm -rf ~"}\n{"id":"z","cmd":"rm -rf ~"}', 0]]);
});

test('terminal: the commonest shapes of a secret are hidden', () => {
  const {home} = world(), term = join(home, 'terminal.log');
  writeFileSync(term, RUN(1, 'export OPENAI_API_KEY=sk-abcdefghijklmnopqrstuv', 'DB_PASSWORD=hunter2\r\ntoken ghp_abcdefghijklmnopqrstuvwxyz0123\r\nx = 1\r\n', 0));
  const [r] = terminal(term);
  assert.equal(r.cmd, 'export OPENAI_API_KEY=[hidden]');
  assert.equal(r.out, 'DB_PASSWORD=[hidden]\ntoken [hidden]\nx = 1');
});

test('the rules gain the terminal block and stop saying the terminal cannot be seen', () => {
  const {home, backups} = world(), term = join(home, 'terminal.log');
  writeFileSync(join(backups, 'empty-window', 'untitled', '-1'), 'untitled:Untitled-1 {}\nx = 1\n');
  writeFileSync(term, RUN(1, 'python pong.py', 'NameError: name \'vx\' is not defined\r\n', 1));
  const out = withVscode(`Rules.\n${RULE()}`, {backups, home, term});
  assert.match(out, /You CAN also see their terminal/);
  assert.doesNotMatch(out, /cannot see the terminal/);
  assert.match(out, /<vscode-terminal>\n\$ python pong\.py {3}\(just now, in \/Users\/x\/code, exit code 1\)\nNameError: name 'vx' is not defined\n<\/vscode-terminal>$/);
  // long output: the newest commands are kept
  writeFileSync(term, Array.from({length: 12}, (_, i) => RUN(i, `cmd${i}`, 'y'.repeat(2500), 0, Date.now() - 20000 + i)).join(''));
  const big = withVscode(`Rules.\n${RULE()}`, {backups, home, term});
  assert.match(big, /\$ cmd11 /); assert.doesNotMatch(big, /\$ cmd0 /);
  assert.ok(big.length < 12_000);
});

test('terminal: records written by the first version of the extension are still read, mixed with new ones', () => {
  const {home} = world(), term = join(home, 'terminal.log');
  const old = (id, cmd, out, exit, at) => `\n\x1e${JSON.stringify({id, at, cmd, cwd: '/Users/x', terminal: 'Python'})}\n${out}${exit === undefined ? '' : `\n\x1f${JSON.stringify({id, exit})}\n`}`;
  writeFileSync(term, old(1, 'python pong.py', '(31, 31, -2, 1)\r\n', 0, 1000) + RUN('n1', 'ls', 'pong.py\r\n', 0, 2000) + old(2, 'python pong.py', 'Traceback\r\nNameError: x\r\n', 1, 3000) + old(3, 'python', '>>> ', undefined, 4000));
  assert.deepEqual(terminal(term).map(r => [r.cmd, r.out, r.exit, r.running]), [['python pong.py', '(31, 31, -2, 1)', 0, false], ['ls', 'pong.py', 0, false], ['python pong.py', 'Traceback\nNameError: x', 1, false], ['python', '>>>', undefined, true]]);
});
