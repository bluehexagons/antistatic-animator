// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Playtest } from '../app/Playtest';
import type { Scenario } from '../runtime/scenario';

it('keeps the recorded setup tied to the tested files and compares in world coordinates', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const render = (saves: number) =>
    act(async () =>
      root.render(
        <Playtest
          stage="Lab"
          frames={1}
          open
          root="/test"
          bodies={[]}
          close={() => {}}
          saves={saves}
          dirty={false}
        />
      )
    );
  const button = (name: string) =>
    [...host.querySelectorAll('button')].find((el) => el.textContent === name)!;
  const click = (name: string) => act(async () => button(name).click());
  let x = 0;
  vi.stubGlobal('electronAPI', {
    runScenario: async (_root: string, scenario: Scenario) => ({
      scenario,
      images: {},
      samples: [
        {
          entities: [{ name: 'Target', player: 1, damage: 0, x, y: 0, dx: 0, dy: 0, pose: [] }],
          hits: [],
        },
      ],
    }),
  });
  try {
    await render(0);
    await click('Run test');
    expect(button('Record assertions').disabled).toBe(false);
    await click('Pin baseline');
    await render(1);
    expect(host.textContent).toContain('Showing the last run');
    expect(button('Record assertions').disabled).toBe(true);
    x = 200;
    await click('Run test');
    const cameras = [...host.querySelectorAll('.trace')].map((svg) => svg.getAttribute('viewBox'));
    expect(cameras).toHaveLength(2);
    expect(cameras[0]).toBe(cameras[1]);
    expect(Number(cameras[0]!.split(' ')[2])).toBeGreaterThan(200);
    expect(host.textContent).toContain('1 changed frame');
    await click('Record assertions');
    expect(JSON.parse(host.querySelector('textarea')!.value).expect.damage).toBe(0);
    await act(async () => host.querySelector<HTMLInputElement>('.gamePanelActions input')!.click());
    expect(button('Record assertions').disabled).toBe(true);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
