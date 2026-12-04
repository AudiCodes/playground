// Five sketches a tutor might ask for, as the model would send them: no coordinates, no colours.
import type {Explainer} from '../../../convex/ai/core';
import type {SketchSpec} from './sketchSpec';
import type {OldSketch} from './sketchScene';
import {pack} from './inkspace';

export const FIXTURES: Record<string, {name: string; spec: SketchSpec}> = {
  photosynthesis: {name: 'Photosynthesis cycle', spec: {
    title: 'Photosynthesis: two stages that feed each other', direction: 'ring',
    nodes: [
      {id: 'light', label: 'Sunlight + water', role: 'input'},
      {id: 'lr', label: 'Light reactions (thylakoid)', role: 'process'},
      {id: 'carriers', label: 'ATP + NADPH', role: 'store'},
      {id: 'calvin', label: 'Calvin cycle (stroma)', role: 'process'},
      {id: 'sugar', label: 'Glucose', role: 'output'},
      {id: 'spent', label: 'ADP + NADP+', role: 'store'},
    ],
    edges: [
      {from: 'light', to: 'lr'}, {from: 'lr', to: 'carriers', label: 'charges'}, {from: 'carriers', to: 'calvin', label: 'powers'},
      {from: 'calvin', to: 'sugar', label: 'fixes CO2'}, {from: 'calvin', to: 'spent', label: 'uses up'}, {from: 'spent', to: 'lr', label: 'recharged'},
    ],
  }},
  market: {name: 'Supply and demand', spec: {
    title: 'A price rise: what buyers do, what sellers do', direction: 'down',
    nodes: [
      {id: 'price', label: 'Price goes up', role: 'input'},
      {id: 'd1', label: 'Buyers want less', role: 'process'},
      {id: 'd2', label: 'Move up along the demand curve', role: 'key'},
      {id: 's1', label: 'Sellers offer more', role: 'process'},
      {id: 's2', label: 'Move up along the supply curve', role: 'key'},
      {id: 'gap', label: 'Surplus: more offered than wanted', role: 'warn'},
      {id: 'eq', label: 'Price falls back to equilibrium', role: 'output'},
    ],
    edges: [
      {from: 'price', to: 'd1'}, {from: 'price', to: 's1'}, {from: 'd1', to: 'd2'}, {from: 's1', to: 's2'},
      {from: 'd2', to: 'gap', label: 'quantity demanded falls'}, {from: 's2', to: 'gap', label: 'quantity supplied rises'}, {from: 'gap', to: 'eq', label: 'sellers cut prices'},
    ],
    groups: [{id: 'demand', label: 'Demand side', nodes: ['d1', 'd2']}, {id: 'supply', label: 'Supply side', nodes: ['s1', 's2']}],
  }},
  network: {name: 'Neural network forward pass', spec: {
    title: 'Forward pass: one input to one loss', direction: 'right',
    nodes: [
      {id: 'x', label: 'Input x', role: 'input'},
      {id: 'z1', label: 'z1 = W1 x + b1', role: 'process'},
      {id: 'a1', label: 'a1 = ReLU(z1)', role: 'process'},
      {id: 'z2', label: 'z2 = W2 a1 + b2', role: 'process'},
      {id: 'yhat', label: 'Prediction = softmax(z2)', role: 'output'},
      {id: 'y', label: 'True label y', role: 'input'},
      {id: 'loss', label: 'Loss: how wrong it was', role: 'key'},
    ],
    edges: [
      {from: 'x', to: 'z1'}, {from: 'z1', to: 'a1'}, {from: 'a1', to: 'z2'}, {from: 'z2', to: 'yhat'},
      {from: 'yhat', to: 'loss', label: 'compare'}, {from: 'y', to: 'loss'},
    ],
    groups: [{id: 'l1', label: 'Hidden layer', nodes: ['z1', 'a1']}, {id: 'l2', label: 'Output layer', nodes: ['z2', 'yhat']}],
  }},
  timeline: {name: 'Timeline', spec: {
    title: 'From transistor to transformer', direction: 'right',
    nodes: [
      {id: 't1', label: '1947: the transistor', role: 'event'},
      {id: 't2', label: '1958: the integrated circuit', role: 'event'},
      {id: 't3', label: '1971: the microprocessor', role: 'event'},
      {id: 't4', label: '2012: AlexNet trains on GPUs', role: 'event'},
      {id: 't5', label: '2017: the transformer', role: 'key'},
    ],
    edges: [{from: 't1', to: 't2', label: '11 years'}, {from: 't2', to: 't3', label: '13 years'}, {from: 't3', to: 't4', label: '41 years'}, {from: 't4', to: 't5', label: '5 years'}],
  }},
  tree: {name: 'Decision tree', spec: {
    title: 'Which statistical test?', direction: 'down',
    nodes: [
      {id: 'q1', label: 'Is the outcome a number?', role: 'decision'},
      {id: 'q2', label: 'How many groups?', role: 'decision'},
      {id: 'chi', label: 'Chi-square test', role: 'output'},
      {id: 'q3', label: 'Same people measured twice?', role: 'decision'},
      {id: 'anova', label: 'ANOVA', role: 'output'},
      {id: 'paired', label: 'Paired t-test', role: 'output'},
      {id: 'ind', label: 'Independent t-test', role: 'output'},
    ],
    edges: [
      {from: 'q1', to: 'q2', label: 'yes'}, {from: 'q1', to: 'chi', label: 'no, a category'}, {from: 'q2', to: 'q3', label: 'two'},
      {from: 'q2', to: 'anova', label: 'three or more'}, {from: 'q3', to: 'paired', label: 'yes'}, {from: 'q3', to: 'ind', label: 'no'},
    ],
  }},
};

