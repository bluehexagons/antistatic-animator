/**
 * Inspector — right-hand properties panel.
 *
 * Sections: Animation properties · Stats · Keyframe properties · Hitbubbles · Hurtbubbles.
 */

import React, { useEffect, useMemo, useState } from 'react';
import type { Animation, EntityData } from '../animator/types';
import { PropertiesEditor, type Obj } from './PropertiesEditor';
import { BubbleEditor } from './BubbleEditor';
import { HitbubbleEditor } from './HitbubbleEditor';
import { ModelTransformEditor } from './ModelTransformEditor';
import { MoveStudy } from './MoveStudy';
import { frameData } from '../animator/operations/frame-data';
import { moveLinks } from '../animator/operations/animation-map';
import { lintAnimation } from '../animator/lint';
import { valueSuggestions } from '../animator/constants';
import { PresenceFlags } from '../animator/schema';
import { objHas } from '../utils';

export interface InspectorProps {
  audio?: React.ReactNode;
  cues?: string[];
  links?: React.ReactNode;
  ground?: React.ReactNode;
  character: EntityData;
  animation: Animation;
  animationName: string;
  /** Every animation the character has. */
  animationNames: readonly string[];
  /** Handler values already used in each field of the open file. */
  handlers: Record<string, string[]>;
  /** Other animations that name this one. */
  mentionedBy: string[];
  required?: boolean;
  onFollow?: (move: string) => void;
  onJump?: (keyframe: number, tick: number) => void;
  /** Returns false when the name is taken. */
  onRenameAnimation: (name: string) => boolean;
  keyframe: number;
  selectedBubble: number;
  onSelectBubble: (i: number) => void;
  selectedHitbubble: number;
  onSelectHitbubble: (i: number) => void;
  onAnimationChange: () => void;
}

interface SectionProps {
  title: string;
  count?: string | number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

const Section: React.FC<SectionProps> = ({ title, count, defaultOpen = true, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="section">
      <button
        type="button"
        className={`sectionHeader ${open ? '' : 'collapsed'}`}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <span className="caret">▼</span>
        {title}
        {count !== undefined && <span className="sectionCount">{count}</span>}
      </button>
      {open && <div className="sectionBody">{children}</div>}
    </div>
  );
};

const Stat: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div
    style={{
      display: 'flex',
      justifyContent: 'space-between',
      fontFamily: 'var(--font-mono)',
      fontSize: 11,
      padding: '2px 0',
    }}
  >
    <span style={{ color: 'var(--fg-mute)' }}>{label}</span>
    <span style={{ color: 'var(--fg)' }}>{value}</span>
  </div>
);

