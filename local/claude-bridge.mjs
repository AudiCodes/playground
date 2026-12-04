#!/usr/bin/env node
// Local only: lets this Mac's Playground answer on the Claude subscription instead of an API key.
// It speaks the OpenAI chat-completions shape on 127.0.0.1 and runs each request as one `claude -p` call
// (no tools, no MCP servers, no user settings or CLAUDE.md, API-key env vars stripped so the call bills the subscription).
// The Convex `claude` provider (convex/ai/core.ts) and the course build (build/models.ts) point at it.
//
//   node local/claude-bridge.mjs          # or: npm run local:bridge
//
// Every request needs `Authorization: Bearer <token>`; the token is made on first start in ~/.playground-local/bridge.token.
// A request that carries an Origin header (a web page in a browser) is refused.
import {speak} from './speech.mjs';
import {printPdf, publicUrl} from './print.mjs';
import {spawn} from 'node:child_process';
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import http from 'node:http';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {ASK_STOP, BOARD_PREFIX, namedAsSeen, seenAs, toAction, toolsFor} from './board-tools.mjs';
import {withVscode} from './vscode-look.mjs';

/** The Browser panel's line in the rules (convex/ai/boardContext.ts), with "you cannot see it" swapped for the tools that can. */
export const BROWSER_LINE = /^(- A browser the learner is using.*)\. You cannot see it; ask what it says if you need to$/m;
/** The <now> block the app puts at the top of the newest message (convex/ai/boardContext.ts nowNotes): where the learner is in
 *  what is open. It is part of what claude reads, but not of the learner's words, so a thread is matched to its session without it. */
export const NOW_BLOCK = /^<now>\n[\s\S]*?\n<\/now>(?:\n\n|$)/;
/** The <memory> block after it (boardContext.ts memoryNotes): what changed since earlier sittings. A resumed session is sent it
 *  only when it differs from the last one that session was sent; it is not the learner's words either. */
export const MEMORY_BLOCK = /^<memory>\n[\s\S]*?\n<\/memory>(?:\n\n|$)/;
export const withoutNow = text => String(text ?? '').replace(NOW_BLOCK, '').replace(MEMORY_BLOCK, '');
/** The newest message's <memory> block, and that message without it (its <now> block kept). */
export function splitMemory(text) {
  const s = String(text ?? ''), now = s.match(NOW_BLOCK)?.[0] ?? '', rest = s.slice(now.length), mem = rest.match(MEMORY_BLOCK)?.[0];
  return mem ? {memory: mem.trimEnd(), without: (now + rest.slice(mem.length)).replace(/\n\n$/, '') || now.trimEnd()} : {memory: '', without: s};
}
/** A learner message as the app stores it: without the turn's <now> block, so a message of pictures alone still reads
 *  "(an image, no text)" as it will when it is the previous message next turn. */
const wordsOf = content => partText(typeof content === 'string' ? withoutNow(content)
  : Array.isArray(content) ? content.map((p, i) => (i === content.findIndex(x => x?.type === 'text') && typeof p?.text === 'string' ? {...p, text: withoutNow(p.text)} : p)) : content);
export const withBrowser = system => typeof system === 'string' ? system.replace(BROWSER_LINE, (_m, head) => `${head}. This is the learner's own browser, signed in as them. You can see and use it: browser_read gives you the page that shows, browser_open sends it to an address, browser_click and browser_type use the page. Read it yourself instead of asking what it says. Only act in it (click, type, open) when the learner asks you to`) : system;
import {boardSystem, briefSystem, browserFile, createSessions, memoryMark, parseModel, sessionSystem} from './claude-sessions.mjs';
import {CHAT_KINDS} from './board-tools.mjs';
import {createConnectors, sourcesLine} from './connectors.mjs';
import {createRealBrowser} from './real-browser.mjs';
import {REAL_BROWSER_RULES} from './real-browser-tools.mjs';

const PORT = Number(process.env.PG_BRIDGE_PORT ?? 8795);
const DIR = process.env.PG_BRIDGE_DIR ?? join(homedir(), '.playground-local');  // a second bridge for a trial run gets its own folder
const CWD = join(DIR, 'cwd');  // an empty folder, so no project instructions are picked up
const TOKEN_FILE = join(DIR, 'bridge.token');
const claudeBin = () => process.env.CLAUDE_BIN ?? join(homedir(), '.local/bin/claude');
export const MODELS = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-2', 'claude-haiku-5-5'];
const EFFORTS = ['low', 'medium', 'high'];
const MAX_PARALLEL = 4;
const ASK_GRACE_MS = 300;
const CALL_MS = 10 * 60_000;
const MAX_BODY = 24_000_000;  // a message may carry up to four images as base64
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
// argv holds the system prompt; macOS allows about 1 MB for all arguments, so a longer one rides in the prompt instead
const MAX_SYSTEM_ARG = 200_000;

class Bad extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// shown: this message's images go to Claude as pictures (partImages; only the newest message's do). An older message's
// images are not sent again, so its text says so and never implies Claude can see them.
const partText = (content, shown = true) => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) throw new Bad(400, 'A message has no text.');
  const text = content.map(p => {
    if (p?.type === 'text' && typeof p.text === 'string') return p.text;
    if (p?.type === 'image_url') return '';
    throw new Bad(400, `This bridge takes text and images only, not "${p?.type}" parts.`);
  }).join('');
  const n = content.filter(p => p?.type === 'image_url').length;
  if (!n) return text;
  if (shown) return text || '(an image, no text)';
  return [text, n === 1 ? '[image not shown]' : `[${n} images not shown]`].filter(Boolean).join('\n');
};

