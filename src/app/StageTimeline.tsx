import React, { useEffect, useRef, useState } from 'react';
import {
  sampleStagePosition,
  sampleStageMaterial,
  stageAnimationDuration,
} from '../stage/animation';
import type {
  StageAnimationTrack,
  StagePositionTrack,
  StageMaterialTrack,
  StageDocument,
  StageSelection,
  Vec2,
  Vec3,
} from '../stage/types';
import { isStageRotationTrack, isStageMaterialTrack } from '../stage/types';
import { EMISSION_MAX, stageAuthoredEmission, stageMaterialSlots } from '../stage/emission';
import { NumberInput } from './NumberInput';
import { stagePointToWorld } from '../stage/view';
import { mirrorMotion } from '../stage/mirror';
import { sceneFrame } from '../stage/animation';
import { tidy } from './keyboard';

interface StageTimelineProps {
  sceneTake?: number;
  onSceneTake?: (take: number | undefined) => void;
  stage: StageDocument;
  selection: StageSelection;
  frame: number;
  playing: boolean;
  onFrameChange: (frame: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onChange: () => void;
}

const initialPosition = (
  stage: StageDocument,
  kind: 'model' | 'collision',
  id: string
): Vec2 | Vec3 => {
  if (kind === 'model') {
    return [
      ...(stage.scene.models?.find((model) => model.id.trim() === id.trim())?.position ?? [
        0, 0, 0,
      ]),
    ];
  }
  // Collision tracks use world units, unlike the segment itself.
  const from = stage.scene.collision?.find((item) => item.id.trim() === id.trim())?.from;
  return stagePointToWorld(stage, from ?? [0, 0]);
};

type Target = StageAnimationTrack['target'];
const targetValue = (target: Target) =>
  JSON.stringify(
    target.kind === 'material'
      ? [target.kind, target.id.trim(), target.materialSlot.trim(), target.property]
      : [target.kind, target.id.trim()]
  );

const initialTrack = (
  stage: StageDocument,
  target: Target
): StagePositionTrack | StageMaterialTrack => {
  if (target.kind === 'material') {
    const model = stage.scene.models?.find((item) => item.id.trim() === target.id.trim());
    const emission = model
      ? stageAuthoredEmission(stage, model, target.materialSlot)
      : { emissive: [0, 0, 0] as Vec3, emissiveStrength: 1 };
    return {
      target: { ...target, id: target.id.trim(), materialSlot: target.materialSlot.trim() },
      keyframes: [{ time: 0, value: emission[target.property] }],
    };
  }
  return {
    target: { kind: target.kind, id: target.id.trim() },
    keyframes: [{ time: 0, position: initialPosition(stage, target.kind, target.id) }],
  };
};

/** Commits when finished: reordering on every digit would move the field being typed in. */
const KeyframeTime: React.FC<{ time: number; onCommit: (time: number) => boolean }> = ({
  time,
  onCommit,
}) => {
  const [draft, setDraft] = useState(String(time));
  useEffect(() => setDraft(String(time)), [time]);
  return (
    <label>
      frame
      <input
        type="number"
        min="0"
        step="1"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          const next = Number(draft);
          const accepted =
            draft.trim() !== '' &&
            Number.isFinite(next) &&
            next >= 0 &&
            (next === time || onCommit(next));
          if (!accepted) setDraft(String(time));
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
    </label>
  );
};

export const StageTimeline: React.FC<StageTimelineProps> = ({
  sceneTake,
  onSceneTake,
  stage,
  selection,
  frame,
  playing,
  onFrameChange,
  onPlayingChange,
  onChange,
}) => {
  const [newTarget, setNewTarget] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [customSlot, setCustomSlot] = useState('');
  const [customProperty, setCustomProperty] = useState<'emissive' | 'emissiveStrength'>('emissive');
  const animation =
    selection.kind === 'animation'
      ? stage.scene.animations?.find((item) => item.id === selection.id)
      : undefined;
  const targets: Target[] = [
    ...(stage.scene.models ?? []).map((model) => ({ kind: 'model' as const, id: model.id })),
    ...(stage.scene.collision ?? []).map((collision) => ({
      kind: 'collision' as const,
      id: collision.id,
    })),
    ...(stage.scene.models ?? []).flatMap((model) =>
      stageMaterialSlots(stage, model).flatMap((materialSlot) =>
        (['emissive', 'emissiveStrength'] as const).map((property) => ({
          kind: 'material' as const,
          id: model.id,
          materialSlot,
          property,
        }))
      )
    ),
  ];
  const duration = animation ? stageAnimationDuration(animation) : 1;
  const lastFrame = Math.max(0, duration - 1);
  const availableTargets = targets.filter(
    (target) =>
      !animation?.tracks.some((track) => targetValue(track.target) === targetValue(target))
  );
  const importedModels = (stage.scene.models ?? []).filter((model) => !model.primitive);
  const customModelId =
    importedModels.find((model) => model.id === customModel)?.id ?? importedModels[0]?.id;
  const customMode = newTarget === 'custom-material';
  const chosenNewTarget: Target | undefined = customMode
    ? customModelId && customSlot.trim()
      ? {
          kind: 'material',
          id: customModelId,
          materialSlot: customSlot.trim(),
          property: customProperty,
        }
      : undefined
    : (availableTargets.find((target) => targetValue(target) === newTarget) ?? availableTargets[0]);
  const canAddTrack =
    !!chosenNewTarget &&
    !animation?.tracks.some((track) => targetValue(track.target) === targetValue(chosenNewTarget));
  // Playback stops between frames; new keyframes use the time shown on the button.
  const newKeyframeTime = Number(frame.toFixed(2));
  const frameRef = useRef(frame);
  const directionRef = useRef(1);
  frameRef.current = frame;

  useEffect(() => {
    directionRef.current = (animation?.speed ?? 1) < 0 ? -1 : 1;
  }, [animation?.id, animation?.speed]);

  useEffect(() => {
    if (!playing || (!animation && sceneTake === undefined)) return;
    let request = 0;
    let previousTime: number | undefined;
    const step = (time: number) => {
      if (previousTime === undefined) previousTime = time;
      const elapsedFrames =
        ((time - previousTime) / 1000) *
        60 *
        (sceneTake === undefined ? Math.abs(animation?.speed ?? 1) : 1);
      previousTime = time;
      if (sceneTake !== undefined) {
        frameRef.current += elapsedFrames;
        onFrameChange(frameRef.current);
        request = requestAnimationFrame(step);
        return;
      }
      if (!animation) return;
      let next = frameRef.current + elapsedFrames * directionRef.current;
      if (directionRef.current > 0 && next >= lastFrame) {
        if (animation.pingPong && lastFrame > 0) {
          next = Math.max(0, lastFrame - (next - lastFrame));
          directionRef.current = -1;
        } else if (animation.loop && duration > 0) {
          next %= duration;
        } else {
          next = lastFrame;
          onPlayingChange(false);
        }
      } else if (directionRef.current < 0 && next <= 0) {
        if (animation.pingPong && animation.loop && lastFrame > 0) {
          next = Math.min(lastFrame, -next);
          directionRef.current = 1;
        } else {
          next = 0;
          onPlayingChange(false);
        }
      }
      frameRef.current = next;
      onFrameChange(next);
      request = requestAnimationFrame(step);
    };
    request = requestAnimationFrame(step);
    return () => cancelAnimationFrame(request);
  }, [animation, sceneTake, duration, lastFrame, onFrameChange, onPlayingChange, playing]);

  const auto = stage.scene.animations?.filter((item) => item.autoplay) ?? [];
  const toggleScene = () => {
    onPlayingChange(false);
    onFrameChange(0);
    onSceneTake?.(sceneTake === undefined ? 1 : undefined);
  };
  const sceneButton =
    auto.length && onSceneTake ? (
      <button className="btn" onClick={toggleScene}>
        Scene playback
      </button>
    ) : null;
  if (sceneTake !== undefined) {
    const duration = Math.max(
      600,
      ...auto.map((item) => (2 * stageAnimationDuration(item)) / Math.abs(item.speed || 1)),
      Math.ceil(frame)
    );
    return (
      <div className="timeline stageTimeline">
        <div className="timelineHeader">
          <button className="btn" onClick={toggleScene}>
            Exit scene
          </button>
          <button className="btn" onClick={() => onPlayingChange(!playing)}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button
            className="btn"
            onClick={() => {
              onFrameChange(0);
              onPlayingChange(false);
            }}
          >
            Restart
          </button>
          <input
            className="stageScrubber"
            type="range"
            value={frame}
            max={duration}
            aria-label="Scene frame"
            onChange={(e) => {
              onPlayingChange(false);
              onFrameChange(Number(e.target.value));
            }}
          />
          <span>Frame {Math.floor(frame)}</span>
          {auto.some((item) => item.randomStart) && (
            <button className="btn" onClick={() => onSceneTake?.(sceneTake + 1)}>
              Shuffle · take {sceneTake}
            </button>
          )}
        </div>
        <div className="stageKeyframes">
          {auto.map((item) => (
            <span key={item.id}>
              {item.id} · {sceneFrame(item, frame, sceneTake).toFixed(1)}
            </span>
          ))}
        </div>
      </div>
    );
  }
  if (!animation) {
    return (
      <div className="timeline stageTimelineEmpty">
        {sceneButton}
        Select an animation in the scene list to edit its tracks and keyframes.
      </div>
    );
  }

  const addTrack = () => {
    const target = chosenNewTarget;
    if (!target) return;
    if (animation.tracks.some((track) => targetValue(track.target) === targetValue(target))) {
      return;
    }
    animation.tracks.push(initialTrack(stage, target));
    onChange();
  };

  return (
    <div className="timeline stageTimeline">
      <div className="timelineHeader">
        <strong>{animation.id}</strong>
        {sceneButton}
        <div className="transport">
          <button
            type="button"
            className="miniAction"
            aria-label={playing ? 'Pause stage animation' : 'Play stage animation'}
            title={playing ? 'Pause' : 'Play'}
            onClick={() => {
              if (!playing && (frame >= lastFrame || frame <= 0)) {
                onFrameChange((animation.speed ?? 1) < 0 ? lastFrame : 0);
              }
              onPlayingChange(!playing);
            }}
          >
            {playing ? '❚❚' : '▶'}
          </button>
          <button
            type="button"
            className="miniAction"
            aria-label="Go to first frame"
            title="First frame"
            onClick={() => onFrameChange(0)}
          >
            |◀
          </button>
        </div>
        <input
          className="stageScrubber"
          type="range"
          min="0"
          max={lastFrame}
          step="0.01"
          value={Math.min(frame, lastFrame)}
          aria-label="Animation frame"
          onChange={(event) => {
            onPlayingChange(false);
            onFrameChange(Number(event.target.value));
          }}
        />
        <label className="stageFrameField">
          frame
          <NumberInput
            min={0}
            max={lastFrame}
            step={0.01}
            value={Number(Math.min(frame, lastFrame).toFixed(2))}
            onChange={(next) => {
              onPlayingChange(false);
              onFrameChange(next);
            }}
          />
          / {Number(lastFrame.toFixed(2))}
        </label>
        <span className="grow" />
        <span className="stats">
          {animation.tracks.length} track{animation.tracks.length === 1 ? '' : 's'}
        </span>
        <select
          aria-label="New track target"
          value={
            customMode ? 'custom-material' : chosenNewTarget ? targetValue(chosenNewTarget) : ''
          }
          onChange={(event) => setNewTarget(event.target.value)}
          disabled={!availableTargets.length && !importedModels.length}
        >
          {!availableTargets.length && <option value="">All known targets animated</option>}
          {!!importedModels.length && (
            <option value="custom-material">Material: other imported source slot…</option>
          )}
          {availableTargets.map((target) => (
            <option key={targetValue(target)} value={targetValue(target)}>
              {target.kind}: {target.id}
              {target.kind === 'material'
                ? ` / ${target.materialSlot} / ${target.property}`
                : ' / position'}
            </option>
          ))}
        </select>
        {customMode && (
          <div className="stageCustomTrack">
            <select
              aria-label="Model for new material track"
              value={customModelId ?? ''}
              onChange={(event) => setCustomModel(event.target.value)}
            >
              {importedModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.id}
                </option>
              ))}
            </select>
            <input
              aria-label="Original slot for new material track"
              placeholder="Original mesh slot name"
              value={customSlot}
              onChange={(event) => setCustomSlot(event.target.value)}
            />
            <select
              aria-label="Property for new material track"
              value={customProperty}
              onChange={(event) => setCustomProperty(event.target.value as typeof customProperty)}
            >
              <option value="emissive">Linear RGB</option>
              <option value="emissiveStrength">Strength</option>
            </select>
          </div>
        )}
        <button className="btn" disabled={!canAddTrack} onClick={addTrack}>
          Add track
        </button>
      </div>
      <div className="stageTrackList">
        {animation.tracks.length === 0 && (
          <div className="stageTimelineEmpty">
            Add a position or material emission track. For an imported slot absent from the list,
            choose “other imported source slot” and enter its original asset name.
          </div>
        )}
        {animation.tracks.map((track, trackIndex) =>
          isStageRotationTrack(track) ? (
            <div className="stageTrack" key={trackIndex}>
              <strong>{track.target.id} — rotation</strong>
              <p>Pivot: {track.pivot.join(', ')}. Clockwise angles use half-turn units.</p>
              <p>
                Edit rotation keys in the stage JSON. Scrub the timeline to preview the linked hull.
              </p>
              {track.keyframes.map((key) => (
                <div key={key.time}>
                  Frame {key.time}: {key.angle} half-turns; offset{' '}
                  {(key.offset ?? [0, 0]).join(', ')}
                </div>
              ))}
            </div>
          ) : (
            <div
              className="stageTrack"
              key={`${track.target.kind}:${track.target.id}:${trackIndex}`}
            >
              <div className="stageTrackHeader">
                {mirrorMotion(stage, track) && (
                  <button
                    className="btn"
                    title="Make the generated copy explicit and mirror all its position tracks"
                    onClick={() => {
                      mirrorMotion(stage, track)?.();
                      onChange();
                    }}
                  >
                    Mirror motion
                  </button>
                )}
                <select
                  aria-label={`Target for track ${trackIndex + 1}`}
                  value={targetValue(track.target)}
                  onChange={(event) => {
                    const target = targets.find(
                      (candidate) => targetValue(candidate) === event.target.value
                    );
                    if (
                      !target ||
                      animation.tracks.some(
                        (other, index) =>
                          index !== trackIndex && targetValue(other.target) === targetValue(target)
                      )
                    )
                      return;
                    const replacement = initialTrack(stage, target);
                    // Keep times when retargeting, resetting values to the new target's authored state.
                    animation.tracks[trackIndex] = isStageMaterialTrack(replacement)
                      ? {
                          ...replacement,
                          keyframes: track.keyframes.map((keyframe) => ({
                            time: keyframe.time,
                            value: structuredClone(replacement.keyframes[0].value),
                          })),
                        }
                      : {
                          ...replacement,
                          keyframes: track.keyframes.map((keyframe) => ({
                            time: keyframe.time,
                            position: [...replacement.keyframes[0].position] as Vec2 | Vec3,
                          })),
                        };
                    onChange();
                  }}
                >
                  {targets.map((target) => (
                    <option
                      key={targetValue(target)}
                      value={targetValue(target)}
                      disabled={animation.tracks.some(
                        (other, index) =>
                          index !== trackIndex && targetValue(other.target) === targetValue(target)
                      )}
                    >
                      {target.kind}: {target.id}
                      {target.kind === 'material'
                        ? ` / ${target.materialSlot} / ${target.property}`
                        : ' / position'}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="miniAction danger"
                  aria-label={`Delete track ${trackIndex + 1}`}
                  onClick={() => {
                    animation.tracks.splice(trackIndex, 1);
                    onChange();
                  }}
                  title="Delete track"
                >
                  ×
                </button>
              </div>
              <div className="stageKeyframes">
                {track.keyframes.map((keyframe, keyframeIndex) => (
                  <div className="stageKeyframe" key={keyframeIndex}>
                    <KeyframeTime
                      time={keyframe.time}
                      onCommit={(time) => {
                        if (track.keyframes.some((other) => other.time === time)) return false;
                        keyframe.time = time;
                        track.keyframes.sort((a, b) => a.time - b.time);
                        onChange();
                        return true;
                      }}
                    />
                    {(isStageMaterialTrack(track)
                      ? Array.isArray(track.keyframes[keyframeIndex].value)
                        ? (track.keyframes[keyframeIndex].value as Vec3)
                        : [track.keyframes[keyframeIndex].value as number]
                      : track.keyframes[keyframeIndex].position
                    ).map((component, componentIndex) => (
                      <label key={componentIndex}>
                        {isStageMaterialTrack(track)
                          ? track.target.property === 'emissive'
                            ? 'RGB'[componentIndex]
                            : 'strength'
                          : 'xyz'[componentIndex]}
                        <NumberInput
                          value={component}
                          min={isStageMaterialTrack(track) ? 0 : undefined}
                          max={isStageMaterialTrack(track) ? EMISSION_MAX : undefined}
                          aria-label={`Track ${trackIndex + 1} keyframe ${keyframeIndex + 1} component ${componentIndex + 1}`}
                          onChange={(value) => {
                            if (isStageMaterialTrack(track)) {
                              const key = track.keyframes[keyframeIndex];
                              if (Array.isArray(key.value))
                                key.value = key.value.map((old, index) =>
                                  index === componentIndex ? value : old
                                ) as Vec3;
                              else key.value = value;
                            } else track.keyframes[keyframeIndex].position[componentIndex] = value;
                            onChange();
                          }}
                        />
                      </label>
                    ))}
                    <button
                      type="button"
                      aria-label={`Delete keyframe ${keyframeIndex + 1} from track ${trackIndex + 1}`}
                      className="miniAction danger"
                      disabled={track.keyframes.length === 1}
                      onClick={() => {
                        track.keyframes.splice(keyframeIndex, 1);
                        onChange();
                      }}
                    >
                      ×
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="btn ghost"
                  disabled={track.keyframes.some((keyframe) => keyframe.time === newKeyframeTime)}
                  onClick={() => {
                    if (
                      !Number.isFinite(newKeyframeTime) ||
                      newKeyframeTime < 0 ||
                      track.keyframes.some((keyframe) => keyframe.time === newKeyframeTime)
                    )
                      return;
                    if (isStageMaterialTrack(track)) {
                      const value = sampleStageMaterial(track.keyframes, newKeyframeTime);
                      if (value !== undefined)
                        track.keyframes.push({
                          time: newKeyframeTime,
                          value: structuredClone(value),
                        });
                    } else {
                      const position =
                        sampleStagePosition(track.keyframes, newKeyframeTime) ??
                        initialPosition(stage, track.target.kind, track.target.id);
                      track.keyframes.push({
                        time: newKeyframeTime,
                        position: position.map(tidy) as Vec2 | Vec3,
                      });
                    }
                    track.keyframes.sort((a, b) => a.time - b.time);
                    onChange();
                  }}
                >
                  + keyframe at {newKeyframeTime}
                </button>
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
};
