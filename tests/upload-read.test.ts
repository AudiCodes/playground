import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inMemory, within} from '../src/lib/upload';

const file = (reads: Array<() => Promise<ArrayBuffer>>) => { let n = 0; return {name: 'shot.png', arrayBuffer: () => reads[Math.min(n++, reads.length - 1)]()} as unknown as File; };
const bytes = (n: number) => () => Promise.resolve(new Uint8Array(n).buffer);
const never = () => new Promise<ArrayBuffer>(() => undefined);

test('a file that reads at once is held in memory', async () => {
  const f = await inMemory(file([bytes(10)]), 'image/png', 3, 50, 5);
  assert.equal(f.size, 10); assert.equal(f.type, 'image/png');
});
test('a read that never answers is tried again, and the later read wins', async () => {
  const f = await inMemory(file([never, bytes(0), bytes(7)]), 'image/png', 4, 30, 5);
  assert.equal(f.size, 7);
});
test('a file that never becomes readable ends in a message, not a hang', async () => {
  await assert.rejects(inMemory(file([never]), 'image/png', 3, 20, 5), /could not be read/);
  await assert.rejects(inMemory(file([() => Promise.reject(new Error('NotFoundError'))]), 'image/png', 2, 20, 5), /could not be read/);
});
test('within gives up with its own message', async () => {
  await assert.rejects(within(new Promise(() => undefined), 20, 'too long'), /too long/);
  assert.equal(await within(Promise.resolve(3), 20, 'x'), 3);
});
