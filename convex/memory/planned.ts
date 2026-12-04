// The ideas a map's lines teach, kept in the memory as the tutor drafts them (map.ts Idea): one node per idea and one per
// thing under it (nodes.parentId), so an answer on a thing has a row to land on and the map can read its mark. A node
// written here has come up nowhere yet: it has no provenance until the extractor reads a whiteboard where it was taught
// (it reuses the planned name, prompts/memory-extractor.md), and its things take the same provenance then.
import type {MutationCtx} from '../_generated/server';
import type {Doc, Id} from '../_generated/dataModel';
import {walk, type LearnMap} from '../../src/proto/shell/map';
import {matchByName, normalize} from './graph';

/** What to write for a map's ideas, given the nodes there are: pure, so the matching is tested without a database. An
 *  idea is matched by name or alias among ideas (never among things); a thing by its words among its idea's things. */
export function plannedOf(m: LearnMap, have: {id: string; name: string; aliases: string[]; parentId?: string}[]) {
  const ideas = have.filter(n => !n.parentId), out: {name: string; id?: string; things: {text: string; id?: string}[]}[] = [];
  for (const {node, path} of walk(m.nodes)) for (const idea of node.state === 'cut' || path.some(a => a.state === 'cut') ? [] : node.ideas ?? []) {
    const hit = matchByName({name: idea.name, aliases: [], statement: ''}, ideas);
    let at = out.find(o => (hit && o.id === hit.id) || normalize(o.name) === normalize(idea.name));
    if (!at) { at = {name: idea.name, ...(hit && {id: hit.id}), things: []}; out.push(at); }
    for (const can of idea.can) {
      if (at.things.some(t => normalize(t.text) === normalize(can))) continue;
      const hit = at.id ? have.find(n => n.parentId === at!.id && normalize(n.name) === normalize(can)) : undefined;
      at.things.push({text: can, ...(hit && {id: hit.id})});
    }
  }
  return out;
}

/** Writes the nodes a map's ideas still lack. Nothing is removed: a thing the tutor later drops keeps its answers. */
export async function keepPlanned(ctx: MutationCtx, userId: Id<'users'>, m: LearnMap) {
  const nodes = await ctx.db.query('nodes').withIndex('by_user', q => q.eq('userId', userId)).collect();
  const byId = new Map<string, Doc<'nodes'>>(nodes.map(n => [n._id, n]));
  const blank = {aliases: [], subjectIds: [], embedding: [], provenance: []};
  for (const p of plannedOf(m, nodes.map(n => ({id: n._id, name: n.name, aliases: n.aliases, ...(n.parentId && {parentId: n.parentId})})))) {
    const idea = (p.id as Id<'nodes'> | undefined) ?? await ctx.db.insert('nodes', {userId, name: p.name, statement: `${p.name}: ${p.things.map(t => t.text).join('; ')}`, ...blank});
    // (an idea already taught somewhere: its new things came up there too)
    // (where it came up, never his own words: those are his on the idea, not on a thing he has not answered)
    const provenance = (byId.get(idea)?.provenance ?? []).map(({said: _, ...p}: {said?: unknown}) => p);
    for (const t of p.things) if (!t.id) await ctx.db.insert('nodes', {userId, name: t.text, statement: t.text, parentId: idea, ...blank, provenance});
  }
}
