const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {gradedWork, gradedClick, refusal} = require('../lib/graded');
const {run, clickJs, file, FILE_MAX} = require('../lib/browser');
const {isWeb} = require('../lib/webview');

test('the pages where graded work is taken or handed in are named', () => {
  const graded = [
    'https://school.instructure.com/courses/1042/quizzes/5512',
    'https://school.instructure.com/courses/1042/quizzes/5512/take',
    'https://canvas.school.edu/courses/1/quizzes/2/take/questions/9',
    'https://canvas.school.edu/courses/1/quizzes/2/history?version=1',
    'https://canvas.school.edu/courses/1/assignments/44',
    'https://canvas.school.edu/courses/1/assignments/44/submissions/7',
    'https://school.quiz-lti-iad-prod.instructure.com/lti/launch',
    'https://moodle.school.edu/mod/quiz/attempt.php?attempt=3',
    'https://moodle.school.edu/mod/quiz/view.php?id=8',
    'https://moodle.school.edu/mod/assign/view.php?id=8&action=editsubmission',
    'https://learn.school.edu/webapps/assessment/take/launch.jsp?course_id=_1_1',
    'https://learn.school.edu/webapps/assignment/uploadAssignment?content_id=_2_1',
    'https://learn.school.edu/ultra/courses/_1_1/outline/assessment/_9_1/overview',
    'https://school.brightspace.com/d2l/lms/quizzing/user/attempt/quiz_start_frame_auto.d2l?qi=4',
    'https://school.brightspace.com/d2l/lms/dropbox/user/folder_submit_files.d2l?db=1',
    'https://www.gradescope.com/courses/1/assignments/2',
    'https://www.webassign.net/web/Student/Assignment-Responses/last?dep=1',
    'https://docs.google.com/forms/d/e/abc/viewform',
    'https://classroom.google.com/c/NjE/a/Njc/details',
    'https://exams.school.edu/exams/econ-final/take',
    // the same pages written another way: a dot after the host, a letter as %71, a signed-in Google account in the path
    'https://www.gradescope.com./courses/1',
    'https://canvas.school.edu./courses/1/quizzes/2/take',
    'https://canvas.school.edu/courses/1/%71uizzes/5/take',
    'https://canvas.school.edu/courses/1/assignm%65nts/5',
    'https://docs.google.com/u/0/forms/d/abc/viewform',
    'https://docs.google.com/a/school.edu/forms/d/abc/viewform',
    'https://canvas.school.edu/courses/1/quizzes/%31%32/take',
    'https://CANVAS.School.EDU/Courses/1/QUIZZES/12/Take',
    'https://school.edu/#/quizzes/12',
    'https://school.edu/app#!/courses/1/assignments/7',
    'https://school.edu/#/%71uizzes/12',
    'https://forms.gle/AbCdEf123',
    'https://forms.office.com/r/AbCdEf',
    'https://forms.office.com/Pages/ResponsePage.aspx?id=1',
  ];
  for (const u of graded) assert.ok(gradedWork(u), u);
  assert.equal(gradedWork('https://canvas.school.edu/courses/1/files/a%zz'), null);  // bad percent-encoding is matched as written, not thrown on
});

test('study material on the same sites is left alone', () => {
  const fine = [
    'https://school.instructure.com/courses/1042',
    'https://school.instructure.com/courses/1042/modules',
    'https://school.instructure.com/courses/1042/files/88/download',
    'https://school.instructure.com/courses/1042/pages/week-3-slides',
    'https://school.instructure.com/courses/1042/quizzes',  // the list of quizzes, not a quiz
    'https://school.instructure.com/courses/1042/assignments',
    'https://moodle.school.edu/mod/resource/view.php?id=8',
    'https://moodle.school.edu/course/view.php?id=2',
    'https://school.brightspace.com/d2l/le/content/1/Home',
    'https://docs.google.com/document/d/abc/edit',
    'https://classroom.google.com/c/NjE',
    'https://en.wikipedia.org/wiki/Quiz',
    'https://example.com/past-papers/2023.pdf',
    'https://school.edu/notes#quizzes-12',  // a heading on a page, not a page of its own
    'https://school.edu/reading#/week-3',
  ];
  for (const u of fine) assert.equal(gradedWork(u), null, u);
  assert.equal(gradedWork('not an address'), null);
  assert.equal(gradedWork(undefined), null);
});

