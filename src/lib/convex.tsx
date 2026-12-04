import {ConvexAuthProvider} from '@convex-dev/auth/react';
import {ConvexReactClient, useMutation} from 'convex/react';
import {api} from '../../convex/_generated/api';
import {savedPanes} from '../proto/shell/savedPanes';

export const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL as string);

export function ConvexClientProvider({children}: {children: React.ReactNode}) {
  return <ConvexAuthProvider client={convex}>{children}</ConvexAuthProvider>;
}

// a board edit shows at once (drag, resize, typing a message) and reaches other tabs through the live query
export function useSaveBoard() {
  return useMutation(api.whiteboards.save).withOptimisticUpdate((store, {id, tree, panes}) => {
    const cur = store.getQuery(api.whiteboards.get, {id});
    if (!cur) return;
    store.setQuery(api.whiteboards.get, {id}, {...cur, tree, panes: savedPanes(cur.panes, panes) as typeof cur.panes});
  });
}

export function useUpdateProfile() {
  return useMutation(api.profiles.update).withOptimisticUpdate((store, patch) => {
    const cur = store.getQuery(api.profiles.get, {});
    if (cur?.profile) store.setQuery(api.profiles.get, {}, {...cur, profile: {...cur.profile, ...patch}});
  });
}

export function useUpdateBoard() {
  return useMutation(api.whiteboards.update).withOptimisticUpdate((store, {id, claudeSession, tier, ...rest}) => {
    const patch = {...rest, ...(claudeSession !== undefined && {claudeSession: claudeSession ?? undefined}), ...(tier !== undefined && {tier: tier ?? undefined})};  // null detaches
    const loose = store.getQuery(api.whiteboards.listLoose, {});
    // (a rename or a pin makes a draft a whiteboard: its row shows at once, not when the server answers)
    const kept = patch.named || patch.tier ? {draft: undefined} : {};
    if (loose) store.setQuery(api.whiteboards.listLoose, {}, loose.map(b => b._id === id ? {...b, ...patch, ...kept} : b));
    const subjects = store.getQuery(api.subjects.list, {});
    if (subjects) store.setQuery(api.subjects.list, {}, subjects.map(s => ({...s, boards: s.boards.map(b => b._id === id ? {...b, ...patch} : b)})));
  });
}

// leaving a draft, or removing the hidden ones: they go from the lists at once (the server keeps any that was used since,
// and its answer puts that one back)
export function useDiscardDrafts() {
  return useMutation(api.whiteboards.discard).withOptimisticUpdate((store, {ids}) => {
    const loose = store.getQuery(api.whiteboards.listLoose, {});
    if (loose) store.setQuery(api.whiteboards.listLoose, {}, loose.filter(b => !(b.draft && ids.includes(b._id))));
  });
}
