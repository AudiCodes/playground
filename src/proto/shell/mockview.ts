// A test's mock test sittings, sorted into what its page and its sidebar row show. Pure, so it is tested without the app.
export type Sitting = {_id: string; subjectId: string; state: 'writing' | 'ready' | 'done' | 'failed'; reason?: string; createdAt: number; startedAt?: number; finishedAt?: number; mode?: 'easy' | 'normal'; total: number; right?: number};

/** The sittings of one test: the one being written, the one written and not handed in, the last that failed, and the graded ones, newest first. */
export function sittingsOf(all: Sitting[], subjectId: string) {
  const mine = all.filter(m => m.subjectId === subjectId).sort((a, b) => b.createdAt - a.createdAt);
  return {
    writing: mine.find(m => m.state === 'writing'), open: mine.find(m => m.state === 'ready'), failed: mine.find(m => m.state === 'failed'),
    past: mine.filter(m => m.state === 'done').sort((a, b) => (b.finishedAt ?? b.createdAt) - (a.finishedAt ?? a.createdAt)),
  };
}

/** The app could not write it (a lesson, a test, a mock test). Never "failed": that reads as the learner failing. Fits the 76px pill column. */
export const NOT_MADE = 'Not made';

/** The few words beside "Mock test" in the sidebar: what is happening now, else the last score. */
export function mockMeta(all: Sitting[], subjectId: string): string | undefined {
  const {writing, open, failed, past} = sittingsOf(all, subjectId);
  return writing ? 'Writing…' : open ? (open.startedAt ? 'Started' : 'Ready') : failed ? NOT_MADE : past[0] ? `${past[0].right ?? 0}/${past[0].total}` : undefined;
}

export const scoreLine = (m: Pick<Sitting, 'right' | 'total'>) => `${m.right ?? 0} of ${m.total} right`;
