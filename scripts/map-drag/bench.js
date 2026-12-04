// Measures the Map panel's line drag in a real browser. Run it in an Aside REPL on a page that shows a map with at
// least eight top-level lines, one heading with three or more lines under it, and more lines than fit the window:
//   { cat pre.js; cat scripts/map-drag/bench.js; } | aside repl --file -
// where pre.js defines `pg` (the page, already on the map) and `sleep`. It prints one JSON line, "BENCH {...}".
// What it measures:
//   grab        presses that start a drag, out of all presses: on and around each grip's dots, and down the left margin
//               of the line (a quarter, half and three quarters of the way down it), where a hand lands on a tall line
//   follow      frames in a drag where the thing in the hand moved a different distance than the pointer (over 3px)
//               and how tall the thing in the hand is (it hides that much of the list while it is held)
//   dropJump    lines that moved over 8px in one frame after a drop while no move of theirs was being animated, and the lines
//               whose own row changed height (a line that folds or opens under the drop)
//   lands       drops that ended where the drop line said they would
//   scroll      a drag held at the bottom edge: how far the list scrolled, and whether the drop then landed on the line
//   cross       a line dragged into a heading's lines, and one dragged out
const B = {};
const rows = () => pg.evaluate(() => [...document.querySelectorAll('article.p-map li.p-map-line')].map(li => {
  const g = li.querySelector(':scope > .p-map-row > .p-map-grip'), dots = g?.querySelector('svg')?.getBoundingClientRect(), r = li.querySelector(':scope > .p-map-row').getBoundingClientRect();
  const pane = li.closest('.p-map').getBoundingClientRect();
  return {id: li.dataset.id, parent: li.parentElement.closest('li.p-map-line')?.dataset.id ?? null, kids: !!li.querySelector(':scope > ol'), top: r.top, bottom: r.bottom, liBottom: li.getBoundingClientRect().bottom, left: r.left,
    dots: dots && {x: dots.left + dots.width / 2, y: dots.top + dots.height / 2}, seen: r.top > pane.top + 4 && r.top < pane.bottom - 40};
}));
const order = () => pg.evaluate(() => [...document.querySelectorAll('article.p-map li.p-map-line')].map(li => `${li.parentElement.closest('li.p-map-line')?.dataset.id ?? ''}>${li.dataset.id}`).join(' '));
const dragging = () => pg.evaluate(() => !!document.querySelector('article.p-map[data-dragging]'));
const toTop = () => pg.evaluate(() => { document.querySelector('article.p-map').scrollTop = 0; });
const hover = async r => { await pg.mouse.move(r.left + 200, r.top + 12, {steps: 3}); await sleep(60); };
const glide = async (x, y0, y1, steps = 24) => { for (let i = 1; i <= steps; i++) { await pg.mouse.move(x, y0 + (y1 - y0) * i / steps); await sleep(8); } };

