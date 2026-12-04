// The walk-through's one lesson and one test, written by hand: one idea a new person needs no background for, with a
// number in it worth drawing. Nothing here is stored or sent anywhere, and no model writes it.
import type {Figure} from '../../../../convex/memory/figures';

/** A pick-one question with its key, as the app keeps one before he answers. because: what would make a wrong pick right. */
export type FixedQ = {stem: string; choices: string[]; key: number; why: string; because?: Partial<Record<number, string>>};

/** (typed here so each question reads as a FixedQ, not as its literal shape) */
const asked = (qs: FixedQ[]) => qs;

export const IDEA = 'walk:interest';
export const IDEA_NAME = 'Interest earns interest';

export const LESSON = {
  title: IDEA_NAME,
  intro: [
    'Put $100 in a bank that pays 10% a year. After one year you have $110.',
    'In year two the 10% is paid on $110, not on $100, so you get $11. Each year the interest is a little bigger, because last year\'s interest is earning too.',
  ],
  draw: {form: 'bars', unit: '$', bars: [
    {label: 'Start', value: 100, text: '$100'},
    {label: 'Year 1', value: 110, text: '$110'},
    {label: 'Year 2', value: 121, text: '$121'},
    {label: 'Year 3', value: 133.1, text: '$133.10'},
    {label: 'Year 10', value: 259.37, text: '$259.37'},
  ]} satisfies Figure,
  example: {
    setup: '$1,000 at 5% a year, left alone for three years.',
    steps: [
      'Year 1: 5% of $1,000 is $50. Now $1,050.',
      'Year 2: 5% of $1,050 is $52.50. Now $1,102.50.',
      'Year 3: 5% of $1,102.50 is $55.13. Now $1,157.63.',
    ],
  },
  /** the first question, then the one asked after a miss */
  questions: asked([
    {stem: '$200 earns 10% a year. How much is there after two years?', choices: ['$240', '$242', '$220'], key: 1,
      why: 'Year 1 adds $20, making $220. Year 2 adds 10% of $220, which is $22, making $242.',
      because: {0: 'the interest were paid on the first $200 only, every year.', 2: 'the money were left for one year, not two.'}},
    {stem: '$500 earns 10% a year. How much is there after two years?', choices: ['$600', '$550', '$605'], key: 2,
      why: 'Year 1 adds $50, making $550. Year 2 adds 10% of $550, which is $55, making $605.',
      because: {0: 'the interest were paid on the first $500 only, every year.', 1: 'the money were left for one year, not two.'}},
  ]),
};

export const TEST = {
  title: 'Interest on interest',
  questions: asked([
    {stem: 'A bank pays 10% a year. In which year does your money earn more interest?', choices: ['Year 1', 'Year 5', 'Both the same'], key: 1,
      why: 'By year 5 the balance is bigger, and 10% of a bigger amount is more.'},
    {stem: '$1,000 earns 5% a year. How much is there after one year?', choices: ['$1,005', '$1,050', '$1,500'], key: 1,
      why: '5% of $1,000 is $50, so after one year there is $1,050.'},
    {stem: 'Why does the balance grow a little faster each year?', choices: ['The rate goes up each year', 'Last year\'s interest earns interest too', 'The bank adds a bonus'], key: 1,
      why: 'The rate stays at the same percent. What grows is the amount it is paid on, which includes the interest already paid.'},
  ]),
};
