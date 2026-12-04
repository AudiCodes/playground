const {test} = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const svc = require('../lib/services');
const {SERVICES, toStart, mergePath, tcpUp, logFile, check, childEnv} = svc;
const {isAppUrl, isExternal, isFrameUrl, limiter, allowPermission} = require('../lib/nav');
const {boundsFrom, testMode} = require('../lib/state');

test('only the services that did not answer are started', () => {
  assert.deepEqual(toStart(SERVICES, {convex: true, vite: true, bridge: false}).map(s => s.id), ['bridge']);
  assert.deepEqual(toStart(SERVICES, {convex: true, vite: true, bridge: true}), []);
  assert.equal(toStart(SERVICES, {}).length, 3);
});

test('each service has a command, a probe and a log under ~/.playground-local', () => {
  for (const s of SERVICES) { assert.ok(s.argv.length && s.probe && s.waitMs > 0); assert.match(logFile(s.id), /\.playground-local\/desktop-\w+\.log$/); }
});

test('the child PATH puts the login shell first and lists each directory once', () => {
  assert.equal(mergePath('/a:/b', '/b:/usr/bin', '/Users/x').split(':').slice(0, 3).join(':'), '/a:/b:/usr/bin');
  assert.ok(mergePath('', '', '/Users/x').split(':').includes('/opt/homebrew/bin'));
  assert.ok(!mergePath('relative:/a', '', '/Users/x').split(':').includes('relative'));
});

const VITE_PAGE = '<!doctype html><html><head><script type="module" src="/@vite/client"></script><title>Playground</title></head><body><div id="root"></div><script type="module" src="/src/proto/shell/main.tsx?t=1"></script></body></html>';
const serve = async handler => { const server = http.createServer(handler); await new Promise(r => server.listen(0, '127.0.0.1', r)); return {port: server.address().port, close: () => new Promise(r => { server.closeAllConnections?.(); server.close(r); })}; };

test('each service is told from anything else by what it answers', () => {
  assert.equal(svc.looksLikeVite({status: 200, body: VITE_PAGE}), true);
  assert.equal(svc.looksLikeVite({status: 200, body: '<title>Some other dev server</title><script src="/@vite/client"></script>'}), false);
  assert.equal(svc.looksLikeVite({status: 404, body: VITE_PAGE}), false);
  assert.equal(svc.looksLikeVite(null), false);
  assert.equal(svc.looksLikeConvex({status: 200, body: 'unknown'}), true);
  assert.equal(svc.looksLikeConvex({status: 200, body: '1.27.3\n'}), true);
  assert.equal(svc.looksLikeConvex({status: 200, body: '<html>hello</html>'}), false);
  assert.equal(svc.looksLikeConvex({status: 500, body: 'unknown'}), false);
  assert.equal(svc.looksLikeBridgeRefusal({status: 401, body: '{"error":{"message":"Wrong or missing bridge token.","type":"bridge_error","code":401}}'}), true);
  assert.equal(svc.looksLikeBridgeRefusal({status: 401, body: 'Unauthorized'}), false);
  assert.equal(svc.looksLikeBridgeRefusal({status: 200, body: '{"ok":true}'}), false);
  assert.equal(svc.looksLikeBridge({status: 200, body: '{"sessions":[]}'}), true);
  assert.equal(svc.looksLikeBridge({status: 200, body: '{"ok":true}'}), false);
});

test('a port is up only when the service itself answers; something else on it is "other"; nothing is "down"', async () => {
  const vite = await serve((_q, res) => res.end(VITE_PAGE));
  const squat = await serve((_q, res) => { res.writeHead(200); res.end('<html><title>Not Playground</title></html>'); });
  const at = (kind, port, extra = {}) => ({probe: {kind, url: `http://127.0.0.1:${port}/`, ...extra}});
  assert.equal(await check(at('vite', vite.port)), 'up');
  assert.equal(await check(at('vite', squat.port)), 'other');
  assert.equal(await check(at('convex', squat.port)), 'other');
  assert.equal(await check(at('bridge', squat.port, {tokenFile: '/nonexistent'})), 'other');
  await vite.close(); await squat.close();
  assert.equal(await check(at('vite', vite.port)), 'down');
  assert.equal(await tcpUp('127.0.0.1', vite.port, 500), false);
});

