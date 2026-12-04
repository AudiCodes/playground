import {useId, useRef, useState, type FormEvent} from 'react';
import {Dictate} from '../ui/Dictate';
import {Choice} from './Choice';
import {STAGES, aboutToLearnerMd, type Stage} from './learner';

export type AboutYouResult = {stage?: Stage; notes: string; learnerMd: string};
export type AboutYouProps = {onDone: (r: AboutYouResult) => void; onSkip?: () => void; busy?: boolean};

export function AboutYou({onDone, onSkip, busy}: AboutYouProps) {
  const [stage, setStage] = useState<Stage>();
  const [notes, setNotes] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const submit = (e: FormEvent) => { e.preventDefault(); onDone({stage, notes: notes.trim(), learnerMd: aboutToLearnerMd(stage, notes)}); };

  return (
    <main className="u-onb">
      <div className="u-onb-head">
        <h1>Tell me about yourself</h1>
        <p className="p-muted">So the tutor starts at your level.</p>
      </div>
      <form className="u-card u-stack u-card-wide" onSubmit={submit}>
        <Choice legend="Where are you right now?" options={STAGES} value={stage} onChange={setStage} />
        <div className="u-field">
          <label htmlFor={id}>Anything I should know? <span className="u-opt">Optional</span></label>
          <div className="u-area">
            <textarea id={id} ref={box} className="u-input" rows={3} value={notes} onChange={e => setNotes(e.target.value)}
              placeholder="I invest in robotics startups and want to follow the research. I know the business side better than the math."
              onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') e.currentTarget.form?.requestSubmit(); }} />
            <div className="u-area-tools"><Dictate target={box} /></div>
          </div>
        </div>
        <div className="u-actions">
          {onSkip && <button type="button" className="u-link" onClick={onSkip}>Skip for now</button>}
          <button type="submit" className="p-btn p-btn-primary u-btn-lg" disabled={busy}>{busy ? 'Saving…' : 'Continue'}</button>
        </div>
      </form>
    </main>
  );
}
