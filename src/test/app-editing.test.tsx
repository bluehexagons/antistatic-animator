// @vitest-environment happy-dom
/** Edits, undo and saving through the whole editor, with real storage behind it. */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app/App';
import { library } from '../storage/library';
import type { StorageBackend } from '../storage/types';
import { createStageDocument, renderStageFile } from '../stage/document';

vi.unmock('../storage/library');

const rig = {
  name: 'Fixture',
  hurtbubbles: [
    { name: 'body', i1: 0, i2: 0, z: 0 },
    { name: 'head', i1: 1, i2: 1, z: 0 },
  ],
};
const pose = () => [0, 0, 5, 1, 0, 20, 5, 1];
const arena = () => {
  const stage = createStageDocument('Arena');
  stage.scene.animations = [
    {
      id: 'lift',
      tracks: [
        {
          target: { kind: 'collision', id: 'main-platform' },
          keyframes: [
            { time: 0, position: [-200, 0] },
            { time: 40, position: [-200, 80] },
          ],
        },
      ],
    },
  ];
  return stage;
};

/** A local project held in memory, whose files can also change from outside. */
class Project implements StorageBackend {
  readonly kind = 'electron' as const;
  readonly label = '/fixture';
  readonly ready = true;
  readonly canSave = true;
  private readonly listeners = new Map<string, Set<() => void>>();

  constructor(readonly files: Record<string, string>) {}

  async list() {
    return Object.keys(this.files);
  }
  async read(name: string) {
    if (!(name in this.files)) throw new Error(`missing ${name}`);
    return this.files[name];
  }
  async write(name: string, content: string) {
    this.files[name] = content;
  }
  watch(name: string, listener: () => void) {
    const listeners = this.listeners.get(name) ?? new Set();
    this.listeners.set(name, listeners.add(listener));
    return () => void listeners.delete(listener);
  }
  changeOutside(name: string, content: string) {
    this.files[name] = content;
    for (const listener of this.listeners.get(name) ?? []) listener();
  }
}

const animations = () => ({
  idle: { type: 'movement', keyframes: [{ duration: 2, hurtbubbles: pose() }, { duration: 1 }] },
  jab: { type: 'attack', keyframes: [{ duration: 3, hurtbubbles: pose() }, { duration: 1 }] },
});

let host: HTMLDivElement;
let root: Root;
let project: Project;

const button = (text: string) => {
  const found = [...host.querySelectorAll('button')].find(
    (item) =>
      item.getAttribute('aria-label') === text ||
      item.textContent === text ||
      item.querySelector('span')?.textContent === text
  );
  if (!found) throw new Error(`No button: ${text}`);
  return found;
};
const click = (text: string) => act(async () => button(text).click());
const press = (key: string, init: KeyboardEventInit = {}) =>
  act(async () => {
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    );
  });