test('the bridge token goes only to something that first answered as the bridge, and only the right token counts', async () => {
  const seen = [];
  const refusal = '{"error":{"message":"Wrong or missing bridge token.","type":"bridge_error","code":401}}';
  const bridge = await serve((q, res) => { seen.push(q.headers.authorization ?? null); if (q.headers.authorization === 'Bearer good') res.end('{"sessions":[]}'); else { res.writeHead(401); res.end(refusal); } });
  const service = {probe: {kind: 'bridge', url: `http://127.0.0.1:${bridge.port}/v1/sessions`, tokenFile: 'x'}};
  assert.equal(await check(service, () => 'good'), 'up');
  assert.deepEqual(seen, [null, 'Bearer good']);
  assert.equal(await check(service, () => 'stale'), 'other');
  assert.equal(await check(service, () => { throw new Error('no file'); }), 'other');
  await bridge.close();
  // a squatter never sees the token: it fails the first, tokenless, question
  const heard = [];
  const squat = await serve((q, res) => { heard.push(q.headers.authorization ?? null); res.end('{"sessions":[]}'); });
  assert.equal(await check({probe: {kind: 'bridge', url: `http://127.0.0.1:${squat.port}/v1/sessions`, tokenFile: 'x'}}, () => 'good'), 'other');
  assert.deepEqual(heard, [null]);
  await squat.close();
});

test('a started service gets a trimmed environment: the basics, what it is given, and only its named extras', () => {
  const from = {HOME: '/Users/x', USER: 'x', SHELL: '/bin/zsh', LANG: 'en_GB.UTF-8', TMPDIR: '/tmp/x', PATH: '/ignored', OPENROUTER_API_KEY: 'secret', ANTHROPIC_API_KEY: 'secret', PG_DESKTOP_TEST: '{}', PG_DESKTOP_TEST_TOKEN: 'secret', CLAUDE_BIN: '/opt/claude', PLAYGROUND_SESSION_FORK: '1', ELECTRON_RUN_AS_NODE: '1'};
  const bridge = childEnv(SERVICES.find(s => s.id === 'bridge'), '/a:/b', from);
  assert.deepEqual(bridge, {HOME: '/Users/x', USER: 'x', SHELL: '/bin/zsh', LANG: 'en_GB.UTF-8', TMPDIR: '/tmp/x', CLAUDE_BIN: '/opt/claude', PLAYGROUND_SESSION_FORK: '1', PATH: '/a:/b'});
  const convex = childEnv(SERVICES.find(s => s.id === 'convex'), '/a', from);
  assert.deepEqual(convex, {HOME: '/Users/x', USER: 'x', SHELL: '/bin/zsh', LANG: 'en_GB.UTF-8', TMPDIR: '/tmp/x', CONVEX_AGENT_MODE: 'anonymous', PATH: '/a'});
  assert.match(svc.heldBy(SERVICES.find(s => s.id === 'vite')), /Port 5173 is in use by something that is not Playground/);
});

test('test settings count only with a private token file that matches', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-desktop-test-'));
  const token = 'a'.repeat(40), env = {PG_DESKTOP_TEST_DIR: dir, PG_DESKTOP_TEST_TOKEN: token, PG_DESKTOP_TEST: '{"noBrowser":true}'};
  assert.equal(testMode(env), null);  // no file yet
  fs.writeFileSync(path.join(dir, 'test-token'), token, {mode: 0o600});
  assert.deepEqual(testMode(env), {dir, opts: {noBrowser: true}});
  assert.equal(testMode({...env, PG_DESKTOP_TEST_TOKEN: 'b'.repeat(40)}), null);
  assert.equal(testMode({...env, PG_DESKTOP_TEST_TOKEN: 'short'}), null);
  assert.equal(testMode({...env, PG_DESKTOP_TEST_TOKEN: 'é'.repeat(40)}), null);
  assert.equal(testMode({PG_DESKTOP_TEST: '{"noBrowser":true}'}), null);
  assert.equal(testMode({...env, PG_DESKTOP_TEST_DIR: 'relative'}), null);
  assert.equal(testMode({...env, PG_DESKTOP_TEST: 'not json'}), null);
  fs.chmodSync(path.join(dir, 'test-token'), 0o644);
  assert.equal(testMode(env), null);  // a token file others can read does not count
  fs.rmSync(dir, {recursive: true});
});

