// Handlers for POST /memory/extract and /memory/curate. convex/http.ts mounts them with its `keyed` wrapper,
// which owns auth, the x-pg-* key headers, CORS and redacted errors. The body is parsed here and the board is
// checked by a query that never sees the key, so the action that takes the key only runs on arguments that validate.
import {z} from 'zod';
import type {ActionCtx} from '../_generated/server';
import {internal} from '../_generated/api';
import type {Id} from '../_generated/dataModel';
import {AiError, type Creds} from '../ai/core';

type Call = {ctx: ActionCtx; userId: Id<'users'>; creds: Creds; body: unknown};

const parse = <S extends z.ZodType>(schema: S, body: unknown): z.infer<S> => {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AiError(400, 'Bad request.');
  return parsed.data;
};

// {boardId}: on board leave and every 20 turns.
export async function extract({ctx, userId, creds, body}: Call) {
  const {boardId} = parse(z.object({boardId: z.string().min(1)}), body);
  const id = await ctx.runQuery(internal.memory.extractor.ownedBoard, {userId, boardId});
  if (!id) throw new AiError(404, 'Not found.');
  return await ctx.runAction(internal.memory.extractor.run, {userId, boardId: id, ...creds});
}

// {after?}: one batch of the backfill that sorts ideas into fields of knowledge. The shell calls again with the `next` it
// was handed as `after`, until there is none.
export async function sort({ctx, userId, creds, body}: Call) {
  const {after} = parse(z.object({after: z.string().min(1).optional()}), body);
  return await ctx.runAction(internal.memory.sorter.run, {userId, ...(after && {after}), ...creds});
}

// {}: after a drill session or an extraction.
export async function curate({ctx, userId, creds, body}: Call) {
  parse(z.object({}), body);
  return await ctx.runAction(internal.memory.curator.run, {userId, ...creds});
}