/** Let one undo batch end so that the next edit is a separate step. */
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(400)));
const field = (label: string) => {
  const found = host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`No field: ${label}`);
  return found;
};
const type = (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const crumb = () => host.querySelector('.crumbs strong')?.textContent;
const selectBody = () =>
  act(async () => {
    field('body x')
      .closest('.bubbleRow')!
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  });
const saved = () => JSON.parse(project.files['fixture_anim.json']) as ReturnType<typeof animations>;

beforeEach(async () => {
  vi.useFakeTimers();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  project = new Project({
    'fixture.json': JSON.stringify(rig),
    'fixture_anim.json': JSON.stringify(animations()),
    'stages/arena.json': renderStageFile(undefined, arena()),
  });
  library.setBackend(project);
  await library.refresh();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(<App />));
  await click('fixture');
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  library.setBackend(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  { file: 'prop', body: { type: 2, category: 'throwable' }, move: { stageTouch: 'bounce' } },
  {
    file: 'visitor',
    body: { type: 0, npc: true, brain: { kind: 'still' } },
    move: { slamReach: 4 },
  },
  { file: 'spark', body: { type: 1 }, move: { end: 'expire' } },
])('opens, edits and saves a $file through the character list', async ({ file, body, move }) => {
  const source = JSON.stringify({ ...body, name: file, hurtbubbles: [rig.hurtbubbles[0]] });
  const actions = {
    airborne: {
      type: 'movement',
      ...move,
      keyframes: [
        { duration: 3, hurtbubbles: [0, 4, 4, 1], start: 'launch' },
        { duration: 1, hurtbubbles: [0, 4, 4, 1] },
      ],
    },
  };
  project.files[file + '.json'] = source;
  project.files[file + '_anim.json'] = JSON.stringify(actions);
  await act(async () => {
    await library.refresh();
  });
  await click(file);
  await click('airborne');
  await selectBody();
  await press('ArrowRight');
  await click('Save *');
  actions.airborne.keyframes[0].hurtbubbles[0] = 1;
  expect(JSON.parse(project.files[file + '_anim.json'])).toEqual(actions);
  expect(project.files[file + '.json']).toBe(source);
});

it('keeps two poses and promotes a zero-duration destination when adding another', async () => {
  await click('jab');
  const changed = animations();
  changed.jab.keyframes[1].duration = 0;
  await act(async () => {
    project.changeOutside('fixture_anim.json', JSON.stringify(changed));
    await vi.advanceTimersByTimeAsync(100);
  });
  await click('Reload changed');
  expect(button('Delete keyframe').disabled).toBe(true);
  expect(button('Swap keyframe left').disabled).toBe(true);
  await click('Add keyframe');
  expect(button('Delete keyframe').disabled).toBe(false);
  expect(button('Swap keyframe right').disabled).toBe(true);
  await click('Save *');
  expect(saved().jab.keyframes.map((k) => k.duration)).toEqual([3, 1, 0]);
});

describe('undo in the editor', () => {
  it('undoes the first edit after opening an animation', async () => {
    await click('jab');
    await selectBody();
    await press('ArrowRight');
    expect(field('body x').value).toBe('1');
    await settle();
    await click('Undo');
    expect(field('body x').value).toBe('0');
    await click('Redo');
    expect(field('body x').value).toBe('1');
  });

  it('keeps every edit of an earlier batch when undoing the next one', async () => {
    await click('jab');
    await selectBody();
    for (let i = 0; i < 4; i++) await press('ArrowRight');
    await settle();
    await press('ArrowUp');
    await settle();
    await click('Undo');
    expect([field('body x').value, field('body y').value]).toEqual(['4', '0']);
    await click('Undo');
    expect([field('body x').value, field('body y').value]).toEqual(['0', '0']);
  });

  it('undoes edits to several animations and saves the original data', async () => {
    await click('jab');
    await selectBody();
    await press('ArrowRight');
    await settle();
    await click('idle');
    await selectBody();
    await press('ArrowRight');
    await settle();
    await click('Undo');
    await click('Undo');
    // Back at the saved state, there is nothing left to save.
    await click('Save');
    expect(saved()).toEqual(animations());
    await click('Redo');
    await click('Save *');
    expect(saved().jab.keyframes[0].hurtbubbles![0]).toBe(1);
    expect(saved().idle).toEqual(animations().idle);
  });

  it('removes an added stage object and returns to the previous selection', async () => {
    await click('Stages');
    await click('arena');
    await click('main-platform');
    await click('Add');
    expect(crumb()).toBe('collision-0');
    await settle();
    await click('Undo');
    expect(crumb()).toBe('main-platform');
    expect(host.textContent).not.toContain('Selection no longer exists');
    await click('Save');
  });

  it('moves the typed stage keyframe only when its time is complete', async () => {
    await click('Stages');
    await click('arena');
    await click('lift');
    const times = () =>
      [...host.querySelectorAll<HTMLInputElement>('.stageKeyframe label:first-child input')].map(
        (input) => input.value
      );
    const authored = times();
    expect(authored.length).toBeGreaterThan(1);
    const input = host.querySelector<HTMLInputElement>('.stageKeyframe label:first-child input')!;
    await act(async () => {
      input.focus();
      type(input, '9');
    });
    expect(times()).toEqual(['9', ...authored.slice(1)]);
    await act(async () => type(input, '95'));
    await act(async () => input.blur());
    expect(times()).toEqual([...authored.slice(1), '95']);
  });

  it('works while a checkbox has focus', async () => {
    await click('jab');
    await selectBody();
    await press('ArrowRight');
    await settle();
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    host.append(checkbox);
    await act(async () => {
      checkbox.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })
      );
    });
    expect(field('body x').value).toBe('0');
  });

  it('records changes a console script makes', async () => {
    await click('jab');
    await act(async () => {
      for (const keyframe of window.Tools.iterateKeyframes()) keyframe.duration = 9;
    });
    await settle();
    await click('Save *');
    expect(saved().idle.keyframes[0].duration).toBe(9);
    await click('Undo');
    await click('Save *');
    expect(saved()).toEqual(animations());
  });
});