export const Inspector: React.FC<InspectorProps> = ({
  audio,
  cues,
  links,
  ground,
  character,
  animation,
  animationName,
  animationNames,
  handlers,
  mentionedBy,
  required,
  onFollow,
  onJump,
  onRenameAnimation,
  keyframe,
  selectedBubble,
  onSelectBubble,
  selectedHitbubble,
  onSelectHitbubble,
  onAnimationChange,
}) => {
  const [nameError, setNameError] = useState('');
  useEffect(() => setNameError(''), [animationName]);
  const kf = animation.keyframes[keyframe];
  const stats = useMemo(() => frameData(animation), [animation]);
  const outgoing = [
    ...new Set(
      moveLinks(animation)
        .map((link) => link.target)
        .filter((name) => name !== animationName && animationNames.includes(name))
    ),
  ];
  const hitCount = Array.isArray(kf?.hitbubbles)
    ? kf.hitbubbles.length
    : kf?.hitbubbles === true
      ? '↩'
      : 0;
  const modelTransformCount = objHas(kf ?? {}, 'hurtbubbleModelTransforms')
    ? kf?.hurtbubbleModelTransforms === true
      ? '↩'
      : character.hurtbubbles.length
    : 0;
  const issues = useMemo(
    () => lintAnimation(character, animation, animationNames),
    [character, animation, animationNames]
  );
  const valueOptions = useMemo(
    () => ({
      ...valueSuggestions(handlers, animationNames),
      ...(cues?.length ? { audio: cues } : {}),
    }),
    [handlers, animationNames, cues]
  );
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warnCount = issues.filter((i) => i.severity === 'warn').length;
  const issueCount = errorCount + warnCount;
  const issueLabel = issueCount > 0 ? `${errorCount}🛑 ${warnCount}⚠` : 'clean';

  return (
    <aside className="inspector">
      <Section title="Issues" count={issueLabel} defaultOpen={errorCount > 0}>
        {issues.length === 0 ? (
          <div style={{ color: 'var(--fg-mute)', fontSize: 11 }}>
            No issues found. Lint runs locally; engine validation is still authoritative.
          </div>
        ) : (
          <div className="lintList">
            {issues.map((iss, idx) => (
              <div key={idx} className={`lintItem lint-${iss.severity}`} title={iss.message}>
                <span className="lintSev">
                  {iss.severity === 'error' ? '🛑' : iss.severity === 'warn' ? '⚠' : 'ℹ'}
                </span>
                {iss.keyframe >= 0 && (
                  <button
                    type="button"
                    className="lintKf moveLink"
                    onClick={() => onJump?.(iss.keyframe, 0)}
                  >
                    KF {iss.keyframe + 1}
                  </button>
                )}
                <span className="lintMsg">{iss.message}</span>
              </div>
            ))}
          </div>
        )}
      </Section>
      <Section title="Animation" count={`${animation.keyframes.length} kf`}>
        <div className="propRow">
          <label htmlFor="animation-name">name</label>
          <input
            key={animationName}
            id="animation-name"
            readOnly={required}
            type="text"
            spellCheck={false}
            defaultValue={animationName}
            onBlur={(event) => {
              const next = event.target.value.trim();
              if (next === animationName) return;
              const taken = !next || !onRenameAnimation(next);
              if (taken) event.target.value = animationName;
              setNameError(taken && next ? `"${next}" is already used.` : '');
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
          />
        </div>
        {nameError && (
          <div className="stageIssue" role="alert">
            {nameError}
          </div>
        )}
        <div className="stageHint">
          {required
            ? 'This name is required by the game.'
            : 'Renaming updates local move and body references. Check game code separately.'}
        </div>
        {(
          [
            ['From', mentionedBy],
            ['To', outgoing],
          ] as const
        ).map(
          ([title, names]) =>
            names.length > 0 && (
              <div className="moveLinks" key={title}>
                <span>{title}</span>
                {names.map((name) => (
                  <button
                    type="button"
                    className="moveLink"
                    key={name}
                    onClick={() => onFollow?.(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )
        )}
        <PropertiesEditor
          obj={animation as unknown as Obj}
          valueOptions={valueOptions}
          presenceFlags={PresenceFlags.animation}
          onChange={onAnimationChange}
        />
      </Section>
      <Section title="Move analysis" defaultOpen={false}>
        <MoveStudy key={animationName} jump={onJump} />
      </Section>
      {links && (
        <Section title="Linked entities" defaultOpen={false}>
          {links}
        </Section>
      )}
      {audio && (
        <Section title="Sound effects" defaultOpen={false}>
          {audio}
        </Section>
      )}
      {ground && (
        <Section title="Ground preview" defaultOpen={false}>
          {ground}
        </Section>
      )}
      <Section title="Frame data" count={stats.duration + 'f'}>
        {stats.duration > 0 && stats.windows.length > 0 && (
          <div className="activeRange" aria-hidden="true">
            {stats.windows.map((w) => (
              <span
                key={w.first}
                style={{
                  left: (100 * (w.first - 1)) / stats.duration + '%',
                  width: (100 * (w.last - w.first + 1)) / stats.duration + '%',
                }}
              />
            ))}
          </div>
        )}
        <Stat label="windup" value={stats.windup === null ? '—' : stats.windup + 'f'} />
        <Stat label="recovery" value={stats.recovery === null ? '—' : stats.recovery + 'f'} />
        {stats.interruptibleFrom !== null && (
          <Stat label="interruptible from" value={'F' + stats.interruptibleFrom} />
        )}
        {stats.hits.map((hit) => (
          <button
            type="button"
            className="hitRange"
            key={hit.keyframe + '-' + hit.hit}
            title={'Jump to frame ' + hit.first}
            onClick={() => onJump?.(hit.keyframe, hit.tick)}
          >
            <strong>
              F{hit.first}
              {hit.last !== hit.first ? '–' + hit.last : ''}
            </strong>
            <span>
              {hit.damage ?? 0} dmg{hit.condition ? ' · ' + hit.condition : ''}
            </span>
            <span>KF {hit.keyframe + 1}</span>
          </button>
        ))}
      </Section>
      {kf ? (
        <>
          <Section title={`Keyframe #${keyframe + 1}`}>
            <PropertiesEditor
              obj={kf as unknown as Obj}
              isKeyframe
              valueOptions={valueOptions}
              presenceFlags={PresenceFlags.keyframe}
              onChange={onAnimationChange}
            />
          </Section>
          <Section
            title="Model Transforms"
            count={modelTransformCount}
            defaultOpen={!!modelTransformCount}
          >
            <ModelTransformEditor
              character={character}
              animation={animation}
              keyframe={keyframe}
              onChange={onAnimationChange}
            />
          </Section>
          <Section title="Hitbubbles" count={hitCount} defaultOpen={!!hitCount}>
            <HitbubbleEditor
              character={character}
              animation={animation}
              keyframe={keyframe}
              valueOptions={valueOptions}
              selectedHitbubble={selectedHitbubble}
              onSelect={onSelectHitbubble}
              onChange={onAnimationChange}
            />
          </Section>
          <Section
            title="Hurtbubbles"
            count={
              kf.hurtbubbles && Array.isArray(kf.hurtbubbles)
                ? Math.floor(kf.hurtbubbles.length / 4)
                : 0
            }
          >
            <BubbleEditor
              character={character}
              animation={animation}
              keyframe={keyframe}
              selectedBubble={selectedBubble}
              onSelectBubble={onSelectBubble}
              onChange={onAnimationChange}
            />
            <div style={{ fontSize: 10, color: 'var(--fg-mute)', marginTop: 6, lineHeight: 1.5 }}>
              Bones: <strong style={{ color: 'var(--fg)' }}>{character.hurtbubbles.length}</strong>
              {' · '}
              Use <kbd>WASD</kbd>/arrows to nudge (shift = ×5, alt = 0.1). Drags move whole units
              (alt = 0.1).
              {' · '}
              Marquee-drag empty space to multi-select; <kbd>shift</kbd>-click toggles members.
            </div>
          </Section>
        </>
      ) : (
        <Section title="Keyframe" count="missing">
          <div style={{ color: 'var(--fg-mute)', fontSize: 11 }}>
            This animation has no keyframe at the selected index.
          </div>
        </Section>
      )}
    </aside>
  );
};
