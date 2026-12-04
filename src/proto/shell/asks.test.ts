import {test} from 'node:test';
import assert from 'node:assert/strict';
import {answersMessage, asAsks, DONT_KNOW, askedAfter, leftOpen, openAsk, partsFor, recap, reopened, said, testName, typedInstead, typedPast, withAnswer, type Asked} from './asks';
import {asksFor, kindOf} from './testSources';

const exam = (answers: Asked['answers'] = []): Asked => ({asks: asksFor(kindOf('Standard exam'), {}), answers});
const KIND = {id: 'kind', picked: ['Standard exam']};

test('questions are answered one at a time, in order, and an answer can be changed in place', () => {
  let a = exam();
  assert.equal(openAsk(a)?.id, 'kind');
  a = withAnswer(a, KIND);
  assert.equal(openAsk(a)?.id, 'exam');
  assert.equal(askedAfter(a), 2);
  a = withAnswer(withAnswer(a, {id: 'date', picked: ['This week']}), {id: 'exam', picked: ['SAT']});
  assert.deepEqual(a.answers.map(x => x.id), ['kind', 'exam', 'date'], 'answers stay in the order of the questions');
  assert.equal(openAsk(a)?.id, 'material');
  assert.equal(askedAfter(a), 0);
  a = withAnswer(a, {id: 'exam', picked: [], other: 'LSAT'});
  assert.deepEqual(a.answers.map(x => x.id), ['kind', 'exam', 'date']);
  assert.equal(said(a.asks[1], a.answers[1]), 'LSAT');
  assert.equal(openAsk(withAnswer(a, {id: 'material', skipped: true})), null);
});

test('an answer reads as what was picked plus what was typed; a skip reads as the choices it leaves standing', () => {
  const [, , date, material] = exam().asks;
  assert.equal(said(material, {id: 'material', picked: ['Official practice material', 'YouTube videos'], other: ' khanacademy.org/sat '}), 'Official practice material, YouTube videos, khanacademy.org/sat');
  assert.equal(said(date, {id: 'date', skipped: true}), 'Skipped (In 1 to 2 weeks)');
  assert.equal(said({...date, options: date.options!.map(({preset: _, ...o}) => o)}, {id: 'date', skipped: true}), 'Skipped');
});

test('the answers go to the tutor as one message, a line per question, with a skip said as a skip', () => {
  const a = exam([KIND, {id: 'exam', picked: ['SAT']}, {id: 'date', skipped: true}, {id: 'material', picked: ['Official practice material', 'YouTube videos']}]);
  assert.equal(answersMessage(a), [
    '[The learner answered by tapping choices. Each line is a question and its answer. An answer they gave is theirs: say you assumed something only for a line marked skipped.]',
    'Test (What are you studying for?): Standard exam',
    'Exam (Which exam are you taking?): SAT',
    'Date (When is the exam?): skipped, so take In 1 to 2 weeks',
    'Material (What should I build it from?): Official practice material, YouTube videos',
  ].join('\n'));
});

test('a changed answer goes to the tutor as that one line', () => {
  const a = exam([KIND, {id: 'exam', picked: ['SAT']}, {id: 'date', picked: ['This week']}]);
  assert.equal(answersMessage(a, 'date'), '[The learner changed an answer. Each line is a question and its answer. An answer they gave is theirs: say you assumed something only for a line marked skipped.]\nDate (When is the exam?): This week');
});

