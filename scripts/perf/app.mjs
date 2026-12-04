// Playground specifics for the perf scripts: signing a throwaway account in on a local stack, and where things are.
import {execFileSync} from 'node:child_process';
import {writeFileSync, mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {sleep} from './cdp.mjs';

export const BASE = process.env.PG_PERF_APP ?? 'http://localhost:5711';

const setInput = (sel, value) => `(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return false;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e, ${JSON.stringify(value)});
  e.dispatchEvent(new Event('input',{bubbles:true})); return true})()`;
export const clickText = (p, text, sel = 'button,a') => p.ev(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.textContent.trim()===${JSON.stringify(text)}); if(!b) return false; b.click(); return true})()`);

/** The app shell is up: the sidebar is drawn. */
export const SHELL = `document.querySelector('.p-side')`;
/** A whiteboard chat a learner can type into. */
export const CHAT_READY = `(()=>{const t=document.querySelector('.p-chat-row textarea'); return t && !t.disabled})()`;

/** Signs a new throwaway account up when the page shows the sign-in screen; a profile that is signed in already passes. */
export async function ensureSignedIn(p, base = BASE) {
  await p.goto(base + '/');
  const signInShown = `[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Use a password instead')`;
  await p.until(`${SHELL} || ${signInShown}`, 30000, 'shell or sign-in');
  if (await p.until(SHELL, 8000).then(() => true, () => false)) return 'signed in';
  await clickText(p, 'Use a password instead');
  await p.until(`document.querySelector('input[type=password]')`, 5000, 'password form');
  const id = Math.random().toString(36).slice(2, 10);
  await p.ev(setInput('input[type=email]', `perf-${id}@playground.test`));
  await p.ev(setInput('input[type=password]', `perf-${id}-${Math.random().toString(36).slice(2)}`));
  await clickText(p, 'Create account');
  // a new account walks the about-you and key pages first
  for (let i = 0; i < 3 && !(await p.ev(`!!${SHELL}`)); i++) {
    await p.until(`${SHELL} || [...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Skip for now')`, 30000, 'onboarding or shell');
    await clickText(p, 'Skip for now');
    await sleep(1000);
  }
  await p.until(SHELL, 30000, 'shell after sign-up');
  await sleep(500);
  return 'signed up';
}

const convex = (...a) => execFileSync('npx', ['convex', ...a], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
const rows = table => convex('data', table, '--format', 'jsonl', '--limit', '10000').trim().split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l));
const AI = i => `## Step ${i}: what the gradient says\n\nThe loss is $L(w) = \\frac{1}{n}\\sum_i (w x_i - y_i)^2$, so its slope is\n\n$$\\frac{\\partial L}{\\partial w} = \\frac{2}{n}\\sum_i x_i (w x_i - y_i).$$\n\n- When the slope is **positive**, a smaller $w$ lowers the loss.\n- When it is *negative*, a larger one does.\n\n\`\`\`python\nw -= lr * grad\n\`\`\`\n\nTry it with $n = ${i + 2}$ points and see where $w$ settles.`;
const ME = i => `ok so for step ${i}, why does the 2 come out in front?`;

/** A new whiteboard with a chat panel, made through the UI (so it is exactly what the app makes), and n messages imported
 *  into its chat, alternating learner and tutor, the tutor's in markdown with maths. Needs CONVEX_SELF_HOSTED_URL (a local
 *  backend) and CONVEX_SELF_HOSTED_ADMIN_KEY in the environment. Returns the board id and the heading of its last tutor message. */
export async function seedBoard(p, name, n) {
  if (!process.env.CONVEX_SELF_HOSTED_URL?.startsWith('http://127.0.0.1:')) throw new Error('seeding needs a local CONVEX_SELF_HOSTED_URL');
  await p.goto(BASE + '/');
  await p.until(`[...document.querySelectorAll('button')].some(b=>b.textContent.trim().startsWith('New whiteboard'))`, 20000, 'home');
  // (the sidebar's button: the home page has no New whiteboard button since its first box)
  await p.ev(`(document.querySelector('button.p-new').click(), true)`);
  await p.until(`document.querySelector('.p-tile')`, 10000, 'tiles');
  await clickText(p, 'Chat', '.p-main button.p-tile');
  await p.until(CHAT_READY, 10000, 'chat');
  const boardId = decodeURIComponent(await p.ev('location.search')).match(/loose\/(\w+)/)[1];
  let panel;
  for (let i = 0; i < 40 && !panel; i++) { await sleep(250); panel = rows('panels').find(r => r.boardId === boardId && r.type === 'chat'); }
  if (!panel) throw new Error('the chat panel was never saved');
  const t0 = Date.now() - n * 60_000;
  const msgs = Array.from({length: n}, (_, i) => ({userId: panel.userId, panelId: panel._id, who: i % 2 ? 'ai' : 'me', text: i % 2 ? AI(i) : ME(i), at: t0 + i * 60_000, meta: {cid: `seed-${name}-${i}-${t0}`}}));
  const dir = mkdtempSync(join(tmpdir(), 'pg-seed-'));
  writeFileSync(join(dir, 'm.jsonl'), msgs.map(m => JSON.stringify(m)).join('\n'));
  convex('import', '--table', 'messages', '--append', '-y', join(dir, 'm.jsonl'));
  return {boardId, last: `Step ${n % 2 ? n - 2 : n - 1}:`};
}
