/**
 * Render smoke tests — mount each major editor component with realistic mock
 * data and assert it renders without throwing. Catches render-time crashes
 * (undefined access, bad casts) that type-checking and pure-logic tests miss.
 *
 * Effects don't run under renderToStaticMarkup, but the bulk of each
 * component's logic executes during render.
 */

import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Animation, EntityData } from '../animator/types';
import { StageViewer } from '../app/StageViewer';
import { BubbleEditor } from '../app/BubbleEditor';
import { ThumbnailPreview } from '../app/ThumbnailPreview';
import { Inspector } from '../app/Inspector';
import { Timeline } from '../app/Timeline';

const character: EntityData = {
  name: 'carbon',
  headbubble: 3,
  corebubble: 2,
  shieldX: 10,
  shieldY: 30,
  shieldX2: 10,
  shieldY2: 20,
  shieldMinSize: 8,
  shieldGrowth: 19,
  hurtbubbles: [
    {
      name: 'rfoot',
      i1: 1,
      i2: 0,
      z: 4,
      prefab: { models: [{ name: 'CarbonFootGem' }, { name: 'CarbonFootMid' }] },
    },
    { name: 'rleg', i1: 0, i2: 2, z: 4 },
    { name: 'body', i1: 2, i2: 2, z: 0 },
    { name: 'head', i1: 3, i2: 3, z: 0 },
    { name: 'lleg', i1: 4, i2: 2, z: -4 },
    { name: 'lfoot', i1: 5, i2: 4, z: -4 },
  ],
};

const pose = [-1, 18, 4, 1, 15, 5, 5, 1, 1, 35, 9, 3, 5, 52, 10, 1, -9, 22, 4, 1, 0, 5, 5, 1];

const animation: Animation = {
  type: 'attack',
  iasa: 20,
  redirect: { grab: 'dashgrab' },
  keyframes: [
    {
      duration: 3,
      hurtbubbles: pose.slice(),
      interpolate: true,
      tween: 'sineInOut',
      hitbubbles: [
        {
          type: 'ground',
          x: 5,
          y: 10,
          radius: 8,
          follow: 'head',
          flags: ['meteor'],
          audio: { name: 'hit', pitch: 0.6 },
          smear: { x: 1, y: 2, follow: 'rleg' },
          damage: 5,
          knockback: 6,
          angle: 45,
          sakurai: true,
          // Long-tail fields with no dedicated control — exercise the embedded
          // "other properties" editor (string, bool, and array forms).
          effect: 'electric',
          next: true,
          color: [0.15, 1, 0.5, 1],
        },
      ],
    },
    { duration: 2, hurtbubbles: pose.slice(), hitbubbles: true },
    { duration: 4, hurtbubbles: pose.slice(), spawn: { name: 'laser', x: 0, y: 20 } },
  ],
};

const noop = () => {};