describe('editing shortcuts', () => {
  it('saves with Ctrl+S without moving the selected bubble', async () => {
    await click('jab');
    await selectBody();
    await press('ArrowRight');
    await press('s', { ctrlKey: true });
    await settle();
    expect(field('body y').value).toBe('0');
    expect(saved().jab.keyframes[0].hurtbubbles!.slice(0, 2)).toEqual([1, 0]);
    expect(button('Save')).toBeTruthy();
  });

  it('leaves the file clean when a field is visited but not changed', async () => {
    await click('jab');
    const type = [...host.querySelectorAll<HTMLInputElement>('.propRow input')];
    expect(type.length).toBeGreaterThan(0);
    for (const input of type) {
      await act(async () => {
        input.focus();
        input.blur();
      });
    }
    expect(button('Save')).toBeTruthy();
  });
});

describe('stage viewport', () => {
  const canvas = () => host.querySelector('.stageCanvas svg')!;
  const pointer = (target: Element, type: string, x: number, y: number, init = {}) =>
    act(async () => {
      target.dispatchEvent(
        new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1, ...init })
      );
    });
  const platform = () =>
    ['from x', 'from y', 'to x', 'to y'].map((label) => Number(field(label).value));

  beforeEach(async () => {
    await click('Stages');
    await click('arena');
    await click('main-platform');
    Object.assign(canvas(), { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() });
  });

  it('drags objects in whole units, or tenths with Alt', async () => {
    const before = platform();
    const line = host.querySelector('[data-collision="main-platform"]') ?? undefined;
    expect(line).toBeDefined();
    await pointer(line!, 'pointerdown', 100, 100);
    await pointer(canvas(), 'pointermove', 137, 122);
    const dragged = platform();
    expect(dragged).not.toEqual(before);
    expect(dragged.every(Number.isInteger)).toBe(true);
    expect(dragged[2] - dragged[0]).toBe(before[2] - before[0]);
    await pointer(canvas(), 'pointermove', 137, 122, { altKey: true });
    expect(platform().every((value) => Math.abs(value * 10 - Math.round(value * 10)) < 1e-6)).toBe(
      true
    );
    await pointer(canvas(), 'pointerup', 137, 122);
  });

  it('changes nothing when an object is only clicked', async () => {
    const line = host.querySelector('[data-collision="main-platform"]')!;
    await pointer(line, 'pointerdown', 100, 100);
    await pointer(canvas(), 'pointermove', 100, 100);
    await pointer(canvas(), 'pointerup', 100, 100);
    await click('Save');
  });
});

