// New test, the pure half (NewTest.tsx draws it): the kinds of test, as one table, and the questions each kind opens on.
// The questions are fixed here so they show the instant a kind is picked, with no model wait. Adding a kind is a row here;
// the screen and the app read the table and never name a kind themselves.
import type {Ask, AskOption, Asked} from './asks';

/** What is known before anything is asked: the saved school site, the connected sources that are on (by name, as the
 *  companion detects them), and the whiteboards a test can be made from. */
export type Given = {school?: string; connected?: string[]; boards?: {id: string; title: string; age?: string}[]};

/** Where a start lands: the chat that makes tests, opened on what was answered (and what was typed instead, if anything),
 *  or a whiteboard that is asked for a test on itself. */
export type TestStart = {to: 'builder'; asked: Asked; typed?: string} | {to: 'board'; id: string};

export type TestKind = {
  id: 'standardized' | 'school' | 'board' | 'other';
  label: string; hint: string;
  /** the questions this kind asks, in order, given what is known. A whiteboard asks only which one. */
  asks: (g: Given) => Ask[];
};

const date = (prompt: string): Ask => ({
  id: 'date', kind: 'choice', header: 'Date', prompt, allowOther: true, otherHint: 'Type a date', multi: false,
  options: [
    {label: 'This week', hint: 'A mock test on the main points'},
    {label: 'In 1 to 2 weeks', hint: 'Lessons first, then a mock test', preset: true},
    {label: 'In a month or more', hint: 'The full set of lessons'},
    {label: 'No date yet', hint: "I'm just practising"},
  ],
});

/** A connected source the learner can build from, by the name the companion gives it. Others are not offered. */
const CONNECTED: Record<string, string> = {
  'Google Drive': "Connected. I'll look for notes and files that match",
  Notion: "Connected. I'll look for pages that match",
};
const YOUTUBE: AskOption = {label: 'YouTube videos', hint: "I'll find good explainers for each topic"};
const OWN: AskOption = {label: 'My own notes or files', hint: 'You paste or upload them'};

/** What to build from: this kind's own sources first, then YouTube, then every connected source that is on, then the learner's own. */
const material = (first: AskOption[], g: Given): Ask => ({
  id: 'material', kind: 'choice', header: 'Material', prompt: 'What should I build it from?', allowOther: true, otherHint: 'Paste a link, or say where to look', multi: true,
  options: [...first, YOUTUBE, ...Object.keys(CONNECTED).filter(n => g.connected?.includes(n)).map(n => ({label: n, hint: CONNECTED[n]})), OWN],
});

export const TEST_KINDS: TestKind[] = [
  {id: 'standardized', label: 'Standard exam', hint: 'SAT, ACT, AP, GMAT and others',
    asks: g => [
      {id: 'exam', kind: 'choice', header: 'Exam', prompt: 'Which exam are you taking?', allowOther: true, otherHint: "Type the exam's name", multi: false, must: true,
        options: [{label: 'SAT'}, {label: 'ACT'}, {label: 'An AP exam'}, {label: 'GMAT'}]},
      date('When is the exam?'),
      material([{label: 'Official practice material', hint: "I'll find the exam's own sample questions online", preset: true}], g),
    ]},
  {id: 'school', label: 'School test', hint: 'A quiz, midterm or final',
    asks: g => [
      ...(g.school ? [] : [{id: 'site', kind: 'choice', header: 'School site', prompt: 'Where does your class post its slides and readings?', allowOther: true, otherHint: "Paste the site's address", multi: false, must: true,
        options: [{label: 'Canvas'}, {label: 'Blackboard'}, {label: 'Google Classroom'}, {label: "It isn't online", hint: "I'll paste or upload my notes"}]} satisfies Ask]),
      {id: 'class', kind: 'text', header: 'Class', prompt: 'Which class is the test for?', allowOther: false, otherHint: 'Like Intro to Accounting', multi: false, must: true},
      date('When is the test?'),
      material([
        ...(g.school ? [{label: 'My school site', hint: 'Slides, readings and notes your teacher posted', preset: true}] : []),
        {label: 'Old exams from the class', hint: 'If there are any, the mock test will copy their style', preset: true},
      ], g),
    ]},
  {id: 'board', label: 'From a whiteboard', hint: 'Everything on a whiteboard you studied here',
    asks: g => [{id: 'board', kind: 'choice', header: 'Whiteboard', prompt: 'Which whiteboard?', allowOther: false, multi: false, must: true,
      options: (g.boards ?? []).map(b => ({label: b.title, ...(b.age && {hint: b.age})}))}]},
  {id: 'other', label: 'Something else', hint: 'Tell me in your own words',
    asks: g => [
      {id: 'topic', kind: 'text', header: 'Topic', prompt: 'What do you want to be tested on?', allowOther: false, otherHint: 'Like the French Revolution, or chapter 4 of my biology book', multi: false, must: true},
      date('Is there a date you need to be ready by?'),
      material([{label: 'The web', hint: "I'll find and read good sources", preset: true}], g),
    ]},
];

/** The first question of every new test: what kind it is. Its choices are the table's rows. */
export const KIND_ASK: Ask = {id: 'kind', kind: 'choice', header: 'Test', prompt: 'What are you studying for?', allowOther: false, multi: false, must: true,
  options: TEST_KINDS.map(k => ({label: k.label, hint: k.hint}))};

export const kindOf = (label: string | undefined) => TEST_KINDS.find(k => k.label === label);

/** Every question a new test asks once a kind is picked: the kind question, then that kind's own. */
export const asksFor = (kind: TestKind | undefined, g: Given): Ask[] => [KIND_ASK, ...(kind?.asks(g) ?? [])];
