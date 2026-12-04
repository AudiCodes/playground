// Shapes served by server.py: GET /topic, POST /answer, POST /appeal, GET|POST /scrawl.

export type AtomStatus = 'locked' | 'teaching' | 'split' | 'firm';

export type Atom = {
  id: string;
  title: string;
  status: AtomStatus;
  sources: string[] | null;
  kind: string | null;
};

export type Topic = {
  title: string;
  fallback: string;
  terminal_test: {text: string; questions: Record<string, string>};
  sources: Record<string, {cite: string; url: string; kind?: string}>;
  atoms: Atom[];
  exam: {id: string; title: string; n: number}[];
};

type Base = {key: string; set?: string; atom?: string; phase?: string; item?: string; idx?: number; cold?: boolean; terms?: Record<string, string>; bars?: Record<string, [number, number]> | null};

export type Step = Base &
  (
    | {kind: 'lesson'; of: number; rule: string; subject: string; a: string; b: string; classes: string[]; samples?: {id: string; sections: Record<string, string>}[]; rubric?: string[]; media?: Media[]}
    | {kind: 'question'; q: string; rule?: string | null; model?: string | null}
    | {kind: 'reason' | 'exam'; q: string; options: string[]; title?: string}
    | {kind: 'practice' | 'review'; q: string; mode: 'pick' | 'text'; options?: string[]; title?: string; rule?: string | null}
    | {kind: 'memo'; text: string; template: string; last: {score: number; missed: string[]} | null; draft?: boolean; rubric?: string[]}
    | {
        kind: 'split';
        title: string;
        why: string | null;
        first_try: number | null;
        misses: {item: string; phase: string; given: string}[];
      }
    | {kind: 'checking'; title: string; gaps: {id: string; missing: string[]; no_evidence: boolean}[] | null}
    | {kind: 'done'; exam?: boolean; score?: number; why?: string}
  );

export type Media = {kind: 'image' | 'video'; src: string; alt: string; pair?: number; poster?: string; width?: number; height?: number};

export type StepOf<K extends Step['kind']> = Extract<Step, {kind: K}>;

export type TopicData =
  | {lint: string[]; t: string}
  | {lint?: undefined; topic: Topic; next: Step; passed: string[]};

export type Ready = Extract<TopicData, {topic: Topic}>;

export type Reveal = {right?: string; a?: string; b?: string; differs_in?: string; where?: string[]};

export type Graded = {
  result: 'right' | 'miss' | 'error';
  feedback: string;
  score?: number;
  explain?: string | null;
  points?: {point: string; hit: boolean}[];
  reveal?: Reveal;
  appealed?: boolean;
};

export type LessonAnswer = {a: string; b: string};

export type ScrawlPhase = 'idle' | 'recording' | 'finishing' | 'sent' | 'error';
export type ScrawlState = {phase: ScrawlPhase; bundle?: string; error?: string};
