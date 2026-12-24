import React, { useState } from 'react';

type InputProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max'
>;

export interface NumberInputProps extends InputProps {
  value: number | undefined;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
  /** Makes an empty field meaningful. Without it, emptying the field changes nothing. */
  onClear?: () => void;
}

/**
 * A number field that applies each complete number as it is typed.
 *
 * Unfinished text such as "-" stays in the field without reaching the data, and
 * so does a number outside the limits. Leaving the field shows the stored value.
 */
export const NumberInput: React.FC<NumberInputProps> = ({
  value,
  min = -Infinity,
  max = Infinity,
  onChange,
  onClear,
  onBlur,
  step = 'any',
  ...input
}) => {
  const [draft, setDraft] = useState<{ text: string; value: number | undefined } | null>(null);
  const stored = value === undefined || Number.isNaN(value) ? '' : String(value);
  return (
    <input
      {...input}
      type="number"
      step={step}
      min={Number.isFinite(min) ? min : undefined}
      max={Number.isFinite(max) ? max : undefined}
      // A value changed elsewhere, such as by undo, replaces the typed text.
      value={draft && draft.value === value ? draft.text : stored}
      onChange={(event) => {
        const text = event.target.value;
        const next = Number(text);
        // Browsers report unfinished text as empty, and flag it as bad input.
        const cleared = text === '' && !event.target.validity?.badInput;
        if (cleared && onClear) {
          setDraft({ text, value: undefined });
          if (value !== undefined) onClear();
        } else if (text === '' || !Number.isFinite(next) || next < min || next > max) {
          setDraft({ text, value });
        } else {
          setDraft({ text, value: next });
          if (next !== value) onChange(next);
        }
      }}
      onBlur={(event) => {
        // Emptying the field right after unfinished text sends no change event.
        const cleared = event.target.value === '' && !event.target.validity?.badInput;
        if (draft && cleared && value !== undefined) onClear?.();
        setDraft(null);
        onBlur?.(event);
      }}
    />
  );
};
