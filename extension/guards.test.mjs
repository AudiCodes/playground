// node --test extension/*.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {verdict, gradedWork, blockedKind, privateHost, siteOf, whereOf, netRules} from './guards.js';

const desktop = createRequire(import.meta.url)('../desktop/lib/graded.js');

const code = url => { const v = verdict(url); return v.ok ? 'ok' : v.code; };

test('study pages pass: course material, readings, library and publisher pages', () => {
  for (const url of [
    'https://canvas.school.edu/courses/1042/modules',
    'https://canvas.school.edu/courses/1042/files/88231?module_item_id=4',
    'https://canvas.school.edu/courses/1042/pages/week-3-trade-theory',
    'https://moodle.school.edu/course/view.php?id=12',
    'https://moodle.school.edu/mod/resource/view.php?id=991',
    'https://school.brightspace.com/d2l/le/content/1234/Home',
    'https://blackboard.school.edu/webapps/blackboard/content/listContent.jsp?course_id=_1_1',
    'https://www.jstor.org/stable/2118477',
    'https://www.worldbank.org/en/publication/wdr2024',
    'https://stripe.com/docs/api',
    'https://www.imf.org/en/topics/balance-of-payments',
    'https://mail.google.com/mail/u/0/#inbox',
    'https://en.wikipedia.org/wiki/Bank',
    'http://course.pgtest.example:5000/week3',
  ]) assert.equal(code(url), 'ok', url);
});

test('a quiz, exam or assignment attempt on Canvas, Blackboard, Moodle or D2L is refused as graded work, and the refusal says so', () => {
  const graded = {
    'https://canvas.school.edu/courses/1042/quizzes/5521': 'a quiz',
    'https://canvas.school.edu/courses/1042/quizzes/5521/take': 'a quiz',
    'https://canvas.school.edu/courses/1042/quizzes/5521/take/questions/9': 'a quiz',
    'https://canvas.school.edu/courses/1042/assignments/301': 'an assignment',
    'https://canvas.school.edu/courses/1042/assignments/301/submissions/77': 'an assignment',
    'https://school.quiz-lti-iad-prod.instructure.com/lti/launch': 'a homework site',
    'https://blackboard.school.edu/webapps/assessment/take/launch.jsp?course_assessment_id=_9_1': 'a test',
    'https://blackboard.school.edu/webapps/assignment/uploadAssignment?content_id=_3_1': 'an assignment',
    'https://blackboard.school.edu/ultra/courses/_1_1/outline/assessment/_22_1/overview': 'an assessment',
    'https://moodle.school.edu/mod/quiz/attempt.php?attempt=991&cmid=4': 'a quiz',
    'https://moodle.school.edu/mod/quiz/view.php?id=4': 'a quiz',
    'https://moodle.school.edu/mod/assign/view.php?id=7': 'an assignment',
    'https://school.brightspace.com/d2l/lms/quizzing/user/attempt/quiz_start_frame_auto.d2l?ou=1&qi=2': 'a quiz',
    'https://school.brightspace.com/d2l/lms/dropbox/user/folder_submit_files.d2l?db=5&ou=1': 'an assignment',
    'https://lms.school.edu/exams/midterm-2/attempt': 'an exam',
    'https://www.gradescope.com/courses/1/assignments/2': 'a homework site',
    'https://docs.google.com/forms/d/e/abc/viewform': 'a form that may be a quiz',
  };
  for (const [url, what] of Object.entries(graded)) {
    const v = verdict(url);
    assert.deepEqual([v.ok, v.code, v.what], [false, 'graded', what], url);
    assert.match(v.message, /graded work .*never opened or read/);
  }
});

test('graded work cannot be reached by rewriting the address', () => {
  for (const url of [
    'https://canvas.school.edu/courses/1/%71uizzes/5/take',        // a letter written as %71
    'https://CANVAS.school.edu./courses/1/QUIZZES/5/take',         // case, and a dot at the end of the host
    'https://canvas.school.edu/#/courses/1/quizzes/5',             // the page kept after the #
    'https://canvas.school.edu/courses/1/quizzes/5?x=/modules',
  ]) assert.equal(code(url), 'graded', url);
});