describe('render smoke', () => {
  it('shows the first playable pose for a tween without an authored pose', () => {
    const end = pose.map((value, i) => (i % 4 === 0 ? value + 16 : value));
    const tween: Animation = {
      keyframes: [
        { duration: 1, hurtbubbles: pose },
        { duration: 2 },
        { duration: 1, hurtbubbles: end },
      ],
    };
    const preview = renderToStaticMarkup(
      <ThumbnailPreview character={character} animation={tween} keyframeIndex={1} />
    );
    expect(preview).toContain('x1="23"');
    expect(preview).not.toContain('empty');
  });
  it('shows a repeated pose in the timeline and identifies it in the inspector', () => {
    const held: Animation = {
      keyframes: [
        { duration: 3, hurtbubbles: pose },
        { duration: 1, hurtbubbles: true },
      ],
    };
    const thumbnail = (index: number) =>
      renderToStaticMarkup(
        <ThumbnailPreview character={character} animation={held} keyframeIndex={index} />
      );
    expect(thumbnail(1)).toEqual(thumbnail(0));
    expect(thumbnail(1)).not.toContain('empty');
    const inspector = renderToStaticMarkup(
      <BubbleEditor
        character={character}
        animation={held}
        keyframe={1}
        selectedBubble={0}
        onSelectBubble={noop}
        onChange={noop}
      />
    );
    expect(inspector).toContain('repeats the previous pose');
  });

  it('StageViewer renders with every overlay enabled', () => {
    const html = renderToStaticMarkup(
      <StageViewer
        character={character}
        animation={animation}
        keyframe={0}
        tick={1}
        camera={{ x: 0, y: 0.1, scale: 2 }}
        selectedBubble={2}
        onSelectBubble={noop}
        selectedHitbubble={0}
        onSelectHitbubble={noop}
        onCameraChange={noop}
        onBubbleChange={noop}
        showGrid
        showGround
        showHitboxes
        showOnion
        showLabels
        showShield
      />
    );
    expect(html).toContain('<svg');
    expect(html).toContain('shield');
    expect(html).toContain('rfoot: model offset');
  });

  it('StageViewer draws radii at the size the game gives them', () => {
    const draw = (scales: Partial<EntityData>) =>
      renderToStaticMarkup(
        <StageViewer
          character={{ ...character, ...scales }}
          animation={animation}
          keyframe={0}
          tick={0}
          camera={{ x: 0, y: 0.1, scale: 2 }}
          selectedBubble={-1}
          onSelectBubble={noop}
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
      );
    // The hitbubble's authored radius is 8, and the camera doubles it.
    const hit = 'fill="#26ff80" fill-opacity="0.32"';
    expect(draw({})).toContain(`r="16" ${hit}`);
    expect(draw({ skeletonScale: 4 })).toContain(`r="8" ${hit}`);
    // The authored smear trails the first frame of a keyframe.
    expect(draw({})).toContain('hitTrail');
  });

  it('Inspector renders all sections', () => {
    const html = renderToStaticMarkup(
      <Inspector
        animationName="jab"
        animationNames={[]}
        handlers={{}}
        mentionedBy={[]}
        onRenameAnimation={() => true}
        character={character}
        animation={animation}
        keyframe={0}
        selectedBubble={2}
        onSelectBubble={noop}
        selectedHitbubble={0}
        onSelectHitbubble={noop}
        onAnimationChange={noop}
      />
    );
    expect(html).toContain('Hurtbubbles');
    expect(html).toContain('Hitbubbles');
    // The embedded "other properties" editor surfaces long-tail fields.
    expect(html).toContain('effect');
    expect(html).toContain('next');
  });

  it('Timeline renders the keyframe strip', () => {
    const html = renderToStaticMarkup(
      <Timeline
        character={character}
        animation={animation}
        keyframe={1}
        onKeyframeSelect={noop}
        onAnimationChange={noop}
        playing={false}
        onPlayingChange={noop}
        tick={0}
        onTickChange={noop}
        loopMode="loop"
        onLoopModeChange={noop}
      />
    );
    expect(html).toContain('Mirror');
    expect(html).toContain('Paste');
  });

  it('Inspector renders a continuation (hitbubbles:true) keyframe', () => {
    const html = renderToStaticMarkup(
      <Inspector
        animationName="jab"
        animationNames={[]}
        handlers={{}}
        mentionedBy={[]}
        onRenameAnimation={() => true}
        character={character}
        animation={animation}
        keyframe={1}
        selectedBubble={-1}
        onSelectBubble={noop}
        selectedHitbubble={-1}
        onSelectHitbubble={noop}
        onAnimationChange={noop}
      />
    );
    expect(html).toContain('Inheriting');
  });

  it('Inspector renders an empty animation without a current keyframe', () => {
    const html = renderToStaticMarkup(
      <Inspector
        animationName="jab"
        animationNames={[]}
        handlers={{}}
        mentionedBy={[]}
        onRenameAnimation={() => true}
        character={character}
        animation={{ keyframes: [] }}
        keyframe={0}
        selectedBubble={-1}
        onSelectBubble={noop}
        selectedHitbubble={-1}
        onSelectHitbubble={noop}
        onAnimationChange={noop}
      />
    );
    expect(html).toContain('missing');
  });

  it('Timeline renders an empty animation without throwing', () => {
    const html = renderToStaticMarkup(
      <Timeline
        character={character}
        animation={{ keyframes: [] }}
        keyframe={0}
        onKeyframeSelect={noop}
        onAnimationChange={noop}
        playing={false}
        onPlayingChange={noop}
        tick={0}
        onTickChange={noop}
        loopMode="loop"
        onLoopModeChange={noop}
      />
    );
    expect(html).toContain('Add keyframe');
  });
});
