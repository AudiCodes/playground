import {useId} from 'react';

export type ChoiceOption<V extends string> = {value: V; label: string};

// A radio group drawn as a row of pills. Arrow keys move within it, Tab leaves it.
export function Choice<V extends string>({legend, options, value, onChange, size}: {
  legend: string;
  options: readonly ChoiceOption<V>[];
  value: V | undefined;
  onChange: (v: V) => void;
  size?: 'sm';
}) {
  const name = useId();
  return (
    <fieldset className="u-choice" data-size={size}>
      <legend>{legend}</legend>
      <div className="u-choice-row">
        {options.map(o => (
          <label key={o.value} className="u-choice-opt">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