test('a click that would start or hand in graded work is named by its words or by where it leads', () => {
  for (const w of ['Take the Quiz', 'Start Attempt', 'Begin exam', 'Resume Quiz', 'Submit Assignment', 'Submit Quiz', 'Turn in', '  take   the\nquiz ', 'Attempt quiz now', 'Retake the test'])
    assert.ok(gradedClick(w, ''), w);
  for (const w of ['Week 3 slides', 'Submit', 'Search', 'Start here', 'Next', 'Take notes', 'Past exam papers', 'Quiz 3 study guide'])
    assert.equal(gradedClick(w, 'https://canvas.school.edu/courses/1/modules'), null, w);
  assert.ok(gradedClick('Week 5 check', 'https://canvas.school.edu/courses/1/quizzes/9'));
  assert.equal(gradedClick('Week 5 check', ''), null);
});

test('the refusal tells the tutor to ask for the material to be pasted', () => {
  assert.match(refusal('a quiz'), /a quiz/);
  assert.match(refusal('a quiz'), /paste/);
});

// a tab at an address, recording what was done to it. Like a real one it can be listened to: go(url) is the site sending the
// tab somewhere, which a listener may stop (preventDefault) before the address changes.
function tabAt(url, answers = []) {
  const did = [], on = new Map();
  return {did, at: url, isDestroyed: () => false, isLoading: () => false, getURL() { return this.at; }, once() {},
    on(name, f) { on.set(name, [...(on.get(name) ?? []), f]); }, removeListener(name, f) { on.set(name, (on.get(name) ?? []).filter(x => x !== f)); },
    listening: () => [...on.values()].flat().length,
    go(name, to) { let stopped = false; for (const f of on.get(name) ?? []) f({url: to, preventDefault() { stopped = true; }}); if (!stopped) this.at = to; return !stopped; },
    executeJavaScript: async js => { did.push(['js', js]); return answers.length && !js.includes('document.title') ? answers.shift() : {title: 'T', text: 'the questions', length: 13}; },
    loadURL: async function (u) { did.push(['load', u]); this.at = u; }, insertText: async t => { did.push(['insert', t]); }, sendInputEvent: e => { did.push(['key', e.type]); }};
}
const QUIZ = 'https://canvas.school.edu/courses/1/quizzes/2/take';

test('the tab is never sent to graded work, and nothing is loaded', async () => {
  const tab = tabAt('https://canvas.school.edu/courses/1');
  const r = await run(tab, {do: 'open', url: QUIZ}, {isWeb});
  assert.equal(r.status, 403);
  assert.equal(r.body.graded, true);
  assert.match(r.body.error, /paste/);
  assert.deepEqual(tab.did, []);
});

test('a graded page that shows is not read, clicked or typed into', async () => {
  for (const body of [{do: 'read'}, {do: 'click', text: 'Next'}, {do: 'type', text: 'B', submit: true}]) {
    const tab = tabAt(QUIZ, [{ok: true, clicked: 'Next'}, {ok: true, field: 'answer'}]);
    const r = await run(tab, body, {isWeb});
    assert.equal(r.status, 403, body.do);
    assert.equal(r.body.text, undefined, body.do);
    assert.deepEqual(tab.did, [], body.do);  // no code ran in the page at all
  }
});

test('a harmless address that redirects to graded work never loads it: the tab stays where it was', async () => {
  const HOME = 'https://canvas.school.edu/courses/1';
  const tab = tabAt(HOME);
  // the site answers the address with a redirect to the quiz; a stopped redirect ends the load the way Electron ends it
  tab.loadURL = async function () { if (!this.go('will-redirect', QUIZ)) throw Object.assign(new Error('aborted'), {code: 'ERR_ABORTED'}); };
  const r = await run(tab, {do: 'open', url: 'https://canvas.school.edu/courses/1/modules/items/5'}, {isWeb});
  assert.deepEqual([r.status, r.body.graded, r.body.text], [403, true, undefined]);
  assert.equal(tab.at, HOME);
  assert.deepEqual(tab.did, []);  // and nothing was read
  assert.equal(tab.listening(), 0);  // the guard is on for the call only: the learner's own browsing is not held to it
  assert.equal(tab.go('will-navigate', QUIZ), true);
});

test('a click or an Enter that sends the tab to graded work is stopped the same way', async () => {
  const HOME = 'https://canvas.school.edu/courses/1';
  const clicked = tabAt(HOME, [{ok: true, clicked: 'Week 5'}]);
  const js = clicked.executeJavaScript;
  clicked.executeJavaScript = async function (code) { const out = await js(code); if (code.includes('hit.click()')) this.go('will-navigate', QUIZ); return out; };  // the page's own script goes there
  const c = await run(clicked, {do: 'click', text: 'Week 5'}, {isWeb});
  assert.deepEqual([c.status, c.body.text, clicked.at, clicked.listening()], [403, undefined, HOME, 0]);
  const typed = tabAt(HOME, [{ok: true, field: 'search'}]);
  typed.sendInputEvent = function (e) { if (e.type === 'keyUp') this.go('will-navigate', QUIZ); };
  const t = await run(typed, {do: 'type', text: 'quiz 2', submit: true}, {isWeb});
  assert.deepEqual([t.status, t.body.text, typed.at], [403, undefined, HOME]);
});