/** The images of one message as Claude takes them: base64 with a media type. Only data: URLs of the four image types pass. */
export function partImages(content) {
  if (!Array.isArray(content)) return [];
  return content.filter(p => p?.type === 'image_url').map(p => {
    const m = /^data:([a-z/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(typeof p.image_url === 'string' ? p.image_url : p.image_url?.url ?? '');
    if (!m || !IMAGE_TYPES.includes(m[1])) throw new Bad(400, 'This bridge takes images only as PNG, JPEG, WebP or GIF data.');
    return {type: 'image', source: {type: 'base64', media_type: m[1], data: m[2]}};
  }).slice(0, 4);
}

/** What goes to claude on stdin: the prompt as plain text, or with images one stream-json user message (args gain --input-format). */
export function toStdin(args, prompt, images = []) {
  if (!images.length) return {args, stdin: prompt};
  return {args: [...args, '--input-format', 'stream-json'],
    stdin: `${JSON.stringify({type: 'user', message: {role: 'user', content: [{type: 'text', text: prompt}, ...images]}})}\n`};
}

// One prompt for `claude -p`: a lone user message goes as is, a thread goes as a labelled transcript.
export function toPrompt(messages) {
  if (!Array.isArray(messages) || !messages.length) throw new Bad(400, 'messages is empty.');
  const system = [], turns = [], newest = messages.findLast(m => m?.role === 'user');
  for (const m of messages) {
    const text = partText(m?.content, m === newest);
    if (m.role === 'system' || m.role === 'developer') system.push(text);
    else if (m.role === 'user' || m.role === 'assistant') turns.push({role: m.role, text});
    else throw new Bad(400, `This bridge does not take "${m?.role}" messages.`);
  }
  if (!turns.length || turns.at(-1).role !== 'user') throw new Bad(400, 'The last message must be from the user.');
  const prompt = turns.length === 1 ? turns[0].text : [
    'Below is a conversation, oldest turn first. Write the assistant\'s next reply to the last user turn. Output only that reply.',
    ...turns.map(t => `<turn role="${t.role}">\n${t.text}\n</turn>`),
  ].join('\n\n');
  return {system: system.join('\n\n'), prompt};
}

export function toArgs(body, system) {
  if (!MODELS.includes(body.model)) throw new Bad(404, `Unknown model "${body.model}". This bridge serves: ${MODELS.join(', ')}.`);
  if (body.tools?.length) throw new Bad(400, 'This bridge does not take tools.');
  const args = ['-p', '--model', body.model, '--system-prompt', system || 'You are a helpful assistant.',
    '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence',
    '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
  if (EFFORTS.includes(body.reasoning_effort)) args.push('--effort', body.reasoning_effort);
  const schema = body.response_format?.type === 'json_schema' ? body.response_format.json_schema?.schema : undefined;
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  return args;
}

const jsonOnly = body => body.response_format?.type === 'json_object'
  ? '\n\nReply with one JSON object and nothing else: no code fence, no prose.' : '';

/** One whiteboard action as the line the app looks for; "<" inside it is escaped, so nothing in a title can end the line early. */
/** The line for an image search: its query and what was found, cut to the fields the app shows. */
export function imagesLine(action, images) {
  if (!Array.isArray(images)) return null;
  const s = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const n = v => (Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);
  return actionLine({do: 'show_images', query: action.query, images: images.slice(0, 4).map(i => ({thumb: s(i?.thumb, 1200), url: s(i?.url, 1200), title: s(i?.title, 140), page: s(i?.page, 1200), site: s(i?.site, 120), w: n(i?.w), h: n(i?.h)}))});
}
/** The line for a video made for the chat: its id in the app's store, its title and its length. */
export function madeLine(made) {
  if (!made || typeof made.id !== 'string' || !/^[a-z0-9]{16,40}$/i.test(made.id)) return null;
  return actionLine({do: 'show_made', id: made.id, title: typeof made.title === 'string' ? made.title.slice(0, 120) : 'Video', secs: Number.isFinite(made.secs) && made.secs > 0 ? Math.round(made.secs) : undefined});
}
/** The line for a video played in the chat: the one the tool found (id, title, length), cut to the fields the app shows. */
export function clipLine(clip) {
  if (!clip || typeof clip.id !== 'string' || !/^[\w-]{11}$/.test(clip.id)) return null;
  const n = v => (Number.isFinite(v) && v > 0 ? Math.floor(v) : undefined);
  return actionLine({do: 'show_video', id: clip.id, title: typeof clip.title === 'string' ? clip.title.slice(0, 200) : 'Video', start: n(clip.start), secs: n(clip.secs)});
}
// Only a real whiteboard tool call may write an action line, so the tutor's own prose can never hold one. Its text arrives
// in pieces, and "<pg-" then "action>" is a marker once joined: the end of what has arrived is held back while it could
// still be the start of a marker tag, and the tag is broken in the joined text.
const TAGS = ['<pg-action', '</pg-action'];
export const noMarkers = s => s.replace(/<(\/?)pg-action/g, '<$1pg action');
export function markerGuard() {
  let kept = '';
  return {
    /** The next piece of prose in, what is safe to pass on out. */
    push(piece) {
      const s = noMarkers(kept + piece);
      let n = Math.min(s.length, TAGS[1].length - 1);
      while (n > 0 && !TAGS.some(t => t.startsWith(s.slice(-n)))) n--;
      kept = n ? s.slice(-n) : '';
      return n ? s.slice(0, -n) : s;
    },
    /** What was held back, once nothing more can follow it (a tool call, or the end of the answer). */
    end() { const s = kept; kept = ''; return s; },
    get holding() { return kept.length > 0; },
  };
}

/** The most image rows one answer carries (board-tools.mjs holds the tutor to the same number). */
export const MAX_IMAGE_ROWS = 6;

/** What the chat says while a tool runs, in plain words, from the moment the call starts: a turn that calls a tool before
 *  writing anything otherwise shows only "Thinking" for the whole call (map: the Map panel shows it is being rewritten).
 *  make_video says its own line once its input is known; set_plan and ask_learner are never named to the learner. */
const WORKING = Object.fromEntries(Object.entries({
  find_reading: 'Looking for sources', set_map: 'Rewriting your map', map_view: 'Changing your map', open_video: 'Finding the video', open_page: 'Opening the page',
  seek_video: 'Moving the video', show_images: 'Finding pictures', show_video: 'Finding a short video', draw_sketch: 'Drawing a sketch',
  make_test: 'Setting up your test', fix_test: 'Fixing those lessons', finish_line: 'Marking it done on your map', set_steps: 'Writing the steps', save_source: 'Saving the source',
  make_test_from_sources: 'Writing your test', browser_read: 'Reading your browser', browser_open: 'Opening the page in your browser',
  browser_click: 'Clicking in your browser', browser_type: 'Typing in your browser', WebSearch: 'Searching the web', WebFetch: 'Reading the page',
}).map(([name, text]) => [name, {do: 'status', text, ...((name === 'set_map' || name === 'set_steps') && {map: true})}]));
const resultText = part => (typeof part.content === 'string' ? part.content : Array.isArray(part.content) ? part.content.map(c => c?.text ?? '').join('') : '');
const shortName = name => { const s = String(name); return s.startsWith(BOARD_PREFIX) ? s.slice(BOARD_PREFIX.length) : s; };
export const actionLine = action => `<pg-action>${JSON.stringify(action).replace(/</g, '\\u003c')}</pg-action>`;

/** What a session is told when it called one of its whiteboard tools by the short name the rules once used: Claude Code
 *  answers such a call "No such tool available", and the session then gives up on the tool and says it could not do the thing. */
const RENAMED = name => `[From the app, not the learner. Your call to "${name}" failed only because of its name: the tool is ${seenAs(name)}. The learner saw nothing you wrote after that call. Call ${seenAs(name)} now with the same input and carry on from there. Do not repeat anything you wrote before the call, and do not mention this.]`;

// Runs one call. onText gets each piece of the answer as it is written; resolves with the full text and token counts.
// rename: the caller asks once more when a whiteboard tool was called by its short name (misnamed in the result), so
// what the session writes after that failure ("I couldn't save the steps") is not passed on.
function runClaude(args0, prompt, onText, signal, cwd = CWD, images = [], more = {}, rename = false) {
  const allowed = rename && args0.includes('--allowedTools') ? args0[args0.indexOf('--allowedTools') + 1].split(',') : [];
  const {args, stdin} = toStdin(args0, prompt, images);
  return new Promise((resolve, reject) => {
    // nonessential traffic off: otherwise claude holds its exit (and so the end of the answer) 0.6 s to send telemetry. Not on a
    // gated turn (GATE_ENV): the same switch stops claude.ai connectors loading, and those are what the gate lets it read
    const quiet = 'CLAUDE_CODE_MCP_CONNECTOR_PREWAIT_MS' in more ? {} : {CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'};
    const env = {...Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'ANTHROPIC_API_KEY' && k !== 'ANTHROPIC_AUTH_TOKEN')), ...quiet, ...more};
    const child = spawn(claudeBin(), args, {cwd, env, stdio: ['pipe', 'pipe', 'pipe']});
    let buf = '', err = '', text = '', result = null, settled = false, billedTo = 'unknown';
    const held = [], asked = new Map();  // asked: whiteboard tool calls whose result is still out, by call id
    const guard = markerGuard(); let rows = 0, working = null, asking = false, misnamed = null, sid = null, used = {};
    const wrong = new Map();  // calls that named a whiteboard tool this session has by its short name, by call id  // rows: image rows written into this answer so far; working: the slow tool call the status line is about
    const finish = (e, v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer); clearTimeout(askedAt);
      signal?.removeEventListener('abort', onAbort);
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
        setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); }, 3000).unref();
      }
      e ? reject(e) : resolve(v);
    };
    const onAbort = () => finish(new Bad(499, 'The request was cancelled.'));
    // A question with choices ends the turn: the chat shows it and his answer is the next turn. Claude still asks the model
    // once more after the tool's result, and that call can only repeat the question or say nothing; measured, it once
    // stalled 70 s and then asked the same question five more times (R6-ALL.md, Polish round). So the turn ends here,
    // a moment after the result, with the session already holding the question and its result for the next turn.
    let askedAt = null;
    const endAtAsk = () => {
      if (settled) return;
      if (held.length) { const rest = `${text && !text.endsWith('\n') ? '\n\n' : ''}${held.splice(0).join('\n\n')}`; text += rest; onText?.(rest); }
      const input = (used.input_tokens ?? 0) + (used.cache_creation_input_tokens ?? 0) + (used.cache_read_input_tokens ?? 0);
      finish(null, {text, billedTo, sessionId: sid, usage: {prompt_tokens: input, completion_tokens: used.output_tokens ?? 0, total_tokens: input + (used.output_tokens ?? 0)}});
    };
    const timer = setTimeout(() => finish(new Bad(400, 'Claude took over 10 minutes.')), CALL_MS);
    child.on('error', e => finish(new Bad(502, `Could not start claude: ${e.message}`)));
    child.stdout.setEncoding('utf8');  // a character split across two reads stays whole
    child.stderr.setEncoding('utf8');
    signal?.addEventListener('abort', onAbort, {once: true});
    if (signal?.aborted) return onAbort();
    child.stderr.on('data', d => { err = (err + d).slice(-2000); });
    child.stdout.on('data', d => {
      // a call that already ended (cancelled, timed out) hears nothing more: its response may be gone, or already an error
      if (settled) return;
      buf += d;
      for (let nl; (nl = buf.indexOf('\n')) >= 0;) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        let ev;
        try { ev = JSON.parse(line); } catch { continue; }
        sid = ev.session_id ?? sid;
        if (ev.type === 'assistant' && ev.message?.usage) used = ev.message.usage;
        // Once a question with choices went out and its result said to stop, prose the session still writes ("Waiting on your
        // taps above") is not passed on: the chat draws the question under the answer, so such a line sits above it and is
        // stale the moment they answer.
        const say = piece => { if ((asking || misnamed) && !piece.includes('<pg-action>')) return; text += piece; onText?.(piece); };
        // an answer opens with its <plan> block, so an action asked for before any prose waits until that block is written
        // (and then only between paragraphs, never in the middle of a line that is still being written)
        const planDone = () => text.includes('</plan>') || (text.trimStart().length >= 6 && !text.trimStart().startsWith('<plan>'));
        const flush = between => { if (between) { const kept = guard.end(); if (kept) say(kept); } if (held.length && !guard.holding && planDone() && (between || text.endsWith('\n'))) say(`${text.endsWith('\n') ? '' : '\n\n'}${held.splice(0).join('\n\n')}\n\n`); };
        if (ev.type === 'stream_event' && ev.event?.type === 'content_block_delta' && ev.event.delta?.type === 'text_delta') { const safe = guard.push(ev.event.delta.text); if (safe) say(safe); flush(false); }  // only a real tool call may write an action line
        // a slow tool starts: the chat says what is under way at once (and the Map panel that it is being rewritten),
        // not "Thinking" for the whole call. Before any words it goes out at once; after the plan, between paragraphs.
        else if (ev.type === 'stream_event' && ev.event?.type === 'content_block_start' && ev.event.content_block?.type === 'tool_use' && WORKING[shortName(ev.event.content_block.name)]) {
          working = ev.event.content_block.id;
          const l = actionLine(WORKING[shortName(ev.event.content_block.name)]);
          if (!text.trim()) say(`${l}\n\n`); else { held.push(l); flush(true); }
        }
        // prose that resumes after a tool call starts its own paragraph, not mid-sentence against the prose before it
        else if (ev.type === 'stream_event' && ev.event?.type === 'content_block_start' && ev.event.content_block?.type === 'text') { const kept = guard.end(); if (kept) say(kept); if (text && !text.endsWith('\n')) say('\n\n'); }
        else if (ev.type === 'assistant') {
          // a whiteboard tool was called (board-tools.mjs): it is kept until its result says the whiteboard can do it
          for (const part of ev.message?.content ?? []) {
            const action = part?.type === 'tool_use' && part.name?.startsWith(BOARD_PREFIX) ? toAction(shortName(part.name), part.input) : null;
            if (action) asked.set(part.id, action);
            if (part?.type === 'tool_use' && allowed.includes(seenAs(part.name))) wrong.set(part.id, part.name);
            // (the session found the real name by itself: nothing to ask again)
            if (part?.type === 'tool_use' && misnamed && part.name === seenAs(misnamed)) misnamed = null;
            // a video takes a while to make: the chat is told at once, so it can say so while the tool works
            if (action?.do === 'make_video') { held.push(actionLine({do: 'status', text: 'Making a video'})); flush(true); }
          }
        } else if (ev.type === 'user') {
          // the tool answered: the app is told in the answer's own stream, one line per call. A refused call (a page that
          // cannot be shown in a panel, a failed image search) is not passed on; an image search carries its results.
          for (const part of ev.message?.content ?? []) {
            if (part?.type === 'tool_result' && part.tool_use_id === working) { working = null; held.push(actionLine({do: 'status', text: ''})); flush(true); }
            if (part?.type === 'tool_result' && part.is_error && wrong.has(part.tool_use_id)) { const kept = guard.end(); if (kept) say(kept); misnamed = wrong.get(part.tool_use_id); }
            const action = part?.type === 'tool_result' ? asked.get(part.tool_use_id) : null;
            if (!action) continue;
            asked.delete(part.tool_use_id);
            if (action.do === 'ask' && !part.is_error && resultText(part).includes(ASK_STOP)) { const kept = guard.end(); if (kept) say(kept); asking = true; askedAt ??= setTimeout(endAtAsk, ASK_GRACE_MS); }
            // An offer comes after the answer it belongs to (its result says so: "if you have already written this answer, end
            // your turn now"). A session that writes on anyway says the same thing a second time, so with an answer already
            // written, nothing it writes after the offer is passed on. With none yet, the answer may still follow.
            if (action.do === 'offer' && !part.is_error) { const kept = guard.end(); if (kept) say(kept); if (text.replace(/<plan>[\s\S]*?<\/plan>|<pg-action>[\s\S]*?<\/pg-action>/g, '').trim()) asking = true; }
            if (part.is_error) { if (action.do === 'make_video') { held.push(actionLine({do: 'status', text: ''})); flush(true); } continue; }  // (the "Making a video" line comes down)
            const meta = ev.tool_use_result?._meta?.pg;
            const line = action.do === 'open_line' ? (typeof meta?.line === 'string' && /^n\d{1,6}$/.test(meta.line) ? actionLine({do: 'open_line', id: meta.line}) : null) : action.do === 'show_images' ? imagesLine(action, meta?.images) : action.do === 'show_video' ? clipLine(meta?.clip) : action.do === 'make_video' ? madeLine(meta?.made) : actionLine(action);
            if (line && action.do === 'show_images' && ++rows > MAX_IMAGE_ROWS) continue;
            if (line) { held.push(line); flush(true); }
          }
        } else if (ev.type === 'system' && ev.subtype === 'init') {
          // 'none' means no API key was in play, so the call ran on the signed-in Claude subscription
          billedTo = ev.apiKeySource === 'none' ? 'subscription' : `api key (${ev.apiKeySource})`;
        } else if (ev.type === 'result') result = ev;
      }
    });
    child.on('close', code => {
      if (settled) return;
      if (!result) return finish(new Bad(502, `Claude ended without an answer (exit ${code}). ${err.trim().slice(-400)}`));
      if (result.is_error) {
        const message = String(result.result || result.subtype || 'Claude reported an error.');
        // 400, not 429 or 5xx: the AI SDK resends those, and each resend is another whole claude call
        return finish(new Bad(400, message));
      }
      // with --json-schema the answer is the structured result, not the streamed prose around the tool call
      { const kept = guard.end(); if (kept && !asking && !misnamed) { text += kept; onText?.(kept); } }
      if (held.length) { const rest = `${text && !text.endsWith('\n') ? '\n\n' : ''}${held.splice(0).join('\n\n')}`; text += rest; onText?.(rest); }
      const final = result.structured_output !== undefined ? JSON.stringify(result.structured_output) : (text || (misnamed ? '' : noMarkers(String(result.result ?? ''))));
      const u = result.usage ?? {};
      const input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
      finish(null, {text: final, ...(misnamed && {misnamed}), billedTo, sessionId: result.session_id, usage: {prompt_tokens: input, completion_tokens: u.output_tokens ?? 0, total_tokens: input + (u.output_tokens ?? 0)}});
    });
    child.stdin.on('error', () => {});
    child.stdin.end(stdin);
  });
}