describe('animation list', () => {
  const names = () =>
    [...host.querySelectorAll('.listItem')]
      .slice(1)
      .map((item) => item.querySelector('span')?.textContent);
  const rename = (name: string) =>
    act(async () => {
      const input = host.querySelector<HTMLInputElement>('#animation-name')!;
      input.focus();
      type(input, name);
      input.blur();
    });

  it('adds, duplicates, renames and deletes, one undo step each', async () => {
    await click('jab');
    await click('Duplicate');
    expect(names()).toEqual(['idle', 'jab', 'jab-copy']);
    expect(crumb()).toBe('jab-copy');
    await rename('poke');
    expect(crumb()).toBe('poke');
    await act(async () => type(field('body x'), '9'));
    await settle();
    await click('New');
    expect(crumb()).toBe('new-animation');
    // It starts from the pose that was open.
    expect(field('body x').value).toBe('9');
    await click('idle');
    expect(button('Delete').disabled).toBe(true);
    await click('new-animation');
    await click('Delete');
    expect(crumb()).toBe('poke');
    await click('Save *');
    expect(Object.keys(saved())).toEqual(['idle', 'jab', 'poke']);
    expect(saved().jab).toEqual(animations().jab);

    for (let step = 0; step < 5; step++) await click('Undo');
    expect(names()).toEqual(['idle', 'jab']);
    expect(crumb()).toBe('jab');
    await click('Save *');
    expect(saved()).toEqual(animations());
  });

  it('refuses a name that is already used', async () => {
    await click('jab');
    await rename('idle');
    expect(host.querySelector<HTMLInputElement>('#animation-name')!.value).toBe('jab');
    expect(host.textContent).toContain('"idle" is already used.');
    await click('Save');
  });
});

describe('stage files', () => {
  it('checks stage names against JSONC files in the library and on disk', async () => {
    vi.stubGlobal('alert', vi.fn());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    project.files['stages/Dock.jsonc'] = project.files['stages/arena.json'];
    await act(async () => {
      await library.refresh();
    });
    await click('Stages');
    await click('Create stage');
    const create = host.querySelector<HTMLFormElement>('.createStage')!;
    await act(async () => type(field('New stage name'), 'Dock'));
    expect(create.textContent).toContain('stages/Dock.jsonc already exists');
    expect(button('Create').disabled).toBe(true);
    await act(async () => type(field('New stage name'), 'Hill'));
    project.files['stages/hill.jsonc'] = project.files['stages/arena.json'];
    await act(async () =>
      create.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    );
    expect(project.files['stages/hill.json']).toBeUndefined();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('changed externally'));
  });

  it('creates a stage without a browser prompt', async () => {
    await click('Stages');
    await click('Create stage');
    const create = host.querySelector<HTMLFormElement>('.createStage')!;
    await act(async () => type(field('New stage name'), 'Arena'));
    expect(create.textContent).toContain('stages/arena.json already exists');
    expect(button('Create').disabled).toBe(true);
    await act(async () => type(field('New stage name'), 'Sky Dock'));
    expect(create.textContent).toContain('stages/skydock.json');
    await act(async () =>
      create.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    );
    expect(host.querySelector('.createStage')).toBeNull();
    expect(host.querySelector('.crumbs')!.textContent).toContain('skydock');
    expect(JSON.parse(project.files['stages/skydock.json']).name).toBe('Sky Dock');
    await click('Save');
  });
});

describe('game tools', () => {
  afterEach(() => {
    delete (window as Partial<Window>).electronAPI;
    delete (window as Partial<Window>).nodeAPI;
  });

  it('keeps a running session in reach when a setup step fails', async () => {
    const stopAntistaticAgentPlay = vi.fn(async () => {});
    Object.assign(window, {
      nodeAPI: {},
      electronAPI: {
        startAntistaticAgentPlay: async () => ({ type: 'ready', observation: { scene: 'main' } }),
        requestAntistaticAgentPlay: async ({ command }: { command: string }) => ({
          type: 'response',
          command,
          ok: false,
          error: { message: 'Unknown character' },
        }),
        onAntistaticGameExit: () => () => {},
        stopAntistaticAgentPlay,
      },
    });
    await act(async () => root.render(<App />));
    await click('Game tools');
    const versus = [
      ...host.querySelectorAll<HTMLInputElement>('.gamePanel [type="checkbox"]'),
    ].find((box) => box.parentElement?.textContent?.includes('CPU versus'))!;
    await act(async () => versus.click());
    await click('Start headless session');
    expect(host.querySelector('.gamePanelError')?.textContent).toBe('Unknown character');
    await click('Stop session');
    expect(stopAntistaticAgentPlay).toHaveBeenCalledOnce();
  });
});

