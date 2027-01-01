// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Medals } from '../adventure/Medals';
import { Placement } from '../adventure/Map';
import { Numeric } from '../adventure/Numeric';
import { Studio } from '../adventure/Studio';
import type { Adventure, Source } from '../adventure/data';
import { library } from '../storage/library';

it('maps a solid landing and the full path of a travelling platform', () => {
  const markup = renderToStaticMarkup(
    <Placement
      entry={{
        id: 'room',
        title: 'test',
        goal: 'test',
        fight: { goal: 'break', label: 'test' },
        level: {
          site: 'yard',
          pieces: [
            { kind: 'bay', left: 430, right: 715, y: -192, wall: 'right', height: 225, roof: 192 },
            { kind: 'pier', left: -120, right: 120, y: 0, rise: 40 },
            { kind: 'scaffold', left: -290, right: -194, y: -100, height: 300 },
            { kind: 'lift', left: 40, right: 150, y: -90, travel: { x: 240, y: -75, ticks: 150 } },
          ],
        },
      }}
      index={0}
      project={{ pairs: [], stages: new Map(), problems: [] }}
      set={() => {}}
    />
  );
  expect(markup).toContain('yard · 4 pieces');
  expect(markup).toContain('285,0 93,0 123,36 229,36 229,225 0,225 30,261 285,261');
  expect(markup).toContain('x1="229" y1="225" x2="0" y2="225"');
  expect(markup).toContain('x2="240" y2="-40"');
  expect(markup).toContain('0,0 96,0 96,268 70,300 26,300 0,268');
  expect(markup).toContain('translate(-120 0)');
  expect(markup).toContain('x2="350"');
  expect(markup).toContain('y2="-75"');
});

it('previews the same truncated hundredths as the game', () => {
  const entry = {
    id: 'race',
    title: 'Race',
    goal: 'Run',
    stage: 'Floor',
    score: 'time' as const,
    medals: [100, 70, 46, 28],
    fight: { goal: 'route', label: 'Run', timeLimit: 1080 },
  };
  const markup = renderToStaticMarkup(
    <Medals entry={entry} fighter="Rig" index={0} set={() => {}} />
  );
  expect(markup).toContain('8.26 s');
  expect(markup).toContain('5.03 s');
});

