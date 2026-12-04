// The one model call behind a field brief (brief.ts): the whiteboard's material goes in, and the reply is parsed here,
// at the boundary, into the Reply shape. Nothing past this file reads the model's own JSON.
import {z} from 'zod';
import type {LanguageModel} from 'ai';
import {ask, fill} from './core';
import {materialText, type Material, type Reply} from './brief';

const text = z.string().catch('');
const Cited = z.object({text, source: text});
const Quoted = z.object({text, quote: text, source: text});
// Lenient on purpose: a point the model shaped badly is one point lost (briefOf drops it), not the whole brief.
const list = <T>(item: z.ZodType<T>) => z.array(z.unknown()).catch([]).transform(xs => xs.flatMap(x => { const r = item.safeParse(x); return r.success ? [r.data] : []; }));
export const BriefReply: z.ZodType<Reply> = z.object({
  what: list(Cited), ideas: list(Cited), bull: list(Quoted), bear: list(Quoted),
  bearMissing: z.string().optional().catch(undefined),
  questions: list(text),
  next: list(z.object({source: text, why: z.string().optional().catch(undefined)})),
});

export const briefPrompt = (m: Material) => fill('brief', {topic: m.topic, ...materialText(m)});
export const writeBrief = (model: LanguageModel, m: Material): Promise<Reply> => ask(model, briefPrompt(m), BriefReply);
