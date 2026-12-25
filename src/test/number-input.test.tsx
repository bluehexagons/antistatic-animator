// @vitest-environment happy-dom
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NumberInput } from '../app/NumberInput';

let host: HTMLDivElement;
let root: Root;
let stored: number | undefined;
let store: (value: number | undefined) => void;
const changed = vi.fn();

const Field: React.FC<{ initial?: number; min?: number; max?: number; clearable?: boolean }> = ({
  initial,
  clearable,
  ...limits
}) => {
  const [value, setValue] = useState(initial);
  stored = value;
  store = setValue;
  return (
    <NumberInput
      {...limits}
      value={value}
      onChange={(next) => {
        changed(next);
        setValue(next);
      }}
      onClear={clearable ? () => setValue(undefined) : undefined}
    />
  );
};

const render = (field: React.ReactElement) => act(async () => root.render(field));
const input = () => host.querySelector('input')!;
/** Put `text` in the field as a browser would, which reports unfinished text as empty. */
const type = (text: string) =>
  act(async () => {
    const unfinished = text !== '' && !Number.isFinite(Number(text));
    Object.defineProperty(input(), 'validity', {
      configurable: true,
      value: { badInput: unfinished },
    });
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input(), unfinished ? '' : text);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
const leave = () =>
  act(async () => {
    input().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  changed.mockClear();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('NumberInput', () => {
  it('lets a negative number be typed over an existing one', async () => {
    await render(<Field initial={12} />);
    await type('-');
    // Writing "0" here would swallow the sign.
    expect(input().value).toBe('');
    expect(stored).toBe(12);
    await type('-2');
    await type('-25');
    expect(stored).toBe(-25);
    expect(changed.mock.calls).toEqual([[-2], [-25]]);
  });

  it('keeps typed zeros while the number is unfinished', async () => {
    await render(<Field initial={1} />);
    await type('1.0');
    expect(input().value).toBe('1.0');
    expect(changed).not.toHaveBeenCalled();
    await type('1.05');
    expect(stored).toBe(1.05);
  });

  it('restores the stored value after leaving an empty field', async () => {
    await render(<Field initial={12} />);
    await type('');
    expect(input().value).toBe('');
    await leave();
    expect(input().value).toBe('12');
    expect(stored).toBe(12);
  });

  it('clears only when an empty value has a meaning', async () => {
    await render(<Field initial={12} clearable />);
    await type('-');
    expect(stored).toBe(12);
    await type('');
    await leave();
    expect(stored).toBeUndefined();
    await act(async () => store(7));
    await type('');
    expect(stored).toBeUndefined();
  });

  it('does not apply a number outside its limits', async () => {
    await render(<Field initial={3} min={0} max={6} />);
    await type('-1');
    await type('7');
    expect(changed).not.toHaveBeenCalled();
    await leave();
    expect(input().value).toBe('3');
  });

  it('shows a value changed elsewhere over the typed text', async () => {
    await render(<Field initial={3} />);
    await type('4');
    await act(async () => store(9));
    expect(input().value).toBe('9');
  });
});