// At most MAX_PARALLEL calls at once; the rest wait their turn.
let active = 0;
const waiting = [];
async function slot(signal) {
  if (active >= MAX_PARALLEL) await new Promise((go, stop) => {
    const entry = {go};
    waiting.push(entry);
    signal?.addEventListener('abort', () => {
      const i = waiting.indexOf(entry);
      if (i >= 0) { waiting.splice(i, 1); stop(new Bad(499, 'The request was cancelled.')); }
    }, {once: true});
  });
  else active++;
  return () => { const next = waiting.shift(); next ? next.go() : active--; };
}

function token() {
  mkdirSync(CWD, {recursive: true});
  // an empty file would make every request match, so it is replaced like a missing one
  if (!existsSync(TOKEN_FILE) || readFileSync(TOKEN_FILE, 'utf8').trim().length < 32) writeFileSync(TOKEN_FILE, randomBytes(24).toString('hex'), {mode: 0o600});
  return readFileSync(TOKEN_FILE, 'utf8').trim();
}

const sameToken = (given, want) => {
  const a = Buffer.from(given), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
};

const readBody = req => new Promise((resolve, reject) => {
  let size = 0;
  const chunks = [];
  req.on('data', c => {
    size += c.length;
    if (size > MAX_BODY) { chunks.length = 0; reject(new Bad(413, 'The request is too large.')); } else chunks.push(c);
  });
  req.on('end', () => {
    try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new Bad(400, 'The body is not JSON.')); }
  });
  req.on('error', reject);
});