test('the graded-work rule is the desktop app\'s rule, address for address', () => {
  const corpus = [
    'https://canvas.school.edu/courses/1/quizzes/5/take', 'https://canvas.school.edu/courses/1/modules', 'https://canvas.school.edu/courses/1/assignments/3',
    'https://moodle.school.edu/mod/quiz/attempt.php', 'https://moodle.school.edu/mod/workshop/view.php', 'https://moodle.school.edu/mod/page/view.php',
    'https://bb.school.edu/webapps/assessment/take', 'https://bb.school.edu/ultra/courses/_1/outline/tests/_2', 'https://d2l.school.edu/d2l/lms/quizzing/x', 'https://d2l.school.edu/d2l/lms/dropbox/x',
    'https://d2l.school.edu/d2l/le/content/1', 'https://www.webassign.net/x', 'https://forms.gle/abc', 'https://docs.google.com/document/d/1', 'https://docs.google.com/forms/d/1',
    'https://classroom.google.com/c/abc/a/def', 'https://classroom.google.com/c/abc', 'https://x.edu/exam/1/start', 'https://x.edu/tests/abc/submit/', 'https://x.edu/#!/quizzes/9', 'not a url',
  ];
  for (const url of corpus) assert.equal(gradedWork(url), desktop.gradedWork(url), url);
});

test('banking, payment, password-manager and sign-in sites are refused', () => {
  const blocked = {
    'https://www.chase.com/personal/checking': 'a bank or brokerage',
    'https://secure.bankofamerica.com/login': 'a bank or brokerage',
    'https://onlinebanking.somecreditunion.org/': 'a bank or brokerage',
    'https://bank.example.com/accounts': 'a bank or brokerage',
    'https://robinhood.com/account': 'a bank or brokerage',
    'https://www.coinbase.com/home': 'a bank or brokerage',
    'https://www.paypal.com/myaccount': 'a payment site',
    'https://pay.school.edu/tuition': 'a payment site',
    'https://checkout.stripe.com/c/pay/cs_live_1': 'a payment site',
    'https://www.flywire.com/pay/neu': 'a payment site',
    'https://my.1password.com/vaults': 'a password manager',
    'https://vault.bitwarden.com/': 'a password manager',
    'https://passwords.google.com/': 'a password manager',
    'https://accounts.google.com/signin': 'an account sign-in or security page',
  };
  for (const [url, what] of Object.entries(blocked)) {
    const v = verdict(url);
    assert.deepEqual([v.ok, v.code, v.what], [false, 'blocked', what], url);
  }
});

test('a checkout path on any site, and a page for writing mail, are refused', () => {
  for (const url of [
    'https://bookstore.school.edu/checkout', 'https://shop.example.com/cart/checkout/step-2', 'https://publisher.example.com/Payment/', 'https://store.example.com/billing',
    'https://store.example.com/%63heckout', 'https://store.example.com/#/checkout', 'https://publisher.example.com/pay.html',
  ]) assert.equal(blockedKind(url), 'a checkout or payment page', url);
  for (const url of [
    'https://mail.google.com/mail/u/0/#inbox?compose=new', 'https://mail.google.com/mail/?view=cm&to=a@b.c', 'https://outlook.office.com/mail/deeplink/compose',
    'https://outlook.live.com/mail/0/deeplink/compose?to=x', 'https://webmail.school.edu/?_task=mail&_action=compose',
  ]) assert.equal(blockedKind(url), 'a page for writing mail', url);
  for (const url of ['https://canvas.school.edu/logout', 'https://x.edu/account/delete', 'https://news.example.com/unsubscribe/abc', 'https://x.edu/users/sign-out'])
    assert.equal(blockedKind(url), 'a link that signs out or deletes something', url);
  // near misses stay readable
  for (const url of ['https://example.com/articles/the-gender-pay-gap', 'https://example.com/paying-attention', 'https://news.example.com/checkout-lines-get-longer', 'https://example.com/compose'])
    assert.equal(blockedKind(url), null, url);
});

