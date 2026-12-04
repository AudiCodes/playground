// Fixture F of learning-design-v2.md 6.1: the passage, its two ideas, and one good item of each form.
import type {Draft, LintCtx} from './items';

export const F = 'A qubit loses its state in two ways. T1 is how long it takes an excited qubit to relax back to its ground state. T2 is how long a superposition keeps a definite phase. T2 can never be longer than twice T1. A computation only works if all of its gates finish well inside T2, so the number of gates that fit is roughly T2 divided by the time one gate takes.';
export const I1 = {id: 'i1', name: 'Circuit depth is limited by T2 over gate time', aliases: ['circuit depth']};
export const I2 = {id: 'i2', name: 'T1 is energy loss, T2 is phase loss', aliases: ['T1 vs T2']};

export const TAP: Draft = {
  quote: 'A computation only works if all of its gates finish well inside T2, so the number of gates that fit is roughly T2 divided by the time one gate takes.',
  model: 'About 100 operations fit, because phase lasts 100 microseconds and each operation uses 1 microsecond of it.',
  stem: 'A device keeps phase for 100 microseconds and each operation lasts 1 microsecond. Roughly how many operations can one run hold?',
  key: 'About 100, since everything must end before phase is lost',
  wrong: [
    {text: 'About 200, since relaxation allows twice the phase time', because: 'the limit were T1, which can be up to twice as long', confuses: 'i2'},
    {text: 'As many as needed, since each operation is very short', because: 'short operations had no limit on how many can be chained'},
  ],
  why: 'Everything has to finish inside the phase time, so divide it by the time per operation.',
};
export const WORDS: Draft = {
  quote: TAP.quote, model: 'The first, because about 100 gates fit inside its T2 against 20 for the second.',
  stem: 'A device has T2 of 100 microseconds and gates of 1 microsecond. Another has T2 of 1 second and gates of 50 milliseconds. Which runs the longer computation, and why?',
  points: [{text: 'the first', idea: 'i1'}, {text: 'more gates fit inside T2'}],
  examples: [
    {answer: 'first one, you can squeeze about 100 gates in before the phase goes, the other only gets 20', hits: [true, true]},
    {answer: 'the first one', hits: [true, false]},
    {answer: 'The longer computation depends on the coherence properties and the gate characteristics of each device.', hits: [false, false]},
  ],
  why: 'What counts is how many gates fit inside T2, not how long T2 is.',
};
export const ctx = (over: Partial<LintCtx> = {}): LintCtx => ({form: 'tap', format: 'apply', passage: F, idea: I1, ...over});