test('a page that changes its own address to graded work without loading is not handed back, and the tab goes back', async () => {
  const HOME = 'https://school.edu/#/modules';
  const tab = tabAt(HOME, [{ok: true, clicked: 'Week 5'}]);
  const js = tab.executeJavaScript;
  tab.executeJavaScript = async function (code) { const out = await js(code); if (code.includes('hit.click()')) this.at = 'https://school.edu/#/quizzes/12'; return out; };  // no navigation event at all
  let back = 0;
  tab.canGoBack = () => true; tab.goBack = function () { back++; this.at = HOME; }; tab.once = (_n, f) => f();
  const r = await run(tab, {do: 'click', text: 'Week 5'}, {isWeb});
  assert.deepEqual([r.status, r.body.text, back, tab.at], [403, undefined, 1, HOME]);
});

// the click code as it runs in a page, against one clickable thing
function clickIn(text, {words, href}) {
  let clicked = 0;
  const link = href ? {href} : null;
  const el = {innerText: words, getBoundingClientRect: () => ({width: 10, height: 10}), getAttribute: () => null, closest: () => link, scrollIntoView() {}, click() { clicked++; }};
  const out = vm.runInNewContext(clickJs(text), {document: {querySelectorAll: () => [el]}, getComputedStyle: () => ({visibility: 'visible', display: 'block'}), URL});
  return {out, clicked};
}

test('in the page, a link to graded work and a button that starts it are found and not clicked', () => {
  const quiz = clickIn('Week 5 check', {words: 'Week 5 check', href: 'https://canvas.school.edu/courses/1/quizzes/9'});
  assert.equal(quiz.clicked, 0);
  assert.equal(quiz.out.ok, false);
  assert.ok(quiz.out.graded);
  const start = clickIn('take the quiz', {words: 'Take the Quiz'});
  assert.equal(start.clicked, 0);
  assert.ok(start.out.graded);
  const slides = clickIn('week 3 slides', {words: 'Week 3 slides', href: 'https://canvas.school.edu/courses/1/files/88'});
  assert.deepEqual([slides.clicked, slides.out.ok, slides.out.clicked], [1, true, 'Week 3 slides']);
});

test('the shell passes on the page\'s refusal of a graded click', async () => {
  const tab = tabAt('https://canvas.school.edu/courses/1', [{ok: false, graded: 'a quiz'}]);
  const r = await run(tab, {do: 'click', text: 'Week 5 check'}, {isWeb});
  assert.deepEqual([r.status, r.body.graded], [403, true]);
});

// ---- a PDF fetched with the panel's own session

const {EventEmitter} = require('node:events');
const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
// Electron's net.request, standing in: hops is what the site answers in turn, each a redirect ({to}) or the response
function fakeRequest(hops) {
  const asked = [];
  const request = opts => {
    const req = new EventEmitter(), log = {url: opts.url, opts, followed: [], aborted: false};
    asked.push(log);
    let i = 0;
    const next = () => setImmediate(() => {
      if (log.aborted) return;
      const hop = hops[i++];
      if (hop.fail) return req.emit('error', new Error('net::ERR_BLOCKED_BY_CLIENT'));
      if (hop.to) { let went = false; req.followRedirect = () => { went = true; log.followed.push(hop.to); }; req.emit('redirect', 302, 'GET', hop.to, {}); if (went) next(); return; }
      const res = new EventEmitter();
      res.statusCode = hop.status ?? 200;
      res.headers = {'content-type': hop.type ?? 'application/pdf', ...(hop.length !== false && {'content-length': [String(hop.bytes.length)]})};
      req.emit('response', res);
      setImmediate(() => { if (log.aborted) return; for (let at = 0; at < hop.bytes.length && !log.aborted; at += 1000) res.emit('data', hop.bytes.subarray(at, at + 1000)); if (!log.aborted) res.emit('end'); });
    });
    req.followRedirect = () => {};
    req.abort = () => { log.aborted = true; };
    req.end = next;
    return req;
  };
  return {request, asked};
}
const SESSION = {name: 'persist:web'};
const fileTab = () => ({...tabAt('https://canvas.school.edu/courses/1'), session: SESSION});

