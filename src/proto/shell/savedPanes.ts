// The page's own copy of a board right after it saves, before the server answers (src/lib/convex.tsx). The server keeps
// each sent pane as it was sent, so a field the pane no longer has is gone here too: merging onto the old copy would
// bring a cleared field back (a sketch's emptied scene, a drawing already drawn) and the next save would store it again.
// Only what the server owns stays from the old copy: the thread when it was not sent, the stored panel's id, its live state.
type Kept = {id: number; msgs?: unknown; panelId?: unknown; live?: unknown};

export function savedPanes<S extends Kept>(had: readonly Kept[], sent: readonly S[]): S[] {
  const old = new Map(had.map(p => [p.id, p]));
  return sent.map(p => {
    const o = old.get(p.id), out: Kept = {...p};
    for (const key of ['msgs', 'panelId', 'live'] as const) if (out[key] === undefined && o?.[key] !== undefined) out[key] = o[key];
    return out as S;
  });
}
