// What a failure inside one part of the window is held to. A component that throws while it draws takes down everything
// up to the nearest boundary, and with none that is the whole window. Three are set: around each panel's body (Board.tsx),
// around the page beside the sidebar (App.tsx), and around the app itself (main.tsx), which is there so the window is
// never blank. A boundary only stops drawing the part that failed: nothing stored is written or cleared by it.
import {Component, Fragment, type ErrorInfo, type ReactNode} from 'react';

type Props = {
  /** what failed, for the log: "panel sketch", "page graph", "app" */
  what: string;
  /** where the learner is. Going somewhere else (another page, another kind of panel) clears the failure. */
  at?: string;
  /** shown in place of the part that failed; `again` mounts that part afresh */
  fallback: (again: () => void) => ReactNode;
  children: ReactNode;
};

export class Boundary extends Component<Props, {failed: boolean; n: number}> {
  state = {failed: false, n: 0};
  // a session that ended is not this part's failure: it goes on up to the sign-in page (main.tsx SignedOut)
  static getDerivedStateFromError(e: unknown): {failed: boolean} { if (e instanceof Error && /Not signed in/.test(e.message)) throw e; return {failed: true}; }
  componentDidCatch(error: unknown, info: ErrorInfo) { console.error(`[playground] the ${this.props.what} failed`, error, info.componentStack); }
  componentDidUpdate(prev: Props) { if (this.state.failed && prev.at !== this.props.at) this.again(); }
  again = () => this.setState(s => ({failed: false, n: s.n + 1}));
  render() { return this.state.failed ? this.props.fallback(this.again) : <Fragment key={this.state.n}>{this.props.children}</Fragment>; }
}

/** The outermost boundary. It sits outside the sign-in handling, so it holds whatever reaches it. */
export class LastBoundary extends Boundary {
  static getDerivedStateFromError() { return {failed: true}; }
}

export function PanelProblem({name, again, close}: {name: string; again: () => void; close: () => void}) {
  return (
    <div className="p-problem" role="alert">
      <h2>This panel hit a problem.</h2>
      <p className="p-muted">{name} stopped working. The rest of this whiteboard still works.</p>
      <div className="p-problem-acts"><button type="button" className="p-btn" onClick={again}>Try again</button><button type="button" className="p-btn" onClick={close}>Close panel</button></div>
    </div>
  );
}

export function PageProblem() {
  return (
    <div className="p-problem" role="alert">
      <h2>This page hit a problem.</h2>
      <p className="p-muted">The sidebar still works: open another page, or reload this one.</p>
      <div className="p-problem-acts"><button type="button" className="p-btn" onClick={() => location.reload()}>Reload</button></div>
    </div>
  );
}

export function AppProblem() {
  return (
    <div className="p-app"><div className="p-problem" role="alert">
      <h2>Playground hit a problem.</h2>
      <p className="p-muted">Your work is saved as you go. Reload to carry on.</p>
      <div className="p-problem-acts"><button type="button" className="p-btn" onClick={() => location.reload()}>Reload</button></div>
    </div></div>
  );
}

/** Dev only: ?throw=<name> makes the part of that name throw while it draws, to see its boundary hold. A panel is named
 *  by its kind (sketch, doc, chat), a page by its kind (graph, notes, connections), and the app is `app`. */
export const trip = {at: import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('throw') : null};
export function Trip({at}: {at: string}) {
  if (trip.at === at) throw new Error(`?throw=${at}: thrown on purpose`);
  return null;
}