test('a PDF comes back as its bytes, asked for with the panel\'s own session and sign-ins', async () => {
  const net = fakeRequest([{bytes: pdfBytes}]);
  const r = await run(fileTab(), {do: 'file', url: 'https://canvas.school.edu/courses/1/files/88/download'}, {isWeb, request: net.request});
  assert.equal(r.status, 200);
  assert.deepEqual(Buffer.from(r.body.pdf, 'base64'), pdfBytes);
  assert.equal(r.body.size, pdfBytes.length);
  const {url, opts} = net.asked[0];
  assert.deepEqual([url, opts.session, opts.useSessionCookies, opts.redirect], ['https://canvas.school.edu/courses/1/files/88/download', SESSION, true, 'manual']);
});

test('a file is fetched only from the public web and never from graded work', async () => {
  for (const url of ['file:///etc/passwd', 'http://127.0.0.1:8795/x.pdf', 'http://localhost:5173/a.pdf', '']) {
    const net = fakeRequest([{bytes: pdfBytes}]);
    assert.equal((await run(fileTab(), {do: 'file', url}, {isWeb, request: net.request})).status, 400, url);
    assert.deepEqual(net.asked, [], url);
  }
  const net = fakeRequest([{bytes: pdfBytes}]);
  const r = await run(fileTab(), {do: 'file', url: 'https://canvas.school.edu/courses/1/assignments/4/submissions/1?download=9'}, {isWeb, request: net.request});
  assert.deepEqual([r.status, r.body.graded, net.asked.length], [403, true, 0]);
});

test('every redirect of a file is held to the same rules: followed to the public web, stopped at graded work or this Mac', async () => {
  const ok = fakeRequest([{to: 'https://cdn.school-files.com/signed/88.pdf'}, {bytes: pdfBytes}]);
  const fine = await file(fileTab(), 'https://canvas.school.edu/files/88/download', {request: ok.request, isWeb});
  assert.equal(fine.status, 200);
  assert.deepEqual(ok.asked[0].followed, ['https://cdn.school-files.com/signed/88.pdf']);
  for (const [to, status] of [['https://canvas.school.edu/courses/1/quizzes/2/take', 403], ['https://www.gradescope.com/courses/1/assignments/2/submissions/3.pdf', 403], ['http://127.0.0.1:8795/secret.pdf', 502], ['file:///etc/passwd', 502]]) {
    const net = fakeRequest([{to}, {bytes: pdfBytes}]);
    const r = await file(fileTab(), 'https://canvas.school.edu/files/88/download', {request: net.request, isWeb});
    assert.deepEqual([r.status, r.body.pdf, net.asked[0].followed, net.asked[0].aborted], [status, undefined, [], true], to);
    assert.equal(r.body.graded, status === 403 ? true : undefined, to);
  }
  const loop = fakeRequest(Array.from({length: 9}, (_, i) => ({to: `https://a.test/hop${i}`})));
  assert.equal((await file(fileTab(), 'https://a.test/x.pdf', {request: loop.request, isWeb})).status, 502);
});

test('bytes come back only when the site says PDF and the file starts like one; too big or refused says so', async () => {
  const get = (hop, max) => file(fileTab(), 'https://a.test/x.pdf', {request: fakeRequest([hop]).request, isWeb, ...(max && {max})});
  const html = await get({bytes: Buffer.from('<html>Sign in</html>'), type: 'text/html'});
  assert.deepEqual([html.status, html.body.pdf], [415, undefined]);
  const mislabelled = await get({bytes: pdfBytes, type: 'text/html; charset=utf-8'});  // PDF bytes the site calls a page
  assert.deepEqual([mislabelled.status, mislabelled.body.pdf], [415, undefined]);
  const fake = await get({bytes: Buffer.from('<script>x</script>'), type: 'application/pdf'});  // a page the site calls a PDF
  assert.deepEqual([fake.status, fake.body.pdf], [415, undefined]);
  const denied = await get({bytes: Buffer.from('no'), status: 403});
  assert.equal(denied.status, 502);
  assert.match(denied.body.error, /403/);
  const big = Buffer.concat([pdfBytes, Buffer.alloc(4000)]);
  const declared = await get({bytes: big}, 1000);
  assert.deepEqual([declared.status, declared.body.pdf], [413, undefined]);
  const undeclared = await get({bytes: big, length: false}, 1000);  // no length header: counted as it arrives
  assert.deepEqual([undeclared.status, undeclared.body.pdf], [413, undefined]);
  assert.equal((await get({fail: true})).status, 502);
  assert.equal((await file(fileTab(), 'https://a.test/x.pdf', {isWeb})).status, 501);  // a shell that was given no way to fetch says so
  assert.ok(FILE_MAX >= 10 * 1024 * 1024);
});
