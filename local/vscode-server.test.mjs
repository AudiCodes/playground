import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {args, SETTINGS, writeSettings} from './vscode-server.mjs';

test('code-server listens on an owner-only socket, never a TCP port', () => {
  const a = args('/tmp/x.sock', '/tmp/data');
  assert.equal(a[a.indexOf('--socket') + 1], '/tmp/x.sock');
  assert.equal(a[a.indexOf('--socket-mode') + 1], '600');
  assert.ok(!a.includes('--bind-addr') && !a.includes('--port'));
  assert.ok(a.includes('--disable-telemetry'));
});

test('settings keep AI and auto venv off, over what the learner changed', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'vs-')), 'User', 'settings.json');
  writeSettings(f);
  writeFileSync(f, JSON.stringify({...JSON.parse(readFileSync(f, 'utf8')), 'editor.fontSize': 16, 'chat.disableAIFeatures': false}));
  writeSettings(f);
  const s = JSON.parse(readFileSync(f, 'utf8'));
  assert.equal(s['editor.fontSize'], 16);
  assert.equal(s['chat.disableAIFeatures'], true);
  assert.equal(s['python.terminal.activateEnvironment'], SETTINGS['python.terminal.activateEnvironment']);
});