describe('open documents', () => {
  it('saves both editors, whichever one is showing', async () => {
    // The example workspace opens a character and a stage together.
    await act(async () => host.querySelector<HTMLElement>('.sourceChip')!.click());
    await click('Try Practice fighter');
    const backend = library.getBackend()!;
    await click('idle');
    await act(async () =>
      host
        .querySelector<HTMLElement>('.bubbleRow')!
        .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    );
    await press('ArrowUp');
    await settle();
    await click('Stages');
    await click('Add');
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await click('Save *');
    expect(button('Save')).toBeTruthy();
    const animation = JSON.parse(await backend.read('practice-fighter_anim.json'));
    expect(animation.idle.keyframes[0].hurtbubbles[1]).toBe(1);
    expect(await backend.read('stages/training-platform.json')).toContain('collision-0');
  });

  it('reloads an outside change without losing the place', async () => {
    await click('jab');
    await click('Next keyframe');
    const changed = animations();
    changed.jab.keyframes[0].duration = 7;
    await act(async () => {
      project.changeOutside('fixture_anim.json', JSON.stringify(changed));
      await vi.advanceTimersByTimeAsync(100);
    });
    await click('Reload changed');
    expect(crumb()).toBe('jab');
    const keyframes = [...host.querySelectorAll('.kfThumb')];
    expect(keyframes[1].getAttribute('aria-current')).toBe('step');
    expect(keyframes[0].textContent).toContain('7f');
    expect(button('Save')).toBeTruthy();
  });

  it('live-syncs edits once they pause', async () => {
    await click('Live sync');
    await click('jab');
    await selectBody();
    await press('ArrowRight');
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
    await press('ArrowRight');
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
    expect(saved()).toEqual(animations());
    await settle();
    expect(saved().jab.keyframes[0].hurtbubbles![0]).toBe(2);
    expect(button('Save')).toBeTruthy();
    // Undo still works after a save, and is saved in turn.
    await click('Undo');
    await settle();
    expect(saved()).toEqual(animations());
  });
});