const sendError = (res, status, message) => {
  res.writeHead(status, {'Content-Type': 'application/json'});
  res.end(JSON.stringify({error: {message, type: 'bridge_error', code: status}}));
};

// Board turns run one after another per board; resolves with the function that lets the next one in.
const boardQueue = new Map();
function boardTurn(board) {
  const before = boardQueue.get(board) ?? Promise.resolve();
  let done;
  const mine = new Promise(r => { done = r; });
  const tail = before.then(() => mine);
  boardQueue.set(board, tail);
  return before.then(() => () => { done(); if (boardQueue.get(board) === tail) boardQueue.delete(board); });
}

// The brief of a linked session, written on first need. One build at a time per session: a second turn waits for the first's brief.
async function sessionBrief(sessions, from, model, signal) {
  const unlock = await boardTurn(`brief:${from}`);
  try {
    let plan;
    try { plan = sessions.brief(from, model); } catch (e) { throw new Bad(400, e.message); }
    if (plan.md) return plan.md;
    const release = await slot(signal);
    try {
      const began = Date.now();
      const r = await runClaude(plan.args, plan.prompt, undefined, signal, plan.cwd);
      const md = sessions.keepBrief(from, r.text, plan.mtime);
      console.log(`${new Date().toISOString()} ${model} brief of ${from} ${Date.now() - began}ms in=${r.usage.prompt_tokens} out=${r.usage.completion_tokens} chars=${md.length} billed=${r.billedTo}`);
      return md;
    } catch (e) {
      if (e instanceof Bad) throw e;
      throw new Bad(400, `Could not read that Claude Code session: ${e.message}`);
    } finally { release(); }
  } finally { unlock(); }
}

