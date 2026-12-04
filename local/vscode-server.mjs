#!/usr/bin/env node
// Local only: real VS Code (code-server) for the VS Code panel.
//   node local/vscode-server.mjs        # or: npm run local:vscode
//
// code-server listens on a unix socket in ~/.playground-local (owner-only folder), never on a TCP port, so nothing on the
// network and no other user on this Mac can reach it. The vite dev server (vite.config.ts, `serve` only) proxies
// /__vscode to that socket and refuses any Host that is not this Mac's own, so a page reached by DNS rebinding cannot use
// it. A production build has no proxy. Its own sign-in is off (--auth none) because only the socket's owner can connect.
import {execFileSync, spawn} from 'node:child_process';
import {chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const DIR = process.env.PG_BRIDGE_DIR ?? join(homedir(), '.playground-local');
export const SOCKET = join(DIR, 'vscode.sock');
const DATA = join(DIR, 'vscode');

// no AI in the editor (he types every line), no telemetry, no venv switched on for him, no welcome tabs
export const SETTINGS = {
  'chat.disableAIFeatures': true,
  'github.copilot.enable': {'*': false},
  'editor.inlineSuggest.enabled': false,
  'telemetry.telemetryLevel': 'off',
  'python.terminal.activateEnvironment': false,
  'python-envs.terminal.autoActivationType': 'off',
  'workbench.startupEditor': 'none',
  'workbench.tips.enabled': false,
  'security.workspace.trust.enabled': false,
  'update.mode': 'none',
  'extensions.autoCheckUpdates': false,
  'files.autoSave': 'off',
};

/** settings.json with ours laid over whatever the learner already changed in it. */
export function writeSettings(file = join(DATA, 'User', 'settings.json')) {
  mkdirSync(join(file, '..'), {recursive: true});
  let have = {};
  try { have = JSON.parse(readFileSync(file, 'utf8')); } catch { /* none yet, or hand-edited with comments: start over */ }
  writeFileSync(file, JSON.stringify({...have, ...SETTINGS}, null, 2));
}

/** Puts our own small extension into the panel's VS Code: it records the terminal's commands and output for the tutor
 *  (local/vscode-terminal-look). Skipped when that version is already there. A failure only means the tutor cannot see the terminal. */
export function installLook(bin, data = DATA) {
  const src = join(dirname(fileURLToPath(import.meta.url)), 'vscode-terminal-look'), pkg = JSON.parse(readFileSync(join(src, 'package.json'), 'utf8'));
  const id = `${pkg.publisher}.${pkg.name}`;
  // same version already installed: copy the code over it, so an edit here reaches the panel on its next reload
  const have = join(data, 'extensions', `${id}-${pkg.version}`);
  if (existsSync(have)) { cpSync(src, have, {recursive: true}); return 'updated'; }
  const tmp = mkdtempSync(join(tmpdir(), 'pg-vsix-'));
  cpSync(src, join(tmp, 'extension'), {recursive: true});
  writeFileSync(join(tmp, '[Content_Types].xml'), '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json"/><Default Extension=".js" ContentType="application/javascript"/><Default Extension=".vsixmanifest" ContentType="text/xml"/></Types>');
  writeFileSync(join(tmp, 'extension.vsixmanifest'), `<?xml version="1.0" encoding="utf-8"?><PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011"><Metadata><Identity Language="en-US" Id="${pkg.name}" Version="${pkg.version}" Publisher="${pkg.publisher}"/><DisplayName>${pkg.displayName}</DisplayName><Description xml:space="preserve">${pkg.description}</Description></Metadata><Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation><Dependencies/><Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets></PackageManifest>`);
  const vsix = join(tmp, `${id}.vsix`);
  execFileSync('/usr/bin/zip', ['-q', '-r', vsix, 'extension', '[Content_Types].xml', 'extension.vsixmanifest'], {cwd: tmp});
  execFileSync(bin, ['--user-data-dir', data, '--extensions-dir', join(data, 'extensions'), '--install-extension', vsix], {stdio: 'pipe', timeout: 60_000});
  return 'installed';
}

export function args(socket = SOCKET, data = DATA) {
  return [
    '--socket', socket, '--socket-mode', '600', '--auth', 'none',
    '--user-data-dir', data, '--extensions-dir', join(data, 'extensions'),
    '--disable-telemetry', '--disable-update-check', '--disable-workspace-trust', '--disable-getting-started-override',
    '--ignore-last-opened',
  ];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  mkdirSync(DIR, {recursive: true});
  chmodSync(DIR, 0o700);
  writeSettings();
  if (existsSync(SOCKET)) rmSync(SOCKET);  // a socket left by a crash would block the listen
  const bin = process.env.CODE_SERVER_BIN ?? '/opt/homebrew/bin/code-server';
  try { installLook(bin); } catch (e) { console.error(`The terminal extension could not be installed, so the tutor will not see the terminal: ${e.message}`); }
  const child = spawn(bin, args(), {stdio: 'inherit', env: {...process.env, ANTHROPIC_API_KEY: ''}});
  const stop = () => child.kill('SIGTERM');
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  child.on('exit', code => process.exit(code ?? 0));
  console.log(`VS Code (code-server) on ${SOCKET}`);
}
