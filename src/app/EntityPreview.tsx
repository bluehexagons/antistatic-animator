import { useCallback, useEffect, useRef, useState } from 'react';
import { interpolatedPose, previousPose } from '../animator/operations/interpolate';
import { radiusScales } from '../animator/rendering/character-info';
import {
  entityParts,
  heldItemModels,
  previewEntityModels,
  type PreviewEntity,
  type PreviewFighter,
  type PreviewItem,
} from '../models/entities';
import type { ModelSource } from '../models/source';
import { ModelLayer } from './ModelLayer';
import { fighterModels } from '../models/placement';
import {
  interpolatedModelTransformFrame,
  modelTransformDefaults,
} from '../animator/operations/model-transform-timeline';
import { useParts } from './models';
import { getCapsulePoints, hitbubblesForKeyframe, resolveHitbubble } from './stage/stage-utils';

export const EntityPreview = ({
  entity,
  source,
  showModels,
  showHitboxes,
  onClose,
  heldItem,
}: {
  entity: PreviewEntity | PreviewFighter;
  heldItem?: PreviewItem;
  source: ModelSource;
  showModels: boolean;
  showHitboxes: boolean;
  onClose: () => void;
}) => {
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const names = Object.keys(entity.animations);
  const [animationName, setAnimation] = useState(
    Object.hasOwn(entity.animations, 'idle') ? 'idle' : (names[0] ?? '')
  );
  const [frame, setFrame] = useState(0);
  const [playFrom, setPlayFrom] = useState<number | null>(null);
  const playing = playFrom !== null;
  const [canDraw, setCanDraw] = useState(true);
  const unavailable = useCallback(() => setCanDraw(false), []);
  const animation = entity.animations[animationName];
  const frames = animation?.keyframes.slice(0, -1) ?? [];
  const length = Math.max(
    1,
    frames.reduce((total, keyframe) => total + keyframe.duration, 0)
  );
  const requested = entityParts(entity);
  if (entity.kind === 'fighter' && heldItem) requested.push(...entityParts(heldItem));
  const part = useParts(showModels && canDraw ? source : null, requested);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const measure = () => setSize({ width: node.clientWidth, height: node.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (playFrom === null || length <= 1) return;
    const start = performance.now();
    const interval = window.setInterval(() => {
      const elapsed = Math.floor(((performance.now() - start) * 60) / 1000);
      setFrame((playFrom + elapsed) % length);
    }, 16);
    return () => window.clearInterval(interval);
  }, [length, playFrom]);

  let tick = frame;
  let keyframe = 0;
  while (frames[keyframe] && tick >= frames[keyframe].duration) {
    tick -= frames[keyframe].duration;
    keyframe++;
  }
  const pose = animation ? interpolatedPose(animation, keyframe, tick) : null;
  const previous = animation ? previousPose(animation, keyframe, tick) : null;
  const models = [];
  if (showModels && canDraw) {
    if (entity.kind === 'fighter') {
      if (pose && animation) {
        const transforms =
          interpolatedModelTransformFrame(animation, entity.character, keyframe, tick) ??
          modelTransformDefaults(entity.character);
        models.push(...fighterModels(entity.character, pose, transforms, part, source.surface));
        if (heldItem)
          models.push(...heldItemModels(heldItem, entity.character, pose, part, source.surface));
      }
    } else models.push(...previewEntityModels(entity, animationName, frame, part, source.surface));
  }

  const { width, height } = size;
  const actorHeight = Number(entity.character.height) || 24;
  const scale = Math.max(0.1, Math.min(9, (height * 0.56) / actorHeight, width / 180));
  const originX = width / 2;
  const originY = height * 0.75;
  const radii = radiusScales(entity.character);

  return (
    <>
      <div className="previewControls entityPreviewControls">
        <label>
          Animation
          <select
            value={animationName}
            onChange={(event) => {
              setAnimation(event.target.value);
              setFrame(0);
              setPlayFrom(null);
            }}
          >
            {names.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <button
          className="btn ghost"
          type="button"
          disabled={length <= 1}
          onClick={() => setPlayFrom(playing ? null : frame)}
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        <label>
          Frame {frame + 1} / {length}
          <input
            type="range"
            min={0}
            max={length - 1}
            value={frame}
            disabled={length <= 1}
            aria-label="Preview frame"
            onChange={(event) => {
              setPlayFrom(null);
              setFrame(event.target.valueAsNumber);
            }}
          />
        </label>
        <button type="button" className="btn ghost" onClick={onClose}>
          Return to editor
        </button>
      </div>
      <div ref={host} className="stageCanvas">
        {models.length > 0 && (
          <ModelLayer
            models={models}
            {...size}
            scale={scale}
            originX={originX}
            originY={originY}
            perspective={false}
            onUnavailable={unavailable}
          />
        )}
        <svg
          role="img"
          aria-label={`${entity.character.name} preview`}
          viewBox={`0 0 ${width} ${height}`}
        >
          <line x1={0} x2={width} y1={originY} y2={originY} stroke="var(--border)" />
          <g transform={`translate(${originX},${originY}) scale(${scale},${-scale})`}>
            {pose &&
              entity.character.hurtbubbles.map(({ name, i1, i2 }) => (
                <polygon
                  key={name}
                  points={getCapsulePoints(
                    pose[i1 * 4],
                    pose[i1 * 4 + 1],
                    pose[i2 * 4],
                    pose[i2 * 4 + 1],
                    pose[i1 * 4 + 2] * radii.hurt
                  )}
                  fill={models.length ? 'none' : '#899fc244'}
                  stroke="#afbad0"
                  strokeOpacity={0.7}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            {showHitboxes &&
              animation &&
              pose &&
              hitbubblesForKeyframe(animation, keyframe).flatMap((hit, index) => {
                if (tick < (hit.start ?? 0) || tick >= (hit.end || frames[keyframe]?.duration || 1))
                  return [];
                const at = resolveHitbubble(hit, entity.character, pose, previous, keyframe, tick);
                return [
                  <polygon
                    key={index}
                    points={getCapsulePoints(
                      at.x,
                      at.y,
                      at.trail?.x ?? at.x,
                      at.trail?.y ?? at.y,
                      (hit.radius ?? 0) * radii.hit
                    )}
                    fill="#ef854a44"
                    stroke="#ef854a"
                    vectorEffect="non-scaling-stroke"
                  />,
                ];
              })}
          </g>
        </svg>
      </div>
    </>
  );
};