it('links a new room without taking a different challenge from the standalone list', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const files = vi.spyOn(library, 'files').mockReturnValue([
    { name: 'rig.json', content: '{"name":"Rig","hurtbubbles":[]}' },
    { name: 'rig_anim.json', content: '{"idle":{"keyframes":[]}}' },
  ]);
  const fields = { type: 'object', properties: { id: { type: 'string' } } };
  const source: Source = {
    revision: 'r1',
    schema: {
      definitions: {
        fight: fields,
        encounter: fields,
        node: { ...fields, properties: { ...fields.properties, encounter: { type: 'string' } } },
      },
    },
    data: {
      encounters: ['arena', 'intro', 'race'].map((id) => ({
        id,
        title: id,
        kind: id === 'race' ? ('minigame' as const) : ('scenario' as const),
        goal: 'demo',
        stage: 'Room',
        score: id === 'race' ? ('time' as const) : ('damage' as const),
        fight: {
          goal: id === 'race' ? 'route' : 'survive',
          timeLimit: 300,
          label: id === 'race' ? 'run' : 'wait',
        },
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
  const rehearse = vi.fn(async () => ({
    frame: 432,
    outcome: 'won',
    progress: {
      id: 'race',
      encounter: {
        done: 7,
        total: 7,
        won: true,
        frames: 312,
        course: { goal: 'route', split: 277, perSlot: { 0: 7 } },
      },
    },
    image: 'data:image/png;base64,',
  }));
  vi.stubGlobal('electronAPI', { openAdventure: async () => source, saveAdventure, rehearse });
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
    for (const label of ['Link encounter', 'node.encounter']) {
      const choices = host.querySelector<HTMLSelectElement>('[aria-label="' + label + '"]')!;
      expect([...choices.options].map((o) => o.value)).not.toContain('race');
    }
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
    await click('Encounters');
    await pick(2);
    const playtest = () =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Playtest race')!;
    const upload = async (steps: object[]) => {
      const el = host.querySelector<HTMLInputElement>('input[aria-label="Load route"]')!;
      const data = JSON.stringify({ encounter: 'race', players: ['Rig'], steps });
      Object.defineProperty(el, 'files', {
        value: [{ size: data.length, text: async () => data }],
        configurable: true,
      });
      await act(async () => {
        el.dispatchEvent(new Event('change', { bubbles: true }));
      });
    };
    await click('Record');
    expect(playtest().disabled).toBe(true);
    await act(async () => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(playtest().disabled).toBe(false);
    const steps = [{ frames: 10, input: { jump: 1 } }];
    await upload(steps);
    expect(host.textContent).toContain('10 route frames');
    await upload([{ frames: 12, controllers: [{ port: 1, input: { attack: 1 } }] }]);
    expect(host.querySelector('output')?.textContent).toMatch(/port/);
    expect(host.textContent).toContain('10 route frames');
    await type('newRace', 'encounter.id');
    expect(host.textContent).toContain('10 route frames');
    await click('Undo');
    expect(host.textContent).toContain('10 route frames');
    await click('Playtest race');
    expect(rehearse).toHaveBeenCalledWith('/test', expect.objectContaining({ steps }));
    expect(host.querySelector('output')?.textContent).toBe(
      'race · won · 312 ticks · last split 277'
    );
    await click('Back to editing');
    await type('raceTwo');
    await click('Duplicate');
    await type('survival');
    await click('New');
    await click('Save');
    expect(saveAdventure.mock.calls.at(-1)![1].encounters.slice(-2)).toMatchObject([
      { ...source.data.encounters[2], id: 'raceTwo' },
      {
        id: 'survival',
        kind: 'scenario',
        score: 'damage',
        title: 'arena',
        fight: { goal: 'survive', label: 'wait', timeLimit: 1800 },
      },
    ]);
    await click('Campaign');
    expect(host.querySelector<HTMLSelectElement>('[aria-label="Link encounter"]')?.value).toBe(
      'survival'
    );
    expect(source.data.encounters).toHaveLength(3);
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

it('isolates the active round and places a pad in that group without editing hidden rings', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const entry: Adventure['encounters'][number] = {
    id: 'race',
    kind: 'minigame',
    title: 'race-title',
    goal: 'race-goal',
    stage: 'Course',
    fight: {
      goal: 'route',
      label: 'touch',
      targets: [
        { x: 0, y: -50 },
        { x: 70, y: 0, round: 2, enabled: { scale: [0, 0, 1] } },
        { x: 100, y: -40, round: 3, glide: { x: 100, ticks: 180 } },
      ],
    },
  };
  const set = vi.fn();
  try {
    await act(async () =>
      root.render(
        <Placement
          entry={entry}
          index={1}
          set={set}
          project={{ pairs: [], stages: new Map(), problems: [] }}
        />
      )
    );
    const svg = host.querySelector('svg')!;
    const select = host.querySelector('select')!;
    expect([...select.options].map((o) => o.textContent)).toEqual(['All', '1', '3']);
    const before = svg.getAttribute('viewBox');
    await act(async () => {
      select.value = '3';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(svg.getAttribute('viewBox')).toBe(before);
    expect(svg.textContent).toContain('R3 · Ring 3');
    expect(svg.textContent).not.toContain('Ring 1');
    expect(svg.querySelector('line')?.getAttribute('x2')).toBe('100');
    await act(async () =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === '+ Pad')!.click()
    );
    expect(set.mock.calls[0][0].fight.targets).toEqual([
      ...entry.fight.targets!,
      expect.objectContaining({ grounded: true, round: 3 }),
    ]);
    expect(entry.fight.targets).toHaveLength(3);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