// every frame while it runs: where the pointer is, where the thing in the hand is, and where every line is
await pg.evaluate(() => {
  const w = window; w.__f = []; w.__py = null; w.__on = false;
  addEventListener('pointermove', e => { w.__py = e.clientY; }, true);
  // what the drop line says at the moment of release (a list still scrolling at the edge moves it until then)
  addEventListener('pointerup', () => { const b = document.querySelector('.p-map-dropbar'), r = b.getBoundingClientRect(); w.__said = getComputedStyle(b).display === 'none' ? null : {y: r.top + r.height / 2, into: b.dataset.into ?? null, before: b.dataset.before ?? null}; w.__held = w.__f.length;
    w.__mid = [...document.querySelectorAll('article.p-map li.p-map-line')].map(li => ({id: li.dataset.id, parent: li.parentElement.closest('li.p-map-line')?.dataset.id ?? null, top: li.getBoundingClientRect().top})); }, true);
  const tick = () => {
    if (w.__on) {
      const hand = document.querySelector('.p-map-ghost') ?? document.querySelector('li.p-map-line[data-dragging]');
      // (a line under a heading that is gliding is carried by it)
      const moving = document.getAnimations().filter(a => a.playState === 'running' && a.effect?.getKeyframes?.().some(k => 'transform' in k || 'translate' in k)).flatMap(a => { const li = a.effect.target?.closest?.('li.p-map-line'); return li ? [li, ...li.querySelectorAll('li.p-map-line')].map(x => x.dataset.id) : []; });
      w.__f.push({t: performance.now(), py: w.__py, hand: hand ? hand.getBoundingClientRect().top : null, tall: hand ? hand.getBoundingClientRect().height : 0, moving, scroll: document.querySelector('article.p-map').scrollTop,
        rows: Object.fromEntries([...document.querySelectorAll('article.p-map li.p-map-line')].map(li => { const r = li.querySelector(':scope > .p-map-row').getBoundingClientRect(); return [li.dataset.id, [Math.round(r.top), Math.round(r.height)]]; }))});
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
const record = on => pg.evaluate(v => { if (v) window.__f = []; window.__on = v; return window.__f; }, on);

// 1. grab: five presses around each visible grip's dots, the way a hand lands near a small target
{
  await toTop(); await sleep(200);
  const near = [[0, 0], [-5, 0], [5, 0], [0, -9], [0, 9], [-8, -12], [8, 12]];
  let tries = 0, got = 0; const missed = [];
  for (const r of (await rows()).filter(r => r.seen && r.dots).slice(0, 8)) for (const [dx, dy] of [...near, ...[0.25, 0.5, 0.75].map(f => [0, r.top + (r.bottom - r.top) * f - r.dots.y])]) {
    await hover(r);
    const x = r.dots.x + dx, y = r.dots.y + dy;
    await pg.mouse.move(x, y, {steps: 2}); await pg.mouse.down(); await glide(x, y, y + 30, 6);
    tries++; if (await dragging()) got++; else missed.push(`${r.id}@${dx},${Math.round(dy)}`);
    await glide(x, y + 30, y, 4); await pg.mouse.up(); await sleep(60);
  }
  B.grab = {tries, got, rate: +(got / tries).toFixed(3), missed};
}

// one drag of a line's grip to a point, measured. Returns what the drop line said and what happened.
const drag = async (id, yTo, {xShift = 0, hold = 0} = {}) => {
  const before = await rows(), r = before.find(x => x.id === id);
  await hover(r);
  const x = r.dots.x, y = r.dots.y;
  await pg.mouse.move(x, y, {steps: 2}); await pg.mouse.down();
  await record(true);
  await glide(x, y, yTo, 30);
  if (xShift) { await pg.mouse.move(x + xShift, yTo, {steps: 4}); await sleep(40); }
  if (hold) { for (let t = 0; t < hold; t += 50) { await pg.mouse.move(x + xShift + (t / 50 % 2), yTo); await sleep(50); } }
  await sleep(80);
  const was = await order();
  await pg.mouse.up();
  await sleep(700);
  const {said, mid, during} = await pg.evaluate(() => ({said: window.__said, mid: window.__mid, during: window.__held}));
  const frames = await record(false), after = await rows(), now = await order();
  // the pointer and the thing in the hand, frame to frame, while held
  let off = 0, worst = 0;
  const held = frames.slice(0, during).filter(f => f.hand !== null), tall = held.length ? Math.round(held.reduce((t, f) => t + f.tall, 0) / held.length) : 0;
  for (let i = 1; i < during; i++) { const a = frames[i - 1], b = frames[i]; if (a.hand === null || b.hand === null || a.py === null) continue; const d = Math.abs((b.hand - a.hand) - (b.py - a.py)); if (d > 3) { off++; worst = Math.max(worst, d); } }
  // after the drop: a line that moves over 8px in one frame while nothing animates it has jumped
  const jumped = new Set(), resized = new Set(); let far = 0;
  for (let i = Math.max(1, during); i < frames.length; i++) for (const [k, [top, h]] of Object.entries(frames[i].rows)) {
    const p = frames[i - 1].rows[k]; if (!p) continue;
    // (the dropped line was in the hand until now: that is where it comes from. Put back where it was, it never left.)
    const from = k === id && i === during && was !== now && frames[i - 1].hand !== null ? frames[i - 1].hand : p[0];
    const d = Math.abs(top - from - (k === id && i === during ? 0 : frames[i - 1].scroll - frames[i].scroll));
    if (d > 8 && !frames[i].moving.includes(k) && !frames[i - 1].moving.includes(k)) { jumped.add(k); far = Math.max(far, d); if (typeof DEBUG !== 'undefined') console.log('JUMP', k, 'frame', i - during, 'of', frames.length - during, 'ms', Math.round(frames[i].t - frames[during].t), 'from', from, 'to', top, 'h', p[1], '>', h); }
    if (Math.abs(h - p[1]) > 4) resized.add(k);
  }
  // where the drop line said: the first line under it in the list it points into (by its own data, or by where it is)
  let want = null;
  if (said) {
    if (said.before !== null || said.into !== null) want = {into: said.into || null, before: said.before || null};
    else { const sibs = mid.filter(o => o.parent === r.parent && o.id !== id), under = sibs.find(o => o.top > said.y - 2); want = {into: r.parent, before: under?.id ?? null}; }
  }
  const me = after.find(o => o.id === id), sibs = after.filter(o => o.parent === me.parent), at = sibs.findIndex(o => o.id === id);
  const got = {into: me.parent, before: sibs[at + 1]?.id ?? null};
  return {said: want, got, moved: was !== now, landed: !!want && want.into === got.into && want.before === got.before, off, worst: Math.round(worst), tall, jumped: [...jumped], far: Math.round(far), resized: [...resized]};
};

// 2 to 4. drops among the top-level lines: up and down, short and long
{
  const runs = [];
  for (let k = 0; k < 10; k++) {
    await toTop(); await sleep(150);
    const all = (await rows()).filter(r => r.parent === null && r.seen), src = all[(k * 3 + 1) % all.length], dst = all[(k * 5 + 3) % all.length];
    if (!src || !dst || src.id === dst.id) continue;
    runs.push({id: src.id, to: dst.id, ...await drag(src.id, k % 2 ? dst.top + 4 : dst.bottom - 4)});
  }
  B.follow = {drags: runs.length, framesOff: runs.reduce((t, r) => t + r.off, 0), worstPx: Math.max(0, ...runs.map(r => r.worst)), handPx: Math.round(runs.reduce((t, r) => t + r.tall, 0) / runs.length)};
  B.dropJump = {drags: runs.length, withJump: runs.filter(r => r.jumped.length).length, linesJumped: runs.reduce((t, r) => t + r.jumped.length, 0), farthestPx: Math.max(0, ...runs.map(r => r.far)), withResize: runs.filter(r => r.resized.length).length};
  B.detail = runs.map(r => `${r.id}>${r.to} jumped:${r.jumped.join('/')} resized:${r.resized.join('/')}`);
  B.lands = {drags: runs.length, moved: runs.filter(r => r.moved).length, landed: runs.filter(r => r.landed).length, wrong: runs.filter(r => !r.landed).map(r => ({id: r.id, said: r.said, got: r.got}))};
}

// 5. held at the bottom edge until the list scrolls, then dropped
{
  await toTop(); await sleep(150);
  const pane = await pg.evaluate(() => { const r = document.querySelector('article.p-map').getBoundingClientRect(); return {bottom: r.bottom, max: document.querySelector('article.p-map').scrollHeight - document.querySelector('article.p-map').clientHeight}; });
  const src = (await rows()).filter(r => r.parent === null && r.seen)[1];
  const r = await drag(src.id, pane.bottom - 24, {hold: 1500});
  const scrolled = await pg.evaluate(() => document.querySelector('article.p-map').scrollTop);
  B.scroll = {canScroll: pane.max, scrolled: Math.round(scrolled), moved: r.moved, landed: r.landed, framesOff: r.off, worstPx: r.worst, said: r.said, got: r.got};
}

// 6. across a heading: a top-level line into the heading's lines, and one of its lines out
{
  await toTop(); await sleep(150);
  let all = await rows();
  const head = all.find(r => r.kids), kids = all.filter(r => r.parent === head?.id);
  const outer = all.find(r => r.parent === null && !r.kids && r.id !== head?.id && r.seen);
  const c = {};
  if (head && kids.length >= 2 && outer) {
    await pg.evaluate(id => document.querySelector(`li.p-map-line[data-id="${id}"]`).scrollIntoView({block: 'center'}), head.id); await sleep(250);
    all = await rows(); const k1 = all.find(r => r.id === kids[1].id), src = all.filter(r => r.parent === null && !r.kids && r.seen).sort((a, b) => Math.abs(a.top - k1.top) - Math.abs(b.top - k1.top))[0];
    const a = await drag(src.id, k1.top - 6, {xShift: 24});
    c.into = {id: src.id, wanted: head.id, got: a.got.into, ok: a.got.into === head.id, said: a.said};
    all = await rows(); const k0 = all.find(r => r.parent === head.id), h = all.find(r => r.id === head.id), up = all.filter(r => r.parent === null && r.bottom < h.top).pop();
    const b = await drag(k0.id, up ? up.top + 4 : h.top - 30, {xShift: -24});
    c.out = {id: k0.id, got: b.got.into, ok: b.got.into === null, said: b.said};
  }
  B.cross = c;
}
console.log('BENCH ' + JSON.stringify(B));
