export const STAGES = [
  {value: 'middle-school', label: 'Middle school'}, {value: 'high-school', label: 'High school'},
  {value: 'college', label: 'College'}, {value: 'grad-school', label: 'Grad school'},
  {value: 'working', label: 'Working'}, {value: 'other', label: 'Something else'},
] as const;

export type Stage = (typeof STAGES)[number]['value'];

// The authored half of learner.md, seeded from onboarding. The curator adds goals and explanation style as it learns them.
export function aboutToLearnerMd(stage: Stage | undefined, notes = ''): string {
  const label = STAGES.find(s => s.value === stage)?.label;
  const about = notes.trim();
  return [
    '# Learner',
    '',
    '## About me',
    '',
    label ? `- Where I am: ${label.toLowerCase()}` : '- Nothing yet',
    ...(about ? ['', '### In my words', '', about] : []),
    '',
    '## What the app has learned',
    '',
    '- Nothing yet',
    '',
  ].join('\n');
}
