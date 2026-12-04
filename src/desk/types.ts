// Shapes served by desk.py under /desk/*. `at` is a page number (pdf), a part number (web, doc) or a second (video).

export type SourceKind = 'pdf' | 'web' | 'video' | 'doc';

export type DeskSource = {kind: SourceKind; ref: string; title: string; key: string};

export type Segment = {at: number; label: string; text: string};

export type DeskDoc = {source: DeskSource; segments: Segment[]; video?: string};

export type DeskTurn = {
  kind: 'turn';
  ts: string;
  source: DeskSource;
  at: number | null;
  where: string | null;
  selection: string | null;
  question: string;
  answer: string;
  // A plot of the tutor's as the student changed it before asking; its picture went to Claude, not into the log.
  plot?: {original: string; edited: string};
};

// "Try one": an ungraded practice problem on the passage at `at`. Hints and the solution are revealed in the page only.
export type DeskProblem = {
  kind: 'problem';
  ts: string;
  source: DeskSource;
  at: number | null;
  where: string | null;
  problem: {prompt: string; hints: [string, string, string]; solution: string; answer: string};
};

export type ThreadItem = DeskTurn | DeskProblem;

// "Ask about this graph": the plot block as drawn, as the student left it, and a PNG data URL of their view.
export type PlotAsk = {original: string; edited: string; image: string};

export type Pick = {id: string; cite: string; url: string};

export type DeskState = {title: string; picks: Pick[]; turns: ThreadItem[]; open: DeskSource | null};

export type ViewerProps = {
  doc: DeskDoc;
  at: number | null;
  onAt: (at: number) => void;
  // Ask the viewer to show this position (a page, a part, a second); a fresh object each time so the same place can be revisited.
  jump: {at: number} | null;
  // False while the desk is hidden behind the drill; a playing video pauses.
  active: boolean;
};
