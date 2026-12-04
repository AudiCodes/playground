import type {PostHog} from 'posthog-js';

type Event = 'signup' | 'subject_created' | 'build_started' | 'board_created' | 'chat_sent' | 'tour_skipped' | 'signin_timeout';

// posthog-js is a third of a megabyte, so it loads beside the app instead of in front of it. Events tracked before it is
// up wait on the same promise, so they go out in the order they happened.
let posthog: Promise<PostHog | null> | null = null;

export function initAnalytics() {
  const key = import.meta.env.VITE_POSTHOG_KEY;
  if (!key || posthog) return;
  posthog = import('posthog-js').then(({default: ph}) => {
    ph.init(key, {
      api_host: import.meta.env.VITE_POSTHOG_HOST || 'https://us.i.posthog.com',
      disable_session_recording: true,
      autocapture: false,
      capture_pageview: true,
    });
    return ph;
  }).catch(() => null);  // a chunk that fails to load leaves analytics off, as a missing key does
}

export function track(event: Event, props?: Record<string, unknown>) {
  void posthog?.then(ph => ph?.capture(event, props));
}
