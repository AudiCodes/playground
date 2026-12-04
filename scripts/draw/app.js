// Run through `aside repl` with ORIGIN, PASS, LESSON, BOARD, THEME, WHERE and STEPS set (scripts/draw/app.sh): opens a bench
// lesson in the real app with drawings on, beside the source or given the whole panel, presses Continue STEPS times,
// screenshots each step (B64:<name>:...) and prints how long each drawn step took to appear on the sketch board.
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pg = await openTab(ORIGIN + '/');
await pg.setViewportSize({width: 1440, height: 900});
await sleep(3000);
if (!(await pg.locator('nav').last().innerText().catch(() => '')).includes('mappage2')) {
  await pg.getByRole('button', {name: 'Use a password instead'}).click(); await sleep(300);
  await pg.getByRole('button', {name: 'Sign in', exact: true}).click(); await sleep(400);
  await pg.getByRole('textbox', {name: 'Email'}).fill('mappage2@example.test');
  await pg.getByRole('textbox', {name: 'Password'}).fill(PASS);
  await pg.keyboard.press('Enter'); await sleep(6000);
}
await pg.evaluate(([id, board, theme, where]) => {
  localStorage.setItem('pg.theme', theme);
  localStorage.setItem('pg.lesson.open', JSON.stringify({id, boardId: board}));
  localStorage.setItem('pg.lesson.where', JSON.stringify(where));
  localStorage.setItem('pg.lesson.draw', 'true');
}, [LESSON, BOARD, THEME, WHERE]);
await pg.goto(ORIGIN + '/?at=loose%2F' + BOARD);
await sleep(7000);
await pg.evaluate(() => document.querySelectorAll('video,audio').forEach(v => { v.muted = true; }));
const shot = async n => { const s = Buffer.from(await pg.screenshot()).toString('base64'); for (let i = 0; i < s.length; i += 400) console.log('B64:' + n + ':' + s.slice(i, i + 400)); };
const settle = async () => { for (let i = 0; i < 40; i++) { if (!(await pg.locator('.l-pic[data-state=drawing]').count())) break; await sleep(150); } await sleep(WHERE === 'whole' ? 900 : 300); };
await settle();
await shot('step0');
for (let k = 1; k <= STEPS; k++) {
  const go = pg.locator('.l-main').first();
  if (!(await go.count())) { console.log('no Continue at step ' + k); break; }
  await go.click();
  await settle();
  await shot('step' + k);
}
console.log('TIMINGS ' + JSON.stringify(await pg.evaluate(() => window.__lessonDraw ?? [])));
await pg.close();
