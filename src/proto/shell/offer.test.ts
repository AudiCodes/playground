import {test} from 'node:test';
import assert from 'node:assert/strict';
import {alreadyOpen, offerKey, tutorOpens} from './offer';

import {saysYes, tutorOffered} from './offer';

test('the tutor offering to open something is noticed, a plain answer is not', () => {
  assert.ok(tutorOffered('<plan>\nOpening the video\n- x\n</plan>\nI can open the Karpathy Tesla AI Day 2021 talk as a panel next to this chat, and the app will ask you before it does.'));
  assert.ok(tutorOffered('Here is what to listen for.\n\nWant me to open it? And as you watch, send me anything that surprises you.'));
  assert.ok(!tutorOffered('The panel in a solar inverter converts DC to AC. Open questions remain about wear.'));
  assert.ok(!tutorOffered('<plan>\nOpening the video as a panel\n</plan>\nATP is the cell\'s energy currency.'));
  assert.ok(!tutorOffered(undefined));
});

test('a short yes accepts; a longer or hedged message does not', () => {
  for (const t of ['yes', 'Yes!', 'yeah', 'sure', 'ok open it', 'go ahead', 'yes please']) assert.ok(saysYes(t), t);
  for (const t of ['yes but first explain the long tail', 'no', 'not yet', 'what is a trigger?', 'yes, and can you also tell me how labeling works in detail']) assert.ok(!saysYes(t), t);
});

import {pickVideo} from './offer';

test('the video that was named wins over a clip about it that ranks first', () => {
  // YouTube's real order for this search on 2026-11-10
  const results = ['Andrej Karpathy on Tesla AI data engine', 'How AI Powers Self-Driving Tesla with Elon Musk and Andrej Karpathy', 'Andrej Karpathy (Tesla): CVPR 2021 (see description for better quality version)',
    'Andrej Karpathy on data annotation for Tesla Autopilot', 'Imitation learning at Tesla (Andrej Karpathy and Elon Musk)', 'Andrej Karpathy: Why Tesla Has a MASSIVE Data Advantage!! The Tesla Data Engine',
    'Andrej Karpathy Tesla Autonomous Driving Talk CVPR 2021', 'Tesla AI Day 2021'].map((title, i) => ({id: String(i), title}));
  assert.equal(pickVideo({title: 'Karpathy Tesla AI Day 2021 talk', query: 'Karpathy Tesla AI Day 2021 data engine'}, results)?.title, 'Tesla AI Day 2021');
  assert.equal(pickVideo({title: 'Karpathy CVPR 2021 keynote', query: 'Karpathy CVPR 2021 workshop keynote'}, results)?.id, '2');
});

test('with nothing to tell results apart the first one stands, and no results gives nothing', () => {
  const results = [{id: 'a', title: 'How LLMs work'}, {id: 'b', title: 'LLMs explained'}];
  assert.equal(pickVideo({title: 'Photosynthesis'}, results)?.id, 'a');
  assert.equal(pickVideo({title: 'x'}, []), undefined);
});

test('linkTimes turns timestamps in an answer into seek links', async () => {
  const {linkTimes, timeOfLink, timeInUrl} = await import('./offer');
  assert.equal(linkTimes('Karpathy starts at 48:44, Dojo at 1:45:40.'), 'Karpathy starts at [48:44](#t=2924), Dojo at [1:45:40](#t=6340).');
  assert.equal(linkTimes('A 3:1 ratio at 10:30 am, `0:15` in code, $1:02$ in math.'), 'A 3:1 ratio at 10:30 am, `0:15` in code, $1:02$ in math.');
  assert.equal(linkTimes('See [12:34](#t=754) and https://youtu.be/x?t=1:05 too'), 'See [12:34](#t=754) and https://youtu.be/x?t=1:05 too');
  assert.equal(timeOfLink('#t=2924'), 2924);
  assert.equal(timeOfLink('https://example.com/#top'), null);
  assert.equal(timeOfLink(null), null);
  assert.equal(timeInUrl('https://youtu.be/j0z4FweCy4M?t=2924'), 2924);
  assert.equal(timeInUrl('https://www.youtube.com/watch?v=j0z4FweCy4M&t=1h2m3s'), 3723);
  assert.equal(timeInUrl('https://www.youtube.com/watch?v=j0z4FweCy4M'), undefined);
});

test('two offers are the same by kind and address or search, not by title', () => {
  const a = {kind: 'youtube', title: 'Tesla AI Day 2021', query: 'Tesla AI Day 2021 Andrej Karpathy'};
  assert.equal(offerKey(a), offerKey({...a, title: 'Tesla AI Day (2021)'}));
  assert.equal(offerKey(a), offerKey({...a, query: '  tesla ai day 2021   andrej karpathy '}));
  assert.notEqual(offerKey(a), offerKey({...a, query: 'Tesla Autonomy Day 2019'}));
  const p = {kind: 'paper', title: 'Attention', url: 'https://arxiv.org/abs/1706.03762'};
  assert.equal(offerKey(p), offerKey({...p, title: 'Attention Is All You Need', url: 'https://arxiv.org/abs/1706.03762/'}));
  assert.notEqual(offerKey(p), offerKey({...p, url: 'https://arxiv.org/abs/2010.11929'}));  // same title, another paper
  assert.notEqual(offerKey({kind: 'paper', title: 'x', url: 'https://a.example/v'}), offerKey({kind: 'youtube', title: 'x', url: 'https://a.example/v'}));
  assert.equal(offerKey({kind: 'doc', title: 'Notes'}), 'doc:notes');
});

