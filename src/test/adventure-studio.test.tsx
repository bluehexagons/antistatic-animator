// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Numeric } from '../adventure/Numeric';
import { Studio } from '../adventure/Studio';
import type { Adventure, Source } from '../adventure/data';
import { library } from '../storage/library';

it('links a new room without taking a different challenge from the standalone list', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const files = vi.spyOn(library, 'files').mockReturnValue([]);
  const fields = { type: 'object', properties: { id: { type: 'string' } } };
  const source: Source = {
    revision: 'r1',
    schema: { definitions: { fight: fields, encounter: fields, node: fields } },
    data: {
      encounters: ['arena', 'intro'].map((id) => ({
        id,
        title: id,
        goal: 'demo',
        stage: 'Room',
        fight: { goal: 'survive', timeLimit: 300, label: 'wait' },
      })),
      campaign: {
        title: 'story',
        help: 'help',
        nodes: [{ id: 'start', encounter: 'intro', after: [], dialogue: 'line' }],
      },
      variants: {},
      abilities: {},
    },
  };
  const saveAdventure = vi.fn(async (_root: string, data: Adventure) => ({
    ...source,
    data,
    revision: 'r2',
  }));
  vi.stubGlobal('electronAPI', { openAdventure: async () => source, saveAdventure });
  const click = async (text: string) =>
    act(async () =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === text)!.click()
    );
  const type = async (id: string, label = 'New ID') =>
    act(async () => {
      const el = host.querySelector('input[aria-label="' + label + '"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, id);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  try {
    await act(async () => root.render(<Studio root="/test" close={() => {}} />));
    await type('room');
    await click('Duplicate');
    await click('Campaign');
    expect(host.querySelector<HTMLSelectElement>('[aria-label="Link encounter"]')?.value).toEqual(
      'room'
    );
    await type('second');
    await click('New');
    await click('Undo');
    await click('Redo');
    await click('Save');
    expect(saveAdventure).toHaveBeenCalledWith(
      '/test',
      expect.objectContaining({
        campaign: expect.objectContaining({
          nodes: [
            source.data.campaign.nodes[0],
            expect.objectContaining({ encounter: 'room', after: ['start'] }),
          ],
        }),
      }),
      'r1',
      true
    );
    await click('Encounters');
    const pick = async (i: number) =>
      act(async () =>
        host.querySelectorAll<HTMLButtonElement>('aside button[aria-pressed]')[i].click()
      );
    await pick(1);
    await type('room', 'encounter.id'); // duplicate while typing
    await type('roomTwo', 'encounter.id');
    await click('Campaign');
    await type('opening', 'node.id');
    await click('Save');
    expect(saveAdventure.mock.calls.at(-1)![1].campaign.nodes).toMatchObject([
      { id: 'opening', encounter: 'roomTwo' },
      { id: 'second', encounter: 'room', after: ['opening'] },
    ]);
    expect(source.data.encounters).toHaveLength(2);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    files.mockRestore();
    vi.unstubAllGlobals();
  }
});

it('keeps an incomplete numeric edit out of history and restores the value on blur', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const change = vi.fn();
  try {
    await act(async () => root.render(<Numeric label="Y" value={-27.5} change={change} />));
    const input = host.querySelector('input')!;
    const type = async (text: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          text
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    input.focus();
    await type('');
    expect(change).not.toHaveBeenCalled();
    expect(input.value).toBe('');
    await act(async () => input.blur());
    expect(input.value).toBe('-27.5');
    await type('-3.75');
    expect(change).toHaveBeenCalledWith(-3.75);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