describe('project and body authoring', () => {
  const pilot = async () => {
    project.files['pilot.json'] = JSON.stringify({
      ...rig,
      name: 'Pilot',
      width: 10,
      defaultAnimation: 'jab',
      settings: { boost: 3 },
    }).replace('"width":10', '"width": /* width */ 10');
    const { idle, jab } = animations();
    project.files['pilot_anim.json'] = JSON.stringify({
      idle: { ...idle, transition: 'jab' },
      jab: {
        ...jab,
        keyframes: [
          ...jab.keyframes.slice(0, 1),
          {
            duration: 4,
            start: 'rise',
            hurtbubbles: pose(),
            hitbubbles: [{ start: 1, damage: 3, radius: 2 }],
          },
          { duration: 1 },
        ],
      },
    });
    await act(async () => {
      await library.refresh();
    });
  };
  const input = (label: string, value: string) => act(async () => type(field(label), value));
  const enter = () =>
    act(async () => {
      field('Search project').dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' })
      );
    });

  it('filters, restores, undoes and saves only edited body values', async () => {
    await pilot();
    const moves = project.files['pilot_anim.json'];
    const source = project.files['pilot.json'];
    await click('pilot');
    await input('Body width', '14');
    await settle();
    await click('Restore width');
    expect(field('Body width').value).toBe('10');
    expect(host.textContent).not.toContain('Save *');
    await click('Undo');
    expect(field('Body width').value).toBe('14');
    await input('Filter body fields', 'boost');
    expect(host.querySelector('[aria-label="Body width"]')).toBeNull();
    await input('Body settings.boost', '9');
    await click('Save *');
    expect(project.files['pilot.json']).toBe(
      source.replace('*/ 10', '*/ 14').replace('"boost":3', '"boost":9')
    );
    expect(project.files['pilot_anim.json']).toBe(moves);
  });

  it('blocks invalid edits and preserves an external change', async () => {
    await pilot();
    await click('pilot');
    const source = project.files['pilot.json'];
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await input('Body width', '-1');
    await click('Save *');
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('positive'));
    expect(project.files['pilot.json']).toBe(source);
    await input('Body width', '14');
    project.files['pilot.json'] = source + '\n';
    await click('Save *');
    expect(project.files['pilot.json']).toBe(source + '\n');
  });

  it('opens a callback from the keyboard, follows links and jumps to an active frame', async () => {
    await pilot();
    await press('k', { ctrlKey: true });
    await input('Search project', 'pilot rise');
    await enter();
    expect(crumb()).toBe('jab');
    const counters = () =>
      [...host.querySelectorAll('.frameCounter strong')].map((e) => e.textContent);
    expect(counters()).toEqual(['4', '2']);
    await act(async () => host.querySelector<HTMLButtonElement>('.hitRange')!.click());
    expect(counters()).toEqual(['5', '2']);
    await act(async () => host.querySelector<HTMLButtonElement>('.moveLinks button')!.click());
    expect(crumb()).toBe('idle');
    await click('Find in project');
    await input('Search project', 'arena main-platform');
    await enter();
    expect(host.querySelector('.crumbs')!.textContent).toContain('arena');
    expect(button('main-platform').classList.contains('active')).toBe(true);
  });

  it('checks the live body from project search without discarding unsaved edits', async () => {
    await pilot();
    await click('pilot');
    await input('Body defaultAnimation', 'gone');
    await click('Find in project');
    await click('Issues · 1');
    expect(host.querySelector('[role=option]')!.textContent).toContain('gone');
    await enter();
    expect(field('Body defaultAnimation').value).toBe('gone');
  });

  it('renames a move, rewires both files, and undoes them together', async () => {
    await pilot();
    await click('pilot');
    await click('jab');
    await act(async () => {
      const name = host.querySelector<HTMLInputElement>('#animation-name')!;
      name.focus();
      type(name, 'tap');
      name.blur();
    });
    expect(crumb()).toBe('tap');
    await click('Body *');
    expect(field('Body defaultAnimation').value).toBe('tap');
    await click('Undo');
    expect(field('Body defaultAnimation').value).toBe('jab');
    expect(crumb()).toBe('jab');
    await click('Redo');
    await click('Save *');
    expect(project.files['pilot.json']).toContain('"defaultAnimation":"tap"');
    expect(JSON.parse(project.files['pilot_anim.json']).idle.transition).toBe('tap');
  });

  it('detects a stale body before saving the other side of a rename', async () => {
    await pilot();
    await click('pilot');
    await click('jab');
    const moves = project.files['pilot_anim.json'];
    await act(async () => {
      const name = host.querySelector<HTMLInputElement>('#animation-name')!;
      name.focus();
      type(name, 'tap');
      name.blur();
    });
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    project.files['pilot.json'] += '\n';
    await click('Save *');
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('changed externally'));
    expect(project.files['pilot_anim.json']).toBe(moves);
  });

  it('saves a pending move rename and its body reference with one Ctrl+S', async () => {
    await pilot();
    await click('pilot');
    await click('jab');
    await act(async () => {
      const name = host.querySelector<HTMLInputElement>('#animation-name')!;
      name.focus();
      type(name, 'poke');
    });
    await press('s', { ctrlKey: true });
    expect(JSON.parse(project.files['pilot_anim.json']).idle.transition).toBe('poke');
    expect(project.files['pilot.json']).toContain('"defaultAnimation":"poke"');
    expect(button('Save')).toBeTruthy();
  });

  it('leaves an unreadable move file untouched when creating a move or cloning', async () => {
    vi.stubGlobal('alert', vi.fn());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await pilot();
    project.files['pilot_anim.json'] = '{"jab":';
    await act(async () => {
      await library.refresh();
    });
    await click('pilot');
    expect(button('New').disabled).toBe(true);
    expect(host.querySelector('[aria-label="New entity name"]')).toBeNull();
    expect(project.files['pilot_anim.json']).toBe('{"jab":');
  });

  it('blocks saving a broken default animation even if only moves changed', async () => {
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('alert', vi.fn());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await pilot();
    await click('pilot');
    await click('jab');
    const before = project.files['pilot_anim.json'];
    await click('Live sync');
    await click('Delete');
    await settle();
    expect(project.files['pilot_anim.json']).toBe(before);
    await click('Save *');
    expect(project.files['pilot_anim.json']).toBe(before);
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('defaultAnimation'));
  });

  it('rejects a stale body before a move-only save', async () => {
    vi.stubGlobal('alert', vi.fn());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await click('jab');
    await selectBody();
    await press('ArrowRight');
    project.files['fixture.json'] += '\n';
    await click('Save *');
    expect(saved()).toEqual(animations());
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('changed externally'));
  });

  it('checks for another animation map before creating the first move', async () => {
    vi.stubGlobal('alert', vi.fn());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    project.files['empty.json'] = JSON.stringify({ ...rig, name: 'Empty' });
    await act(async () => {
      await library.refresh();
    });
    await click('empty');
    await click('New');
    expect(crumb()).toBe('idle');
    project.files['empty_anim.jsonc'] = '{}';
    await click('Save *');
    expect(project.files['empty_anim.json']).toBeUndefined();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('changed externally'));
  });

  it('keeps invalid move edits out of live sync and console saves', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await click('jab');
    await click('Live sync');
    await act(async () => {
      for (const frame of window.Tools.iterateCurrentKeyframes()) frame.duration = -1;
    });
    await settle();
    expect(saved()).toEqual(animations());
    await act(async () => {
      expect(await window.Tools.save()).toBe(false);
    });
    expect(saved()).toEqual(animations());
  });

  it('restores moves after a failed body write without retriggering live sync', async () => {
    await pilot();
    await click('pilot');
    await click('jab');
    await click('Live sync');
    const before = { ...project.files };
    const write = project.write.bind(project);
    vi.spyOn(project, 'write').mockImplementation(async (name, text) => {
      if (name === 'pilot.json') throw new Error('Simulated write failure');
      await write(name, text);
    });
    vi.stubGlobal('alert', vi.fn());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => {
      const name = host.querySelector<HTMLInputElement>('#animation-name')!;
      name.focus();
      type(name, 'tap');
      name.blur();
    });
    await settle();
    await settle();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(project.files).toEqual(before);
    expect(library.get('pilot_anim.json')).toBe(before['pilot_anim.json']);
    expect(button('Save *')).toBeTruthy();
  });

  it('checks both destination names on disk before cloning', async () => {
    project.files['sibling_anim.jsonc'] = '{}';
    await input('New entity name', 'Sibling');
    await click('Clone');
    expect(project.files['sibling.json']).toBeUndefined();
    expect(host.querySelector('.bodyEditor [role=status]')!.textContent).toContain(
      'changed externally'
    );
  });

  it('creates a saved pair without changing the open source', async () => {
    await input('New entity name', 'Sibling');
    await click('Clone');
    expect(JSON.parse(project.files['sibling.json'])).toEqual({ ...rig, name: 'Sibling' });
    expect(project.files['sibling_anim.json']).toBe(project.files['fixture_anim.json']);
    expect(JSON.parse(project.files['fixture.json'])).toEqual(rig);
    expect(host.querySelector('.bodyEditor [role=status]')!.textContent).toContain('Register');
  });
});
