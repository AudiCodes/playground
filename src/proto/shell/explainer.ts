// A lesson explained as a drawn whiteboard (the tutor's Explainer, convex/ai/core.ts), as a sketch spec: the same graph
// with no coordinates that the tutor's draw_sketch tool sends, so one layout (sketchSpec.ts) draws both. Where the
// learner went wrong is the warning, each question to ask is a step, the two cases are two groups side by side, and
// the rule is the one idea to remember. Labels here are whole sentences: the caller draws it with PROSE_LIMITS.
import type {Explainer} from '../../../convex/ai/core';
import type {SketchSpec} from './sketchSpec';

export function explainerSpec(e: Explainer): SketchSpec {
  const nodes: SketchSpec['nodes'] = [
    {id: 'stuck', label: `Where it goes wrong: ${e.stuck}`, role: 'warn'},
    {id: 'picture', label: `Picture it: ${e.picture}`, role: 'input'},
    ...e.steps.map((s, i) => ({id: `ask${i + 1}`, label: `Ask ${i + 1}: ${s.ask} → ${s.then}`, role: 'process' as const})),
  ];
  const chain = nodes.map(n => n.id), edges: SketchSpec['edges'] = chain.slice(1).map((to, i) => ({from: chain[i], to}));
  const last = chain[chain.length - 1], [a, b] = e.cases;
  nodes.push(
    {id: 'caseA', label: a.case, role: 'store'}, {id: 'verdictA', label: `${a.verdict}: ${a.because}`, role: 'output'},
    {id: 'caseB', label: b.case, role: 'store'}, {id: 'verdictB', label: `${b.verdict}: ${b.because}`, role: 'output'},
    {id: 'rule', label: `So the rule is: ${e.rule}`, role: 'key'},
    {id: 'check', label: `Now you try (answer in the chat): ${e.check}`, role: 'decision'},
  );
  const differs = e.differs.trim();
  if (differs) {
    nodes.push({id: 'differs', label: `Two cases. What differs: ${differs}`, role: 'decision'});
    edges.push({from: last, to: 'differs'}, {from: 'differs', to: 'caseA'}, {from: 'differs', to: 'caseB'});
  } else edges.push({from: last, to: 'caseA'}, {from: last, to: 'caseB'});
  edges.push({from: 'caseA', to: 'verdictA'}, {from: 'caseB', to: 'verdictB'}, {from: 'verdictA', to: 'rule'}, {from: 'verdictB', to: 'rule'}, {from: 'rule', to: 'check'});
  if (e.where.trim()) { nodes.push({id: 'where', label: `Reread: ${e.where.trim()}`, role: 'event'}); edges.push({from: 'check', to: 'where'}); }
  return {title: e.title, direction: 'down', nodes, edges, groups: [{id: 'a', label: 'Case A', nodes: ['caseA', 'verdictA']}, {id: 'b', label: 'Case B', nodes: ['caseB', 'verdictB']}]};
}
