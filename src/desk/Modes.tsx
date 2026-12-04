import {lazy, Suspense, useState} from 'react';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Spinner} from '@astryxdesign/core/Spinner';
import {App} from '../App';

const Desk = lazy(() => import('./Desk').then(m => ({default: m.Desk})));

type Mode = 'atoms' | 'desk';

const fromUrl = (): Mode => (new URLSearchParams(location.search).get('mode') === 'desk' ? 'desk' : 'atoms');

// Both modes stay mounted once seen, so switching keeps the drill's state and the desk's thread and scroll.
export function Modes() {
  const [mode, setMode] = useState<Mode>(fromUrl);
  const [deskSeen, setDeskSeen] = useState(mode === 'desk');

  function choose(m: Mode) {
    const url = new URL(location.href);
    if (m === 'desk') url.searchParams.set('mode', 'desk');
    else url.searchParams.delete('mode');
    history.replaceState(null, '', url);
    setMode(m);
    if (m === 'desk') setDeskSeen(true);
  }

  const control = (
    <SegmentedControl size="sm" label="Study mode" value={mode} onChange={v => choose(v as Mode)}>
      <SegmentedControlItem value="atoms" label="Atoms" />
      <SegmentedControlItem value="desk" label="Desk" />
    </SegmentedControl>
  );

  return (
    <>
      <div hidden={mode !== 'atoms'}><App modeSwitch={control} active={mode === 'atoms'} /></div>
      {deskSeen && (
        // Hidden but still laid out, so the PDF keeps its page, plots their size and the video its player.
        // The drill listens for Enter on the document to move on; keys typed at the desk must not reach it.
        <div style={mode === 'desk' ? undefined : {visibility: 'hidden', position: 'fixed', inset: 0}} onKeyDown={e => e.stopPropagation()}>
          <Suspense fallback={<Spinner size="sm" />}><Desk modeSwitch={control} isActive={mode === 'desk'} /></Suspense>
        </div>
      )}
    </>
  );
}
