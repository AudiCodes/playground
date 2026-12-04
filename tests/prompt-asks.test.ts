// The tutor's questions and offers go through its tools (ask_learner, offer_learner) and show on the chat box. A prompt
// file that tells it to ask in prose, or to tell the learner to "say skip", puts the question back in the chat text.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';

const DIR = new URL('../prompts/', import.meta.url);
const files = readdirSync(DIR).filter(f => f.endsWith('.md')).map(f => [f, readFileSync(new URL(f, DIR), 'utf8')] as const);
const tutor = files.filter(([f]) => ['chat.md', 'map-main.md', 'map-channel.md', 'reading.md'].includes(f));

test('no prompt tells the tutor to keep a question off the question tool', () => {
  for (const [f, text] of files) assert.ok(!/(do not|not|never) (use|with) the question tool/i.test(text), `${f} forbids the question tool`);
});

test('a prompt quotes "or say skip" only to forbid it', () => {
  for (const [f, text] of files) for (const line of text.split('\n')) if (/or (say )?skip/i.test(line)) assert.match(line, /never write|Only with no offer_learner tool/, `${f}: ${line.slice(0, 120)}`);
});

test('the chat rules say where a question and an offer go, and each tutor prompt that asks or offers names the tool', () => {
  const chat = tutor.find(([f]) => f === 'chat.md')![1];
  assert.match(chat, /goes on the chat box, never in the answer/);
  assert.match(chat, /ask_learner[\s\S]*offer_learner/);
  for (const f of ['map-main.md', 'map-channel.md', 'reading.md']) { const text = tutor.find(([n]) => n === f)![1]; assert.ok(text.includes('ask_learner') || text.includes('offer_learner'), f); }
  assert.match(tutor.find(([f]) => f === 'map-main.md')![1], /Pass "no" as "Skip, just draft it"/);
});