test('a message typed instead of answering names the question that was left open, then carries the words as written', () => {
  const sent = typedInstead('  Can you make it harder than the real thing?  ', leftOpen(exam())!);
  assert.match(sent, /^\[The learner typed this instead of answering the question "What are you studying for\?" \(Test\)\. That question is still open/);
  assert.match(sent, /ask_learner/);
  assert.ok(sent.endsWith(']\n\nCan you make it harder than the real thing?'));
});

test('what was answered before the typed message goes with it, so the tutor never loses an answer', () => {
  const a = withAnswer(withAnswer(exam(), KIND), {id: 'exam', picked: ['SAT']});
  const sent = typedInstead('about a month away', leftOpen(a)!);
  assert.equal(sent, [
    '[The learner answered by tapping choices. Each line is a question and its answer. An answer they gave is theirs: say you assumed something only for a line marked skipped.]',
    'Test (What are you studying for?): Standard exam',
    'Exam (Which exam are you taking?): SAT',
    '[The learner typed this instead of answering the question "When is the exam?" (Date). That question is still open: go by what they say here, and ask it again through ask_learner only if you still need the answer.]',
    '',
    'about a month away',
  ].join('\n'));
  assert.equal(leftOpen(withAnswer(withAnswer(a, {id: 'date', skipped: true}), {id: 'material', skipped: true})), undefined, 'with every question answered nothing is left open');
});

test('typing past a question folds the set: nothing is open, the answers so far stay, and it can be opened again where it was left', () => {
  const a = typedPast(withAnswer(exam(), KIND));
  assert.equal(a.left, 'exam');
  assert.equal(openAsk(a), null);
  assert.equal(askedAfter(a), 0);
  assert.deepEqual(a.answers, [KIND]);
  assert.equal(openAsk(withAnswer(a, {id: 'kind', picked: ['School test']})), null, 'changing an earlier answer does not reopen it');
  const back = reopened(a);
  assert.equal(openAsk(back)?.id, 'exam');
  assert.equal(openAsk(withAnswer(back, {id: 'exam', picked: ['ACT']}))?.id, 'date');
  const done = withAnswer(exam(), KIND);
  assert.equal(typedPast({...done, answers: done.asks.map(q => ({id: q.id, skipped: true as const}))}).left, undefined, 'a finished set has nothing to fold');
});

test('the recap is one line: a part per answer, without the kind of test, mid-line case for choices and the learner\'s own words as typed', () => {
  const a = exam([KIND, {id: 'exam', picked: ['SAT']}, {id: 'date', picked: ['In 1 to 2 weeks']}, {id: 'material', picked: ['Official practice material', 'YouTube videos'], other: 'Khan Academy'}]);
  assert.equal(recap([a]).map(p => p.text).join(' · '), 'SAT · in 1 to 2 weeks · official practice material, YouTube videos, Khan Academy');
  assert.deepEqual(recap([a]).map(p => p.id), ['exam', 'date', 'material']);
  assert.deepEqual(recap([exam([KIND])]), []);
  const skipped = recap([exam([KIND, {id: 'exam', picked: ['SAT']}, {id: 'date', skipped: true}])]);
  assert.deepEqual(skipped.map(p => [p.text, p.skipped]), [['SAT', false], ['in 1 to 2 weeks', true]]);
});

test('the recap carries on through the tutor\'s own questions', () => {
  const more: Asked = {asks: asAsks([{id: 'section', header: 'Section', prompt: 'Which part of the SAT?', options: [{label: 'Math'}, {label: 'Reading and Writing'}, {label: 'Both', preset: true}]}])!, answers: [{id: 'section', picked: ['Math']}]};
  const both = recap([exam([KIND, {id: 'exam', picked: ['SAT']}]), more]);
  assert.equal(both.map(p => p.text).join(' · '), 'SAT · math');
  assert.deepEqual(both.map(p => [p.set, p.id]), [[0, 'exam'], [1, 'section']], 'each part names its set, so a second set that reuses an id stays apart');
});

test('a new test is named from the first answers: the exam, the class or the topic', () => {
  assert.equal(testName(exam([KIND, {id: 'exam', picked: ['SAT']}])), 'SAT');
  assert.equal(testName(exam([KIND, {id: 'exam', picked: ['An AP exam']}])), 'AP exam');
  assert.equal(testName(exam([KIND, {id: 'exam', picked: [], other: ' ap  biology '}])), 'Ap biology');
  const school: Asked = {asks: asksFor(kindOf('School test'), {}), answers: [{id: 'kind', picked: ['School test']}, {id: 'site', picked: ['Canvas']}, {id: 'class', picked: [], other: 'Intro to Accounting'}]};
  assert.equal(testName(school), 'Intro to Accounting');
  const other: Asked = {asks: asksFor(kindOf('Something else'), {}), answers: [{id: 'kind', picked: ['Something else']}, {id: 'topic', picked: [], other: 'The causes of the French Revolution, mostly the money and the bread, less the dates'}]};
  assert.equal(testName(other), 'The causes of the French Revolution, mostly the…');
});

test('with nothing answered beyond the kind there is no name, and the kind itself is never the name', () => {
  assert.equal(testName(exam()), '');
  assert.equal(testName(exam([KIND])), '');
  assert.equal(testName({asks: asksFor(kindOf('School test'), {}), answers: [{id: 'kind', picked: ['School test']}, {id: 'site', picked: ['Canvas']}]}), '');
});

test('a test this week starts the setup card on a mock test alone; any other date, or none, on lessons and a mock test', () => {
  assert.equal(partsFor([exam([KIND, {id: 'exam', picked: ['SAT']}, {id: 'date', picked: ['This week']}])]), 'test');
  assert.equal(partsFor([exam([KIND, {id: 'exam', picked: ['SAT']}, {id: 'date', picked: ['In a month or more']}])]), 'both');
  assert.equal(partsFor([exam([KIND, {id: 'exam', picked: ['SAT']}, {id: 'date', skipped: true}])]), 'both');
  assert.equal(partsFor([exam([KIND])]), 'both');
  assert.equal(partsFor([]), 'both');
});

test('the tutor\'s questions become questions the box can show: choices when it gave two or more, typed otherwise, always with a way to say something else, and never a skip flag of the tutor\'s', () => {
  const got = asAsks([
    {id: 'section', header: 'Section', prompt: 'Which part of the SAT?', options: [{label: 'Math', hint: '70 minutes'}, {label: 'Reading and Writing'}, {label: 'Both', preset: true}], skip: true, junk: 1},
    {id: 'class', header: 'Class', prompt: 'Which class is the test for?'},
    {id: 'from', header: 'Material', prompt: 'Which of these should I use?', options: [{label: 'Week 1'}, {label: 'Week 2', preset: true}, {label: 'Week 3', preset: true}], multi: true},
  ]);
  assert.deepEqual(got, [
    {id: 'section', kind: 'choice', header: 'Section', prompt: 'Which part of the SAT?', options: [{label: 'Math', hint: '70 minutes'}, {label: 'Reading and Writing'}, {label: 'Both', preset: true}], allowOther: true, otherHint: 'Type your answer', multi: false},
    {id: 'class', kind: 'text', header: 'Class', prompt: 'Which class is the test for?', allowOther: false, otherHint: 'Type your answer', multi: false},
    {id: 'from', kind: 'choice', header: 'Material', prompt: 'Which of these should I use?', options: [{label: 'Week 1'}, {label: 'Week 2', preset: true}, {label: 'Week 3', preset: true}], allowOther: true, otherHint: 'Type your answer', multi: true},
  ]);
});

test('questions that cannot be drawn are refused whole: none, more than three, a missing prompt, the same id twice', () => {
  const q = {id: 'a', header: 'A', prompt: 'One?'};
  assert.equal(asAsks([]), null);
  assert.equal(asAsks('nope'), null);
  assert.equal(asAsks([q, {...q, id: 'b'}, {...q, id: 'c'}, {...q, id: 'd'}]), null);
  assert.equal(asAsks([{id: 'a', header: 'A'}]), null);
  assert.equal(asAsks([q, q]), null);
  assert.equal(asAsks([q])?.length, 1);
});

test('a pick-one question from the tutor has one guess at most, and more than five choices are cut to five', () => {
  const got = asAsks([{id: 'a', header: 'A', prompt: 'One?', options: ['1', '2', '3', '4', '5', '6'].map(label => ({label, preset: true}))}])!;
  assert.deepEqual(got[0].options, [{label: '1', preset: true}, {label: '2'}, {label: '3'}, {label: '4'}, {label: '5'}]);
});

test('a choice the tutor wrote as "Something else" is dropped: the card has its own, with a field to type in', () => {
  const [q] = asAsks([{id: 'next', header: 'Next', prompt: 'Where do you want to go from here?', options: [{label: 'Quantum gates'}, {label: 'Entanglement'}, {label: 'Something else', hint: 'Tell me'}, {label: 'Other'}]}])!;
  assert.deepEqual(q.options!.map(o => o.label), ['Quantum gates', 'Entanglement']);
  assert.equal(q.allowOther, true);
  assert.deepEqual(asAsks([{id: 'a', header: 'A', prompt: 'p', options: [{label: 'Something else entirely: hardware'}, {label: 'Other qubits'}]}])![0].options!.map(o => o.label), ['Something else entirely: hardware', 'Other qubits']);
});

import {asTutorOffer, dockTutorOffer, joined, offerOf, onTheBox, skipRest, type Docked} from './asks';

const link = (url: string) => offerOf({id: `map-add:${url}`, header: 'Link', prompt: 'What should I do with this?', key: `map-add:${url}`, options: [{label: 'Add it to the map', act: {do: 'open-source', url, add: true, say: url}}, {label: 'Just open it', act: {do: 'open-source', url, add: false, say: url}}]});

test('one prompt sits on the box: a question outranks an offer, offers wait in the order they came, and one he said no to is never shown', () => {
  const a = link('https://a.example/x'), b = link('https://b.example/y');
  const question: Docked = {id: 'q', need: 'question', from: 'tutor', no: 'Skip', asked: {asks: asAsks([{id: 'goal', header: 'Goal', prompt: 'What for?', options: [{label: 'Understand'}, {label: 'Build'}]}])!, answers: []}};
  const never = () => false;
  assert.equal(onTheBox(null, [], never), null);
  assert.equal(onTheBox(null, [a, b], never), a);
  assert.equal(onTheBox(question, [a, b], never), question, 'an offer never takes the box from an open question');
  assert.equal(onTheBox(null, [a, b], k => k === a.key), b, 'a declined key is skipped for good');
  assert.equal(onTheBox(null, [a], k => k === a.key), null);
});

test('the same offer raised twice is one offer, by its key, or by its words when it has no key', () => {
  const a = link('https://a.example/x'), next = dockTutorOffer(asTutorOffer({kind: 'where_next', prompt: 'Where next?', options: [{label: 'A smaller example'}, {label: 'The maths'}, {label: 'A video'}]})!, 'chat1');
  assert.equal(joined(joined([], a), link('https://a.example/x')).length, 1);
  assert.equal(joined([a], link('https://b.example/y')).length, 2);
  assert.equal(next.key, undefined, 'where-next choices are his next move: a no to them is not remembered');
  assert.equal(joined(joined([], next), {...next}).length, 1);
});

test('an app offer is one question whose options say what each does, with a plain no', () => {
  const a = link('https://a.example/x');
  assert.equal(a.need, 'offer');
  assert.equal(a.no, 'Not now');
  assert.deepEqual(a.asked.asks[0].options!.map(o => [o.label, o.act?.do, o.act?.do === 'open-source' && o.act.add]), [['Add it to the map', 'open-source', true], ['Just open it', 'open-source', false]]);
  assert.equal(a.asked.asks[0].allowOther, false, 'something else is the chat box itself');
});

test('a tutor offer is tied to its chat: the kind decides what the first option does and the key a no is remembered under', () => {
  const dock = (raw: unknown) => dockTutorOffer(asTutorOffer(raw)!, 'chat1');
  const line = dock({kind: 'open_line', prompt: 'Open the Preskill paper?', options: [{label: 'Open it'}], line: 'n2'});
  assert.deepEqual([line.key, line.from, line.no, line.asked.asks[0].header], ['open-line:chat1:n2', 'tutor', 'Not now', 'Next']);
  assert.deepEqual(line.asked.asks[0].options![0].act, {do: 'open-line', nodeId: 'n2'});
  const back = dock({kind: 'say_back', prompt: 'Say back why error rates matter?', options: [{label: "I'll try"}]});
  assert.deepEqual([back.key, back.no, back.asked.asks[0].options![0].act?.do], ['say-back:chat1', 'Skip', 'type']);
  const map = dock({kind: 'draft_map', prompt: 'Draft a map for this?', options: [{label: 'Draft it'}]});
  assert.deepEqual([map.key, map.asked.asks[0].options![0].act], ['map:first:chat1', {do: 'tell', text: 'Draft a map for what I am working on.'}]);
  const skill = dock({kind: 'skill', prompt: 'Explain it back?', options: [{label: 'Try it'}], skill: 'explain-back'});
  assert.deepEqual([skill.key, skill.asked.asks[0].options![0].act], ['skill:explain-back:chat1', {do: 'skill', id: 'explain-back'}]);
  const short = dock({kind: 'choice', prompt: 'Too long?', topic: 'Shorter source', no: 'Keep this one', options: [{label: 'Play 12:00 to 18:00', say: 'Play 12:00 to 18:00 of this video.'}, {label: 'Find a shorter one'}]});
  assert.deepEqual([short.key, short.no], ['choice:chat1:shorter-source', 'Keep this one']);
  assert.deepEqual(short.asked.asks[0].options!.map(o => o.act), [{do: 'tell', text: 'Play 12:00 to 18:00 of this video.'}, {do: 'tell', text: 'Find a shorter one'}]);
});

test('an offer the tutor cannot be held to is dropped: no options, an unknown kind, a line or skill or topic left out, its own "Other"', () => {
  for (const bad of [null, {}, {kind: 'open_line', prompt: 'Open?', options: [{label: 'Open it'}]}, {kind: 'skill', prompt: 'Try?', options: [{label: 'Try'}]}, {kind: 'choice', prompt: 'This?', options: [{label: 'Yes'}]},
    {kind: 'draft_map', prompt: 'Draft?', options: [{label: 'Something else'}]}, {kind: 'nag', prompt: 'x', options: [{label: 'y'}]}])
    assert.equal(asTutorOffer(bad), null, JSON.stringify(bad));
});

test('the set\'s own no skips every question still open and keeps the answers already given', () => {
  const asks = asAsks([{id: 'goal', header: 'Goal', prompt: 'What for?', options: [{label: 'Understand', preset: true}, {label: 'Build'}]}, {id: 'know', header: 'Know', prompt: 'What do you know?', options: [{label: 'New to it', preset: true}, {label: 'The basics'}]}])!;
  const done = skipRest({asks, answers: [{id: 'goal', picked: ['Build']}], no: 'Skip, just draft it'});
  assert.deepEqual(done.answers, [{id: 'goal', picked: ['Build']}, {id: 'know', skipped: true}]);
  assert.equal(openAsk(done), null);
  assert.match(answersMessage(done), /Know \(What do you know\?\): skipped, so take New to it/);
});

test('a message the app writes while a question stands open is not told as the learner typing past it', () => {
  // (live: a second tutor-mode stop came with the first stop's question still open; the tutor read the app's note as an
  // empty message of the learner's and answered "Your message came through without any text")
  const q = {header: 'Qubit', prompt: 'What happens to a qubit when you measure it?'};
  const sent = typedInstead('[Tutor mode is on for the video "X".]', q, true);
  assert.doesNotMatch(sent, /The learner typed this/);
  assert.match(sent, /^\[The question "What happens to a qubit when you measure it\?" \(Qubit\) was left unanswered and is closed/);
  assert.ok(sent.endsWith(']\n\n[Tutor mode is on for the video "X".]'));
});

import {briefOffer} from './asks';

test('a pressed line\'s brief is an offer on the box, remembered per channel when declined', () => {
  const b = briefOffer('chan1');
  assert.deepEqual([b.need, b.from, b.key, b.no], ['offer', 'app', 'brief:chan1', 'Not now']);
  assert.deepEqual(b.asked.asks[0].options!.map(o => [o.label, o.act]), [['Brief me', {do: 'brief'}]]);
  assert.equal(onTheBox(null, [b], k => k === 'brief:chan1'), null);
  assert.notEqual(briefOffer('chan2').key, b.key);
});

import {firstOffer, watchOffer, type Watching} from './asks';

const VID: Watching = {src: 'yt1', captions: 'yes', chapters: 6, tutor: false};
const rows = (d: Docked | null) => d!.asked.asks[0].options!.map(o => [o.label, o.act]);

test('a video line\'s first card asks how to watch it: Tutor mode first, then a brief, then just watching, and one no', () => {
  const w = watchOffer('chan1', VID)!;
  assert.deepEqual([w.need, w.from, w.no, w.asked.asks[0].prompt], ['offer', 'app', 'Not now', 'How do you want to watch this?']);
  assert.deepEqual(rows(w), [['Tutor mode', {do: 'tutor-mode', src: 'yt1'}], ['A short brief first', {do: 'brief'}], ['Just watch', {do: 'watch'}]]);
  assert.equal(w.asked.asks[0].note, undefined);
  assert.equal(w.asked.asks[0].options![0].hint, 'The video pauses at each chapter and asks one question on what was just said.');
  assert.equal(watchOffer('chan1', {...VID, chapters: 0})!.asked.asks[0].options![0].hint, 'The video pauses every few minutes and asks one question on what was just said.');
});

test('a video with no captions is offered no Tutor mode, and one quiet line says why', () => {
  for (const [captions, why] of [['none', /has no captions/], ['unread', /could not be read/]] as const) {
    const w = watchOffer('chan1', {...VID, captions})!;
    assert.deepEqual(rows(w).map(r => r[0]), ['A short brief first', 'Just watch']);
    assert.match(w.asked.asks[0].note!, why);
    assert.match(w.asked.asks[0].note!, /, so there is no Tutor mode\.$/);
  }
});

test('the card waits for the captions lookup, so it never comes up without Tutor mode and then grows it', () => {
  assert.equal(watchOffer('chan1', {...VID, captions: 'looking'}), null);
  assert.equal(firstOffer('chan1', {...VID, captions: 'looking'}), null, 'and the brief card does not stand in meanwhile');
});

test('Tutor mode already on: the card does not offer it again', () => {
  const w = watchOffer('chan1', {...VID, tutor: true})!;
  assert.deepEqual(rows(w).map(r => r[0]), ['A short brief first', 'Just watch']);
  assert.equal(w.asked.asks[0].note, undefined);
});

test('the choice is remembered per channel, under the brief card\'s key: a no given to the brief there still holds, and no other video is answered for', () => {
  const w = watchOffer('chan1', VID)!;
  assert.equal(w.key, briefOffer('chan1').key);
  assert.equal(onTheBox(null, [w], k => k === 'brief:chan1'), null);
  assert.notEqual(onTheBox(null, [watchOffer('chan2', VID)!], k => k === 'brief:chan1'), null);
});

test('a paper or a page keeps the brief card; only a video asks how to watch', () => {
  assert.deepEqual(firstOffer('chan1', null), briefOffer('chan1'));
  assert.equal(firstOffer('chan1', VID)!.asked.asks[0].header, 'Video');
});

test('a question outranks the card, his own act goes ahead of it, and a suggestion waits behind it', () => {
  const w = watchOffer('chan1', VID)!;
  const act = offerOf({id: 'a', why: 'act', header: 'Link', prompt: 'Open it?', options: [{label: 'Open it', act: {do: 'watch'}}]});
  const hint = offerOf({id: 's', why: 'suggestion', header: 'Guess first', prompt: 'A guess?', options: [{label: 'I\'ll guess', act: {do: 'watch'}}]});
  assert.equal(onTheBox(null, [hint, w], () => false)!.id, w.id);
  assert.equal(onTheBox(null, [w, act], () => false)!.id, 'a');
  assert.equal(onTheBox(null, [w], () => false, true), null, 'a check has the box to itself');
});

import {leftStanding} from './asks';

const marker = (a: unknown) => `<pg-action>${JSON.stringify(a)}</pg-action>`;
const tap = {do: 'ask', questions: [{id: 'q1', header: 'Qubit', prompt: 'What does measuring do?', options: [{label: 'Collapses it'}, {label: 'Copies it'}, {label: 'Nothing'}]}]};

test('a question or offer an answer ends on is read from the answer itself, so whoever stores the answer can keep it', () => {
  // (live: a reload during an answer that ended in a tap question stored an empty row and no question)
  const q = leftStanding(marker(tap));
  assert.equal(q.length, 1);
  assert.deepEqual([q[0].asked?.asks[0].prompt, q[0].asked?.answers], ['What does measuring do?', []]);
  const set = leftStanding(`Before the map.\n${marker({...tap, no: 'Skip, just draft it'})}`);
  assert.equal(set[0].asked?.no, 'Skip, just draft it');
  const o = leftStanding(`The next line is the Preskill paper.\n${marker({do: 'offer', offer: {kind: 'open_line', prompt: 'Open the Preskill paper?', options: [{label: 'Open it'}], line: 'n2'}})}`);
  assert.deepEqual(o, [{offered: {kind: 'open_line', prompt: 'Open the Preskill paper?', options: [{label: 'Open it'}], line: 'n2'}}]);
});

test('an answer leaves at most one question set and one offer, the last of each; other requests and broken ones leave nothing', () => {
  const two = leftStanding(marker(tap) + marker({...tap, questions: [{...tap.questions[0], prompt: 'Second?'}]}) + marker({do: 'offer', offer: {kind: 'draft_map', prompt: 'Draft a map?', options: [{label: 'Draft it'}]}}));
  assert.deepEqual(two.map(r => r.asked?.asks[0].prompt ?? r.offered?.prompt), ['Second?', 'Draft a map?']);
  assert.deepEqual(leftStanding('Plain words.'), []);
  assert.deepEqual(leftStanding(marker({do: 'status', text: 'Reading'}) + marker({do: 'ask', questions: []}) + '<pg-action>{not json</pg-action>' + '<pg-action>{"do":"ask"'), []);
});

test('the tutor\'s offer to start a project carries his words to the app, and a no is remembered for that project in that chat', () => {
  const o = asTutorOffer({kind: 'start_project', prompt: 'Start this as a project?', options: [{label: 'Start it'}], topic: 'A 3D mockup of a quantum computer in Blender'})!;
  assert.ok(o);
  const d = dockTutorOffer(o, 'chat1');
  assert.deepEqual(d.asked.asks[0].options![0].act, {do: 'project', aim: 'A 3D mockup of a quantum computer in Blender'});
  assert.equal(d.key, 'project:chat1:a-3d-mockup-of-a-quantum-computer-in-blender');
  assert.equal(d.asked.asks[0].header, 'Project');
  assert.equal(asTutorOffer({kind: 'start_project', prompt: 'Start?', options: [{label: 'Start it'}]}), null);
});

import {rankOf} from './asks';

test('one prompt is on the box at a time: a question, then what he just did, then the tutor\'s offer, then the app\'s, then a suggestion', () => {
  const of = (id: string, x: Partial<Parameters<typeof offerOf>[0]> = {}) => offerOf({id, header: 'H', prompt: `${id}?`, key: id, options: [{label: 'Yes', act: {do: 'brief'}}], ...x});
  const suggestion = of('bank:say-back:n1', {why: 'suggestion'}), brief = briefOffer('chan1'), step = of('first-step:n3'), tutor = of('offered-1', {from: 'tutor'}), paste = of('map-add:https://a.test', {why: 'act'});
  const question: Docked = {id: 'q-1', need: 'question', from: 'tutor', asked: {asks: [], answers: []}, no: 'Skip'};
  assert.deepEqual([paste, tutor, brief, step, suggestion].map(rankOf), [0, 1, 2, 2, 3]);
  // (in whatever order they were raised)
  const all = [suggestion, brief, step, tutor, paste];
  assert.equal(onTheBox(question, all, () => false), question);
  assert.equal(onTheBox(null, all, () => false), paste, 'a link pasted while a suggestion stands is asked about first');
  assert.equal(onTheBox(null, all.filter(o => o !== paste), () => false), tutor);
  assert.equal(onTheBox(null, [suggestion, brief, step], () => false), brief, 'offers of one rank keep the order they came in');
  assert.equal(onTheBox(null, [suggestion, step], k => k === step.key), suggestion, 'a declined offer gives its place to the next');
  assert.equal(onTheBox(null, [suggestion], k => k === suggestion.key), null);
});

test('a check is never something an answer ends on: the app writes its questions, the tutor does not', () => {
  assert.deepEqual(leftStanding(marker({do: 'check', questions: [{idea: 'k1', q: 'Why?', kind: 'words', points: ['because']}]})), []);
});

test('two cards from his own acts: the one he raised last is on the box, the earlier one waits behind it', () => {
  const of = (id: string) => offerOf({id, why: 'act', header: 'H', prompt: `${id}?`, key: id, options: [{label: 'Yes', act: {do: 'brief'}}]});
  const map = of('map-change'), paste = of('map-add:https://a.test'), tutor = offerOf({id: 'offered-1', from: 'tutor', header: 'H', prompt: 'p?', key: 't', options: [{label: 'Yes', act: {do: 'brief'}}]});
  assert.equal(onTheBox(null, [map, tutor, paste], () => false), paste, 'a link pasted while the /map card stands is asked about at once');
  assert.equal(onTheBox(null, [map, tutor, paste], k => k === paste.key), map, 'and the /map card is back once the link is answered');
});

// R4 finding 11: the tutor ended an answer on a question in running text, with no card. The prompt rule held 18 times in 19.
import {closingQuestion, liftClosing} from './asks';

test('a question the answer ends on is lifted out of the text, with the words before it left as they were', () => {
  assert.deepEqual(closingQuestion('Attention weighs every token against every other.\n\nThe map has three lines. Which one do you want to start with?'),
    {prompt: 'Which one do you want to start with?', rest: 'Attention weighs every token against every other.\n\nThe map has three lines.'});
  assert.deepEqual(closingQuestion('<plan>\nSourcing\n</plan>\n\nThat is the whole idea.\n\n**Ready to try it?**\n'), {prompt: 'Ready to try it?', rest: '<plan>\nSourcing\n</plan>\n\nThat is the whole idea.'});
  assert.equal(closingQuestion('It pays 20 or nothing. Do you want e.g. the short version?')?.prompt, 'Do you want e.g. the short version?');
  // (a title or an initial is not the end of a sentence)
  assert.deepEqual(closingQuestion('That is the trade.\n\nDo you want to ask Dr. Smith about it?'), {prompt: 'Do you want to ask Dr. Smith about it?', rest: 'That is the trade.'});
  assert.equal(closingQuestion('It moved. Is that the U.S. Army paper, or the one by J. Preskill?')?.prompt, 'Is that the U.S. Army paper, or the one by J. Preskill?');
});

test('the choices or the "say skip" written after the question go with it, as the card\'s quiet line', () => {
  // (the answer the critic saw, and the one in his first recording)
  assert.deepEqual(closingQuestion("I have the four links.\n\nWhat's your goal with these? You might want to understand the ideas, build one, or read the paper properly."),
    {prompt: "What's your goal with these?", note: 'You might want to understand the ideas, build one, or read the paper properly.', rest: 'I have the four links.'});
  const a1 = closingQuestion('Quantum computing uses qubits.\n\nWhat do you want to be able to do with this: understand the ideas, build or code something, or judge the field for work or investing? Or say skip.');
  assert.equal(a1?.prompt, 'What do you want to be able to do with this: understand the ideas, build or code something, or judge the field for work or investing?');
  assert.equal(a1?.note, undefined, '"say skip" is the card\'s own Skip, not words to keep');
  assert.equal(a1?.rest, 'Quantum computing uses qubits.');
});

test('a question that is not the tutor asking him is left in the text', () => {
  for (const answer of [
    'No question here.',
    'He famously asked, "What is a qubit?"',
    'The paper opens with “Why now?”',
    'The title asks *"Is attention all you need?"*',
    'Then run it:\n\n```python\nprint(ready?)\n```',
    'Still inside a block:\n\n```\nwhat now?',
    'Type `git status?`',
    'The check is `x > 0 ? a : b`. Is that `clear?`',
    '> What is the price of risk?',
    'Two things to settle:\n\n- Which book?\n- Which chapter?',
    '| Question |\n| --- |\n| Why? |',
    'Why does this work? Because the weights are shared.',
    'Why does this work? Because the weights are shared, and every position reads every other position through the same three matrices, which is the whole trick of the layer.',
    '',
  ]) assert.equal(closingQuestion(answer), null, answer);
});

test('the lifted question is a typed question on the box with a one-press Skip, and only when the answer raised no card of its own', () => {
  const text = 'The steps are on the map.\n\nWhich one do you want to start with?';
  const got = liftClosing(text, text)!;
  assert.equal(got.text, 'The steps are on the map.');
  assert.deepEqual(got.asked, {asks: [{id: 'closing', kind: 'text', header: 'Question', prompt: 'Which one do you want to start with?', allowOther: false, otherHint: 'Type your answer', multi: false}], answers: [], closing: true});
  assert.equal(openAsk(got.asked)?.must, undefined, 'it can be skipped');
  // the session already asked or offered through its tools, or is opening something the page will ask about
  for (const act of ['{"do":"ask","questions":[]}', '{"do":"offer","offer":{}}', '{"do":"check","questions":[]}', '{"do":"open_video","title":"x"}', '{"do":"make_test"}'])
    assert.equal(liftClosing(`${text}\n\n<pg-action>${act}</pg-action>`, text), null, act);
  // (a status line or a row of images raises nothing)
  assert.ok(liftClosing(`<pg-action>{"do":"status","text":""}</pg-action>\n\n${text}`, text));
  // a tutor with no tools offers to open a source in words, and the page turns that into its own card (offer.ts tutorOffered)
  assert.equal(liftClosing('', 'I can open it as a panel next to this chat: "Attention" by Vaswani. Want me to open it?'), null);
});

import {linkOffer, linksOffer} from './asks';

test('several pasted links are one card: add them to the map, open the first, or not now with the links back in the box', () => {
  const urls = ['https://arxiv.org/abs/1706.03762', 'https://jalammar.github.io/illustrated-transformer/', 'https://en.wikipedia.org/wiki/Attention'], typed = urls.join(' ');
  const o = linksOffer(urls, typed), [q] = o.asked.asks;
  assert.deepEqual([o.need, o.from, o.why, o.no, o.back, o.key], ['offer', 'app', 'act', 'Not now', typed, undefined]);
  assert.equal(q.prompt, 'What should I do with these 3 links?');
  assert.deepEqual(q.options!.map(x => x.label), ['Add them to the map', 'Just open the first']);
  assert.deepEqual(q.options![0].act, {do: 'tell', text: `Add these to the map:\n${urls.join('\n')}`, plain: true});
  assert.deepEqual(q.options![1].act, {do: 'open-source', url: urls[0], add: false, say: urls[0]});
  assert.notEqual(linksOffer(urls.slice(1), 'x').id, o.id, 'another set of links is another card');
  // on a whiteboard with no map yet a source opens beside the chat, as one pasted link does there
  assert.deepEqual(linksOffer(urls, typed, false).asked.asks[0].options![1], {label: 'Just open the first', hint: 'Beside this chat.', act: {do: 'tell', text: urls[0]}});
});

// R4 finding 21: a link he said "Not now" to opened off the map and billed a brief when pasted again, with no card.
test('a pasted link is asked about every time: its no is not remembered, because pasting it again is his own act', () => {
  const o = linkOffer('https://en.wikipedia.org/wiki/Shor%27s_algorithm', 'https://en.wikipedia.org/wiki/Shor%27s_algorithm');
  assert.equal(o.key, undefined, 'nothing to remember a no under');
  assert.equal(onTheBox(null, [o], () => true), o, 'so it shows whatever was declined before');
  assert.deepEqual([o.why, o.back, o.asked.asks[0].prompt], ['act', 'https://en.wikipedia.org/wiki/Shor%27s_algorithm', "What should I do with en.wikipedia.org/wiki/Shor's_algorithm?"]);
  assert.equal(linksOffer(['https://a.example/x', 'https://b.example/y'], 'x').key, undefined);
});

// R4 finding 14: a link card or a /map card he had not answered was gone after a reload, and the link with it.
import {cardsKept, cardsFrom} from './asks';

test('a card his own act raised is kept with the chat and comes back as it was; anything else is raised afresh', () => {
  const link = linkOffer('https://a.example/x', 'look https://a.example/x'), many = linksOffer(['https://a.example/x', 'https://b.example/y'], 'both');
  const map = offerOf({id: 'map-change', why: 'act', header: 'Map', prompt: 'What do you want to change on your map?', no: 'Nothing', options: [{label: 'Add something', act: {do: 'type', hint: 'What to add'}}]});
  const tutor = offerOf({id: 'offered-1', from: 'tutor', header: 'H', prompt: 'p?', key: 't', options: [{label: 'Yes', act: {do: 'brief'}}]}), brief = briefOffer('chan1');
  const waiting = {...link, id: 'open:x', thread: [{who: 'me', text: 'a message held back until he answers'}]};
  assert.deepEqual(cardsKept([tutor, link, brief, many, waiting, map]), [link, many, map]);
  // through storage and back: the same cards, in the same order
  assert.deepEqual(cardsFrom(JSON.parse(JSON.stringify(cardsKept([link, many, map])))), [link, many, map]);
  assert.equal(cardsFrom(JSON.parse(JSON.stringify([link])))[0].back, 'look https://a.example/x', 'the link is still his to get back');
  // what is stored is never trusted to be a card
  assert.deepEqual(cardsFrom(undefined), []);
  assert.deepEqual(cardsFrom([null, 'x', {id: 'a'}, {...link, need: 'question'}, {...link, asked: {asks: []}}, {...link, asked: {asks: [{...link.asked.asks[0], options: 'no'}], answers: []}}]), []);
});

import {heldLink} from './asks';
import {severalLinks} from './links';

test('a check in progress outranks everything: nothing else is on the box until it ends or is stopped', () => {
  // (R4 finding 13: a link pasted during a /test question ended the test)
  const paste = linkOffer('https://arxiv.org/abs/1706.03762', 'https://arxiv.org/abs/1706.03762');
  const question: Docked = {id: 'q-1', need: 'question', from: 'tutor', no: 'Skip', asked: {asks: [{id: 'a', kind: 'text', header: 'Q', prompt: 'Why?', allowOther: false, multi: false}], answers: []}};
  assert.equal(onTheBox(question, [paste], () => false, true), null);
  assert.equal(onTheBox(null, [paste], () => false, true), null);
  assert.equal(onTheBox(null, [paste], () => false, false), paste, 'the check over, the link he pasted is asked about');
});

test('a link pasted during a check is held as a card that waits, with the link kept to give back', () => {
  const url = 'https://arxiv.org/abs/1706.03762';
  // on a main session: the card a paste always gets there
  assert.deepEqual(heldLink(url, {main: true, mapped: true}), linkOffer(url, url));
  const two = `${url} https://youtu.be/dQw4w9WgXcQ`;
  assert.deepEqual(heldLink(two, {main: true, mapped: true}), linksOffer(severalLinks(two)!, two, true));
  // a link that is already a line opens that line, once the check is over
  const line = heldLink(url, {main: true, mapped: true, line: 'n3'})!;
  assert.deepEqual(line.asked.asks[0].options!.map(o => o.act), [{do: 'open-line', nodeId: 'n3'}]);
  // in a channel a pasted link opens beside the chat with no card: mid-check it waits as one, and Yes sends it as he typed it
  const held = heldLink(url, {main: false, mapped: false})!;
  assert.equal(held.why, 'act');
  assert.equal(held.back, url);
  assert.equal(held.key, undefined, 'a no is not remembered: the link goes back in the box');
  assert.deepEqual(held.asked.asks[0].options!.map(o => [o.label, o.act]), [['Open it', {do: 'tell', text: url}]]);
  assert.deepEqual(cardsKept([held]), [held], 'kept with the chat, so a reload mid-check does not lose it');
  // words around a link, or no link: his message to the tutor, which folds the check to a chip as any message does
  assert.equal(heldLink(`is this legit ${url}`, {main: false, mapped: false}), null);
  assert.equal(heldLink('entanglement', {main: true, mapped: true}), null);
});

import {markOf} from './asks';

test('a question whose right choice the tutor marked is graded by rule when he taps', () => {
  // (a Tutor mode stop: the tutor judged the answer in prose and the app never learned right or wrong)
  const [q] = asAsks([{id: 'q1', header: 'Chapter', prompt: 'What does the blockade stop?', options: [{label: 'Two atoms excited at once', right: true}, {label: 'Any atom being excited'}, {label: 'Atoms leaving the trap'}]}])!;
  assert.deepEqual(q.options!.map(o => o.right), [true, undefined, undefined]);
  assert.equal(markOf(q, {id: 'q1', picked: ['Two atoms excited at once']}), 'right');
  assert.equal(markOf(q, {id: 'q1', picked: ['Any atom being excited']}), 'wrong');
  // nothing is recorded for a skip, for his own words (no key to hold them against), or for a question with no key
  assert.equal(markOf(q, {id: 'q1', skipped: true}), null);
  assert.equal(markOf(q, {id: 'q1', picked: [], other: 'it stops a second excitation nearby'}), null);
  const [plain] = asAsks([{id: 'q2', header: 'Goal', prompt: 'What for?', options: [{label: 'Work'}, {label: 'Fun'}]}])!;
  assert.equal(markOf(plain, {id: 'q2', picked: ['Work']}), null);
  // two marked right is no key at all
  const [two] = asAsks([{id: 'q3', header: 'X', prompt: 'Which?', options: [{label: 'A', right: true}, {label: 'B', right: true}]}])!;
  assert.deepEqual(two.options!.map(o => o.right), [undefined, undefined]);
});

test('an answer that is nothing but a question is lifted whole: the question is the card and no question is left in the text', () => {
  // (it used to stay in the text, because taking it out leaves an empty answer; an empty answer before a card is what a
  // question asked through the tool leaves too)
  assert.deepEqual(closingQuestion('Which part is unclear?'), {prompt: 'Which part is unclear?', rest: ''});
  assert.deepEqual(closingQuestion('<plan>\nAsking\n</plan>\n\nWhich part is unclear?'), {prompt: 'Which part is unclear?', rest: '<plan>\nAsking\n</plan>'});
  assert.deepEqual(closingQuestion('What do you want this for? You might want to build something or just follow the news.'),
    {prompt: 'What do you want this for?', note: 'You might want to build something or just follow the news.', rest: ''});
  const got = liftClosing('Which part is unclear?', 'Which part is unclear?')!;
  assert.deepEqual([got.text, got.asked.asks[0].prompt, got.asked.closing], ['', 'Which part is unclear?', true]);
});

test('a question with one choice shows that choice and "Not now": a card always has something to press', () => {
  const [q] = asAsks([{id: 'goal', header: 'Goal', prompt: 'Take this goal for the project?', options: [{label: 'Take this goal'}]}])!;
  assert.equal(q.kind, 'choice');
  assert.deepEqual(q.options!.map(o => o.label), ['Take this goal', 'Not now']);
});

test('a quiz question says "I don\'t know" where others say Skip, and that press is his answer, never a skip', () => {
  const [q] = asAsks([{id: 'q1', header: 'Quiz', prompt: 'What does a 0.6 amplitude give?', quiz: true, options: [{label: '0.36'}, {label: '0.6'}, {label: '0.4'}]}])!;
  assert.equal(q.quiz, true);
  assert.equal(asAsks([{id: 's', header: 'Stop', prompt: 'Which?', options: [{label: 'A', right: true}, {label: 'B'}]}])![0].quiz, true, 'a Tutor mode stop is one');
  assert.equal(asAsks([{id: 'e', header: 'Exam', prompt: 'When?', options: [{label: 'Soon', preset: true}, {label: 'Later'}]}])![0].quiz, undefined, 'a planning question keeps its Skip');
  assert.equal(said(q, {id: 'q1', picked: [], other: DONT_KNOW}), "I don't know");
});
