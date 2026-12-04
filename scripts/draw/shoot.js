// Run by bench.sh through `aside repl` with URL_ set: the harness page, one PNG per point (its introduction and its
// example rows), printed on stdout as B64:<point>:<chunk>.
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pg = await openTab(URL_);
await pg.setViewportSize({width: 1240, height: 900});
for (let i = 0; i < 80; i++) { if (await pg.evaluate(() => !!document.querySelector('[data-ready]') && !document.querySelector('.l-pic[data-state=drawing]'))) break; await sleep(250); }
await sleep(600);
const n = await pg.evaluate(() => document.querySelectorAll('main > section').length);
console.log('pictures ' + await pg.evaluate(() => document.querySelectorAll('.l-pic svg').length) + ', steps ' + n);
for (let k = 0; k < n; k += 2) {
  const [top, bottom] = await pg.evaluate(k => { const s = document.querySelectorAll('main > section'), a = s[k].getBoundingClientRect(), b = (s[k + 1] ?? s[k]).getBoundingClientRect(); return [a.top + scrollY - 12, b.bottom + scrollY + 12]; }, k);
  await pg.setViewportSize({width: 1240, height: Math.ceil(bottom - top)});
  await pg.evaluate(t => scrollTo(0, t), top);
  await sleep(300);
  const s = Buffer.from(await pg.screenshot()).toString('base64');
  for (let i = 0; i < s.length; i += 400) console.log('B64:p' + (k / 2 + 1) + ':' + s.slice(i, i + 400));
}
await pg.close();
