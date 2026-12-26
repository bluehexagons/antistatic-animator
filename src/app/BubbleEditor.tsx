/**
 * BubbleEditor — compact table-style editor for the hurtbubble array of
 * the currently selected keyframe. Lets the user select / nudge / edit
 * individual coords. Forward-compatible with a future Z axis.
 */

import React, { useEffect } from 'react';
import type { Animation, EntityData, HurtbubbleData } from '../animator/types';
import { HurtbubbleStateById, HurtbubbleStateId, HurtbubbleStates } from '../animator/schema';
import { boneModelLabel, heldLabel, heldPoint } from '../animator/rendering/character-info';
import { NumberInput } from './NumberInput';
import { nudgeFor, tidy } from './keyboard';

export interface BubbleEditorProps {
  character: EntityData;
  animation: Animation;
  keyframe: number;
  selectedBubble: number;
  onSelectBubble: (i: number) => void;
  onChange: () => void;
}

const FIELDS = 4; // x, y, r, state

export const BubbleEditor: React.FC<BubbleEditorProps> = ({
  character,
  animation,
  keyframe,
  selectedBubble,
  onSelectBubble,
  onChange,
}) => {
  const kf = animation.keyframes[keyframe];
  const hb = kf?.hurtbubbles;
  const bones = character.hurtbubbles;

  // Works whenever no control that uses the same keys has focus.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const nudge = nudgeFor(event);
      const i = selectedBubble * FIELDS;
      if (!nudge || !Array.isArray(hb) || i < 0 || i >= hb.length) return;
      event.preventDefault();
      hb[i] = tidy((hb[i] ?? 0) + nudge.dx);
      hb[i + 1] = tidy((hb[i + 1] ?? 0) + nudge.dy);
      onChange();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [selectedBubble, hb, onChange]);

  if (hb === true) return <div className="listEmpty">This keyframe repeats the previous pose.</div>;
  if (!Array.isArray(hb) || hb.length === 0) {
    return <div className="listEmpty">No hurtbubbles in this keyframe</div>;
  }

  const count = Math.floor(hb.length / FIELDS);
  const held = heldPoint(character, animation, hb);
  const setField = (idx: number, f: number, value: number) => {
    hb[idx * FIELDS + f] = value;
    onChange();
  };

  const boneInfoFor = (bubbleIdx: number): { name: string; bone: HurtbubbleData } | null => {
    // Find a bone whose i1 or i2 matches this bubble index.
    for (const bone of bones) {
      if (bone.i1 === bubbleIdx) return { name: bone.name, bone };
      if (bone.i2 === bubbleIdx) return { name: `${bone.name}2`, bone };
    }
    return null;
  };

  return (
    <div>
      <div className="bubbleHeader bubbleHeaderState">
        <span className="idx">#</span>
        <span>bone</span>
        <span>x</span>
        <span>y</span>
        <span>r</span>
        <span>state</span>
        <span />
      </div>
      <div className="bubbleList">
        {Array.from({ length: count }).map((_, i) => {
          const base = i * FIELDS;
          const active = selectedBubble === i;
          const stateId = hb[base + 3];
          const state = HurtbubbleStateById.get(stateId as HurtbubbleStateId);
          const info = boneInfoFor(i);
          const model = info ? boneModelLabel(info.bone) : null;
          const name = info?.name ?? (i === held ? heldLabel : null);
          const z = info?.bone.z;
          const boneTitle =
            i === held
              ? 'Where the held opponent is placed'
              : [info?.name, z !== undefined ? `z ${z}` : null, model].filter(Boolean).join(' · ');
          return (
            <div
              key={i}
              className={`bubbleRow bubbleRowState ${active ? 'active' : ''}`}
              role="group"
              tabIndex={0}
              aria-current={active ? 'true' : undefined}
              aria-label={`Select ${name ?? `hurtbubble ${i}`}. Press Enter or Space to select.`}
              onMouseDown={() => onSelectBubble(i)}
              onKeyDown={(event) => {
                if (event.currentTarget !== event.target) return;
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onSelectBubble(i);
                }
              }}
              style={state ? { borderLeft: `3px solid ${state.color}` } : undefined}
            >
              <span className="idx">{i}</span>
              <span className="boneName" title={boneTitle}>
                {name ?? '—'}
                {z !== undefined && z !== 0 && (
                  <span className="boneZ" title={`depth z = ${z}`}>
                    {' '}
                    z{z > 0 ? `+${z}` : z}
                  </span>
                )}
              </span>
              {[0, 1, 2].map((f) => (
                <NumberInput
                  key={f}
                  aria-label={`${name ?? `Hurtbubble ${i}`} ${['x', 'y', 'radius'][f]}`}
                  value={Number.isFinite(hb[base + f]) ? hb[base + f] : 0}
                  onChange={(value) => setField(i, f, value)}
                  onFocus={() => onSelectBubble(i)}
                />
              ))}
              <select
                aria-label={`${name ?? `Hurtbubble ${i}`} state`}
                value={Number.isFinite(stateId) ? stateId : 1}
                onChange={(e) => {
                  hb[base + 3] = parseInt(e.target.value, 10);
                  onChange();
                }}
                onFocus={() => onSelectBubble(i)}
                title={state?.desc ?? 'Hurtbubble state'}
              >
                {HurtbubbleStates.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id}: {s.name}
                  </option>
                ))}
              </select>
              <span />
            </div>
          );
        })}
      </div>
      {selectedBubble >= 0 &&
        (() => {
          const info = boneInfoFor(selectedBubble);
          if (!info) return null;
          const model = boneModelLabel(info.bone);
          return (
            <div className="boneDetail">
              <span className="boneDetailName">{info.name}</span>
              <span>
                z <strong>{info.bone.z ?? 0}</strong>
              </span>
              <span title="3D model(s) that follow this bone">
                model <strong>{model ?? '—'}</strong>
              </span>
            </div>
          );
        })()}
    </div>
  );
};