test('the window stays on the app and the local backend site', () => {
  assert.equal(isAppUrl('http://localhost:5173/?at=board/1'), true);
  assert.equal(isAppUrl('http://127.0.0.1:3211/api/auth/callback'), true);
  assert.equal(isAppUrl('http://localhost:5173.evil.example/'), false);
  assert.equal(isAppUrl('https://example.com/'), false);
  assert.equal(isAppUrl('file:///etc/passwd'), false);
  assert.equal(isExternal('https://arxiv.org/abs/2602.16710'), true);
  assert.equal(isExternal('mailto:a@b.co'), false);
  assert.equal(isExternal('http://example.com/'), true);
  assert.equal(isExternal('file:///etc/passwd'), false);
  assert.equal(isExternal('javascript:alert(1)'), false);
  assert.equal(isExternal('http://localhost:5173/x'), false);
});

test('frames may load the web and inert schemes only; links leave a few at a time', () => {
  for (const ok of ['https://www.youtube-nocookie.com/embed/x', 'https://arxiv.org/pdf/2602.16710', 'http://127.0.0.1:3211/x', 'about:blank', 'blob:http://localhost:5173/abc', 'data:text/html,hi']) assert.equal(isFrameUrl(ok), true, ok);
  for (const no of ['file:///etc/passwd', 'javascript:alert(1)', 'slack://open', 'not a url']) assert.equal(isFrameUrl(no), false, no);
  let t = 0;
  const may = limiter(3, 10_000, () => t);
  assert.deepEqual([may(), may(), may(), may()], [true, true, true, false]);
  t = 9_999; assert.equal(may(), false);
  t = 10_000; assert.equal(may(), true);
});

test('the microphone, clipboard and fullscreen are allowed for the app; the camera and the rest are not', () => {
  const app = 'http://localhost:5173/';
  assert.equal(allowPermission('media', {requestingUrl: app, mediaTypes: ['audio']}), true);
  assert.equal(allowPermission('media', {requestingUrl: app, mediaTypes: ['audio', 'video']}), false);
  assert.equal(allowPermission('media', {requestingUrl: app, mediaTypes: []}), false);
  assert.equal(allowPermission('media', {requestingUrl: 'https://www.youtube-nocookie.com/embed/x', mediaTypes: ['audio']}), false);
  assert.equal(allowPermission('clipboard-read', {requestingUrl: app}), true);
  assert.equal(allowPermission('geolocation', {requestingUrl: app}), false);
  assert.equal(allowPermission('notifications', {requestingUrl: app}), false);
  assert.equal(allowPermission('fullscreen', {requestingUrl: 'https://www.youtube-nocookie.com/embed/x'}), true);
});

test('saved bounds are used only when they are on a connected display', () => {
  const displays = [{x: 0, y: 25, width: 1470, height: 900}];
  assert.deepEqual(boundsFrom({x: 100, y: 100, width: 1200, height: 800}, displays), {x: 100, y: 100, width: 1200, height: 800});
  assert.deepEqual(boundsFrom({x: 5000, y: 100, width: 1200, height: 800}, displays), {width: 1440, height: 900});
  assert.deepEqual(boundsFrom({x: 0, y: 0, width: 100, height: 100}, displays), {width: 1440, height: 900});
  assert.deepEqual(boundsFrom(undefined, displays), {width: 1440, height: 900});
});