import {TEST_OFFER, asksForTest, learnerAsked, studyOn, unaskedOfferBlock} from './offer';

const MIN = 60_000, DAY = 24 * 60 * MIN, NOW = 1_800_000_000_000;
const long = 'x'.repeat(TEST_OFFER.explanation);
// a chat of n question-and-explanation rounds, one every `gap` minutes, ending now
const rounds = (n: number, gap = 5) => ({msgs: Array.from({length: n}, (_, i) => [
  {who: 'me' as const, text: `question ${i}`, at: NOW - (n - i) * gap * MIN}, {who: 'ai' as const, text: long, at: NOW - (n - i) * gap * MIN + 1000}]).flat()});
const settled = {openedAt: NOW - 20 * MIN, now: NOW, midTask: false, planOpen: false};

test('his recording: a whiteboard opened a minute ago with a short exchange gets no unasked test offer', () => {
  const study = studyOn([rounds(2, 1)]);
  assert.equal(unaskedOfferBlock({...settled, study, openedAt: NOW - MIN}), 'just-opened');
  assert.equal(unaskedOfferBlock({...settled, study}), 'too-little');
});

test('an unasked offer waits for real study: enough learner turns and tutor explanations, counted over every chat on the whiteboard', () => {
  assert.equal(unaskedOfferBlock({...settled, study: studyOn([rounds(11)])}), 'too-little');
  assert.equal(unaskedOfferBlock({...settled, study: studyOn([rounds(12)])}), null);
  // the same study spread over a main chat and two side chats counts the same
  assert.equal(unaskedOfferBlock({...settled, study: studyOn([rounds(5, 12), rounds(4), rounds(3)])}), null);
  // twelve turns answered in one-liners is not study
  const quick = {msgs: rounds(12).msgs.map(m => (m.who === 'ai' ? {...m, text: 'Yes.'} : m))};
  assert.equal(unaskedOfferBlock({...settled, study: studyOn([quick])}), 'too-little');
});

test('twelve fast rounds inside a few minutes is still too soon', () => {
  assert.equal(unaskedOfferBlock({...settled, study: studyOn([rounds(12, 1)])}), 'too-soon');
  assert.equal(unaskedOfferBlock({...settled, study: {turns: 40, explanations: 40}}), 'too-soon');  // no times kept: never assumed long enough
});

test('never while the learner is in the middle of something: an unsent message or open question, or steps still to do', () => {
  const study = studyOn([rounds(12)]);
  assert.equal(unaskedOfferBlock({...settled, study, midTask: true}), 'mid-task');
  assert.equal(unaskedOfferBlock({...settled, study, planOpen: true}), 'plan-unfinished');
});

test('after Not now the whiteboard is left alone for a week, then may be offered one again', () => {
  const study = studyOn([rounds(12)]);
  assert.equal(unaskedOfferBlock({...settled, study, declinedAt: NOW - 6 * DAY}), 'declined');
  assert.equal(unaskedOfferBlock({...settled, study, declinedAt: NOW - 8 * DAY}), null);
});

test('questions the app wrote for the tutor, question cards and file cards are not study', () => {
  const s = studyOn([{msgs: [{who: 'me', text: 'answers', quiet: true}, {who: 'ai', text: long, ask: true}, {who: 'me', text: '', file: {}}, {who: 'me', text: 'hi', at: 5}]}]);
  assert.deepEqual(s, {turns: 1, explanations: 0, first: 5, last: 5});
});

test('a test the learner asked for is never held back: the tutor says so, or their own words do', () => {
  assert.equal(learnerAsked(true, 'ok'), true);
  assert.equal(learnerAsked(false, 'test me on this'), false);  // the tutor says it is its own idea
  assert.equal(learnerAsked(undefined, 'make me a test on the whole whiteboard'), true);
  for (const t of ['test me', 'Quiz me on chapter 2', 'can you give me a mock test', 'I want a quiz', 'make a test']) assert.ok(asksForTest(t), t);
  for (const t of ['why does my test fail in pytest?', 'what is a latent?', 'the exam is on Friday', undefined]) assert.ok(!asksForTest(t), String(t));
});

test('a tutor with no tools opens what the learner asked for by saying so in one fixed line', () => {
  assert.equal(tutorOpens('A qubit holds both.\n\nI am opening it beside this chat: "Quantum Computing in the NISQ era and beyond" by John Preskill.'), true);
  assert.equal(tutorOpens('I\'m opening it next to this chat: "World Models" by David Ha.'), true);
  assert.equal(tutorOpens('I can open it as a panel next to this chat: "World Models" by David Ha. Want me to open it?'), false);  // an offer still asks
  assert.equal(tutorOpens('Opening a bank account is easy.'), false);
});
