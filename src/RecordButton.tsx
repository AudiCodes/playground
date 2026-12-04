import {useCallback, useEffect, useRef, useState, type SVGProps} from 'react';
import {HStack} from '@astryxdesign/core/Layout';
import {IconButton} from '@astryxdesign/core/IconButton';
import {Icon} from '@astryxdesign/core/Icon';
import {VisuallyHidden} from '@astryxdesign/core/VisuallyHidden';
import type {ScrawlState} from './types';

const POLL_MS = 1500;
const SENT_MS = 3000;

const RecordDot = (p: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" aria-hidden {...p}><circle cx="12" cy="12" r="7" fill="currentColor" /></svg>
);

async function call(init?: RequestInit): Promise<ScrawlState> {
  try {
    const r = await fetch('/scrawl', {cache: 'no-store', ...init});
    if (r.status === 404) return {phase: 'error', error: 'Recording is not available: server.py has no /scrawl endpoint (404).'};
    const out = await r.json().catch(() => null);
    if (!r.ok || !out?.phase) return {phase: 'error', error: out?.error || `Recording failed: server said ${r.status}.`};
    return out;
  } catch {
    return {phase: 'error', error: 'Recording failed: could not reach server.py.'};
  }
}

const COPY = {
  idle: {label: 'Start a Scrawl recording of this screen', status: ''},
  recording: {label: 'Stop recording and send it', status: 'Recording'},
  finishing: {label: 'Finishing the recording…', status: 'Finishing the recording'},
  sent: {label: 'Recording sent', status: 'Recording sent'},
  error: {label: 'Recording error', status: 'Recording error'},
} as const;

export function RecordButton({getContext}: {getContext: () => unknown}) {
  const [s, setS] = useState<ScrawlState>({phase: 'idle'});
  const sentTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const posting = useRef(false);

  const apply = useCallback((next: ScrawlState) => {
    clearTimeout(sentTimer.current);
    setS(next);
    if (next.phase === 'sent') sentTimer.current = setTimeout(() => setS({phase: 'idle'}), SENT_MS);
  }, []);

  useEffect(() => {
    call().then(apply);
    return () => clearTimeout(sentTimer.current);
  }, [apply]);

  useEffect(() => {
    if (s.phase === 'idle' || s.phase === 'sent') return;
    // A poll that lands while a toggle POST is in flight would overwrite the newer phase.
    const id = setInterval(() => call().then(next => { if (!posting.current) apply(next); }), POLL_MS);
    return () => clearInterval(id);
  }, [s.phase, apply]);

  const toggle = async () => {
    if (posting.current) return;
    posting.current = true;
    const next = await call({
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({context: getContext()}),
    });
    posting.current = false;
    apply(next);
  };

  const {phase} = s;
  const copy = COPY[phase];
  const tooltip = phase === 'error' ? s.error || copy.label : phase === 'sent' && s.bundle ? `Recording sent: ${s.bundle}` : copy.label;
  const icon = {
    idle: <Icon icon={RecordDot} color="error" />,
    recording: <Icon icon="stop" />,
    finishing: <Icon icon="stop" />,
    sent: <Icon icon="check" color="success" />,
    error: <Icon icon="warning" color="warning" />,
  }[phase];

  return (
    <HStack gap={2} vAlign="center" style={{
      position: 'fixed',
      insetInlineEnd: 'calc(var(--spacing-6) + env(safe-area-inset-right))',
      insetBlockEnd: 'calc(var(--spacing-6) + env(safe-area-inset-bottom))',
    }}>
      <IconButton
        label={tooltip}
        tooltip={tooltip}
        icon={icon}
        size="lg"
        elevation="med"
        variant={phase === 'recording' ? 'destructive' : 'secondary'}
        isLoading={phase === 'finishing'}
        onClick={phase === 'finishing' ? undefined : toggle}
        data-scrawl-phase={phase}
      />
      <VisuallyHidden as="div" role="status">{copy.status}</VisuallyHidden>
    </HStack>
  );
}
