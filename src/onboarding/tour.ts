import type {TourStep, WaitFor} from '../ui/Coachmark';

// A panel opened from the chat's offer: the chat fires pg:opened once per offer, whether Yes was clicked or pressed with Enter.
const opened: WaitFor = (_el, done) => {
  addEventListener('pg:opened', done, {once: true});
  return () => removeEventListener('pg:opened', done);
};

// A drag or a stroke that starts on the target, finished wherever the pointer is released.
const pressThenRelease: WaitFor = (el, done) => {
  const down = () => addEventListener('pointerup', done, {once: true});
  el.addEventListener('pointerdown', down);
  return () => { el.removeEventListener('pointerdown', down); removeEventListener('pointerup', done); };
};

// A click on any button inside the target, such as one layout of a menu.
const clickButtonInside: WaitFor = (el, done) => {
  const click = (e: Event) => { if ((e.target as Element).closest('button')) done(); };
  el.addEventListener('click', click);
  return () => el.removeEventListener('click', click);
};

// The chat sent a message, by Enter or the Send button: the chat fires pg:sent when a message really goes out.
const sent: WaitFor = (_el, done) => {
  addEventListener('pg:sent', done, {once: true});
  return () => removeEventListener('pg:sent', done);
};

/** What the graph answer's turn shows: whether it still streams, whether an answer landed, how many plots it has and how many are drawn. */
export type TurnState = {streaming: boolean; answered: boolean; plots: number; drawn: number};

/** The graph step is over once the answer is done and every plot in it is drawn; an answer with no plot ends it too, so the tour never stalls. */
export const graphSettled = (t: TurnState) => !t.streaming && t.answered && t.drawn === t.plots;

// Reads the turn the target marks, inside its chat.
function turnState(turn: Element): TurnState {
  const chat = turn.closest('.p-chat');
  const plots = [...turn.querySelectorAll('.desk-plot')];
  return {
    streaming: !!chat?.querySelector('.p-chat-composer [aria-label="Stop"]') || !!turn.querySelector('.p-think'),
    answered: !!turn.querySelector('.p-msg-ai, .p-msg-err'),  // an error ends the step too: the tour must not wait on an answer that never comes
    plots: plots.length,
    drawn: plots.filter(p => !p.classList.contains('desk-plot-pending') && p.childElementCount > 0).length,
  };
}

// Waits for the answer to the graph prompt to finish and its plot to be drawn, then one more frame so it is on screen.
const plotDrawn: WaitFor = (el, done) => {
  let raf = 0;
  const check = () => {
    const turn = document.querySelector(TOUR_TARGETS.chatTurn) ?? el;
    if (!raf && graphSettled(turnState(turn))) raf = requestAnimationFrame(() => requestAnimationFrame(done));
  };
  const timer = setInterval(check, 200);
  check();
  return () => { clearInterval(timer); cancelAnimationFrame(raf); };
};

/** data-tour attributes the app puts on the elements the tour points at. */
export const TOUR_TARGETS = {
  newWhiteboard: '[data-tour="new-whiteboard"]',
  send: '[data-tour="send"]',
  chatTurn: '[data-tour="chat-turn"]',
  panelAdd: '[data-tour="panel-add"]',
  panelLayouts: '[data-tour="panel-layouts"]',
  panelSketch: '[data-tour="panel-sketch"]',
  sketchCanvas: '[data-tour="sketch-canvas"]',
  openPanelYes: '[data-tour="open-panel-yes"]',
  panelHeader: '[data-tour="panel-header"]',
  tasks: '[data-tour="tasks"]',
} as const;

/** This page load. The coach marks run only in the load that reached them through onboarding, so a reload ends an unfinished tour. */
export const PAGE_LOAD = Math.random().toString(36).slice(2);
let onboardingSeen = false;
/** Onboarding's pages showed in this load (or it moved on to the coach marks in this load): the first coach mark may show. */
export const markOnboardingLive = () => { onboardingSeen = true; };
export const onboardingLive = () => onboardingSeen;

