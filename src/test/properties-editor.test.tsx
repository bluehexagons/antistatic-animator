// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handlerSuggestions } from '../animator/constants';
import { PropertiesEditor, type Obj } from '../app/PropertiesEditor';

let host: HTMLDivElement;
let root: Root;

const open = (obj: Obj) =>
  act(async () =>
    root.render(
      <PropertiesEditor
        obj={obj}
        onChange={() => {}}
        presenceFlags={['interpolate']}
        valueOptions={handlerSuggestions({
          first: { start: 'turnIn', keyframes: [{ duration: 1, end: 'turnOut' }] },
          second: { keyframes: [{ duration: 1, start: 'windUp' }] },
        })}
      />
    )
  );

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('properties editor', () => {
  it('removes a flag the game reads by presence, and stores false for the rest', async () => {
    const keyframe: Obj = { interpolate: true, itan: true };
    await open(keyframe);
    for (let i = 0; i < 2; i++) {
      await act(async () =>
        host.querySelector<HTMLInputElement>('input[type=checkbox]:checked')!.click()
      );
    }
    expect(keyframe).toEqual({ itan: false });
  });

  it('offers values from the same handler field in the open file', async () => {
    await open({ start: 'turnIn' });
    const input = host.querySelector<HTMLInputElement>('input[list]')!;
    const list = document.getElementById(input.getAttribute('list')!)!;
    expect([...list.querySelectorAll('option')].map(({ value }) => value)).toEqual([
      'turnIn',
      'windUp',
    ]);
  });
});
