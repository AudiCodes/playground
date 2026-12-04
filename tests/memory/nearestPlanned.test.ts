import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nearestPlanned} from '../../convex/memory/graph';

const planned = [
  {id: 'noise', words: 'Noise and NISQ devices Say why noise limits circuit size Explain what NISQ stands for'},
  {id: 'gaps', words: 'Gaps to quantum advantage Name the four hurdles from NISQ to fault tolerance Say why error correction matters'},
];
const p = (name: string, statement: string, aliases: string[] = []) => ({name, statement, aliases});

test('an idea read on a line that restates its planned idea or one of its things attaches to it (shot 41)', () => {
  assert.equal(nearestPlanned(p('Noise limits NISQ circuit size', 'Without error correction, which NISQ machines lack, the useful circuit size is capped by noise.', ['noise limits circuit size']), planned)?.id, 'noise');
  assert.equal(nearestPlanned(p('NISQ term origin', 'The term NISQ (noisy intermediate-scale quantum) was coined by the Caltech physicist John Preskill.', ['NISQ', 'Noisy Intermediate-Scale Quantum']), planned)?.id, 'noise');
});

test('an idea that shares a word or none with the plan is its own', () => {
  assert.equal(nearestPlanned(p('Quantum entanglement', 'Entangled qubits have linked outcomes.'), planned), undefined);
  assert.equal(nearestPlanned(p('Variational algorithms', 'A classical optimiser tunes a short quantum circuit.'), planned), undefined);
});