test('this computer, a private network and anything that is not a plain web address are refused', () => {
  for (const url of ['http://127.0.0.1:8795/v1/sessions', 'http://localhost:3000/', 'http://192.168.1.1/admin', 'http://10.0.0.5/', 'http://172.20.1.1/', 'http://169.254.169.254/latest/meta-data',
    'http://[::1]/', 'http://2130706433/', 'http://0x7f.1/', 'http://printer.local/', 'http://intranet/', 'https://wiki.corp/', 'http://router.lan/'])
    assert.equal(code(url), 'blocked', url);
  for (const url of ['file:///etc/passwd', 'chrome://settings', 'javascript:alert(1)', 'data:text/html,hi', 'chrome-extension://abc/popup.html', 'not an address', '', 'https://user:pass@example.com/'])
    assert.equal(code(url), 'bad_address', url);
  assert.equal(privateHost('example.com'), false);
  assert.equal(privateHost('8.8.8.8'), false);
});

test('a site is asked about by host, and the log keeps where but never a query or fragment', () => {
  assert.deepEqual(siteOf(new URL('https://Canvas.School.edu:8443/courses/1?x=1')), {site: 'canvas.school.edu', origins: ['https://canvas.school.edu/*']});
  assert.equal(whereOf('https://canvas.school.edu/courses/1/files?token=SECRET#frag'), 'canvas.school.edu/courses/1/files');
  assert.equal(whereOf('nope'), '');
});

test('the requests the browser refuses to send for Playground\'s tabs are the same rules as the address check', () => {
  const rules = netRules();
  // as Chrome reads them: a regexFilter is tried on the whole address without regard to case; requestDomains match a host and its subdomains
  const fenced = url => { const host = new URL(url).hostname; return rules.some(r => r.regexFilter ? new RegExp(r.regexFilter, 'i').test(url) : r.requestDomains.some(d => host === d || host.endsWith(`.${d}`))); };
  for (const url of [
    'https://canvas.school.edu/courses/1/quizzes/5/take', 'https://canvas.school.edu/courses/1/assignments/3/submissions/9', 'https://moodle.school.edu/mod/quiz/attempt.php?attempt=1',
    'https://moodle.school.edu/mod/assign/view.php', 'https://bb.school.edu/webapps/assessment/take/launch.jsp', 'https://bb.school.edu/ultra/courses/_1/outline/assessment/_2/overview',
    'https://d2l.school.edu/d2l/lms/quizzing/user/attempt/x', 'https://d2l.school.edu/d2l/lms/dropbox/user/folder', 'https://x.edu/exams/midterm/attempt', 'https://x.edu/tests/abc/submit/',
    'https://www.gradescope.com/courses/1', 'https://a.quiz-lti-iad-prod.instructure.com/lti/launch', 'https://forms.gle/abc',
    'https://shop.example.com/cart/checkout/step-2', 'https://store.example.com/billing', 'https://publisher.example.com/pay.html', 'https://x.edu/logout', 'https://x.edu/account/delete?id=1',
    'https://www.chase.com/personal', 'https://secure.bankofamerica.com/login', 'https://www.paypal.com/myaccount', 'https://my.1password.com/vaults', 'https://accounts.google.com/signin',
  ]) { assert.equal(fenced(url), true, url); assert.equal(verdict(url).ok, false, url); }
  // and they never stop a study page
  for (const url of [
    'https://canvas.school.edu/courses/1042/modules', 'https://canvas.school.edu/courses/1042/files/88231?module_item_id=4', 'https://moodle.school.edu/mod/resource/view.php?id=991',
    'https://school.brightspace.com/d2l/le/content/1234/Home', 'https://www.jstor.org/stable/2118477', 'https://example.com/articles/the-gender-pay-gap', 'https://example.com/?next=/quizzes/5',
    'https://www.imf.org/en/topics/balance-of-payments', 'https://stripe.com/docs/api',
  ]) { assert.equal(fenced(url), false, url); assert.equal(verdict(url).ok, true, url); }
  for (const r of rules) assert.ok((typeof r.regexFilter === 'string') !== Array.isArray(r.requestDomains));
});
