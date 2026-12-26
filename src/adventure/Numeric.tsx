import { useState } from 'react';

/** A cleared field or a partial minus sign is an edit in progress. Don't commit zero. */
export function Numeric({
  label,
  value,
  change,
  step = 'any',
  min,
  max,
}: {
  label: string;
  value: number;
  change: (n: number) => void;
  step?: number | 'any';
  min?: number;
  max?: number;
}) {
  const [draft, set] = useState<{ text: string; value: number }>();
  return (
    <input
      type="number"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={draft && value === draft.value ? draft.text : value}
      onBlur={() => set(undefined)}
      onChange={({ target }) => {
        const n = target.valueAsNumber;
        const valid = Number.isFinite(n);
        set({ text: target.value, value: valid ? n : value });
        if (valid) change(n);
      }}
    />
  );
}
