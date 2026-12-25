// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StageViewer } from '../app/StageViewer';
import type { Animation, EntityData } from '../animator/types';

const character: EntityData = {
  name: 'Test',
  hurtbubbles: [{ name: 'body', i1: 0, i2: 0, z: 0 }],
};

// The held opponent moves 70 units over a keyframe, so the first drawn frame is already 10 along.
const animation: Animation = {
  interact: 'throwing',
  keyframes: [
    { duration: 6, hurtbubbles: [0, 100, 5, 1, 0, 20, 0, 0] },
    { duration: 1, hurtbubbles: [0, 100, 5, 1, 70, 20, 0, 0] },
  ],
};

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('StageViewer', () => {
  it('picks a held opponent where it is drawn or authored', () => {
    const onSelectBubble = vi.fn<(index: number) => void>();
    const noop = () => {};
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    act(() =>
      root.render(
        <StageViewer
          character={character}
          animation={animation}
          keyframe={0}
          tick={0}
          camera={{ x: 0, y: 0, scale: 2 }}
          selectedBubble={-1}
          onSelectBubble={onSelectBubble}
          selectedHitbubble={-1}
          onSelectHitbubble={noop}
          onCameraChange={noop}
          onBubbleChange={noop}
          showGrid={false}
          showGround={false}
          showHitboxes
          showOnion={false}
          showLabels={false}
          showShield={false}
        />
      )
    );
    const svg = container.querySelector('svg')!;
    svg.setPointerCapture = noop;
    svg.releasePointerCapture = noop;
    const marker = [...svg.querySelectorAll('circle')].find((circle) =>
      circle.textContent?.includes('held opponent')
    )!;
    const [x, y] = ['cx', 'cy'].map((name) => Number(marker.getAttribute(name)));
    const press = (clientX: number, clientY: number) => {
      onSelectBubble.mockClear();
      for (const type of ['pointerdown', 'pointerup']) {
        act(() => {
          svg.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX, clientY }));
        });
      }
      return onSelectBubble.mock.calls.at(-1)?.[0];
    };
    expect(press(x + 3, y - 2)).toBe(1);
    expect(press(x - 20, y)).toBe(1);
    expect(press(x + 20, y)).toBe(-1);
    act(() => root.unmount());
  });
});