/** A lesson as the tutor's "Explain it on a board" returns it: words only. */
export const MARKET_EXPLAINER: Explainer = {
  title: 'A price rise: what buyers do, what sellers do',
  stuck: 'You said "demand falls" when the price rose. The curve did not move. Only the quantity demanded changed.',
  picture: 'Two lines crossing. A higher price is a higher point on both lines at once: fewer units wanted, more units offered.',
  steps: [
    {ask: 'Did anything other than the price change?', then: 'No, so neither curve shifts.'},
    {ask: 'At the higher price, which is bigger: quantity supplied or quantity demanded?', then: 'Supplied. That gap is a surplus.'},
  ],
  cases: [
    {case: 'Coffee goes from $3 to $4.', verdict: 'Movement along the curve', because: 'only the price changed'},
    {case: 'A study says coffee is healthy.', verdict: 'The demand curve shifts', because: 'tastes changed at every price'},
  ],
  differs: 'whether the price or something else changed',
  rule: 'A change in the good\'s own price moves you along a curve. Anything else shifts the curve.',
  check: 'Petrol gets cheaper. What happens to the demand for cars, and is that a movement or a shift?',
  where: 'Chapter 3, section 2',
};

/** A sketch as it was stored before the Excalidraw editor: pen strokes, a boxed pair of typed notes joined by an arrow, and
 *  marks on the notes (a comment on a whole note, a comment on a phrase, a highlight with no comment). The old bitmap
 *  (`ink`) is a picture, so the harness draws one at run time and the test uses a stand-in address. */
const wave = Array.from({length: 60}, (_, i) => [40 + i * 5, 330 + Math.round(Math.sin(i / 5) * 180) / 10]).flat();
export const OLD_SKETCH: OldSketch = {
  strokes: pack([
    {id: 'box00001', w: 1.6, pts: [28, 60, 348, 60, 348, 150, 28, 150, 28, 60]},
    {id: 'arrow001', w: 1.6, pts: [188, 156, 188, 196]},
    {id: 'arrow002', w: 1.6, pts: [182, 188, 188, 196, 194, 188]},
    {id: 'box00002', w: 2.6, pts: [28, 202, 348, 202, 348, 270, 28, 270, 28, 202]},
    {id: 'wave0001', w: 2.2, pts: wave},
  ]).stored,
  notes: [
    {id: 'note0001', x: 42, y: 72, text: 'Where it goes wrong\nYou sorted by how much data there is. The stage depends on who was recorded.', w: 292},
    {id: 'note0002', x: 42, y: 214, text: 'So the rule is\nAsk who was recorded first.', w: 292},
    {id: 'note0003', x: 40, y: 20, text: 'Sort training data into its stage'},
  ],
  marks: [
    {id: 'm1', on: 'note0002', quote: '', note: 'Ask this before counting hours', at: 1},
    {id: 'm2', on: 'note0001', quote: 'who was recorded', nth: 0, note: 'people or robots', at: 2},
    {id: 'm3', on: 'note0001', quote: 'how much data', nth: 0, note: '', at: 3},
  ],
  inkAt: {x: 40, y: 380},
};