// PLAYGROUND_CONNECTORS=0 closes every chat to the learner's connectors again: no server but the whiteboard's, none of their Claude settings.
const noConnectors = {list: async () => ({connectors: [], others: []}), set: async () => ({connectors: [], others: []}), gate: async () => null};
export function createServer(want = token(), sessions = createSessions({store: process.env.PG_BRIDGE_STORE ?? join(DIR, 'board-sessions.json'), home: join(DIR, 'boards')}),
  connectors = process.env.PLAYGROUND_CONNECTORS === '0' ? noConnectors : createConnectors({dir: DIR}), real = createRealBrowser({dir: DIR})) {
  if (!want) throw new Error('The bridge needs a token.');
  const server = http.createServer(async (req, res) => {
    const gone = new AbortController();
    res.on('close', () => { if (!res.writableEnded) gone.abort(); });
    try {
      if (req.method === 'GET' && req.url === '/health') return void res.writeHead(200, {'Content-Type': 'application/json'}).end('{"ok":true}');
      if (req.headers.origin) throw new Bad(403, 'This bridge does not answer web pages.');
      if (!sameToken(String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''), want)) throw new Bad(401, 'Wrong or missing bridge token.');
      // the Claude Code sessions a whiteboard could continue (see claude-sessions.mjs)
      if (req.method === 'GET' && req.url === '/v1/sessions') return void res.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({sessions: sessions.list()}));
      // the learner's own Claude connectors a chat may read (connectors.mjs): which are connected, and which are on
      if (req.method === 'GET' && req.url === '/v1/connectors') {
        const rows = await connectors.list().catch(e => { throw new Bad(502, `The connectors could not be read: ${e.message}`); });
        return void res.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify(rows));
      }
      if (req.method === 'POST' && req.url === '/v1/connectors') {
        const {id, on} = (await readBody(req)) ?? {};
        const rows = await connectors.set(id, on).catch(e => { throw new Bad(400, e.message); });
        return void res.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify(rows));
      }
      // one spoken line for a made video (speech.mjs): text in, a small AAC file out as base64 with its length
      if (req.method === 'POST' && req.url === '/v1/speech') {
        const {text} = (await readBody(req)) ?? {};
        if (typeof text !== 'string' || !text.trim()) throw new Bad(400, 'Nothing to say.');
        const r = await speak(text).catch(() => { throw new Bad(502, 'No voice could read that line.'); });
        return void res.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({audio: r.audio.toString('base64'), ms: r.ms, via: r.via}));
      }
      // a web page as a PDF (print.mjs), so an article opens in the paper reader
      if (req.method === 'POST' && req.url === '/v1/print') {
        const url = publicUrl(String(((await readBody(req)) ?? {}).url ?? ''));
        if (!url) throw new Bad(400, 'Not a public web address.');
        const pdf = await printPdf(url).catch(() => { throw new Bad(502, 'That page could not be printed.'); });
        return void res.writeHead(200, {'Content-Type': 'application/pdf', 'Content-Length': pdf.length}).end(pdf);
      }
      // the learner's own browser, through the Playground extension (real-browser.mjs): what the app shows, pairing, Stop,
      // and the one call the tutor's real_browser_* tools make
      if (req.url === '/v1/real-browser' || req.url?.startsWith('/v1/real-browser/')) {
        const json = body => void res.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify(body));
        const does = req.url.slice('/v1/real-browser'.length);
        if (req.method === 'GET' && does === '') return json(real.state());
        if (req.method !== 'POST') throw new Bad(404, 'Not found.');
        if (does === '/pair') return json({...real.pairStart(), ...real.state()});
        if (does === '/unpair') { real.unpair(); return json(real.state()); }
        if (does === '/stop') { await real.stop(); return json(real.state()); }
        if (does === '/resume') { real.resume(); return json(real.state()); }
        if (does === '/call') { const {verb, args} = (await readBody(req)) ?? {}; return json(await real.call(verb, args)); }
        throw new Bad(404, 'Not found.');
      }
      if (req.method !== 'POST' || req.url !== '/v1/chat/completions') throw new Bad(404, 'Not found.');
      const body = await readBody(req);
      // "<model>?board=..&from=..": this whiteboard continues a Claude Code session; a plain model id is the stateless call
      let board;
      try { board = parseModel(body.model); } catch (e) { throw new Bad(400, e.message); }
      body.model = board.model;
      // a chat's own effort (/effort) rides in the model id; a plain call may name one the OpenAI way
      const effort = board.effort ?? (EFFORTS.includes(body.reasoning_effort) ? body.reasoning_effort : undefined);
      if (effort) body.reasoning_effort = effort;  // the stateless call reads it there (toArgs)
      let {system, prompt} = toPrompt(body.messages);
      system = withVscode(system);  // a VS Code panel beside the chat: the tutor is given the code in it (vscode-look.mjs)
      // pictures ride only with the newest message: a session already holds what it was shown before
      const images = partImages(body.messages.findLast(m => m?.role === 'user')?.content);
      system += jsonOnly(body);
      let args, cwd = CWD, more = {}, kept = () => {}, unlock = () => {};
      const mode = process.env.PLAYGROUND_SESSION_STATELESS === '1' ? 'stateless' : process.env.PLAYGROUND_SESSION_FORK === '1' && board.from ? 'fork' : 'own';
      if (board.board && mode === 'own' && !body.response_format) {
        // this chat panel's own session: a new one on its first turn, resumed after that with only the newest message
        // which whiteboard tools this chat gets (board-tools.mjs GETS): its kind, told by the backend, and whether the desktop
        // app, which holds the Browser panel, is running
        const kind = CHAT_KINDS.includes(req.headers['x-pg-chat']) ? req.headers['x-pg-chat'] : undefined, desktop = existsSync(browserFile());
        if (desktop) system = withBrowser(system);  // a Browser panel beside the chat: this chat has the tools to read and use it (board-tools.mjs browser_*)
        if (!MODELS.includes(body.model)) throw new Bad(404, `Unknown model "${body.model}". This bridge serves: ${MODELS.join(', ')}.`);
        unlock = await boardTurn(`${board.board}.${board.panel}`);
        try {
          const md = board.from ? await sessionBrief(sessions, board.from, body.model, gone.signal) : '';
          // what this turn may read of the learner's own connectors: nothing unless one is connected and on
          const gate = await connectors.gate();
          // the learner's own browser: its tools and its rules ride only on a turn where it is paired and connected
          const realAt = real.available() ? `http://127.0.0.1:${req.socket.localPort}` : null;
          // each tool this chat has, under the name the session's own list gives it (board-tools.mjs namedAsSeen).
          // Only the rules: a message holds the learner's own words, which are never rewritten
          const names = toolsFor({kind, desktop}).map(t => t.name);
          const rules = namedAsSeen(boardSystem(system, md, [sourcesLine(gate), realAt ? REAL_BROWSER_RULES : ''].filter(Boolean).join('\n\n')), names), inArgv = rules.length <= MAX_SYSTEM_ARG;
          const users = body.messages.filter(m => m?.role === 'user').map(m => partText(m.content));
          const words = body.messages.filter(m => m?.role === 'user').map(m => wordsOf(m.content));
          const plan = sessions.own(board, inArgv ? rules : 'Follow the <instructions> block at the top of each message.', effort, users.length, words.at(-2), gate, realAt, {kind, desktop, mapped: req.headers['x-pg-map'] === '1'});
          ({args, cwd, env: more} = plan);
          // the newest message's <memory> block: a resumed session that was already sent this same block is not sent it again
          const {memory, without} = splitMemory(users.at(-1));
          const sent = memory && !(!plan.first && plan.memory === memoryMark(memory));
          if (!plan.first) prompt = sent ? users.at(-1) : without;
          if (!inArgv) prompt = `<instructions>\n${rules}\n</instructions>\n\n${prompt}`;
          // a failed write of the session's id must not turn a good answer into an error; the next turn starts a new session
          const held = sent ? {text: memory} : plan.memory ? {mark: plan.memory} : undefined;
          kept = r => { try { sessions.remember(plan.key, board.from ?? null, r.sessionId, users.length, words.at(-1), board.epoch, held); } catch (e) { console.error(`could not record the session for ${plan.key}: ${e.message}`); } };
        } catch (e) { unlock(); throw e instanceof Bad ? e : new Bad(400, e.message); }
      } else if (board.board && board.from && mode === 'stateless') {
        // the linked session is read once into a brief; the board's ordinary tutor then answers with it in its rules
        if (!MODELS.includes(body.model)) throw new Bad(404, `Unknown model "${body.model}". This bridge serves: ${MODELS.join(', ')}.`);
        const md = await sessionBrief(sessions, board.from, body.model, gone.signal);
        system = briefSystem(system, md);
        if (system.length > MAX_SYSTEM_ARG) [prompt, system] = [`<instructions>\n${system}\n</instructions>\n\n${prompt}`, ''];
        args = toArgs(body, system);
      } else if (board.board && mode === 'fork') {
        if (!MODELS.includes(body.model)) throw new Bad(404, `Unknown model "${body.model}". This bridge serves: ${MODELS.join(', ')}.`);
        // one turn at a time per chat panel: two at once would fork twice, or write into the same fork together
        unlock = await boardTurn(`${board.board}.${board.panel}`);
        // rules too long for argv ride at the top of the message instead, as on the stateless path
        const rules = sessionSystem(system), inArgv = rules.length <= MAX_SYSTEM_ARG;
        const userTurns = body.messages.filter(m => m?.role === 'user').length;
        let plan;
        try { plan = sessions.plan(board, inArgv ? rules : 'Follow the <instructions> block at the top of each message.', effort, userTurns); } catch (e) { unlock(); throw new Bad(400, e.message); }
        ({args, cwd} = plan);
        // the session already holds the thread: after the fork turn only the learner's newest message goes in
        if (!plan.first) prompt = partText(body.messages.findLast(m => m?.role === 'user').content);
        if (!inArgv) prompt = `<instructions>\n${rules}\n</instructions>\n\n${prompt}`;
        // a failed write of the fork's id must not turn a good answer into an error; the next turn forks again
        kept = r => { try { sessions.remember(plan.key, board.from, r.sessionId, userTurns); } catch (e) { console.error(`could not record the fork for ${plan.key}: ${e.message}`); } };
      } else {
        if (system.length > MAX_SYSTEM_ARG) [prompt, system] = [`<instructions>\n${system}\n</instructions>\n\n${prompt}`, ''];
        args = toArgs(body, system);
      }
      const id = `chatcmpl-${randomBytes(8).toString('hex')}`, created = Math.floor(Date.now() / 1000);
      const chunk = (delta, finish_reason = null, extra = {}) =>
        `data: ${JSON.stringify({id, object: 'chat.completion.chunk', created, model: body.model, choices: [{index: 0, delta, finish_reason}], ...extra})}\n\n`;
      let release;
      try { release = await slot(gone.signal); } catch (e) { unlock(); throw e; }
      const began = Date.now();
      // one line per call in bridge.log: the proof of which account paid for it
      const note = r => { kept(r); console.log(`${new Date().toISOString()} ${body.model}${args.includes('--resume') || args.includes('--session-id') ? ` session=${r.sessionId}` : board.from ? ` brief=${board.from.slice(0, 8)}` : ''}${effort ? ` effort=${effort}` : ''}${args.includes('--disallowedTools') ? ' connectors=on' : ''} ${Date.now() - began}ms in=${r.usage.prompt_tokens} out=${r.usage.completion_tokens} billed=${r.billedTo}`); };
      // One answer. A whiteboard tool called by its short name is asked for once more, by its real name, in the same session:
      // the learner waits a little longer and gets the thing done, not an apology for a tool that was there all along.
      const answer = async onText => {
        const first = await runClaude(args, prompt, onText, gone.signal, cwd, images, more, true);
        note(first);
        if (!first.misnamed || !first.sessionId) return first;
        const at = args.indexOf('--session-id'), resumed = at < 0 ? args : [...args.slice(0, at), '--resume', first.sessionId, ...args.slice(at + 2)];
        const gap = first.text && !first.text.endsWith('\n') ? '\n\n' : '';
        if (gap) onText?.(gap);
        const again = await runClaude(resumed, RENAMED(first.misnamed), onText, gone.signal, cwd, [], more);
        note(again);
        const usage = Object.fromEntries(Object.keys(again.usage).map(k => [k, again.usage[k] + (first.usage[k] ?? 0)]));
        return {...again, text: first.text + gap + again.text, usage};
      };
      try {
        if (!body.stream) {
          const r = await answer();
          res.writeHead(200, {'Content-Type': 'application/json'});
          return void res.end(JSON.stringify({id, object: 'chat.completion', created, model: body.model, usage: r.usage,
            choices: [{index: 0, message: {role: 'assistant', content: r.text}, finish_reason: 'stop'}]}));
        }
        // a schema answer arrives whole at the end; prose streams as it is written
        const structured = args.includes('--json-schema');
        let opened = false;
        const open = () => {
          if (opened) return;
          opened = true;
          res.writeHead(200, {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive'});
          res.write(chunk({role: 'assistant', content: ''}));
        };
        try {
          const r = await answer(structured ? undefined : piece => { open(); res.write(chunk({content: piece})); });
          open();
          if (structured) res.write(chunk({content: r.text}));
          res.write(chunk({}, 'stop'));
          if (body.stream_options?.include_usage) res.write(`data: ${JSON.stringify({id, object: 'chat.completion.chunk', created, model: body.model, choices: [], usage: r.usage})}\n\n`);
          res.end('data: [DONE]\n\n');
        } catch (e) {
          if (!opened) throw e;
          res.end(`data: ${JSON.stringify({error: {message: e.message, type: 'bridge_error', code: e.status ?? 502}})}\n\n`);
        }
      } finally {
        release();
        unlock();
      }
    } catch (e) {
      if (res.headersSent) return void res.end();
      sendError(res, e instanceof Bad ? e.status : 500, e instanceof Bad ? e.message : `Bridge error: ${e?.message ?? e}`);
    }
  });
  real.attach(server);
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createServer().listen(PORT, '127.0.0.1', () => console.log(`claude bridge on http://127.0.0.1:${PORT}/v1 (token in ${TOKEN_FILE})`));
}
