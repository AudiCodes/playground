// Tutor mode on a video panel: where the video stops for a question, and what the tutor is told at that stop. Pure:
// Board.tsx feeds it what the player reports (watch.ts) and acts on what comes back.
//
// The rule: a question is only ever about a stretch that was played straight through. A scrub, forwards or back, starts
// the stretch again from where it lands, so nothing skipped past is asked about.
import {fmtTime, type Chapter, type Cue} from '../../../convex/ai/videoAt';

/** Without chapters, a question comes after this much played straight through: three and a half minutes. */
export const EVERY_S = 210;
/** A stop is asked about only when at least this much before it was played straight through. */
export const MIN_HEARD_S = 45;
/** The player reports several times a second, so a longer move forward (or any move back) is a scrub, not playing. */
export const JUMP_S = 4;
/** The most of a stretch's captions the tutor is given; a longer stretch keeps its latest part. */
export const MAX_SAID = 3600;

/** from: where the stretch being played straight through began. last: the second last heard from the player. */
export type Run = {from: number; last: number};
export type Stop = {from: number; to: number; chapter?: string};

/** The run after one more report from the player, and the stop it just crossed, if a question is due there.
 *  With chapters a stop is a chapter's end (the next one's start); without, EVERY_S after the stretch began. */
export function step(run: Run | null, t: number, playing: boolean, chapters: Chapter[]): {run: Run | null; stop?: Stop} {
  if (!run) return {run: playing ? {from: t, last: t} : null};
  if (t < run.last - 1 || t > run.last + JUMP_S) return {run: {from: t, last: t}};  // scrubbed: the stretch starts again here
  if (!playing || t <= run.last) return {run: {...run, last: Math.max(run.last, t)}};
  const next = chapters.length ? chapters.find((c, i) => i > 0 && c.t > run.last) : undefined;
  const at = chapters.length ? next?.t : run.from + EVERY_S;
  if (at === undefined || t < at) return {run: {...run, last: t}};
  const ended = chapters.length ? chapters[chapters.indexOf(next!) - 1] : undefined;
  const from = Math.max(run.from, ended?.t ?? run.from);
  // (a chapter joined near its end was not heard: no question, and the next chapter counts from its own start)
  if (at - from < MIN_HEARD_S) return {run: {from: chapters.length ? run.from : at, last: t}};
  return {run: {from: at, last: t}, stop: {from, to: at, ...(ended && {chapter: ended.title})}};
}

/** What the captions say between two seconds, each line with its time. A stretch too long to send keeps its latest
 *  part, and `from` says where what is kept begins. Empty text when nothing was said there. */
export function saidBetween(cues: Cue[], from: number, to: number, max = MAX_SAID): {text: string; from: number} {
  let kept = cues.filter(c => c.t >= from - 2 && c.t < to);
  const line = (c: Cue) => `[${fmtTime(c.t)}] ${c.text.replace(/\s+/g, ' ').replace(/"/g, "'").replace(/[<>[\]]/g, '')}`;
  let text = kept.map(line).join(' ');
  while (text.length > max && kept.length > 1) { kept = kept.slice(Math.ceil(kept.length / 8)); text = kept.map(line).join(' '); }
  return {text: text.slice(0, max), from: kept.length ? Math.max(from, kept[0].t) : from};
}

/** The message the tutor gets at a stop. It rides on the newest message, so the system prompt never changes. */
export function stopMessage(video: string, stop: Stop, said: {text: string; from: number; auto: boolean}): string {
  const span = `${fmtTime(said.from)} to ${fmtTime(stop.to)}`;
  return `[Tutor mode is on for the video "${video.replace(/"/g, "'")}". The learner just played ${span}${stop.chapter ? `, the chapter "${stop.chapter.replace(/"/g, "'")}",` : ''} straight through, and the video is paused there for one question. `
    + `What was said in that stretch (${said.auto ? 'YouTube\'s automatic captions, which can misspell names' : 'its captions'}): "${said.text}"\n`
    + 'Ask exactly one question about an idea from that stretch, answerable from what was said in it and not from the title. Ask it with your ask_learner tool as one question: three choices with exactly one right, none marked preset, and mark that one choice "right": true (it is never shown: the app records whether their tap was right); or leave the options out when a short answer in their own words tests the idea better. Write nothing besides the question. '
    + 'It takes the place of the say-it-back question, even where your notes say they have had this source: they are only part way through it, so do not ask them to say the video back and do not say they have watched it. '
    + 'When their answer comes back, give one line of feedback: right, or what the stretch actually said. Nothing more, and no further question: the video carries on by itself. Do not open, move or offer anything.]';
}

/** Where a stop's question is: being written, up and holding the video, or answered and getting its one line back. */
export type QuizStage = 'asking' | 'waiting' | 'feedback';
/** The stage after the chat started (now) or ended (was) a turn; 'done' lets the video carry on. answered: the thread
 *  now ends with the tutor's turn. A question that never arrived (the model stalled, or Stop) is still being asked, so
 *  the Retry that brings it is not mistaken for the learner's answer. */
export function quizNext(stage: QuizStage, was: boolean, now: boolean, answered: boolean): QuizStage | 'done' {
  if (stage === 'asking' && was && !now) return answered ? 'waiting' : 'asking';
  if (stage === 'waiting' && !was && now) return 'feedback';
  if (stage === 'feedback' && was && !now) return 'done';
  return stage;
}

/** Whether Tutor mode can run on a video, as the switch and the first card both read it. have: what is kept of its
 *  captions (undefined while that is read). looked: they were asked for once more and are still not kept. */
export type Captions = 'yes' | 'none' | 'unread' | 'looking';
export const captionsOf = (have: 'yes' | 'none' | 'unknown' | undefined, looked: boolean): Captions =>
  have === 'yes' || have === 'none' ? have : have === 'unknown' && looked ? 'unread' : 'looking';

