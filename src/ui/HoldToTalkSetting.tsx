import {HOLD_KEY, setHoldToTalk, useHoldToTalk} from './Dictate';

// The Settings row for hold-to-talk (on by default). Uses the Settings sheet's row classes.
export function HoldToTalkSetting() {
  const on = useHoldToTalk();
  const name = HOLD_KEY === 'Alt' ? 'Alt' : 'Option';
  return (
    <label className="pg-set-item">
      <div className="pg-set-text">
        <div className="pg-set-label">Hold {name} to dictate</div>
        <div className="pg-set-hint">Hold {name} in any text box, talk, let go. The words land at the cursor.</div>
      </div>
      <div className="pg-set-ctl"><input type="checkbox" className="u-hold-check" checked={on} onChange={e => setHoldToTalk(e.target.checked)} /></div>
    </label>
  );
}
