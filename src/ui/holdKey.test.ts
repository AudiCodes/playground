import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHold, HOLD_MS, type HoldEvent} from './holdKey';

// A fake clock: tick(ms) fires every timer that comes due.
function rig(startOk = true) {
  let now = 0;
  const due = new Map<number, {at: number; f: () => void}>();
  let id = 0;
  const log: string[] = [];
  const hold = createHold({
    onStart: () => { log.push('start'); return startOk; },
    onEnd: () => log.push('end'),
    timers: {set: (f, ms) => { due.set(++id, {at: now + ms, f}); return id; }, clear: t => { due.delete(t as number); }},
  });
  const tick = (ms: number) => {
    now += ms;
    for (const [k, t] of [...due]) if (t.at <= now) { due.delete(k); t.f(); }
  };
  const send = (...es: HoldEvent[]) => es.map(e => hold.handle(e));
  return {hold, tick, send, log};
}

const altDown: HoldEvent = {type: 'keydown', key: 'Alt'};
const altUp: HoldEvent = {type: 'keyup', key: 'Alt'};

test('holding Option alone past the delay starts, releasing it ends', () => {
  const r = rig();
  r.send(altDown);
  r.tick(HOLD_MS - 1);
  assert.deepEqual(r.log, []);
  r.tick(1);
  assert.deepEqual(r.log, ['start']);
  assert.equal(r.hold.phase, 'held');
  assert.deepEqual(r.send(altUp), [true]);
  assert.deepEqual(r.log, ['start', 'end']);
  assert.equal(r.hold.phase, 'idle');
});

test('a quick Option tap does nothing', () => {
  const r = rig();
  r.send(altDown);
  r.tick(120);
  r.send(altUp);
  r.tick(1000);
  assert.deepEqual(r.log, []);
});

test('Option+letter (typing a special character) never starts, even when held long', () => {
  const r = rig();
  r.send(altDown);
  r.tick(80);
  r.send({type: 'keydown', key: 'å'}, {type: 'keyup', key: 'å'});
  r.tick(2000);
  r.send(altUp);
  assert.deepEqual(r.log, []);
  // and the next clean hold still works
  r.send(altDown);
  r.tick(HOLD_MS);
  assert.deepEqual(r.log, ['start']);
});

test('Option-click never starts', () => {
  const r = rig();
  r.send(altDown);
  r.tick(50);
  r.send({type: 'pointerdown'});
  r.tick(2000);
  r.send(altUp);
  assert.deepEqual(r.log, []);
});

test('Option pressed after Cmd, Ctrl or Shift is a shortcut, not a hold', () => {
  const r = rig();
  r.send({type: 'keydown', key: 'Alt', otherMods: true});
  r.tick(2000);
  r.send(altUp);
  assert.deepEqual(r.log, []);
});

test('key repeat while holding does not restart the timer', () => {
  const r = rig();
  r.send(altDown);
  r.tick(200);
  r.send({type: 'keydown', key: 'Alt', repeat: true});
  r.tick(100);
  assert.deepEqual(r.log, ['start']);
});

test('keys typed during dictation do not end it; only releasing Option does', () => {
  const r = rig();
  r.send(altDown);
  r.tick(HOLD_MS);
  r.send({type: 'keydown', key: 'a'}, {type: 'keyup', key: 'a'});
  assert.deepEqual(r.log, ['start']);
  r.send(altUp);
  assert.deepEqual(r.log, ['start', 'end']);
});

test('no dictation box focused: the hold starts nothing and the release ends nothing', () => {
  const r = rig(false);
  r.send(altDown);
  r.tick(HOLD_MS);
  assert.equal(r.hold.phase, 'spoiled');
  assert.deepEqual(r.send(altUp), [false]);
  assert.deepEqual(r.log, ['start']);
});

test('the window losing focus mid-hold ends dictation, since the keyup never comes', () => {
  const r = rig();
  r.send(altDown);
  r.tick(HOLD_MS);
  r.send({type: 'blur'});
  assert.deepEqual(r.log, ['start', 'end']);
  assert.equal(r.hold.phase, 'idle');
});