/** What a page load remembers of a running board tour; `load` is the page load that started it. */
export type SavedTour = {at: string; board: string; part?: string; load?: string};

/**
 * Where a board tour mounting on `board` starts, or null when the tour is stale and should end instead:
 * only the page load that started the tour runs it, so a reload, another tab or another device never brings it back.
 * Inside that load (leaving the board and coming back) it resumes at the first step of the part it was on.
 */
export function tourStart(steps: TourStep[], saved: SavedTour | null, board: string, load: string): number | null {
  if (!saved || saved.load !== load) return null;
  if (saved.board !== board) return null;
  return Math.max(0, steps.findIndex(st => (st.part ?? st.id) === saved.part));
}

/** A panel opened from the chat's offer completes the video part, wherever in that part the tour is: the step to go to, or null. */
export function stepAfterOpened(steps: TourStep[], index: number): number | null {
  const part = steps[index]?.part;
  if (part !== steps.find(st => st.id === 'video')?.part) return null;
  const next = steps.findIndex((st, i) => i > index && st.part !== part);
  return next < 0 ? null : next;
}

// "Learn geometry" -> "geometry", "Write a VC memo on world models" -> "world models": the goal's subject, for a prompt.
export function topicOf(goal: string, fallback: string) {
  const g = goal.trim().replace(/[.!?]+$/, '');
  const about = g.match(/\b(?:on|about)\s+(.+)$/i)?.[1] ?? g;
  return about.replace(/^(?:i want to |i'd like to |help me )?(?:learn|study|understand|master)\s+(?:about\s+)?(?:the (?:basics|fundamentals) of\s+)?/i, '') || fallback;
}

// Onboarding step 7: the subject's New whiteboard row, shown while the course builds.
export const newWhiteboardStep: TourStep = {
  id: 'new-whiteboard',
  target: TOUR_TARGETS.newWhiteboard,
  text: 'Open a whiteboard while your lessons are written',
  waitFor: 'click',
};

// Onboarding step 8 a-e, inside the new board; `part` is the SPEC letter the counter shows. `thing` is a plottable idea from the topic.
export function boardTourSteps(topic: string, thing: string): TourStep[] {
  return [
    {id: 'graph', part: 'a', target: TOUR_TARGETS.send, prefill: `make me a graph of ${thing}`, waitFor: sent,
      text: 'Press Send. The answer comes with a plot you can drag.'},
    {id: 'graph-drawn', part: 'a', target: TOUR_TARGETS.chatTurn, waitFor: plotDrawn,
      text: 'Drawing your plot. The next step comes once it is on the whiteboard.'},
    {id: 'panel-add', part: 'b', target: TOUR_TARGETS.panelAdd, waitFor: 'click', text: 'Add a panel next to the chat.'},
    {id: 'panel-layout', part: 'b', target: TOUR_TARGETS.panelLayouts, waitFor: clickButtonInside,
      text: 'Pick a layout. Side by side puts the new panel next to the chat.'},
    {id: 'panel-sketch', part: 'b', target: TOUR_TARGETS.panelSketch, waitFor: 'click', text: 'Choose Sketch.'},
    {id: 'sketch-draw', part: 'b', target: TOUR_TARGETS.sketchCanvas, waitFor: pressThenRelease, text: 'Draw anything. Your sketches stay on this whiteboard.'},
    {id: 'video', part: 'c', target: TOUR_TARGETS.send, prefill: `open a YouTube video on ${topic}`, waitFor: sent,
      text: 'Press Send. I ask before opening anything.'},
    {id: 'video-yes', part: 'c', target: TOUR_TARGETS.openPanelYes, waitFor: opened, text: 'Press Open to put it beside the chat.'},
    {id: 'drag', part: 'd', target: TOUR_TARGETS.panelHeader, waitFor: pressThenRelease, text: 'Drag a panel by its top bar to move it.'},
    {id: 'done', part: 'e', target: TOUR_TARGETS.tasks, waitFor: null, text: 'Your lessons are being written. Go back to Lessons any time.'},
  ];
}
