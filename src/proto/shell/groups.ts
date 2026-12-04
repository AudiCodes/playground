// Groups: several whiteboards about one thing, merged under one name. The group is the pin; its whiteboards sit under it.
// These are the rules for what a whiteboard and its group hold as it joins and leaves, as plain patches: convex/groups.ts
// writes them to the database and the shell harness to its made-up rows, so the two cannot drift.
import type {StepPlan} from './steps';

export const MAX_GROUP_NAME = 60;
export const cleanGroupName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, MAX_GROUP_NAME).trimEnd();

type Member = {plan?: StepPlan};
type Held = {category: string; plan?: StepPlan};

/** Joining: the whiteboard stops being a pin of its own (its group is the pin) and is in its group's mode. A member
 *  never holds a plan: a group with none takes the joiner's, and a group that has one keeps it and the joiner's goes,
 *  so no old plan can come back when the whiteboard leaves. */
export function joining<I>(board: Member, group: Held, groupId: I) {
  return {
    board: {groupId, tier: undefined, category: group.category, plan: undefined},
    group: !group.plan && board.plan ? {plan: board.plan} : {},
  };
}

/** Leaving: back to an ordinary whiteboard. others: how many members stay. When none do the group goes, and its plan
 *  leaves with this whiteboard. */
export function leaving(group: Pick<Held, 'plan'>, others: number) {
  const last = others === 0;
  return {
    board: {groupId: undefined, ...(last && group.plan && {plan: group.plan})},
    dropGroup: last,
  };
}

/** Whose plan a whiteboard shows and the tutor writes: its group's when it is in one, else its own. */
export const planHolder = <B extends {groupId?: unknown}, G>(board: B, group: G | null | undefined): B | G => (board.groupId && group ? group : board);
