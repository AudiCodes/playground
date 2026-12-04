// Graded work is never opened, read or used by a chat's browser tools: a quiz, an assignment or an exam on a school site,
// and the homework sites where every page is one. The tutor gathers study material (slides, readings, notes, past papers);
// anything on these pages the learner pastes in themselves.
// The rule is by address, in one place. The shell uses it (lib/browser.js), the whiteboard's tools use it
// (local/board-tools.mjs), and the click check below also runs inside the page, so each function carries its own patterns
// and uses nothing but the other.

/** What kind of graded work the page at this address is ("a quiz", "an assignment", "a homework site"); null when it is not one. */
function gradedWork(url) {
  // sites where the work itself is done and handed in
  const HOSTS = /(^|\.)(gradescope\.com|turnitin\.com|webassign\.net|wileyplus\.com|examsoft\.com|proctoru\.com|honorlock\.com|proctorio\.com|mylab\.pearson\.com|pearsonmylabandmastering\.com|connect\.mheducation\.com|newconnect\.mheducation\.com|achieve\.macmillanlearning\.com|quiz-lti-[\w-]+\.instructure\.com)$/i;
  const PATHS = [
    [/\/quizzes\/\d+/i, 'a quiz'],  // Canvas: a quiz, its take page, its submissions and history
    [/\/assignments\/\d+/i, 'an assignment'],  // Canvas: an assignment and its submission pages
    [/\/mod\/quiz\//i, 'a quiz'],  // Moodle
    [/\/mod\/(assign|workshop)\//i, 'an assignment'],
    [/\/webapps\/assessment\//i, 'a test'],  // Blackboard
    [/\/webapps\/assignment\//i, 'an assignment'],
    [/\/ultra\/.*\/(assessment|test|assignment)s?(\/|$)/i, 'an assessment'],
    [/\/d2l\/lms\/quizzing\//i, 'a quiz'],  // Brightspace
    [/\/d2l\/lms\/dropbox\//i, 'an assignment'],
    [/\/(exam|quiz|test|assessment)s?\/[^/]+\/(take|attempt|start|submit)(\/|$)/i, 'an exam'],
  ];
  let u;
  try { u = new URL(String(url)); } catch { return null; }
  // a host written with a dot at its end is the same host, and a path with a letter written as %71 is the same path
  const host = u.hostname.toLowerCase().replace(/\.+$/, '');
  // a site that keeps its pages after the # ("/#/quizzes/12") is read there too
  const written = [u.pathname, /^#!?\//.test(u.hash) ? u.hash.replace(/^#!?/, '') : ''].filter(Boolean), paths = [];
  for (const p of written) { paths.push(p.toLowerCase()); try { paths.push(decodeURIComponent(p).toLowerCase()); } catch { /* not valid percent-encoding: matched as written */ } }
  const on = re => paths.some(p => re.test(p));
  if (HOSTS.test(host)) return 'a homework site';
  if (/(^|\.)(forms\.gle|forms\.office\.com|forms\.microsoft\.com)$/.test(host)) return 'a form that may be a quiz';
  if (/(^|\.)docs\.google\.com$/i.test(host) && on(/\/forms(\/|$)/i)) return 'a form that may be a quiz';
  if (/(^|\.)classroom\.google\.com$/i.test(host) && on(/\/a\/[^/]+/i)) return 'an assignment';
  const hit = PATHS.find(([re]) => on(re));
  return hit ? hit[1] : null;
}

/** Whether clicking a thing that reads `words` and leads to `href` would start or hand in graded work: what it is, or null. */
function gradedClick(words, href) {
  const START = /^(take|start|begin|resume|retake|attempt)\b.{0,40}\b(quiz|exam|test|assessment|attempt|assignment)\b|^(submit|turn in|hand in)\b.{0,40}\b(quiz|exam|test|assessment|attempt|assignment|answers|work)\b|^(turn in|hand in)$/i;
  if (START.test(String(words == null ? '' : words).replace(/\s+/g, ' ').trim())) return 'a button that starts or hands in graded work';
  return href ? gradedWork(href) : null;
}

/** What a refused call says: the tutor is told why, and what to do instead. */
const refusal = what => `That is graded work (${what}). Graded quizzes, assignments and exams are never opened, read or submitted here, and there is no other way in. Nothing was done. Ask the learner to paste the study material they want used instead.`;

module.exports = {gradedWork, gradedClick, refusal};
