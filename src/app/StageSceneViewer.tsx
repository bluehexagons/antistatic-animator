import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { CameraState } from '../animator/context/AnimatorContext';
import {
  emissionSwatch,
  stageAuthoredEmission,
  stageMaterialSlots,
  stageSourceTransform,
} from '../stage/emission';
import { useWheelZoom } from './camera';
import { authoredBlastBounds, resolveBlastBounds } from '../stage/blast';
import { FINE_STEP, snapTo, tidy } from './keyboard';
import { evaluateStageAnimation, evaluateScene } from '../stage/animation';
import {
  cameraForStageBounds,
  mirroredCollision,
  modelHalfExtents,
  modelPositionToWorld,
  stagePointToWorld,
  stageUnits,
  stageWorldBounds,
} from '../stage/view';
import type {
  StageAnimation,
  StageDocument,
  StageModel,
  StageSelection,
  Vec2,
  Vec3,
} from '../stage/types';
import { screenBounds, viewAt, type ModelView } from '../models/view';
import { ModelLayer, type PickModel } from './ModelLayer';
import { useModelSource, useStageModels } from './models';
import { defaultPreview, type PreviewSettings } from './preview';

export interface StageSceneViewerProps {
  stage: StageDocument;
  selection: StageSelection;
  camera: CameraState;
  onSelect: (selection: StageSelection) => void;
  onCameraChange: (camera: Partial<CameraState>) => void;
  onChange: () => void;
  showGrid: boolean;
  previewAnimation?: StageAnimation;
  previewFrame?: number;
  sceneTake?: number;
  onBeginEdit?: () => void;
  fitRequest?: number;
  settings?: PreviewSettings;
}

const ZOOM_LIMITS = [0.1, 8] as const;

const selected = (selection: StageSelection, kind: StageSelection['kind'], id: string) =>
  selection.kind === kind && selection.id === id;

type DragHandle =
  | 'move'
  | 'source-offset'
  | 'collision-from'
  | 'collision-to'
  | 'fog-radius'
  | 'emitter-size'
  | 'light-range'
  | 'model-size'
  | 'blast-left'
  | 'blast-top'
  | 'blast-right'
  | 'blast-bottom'
  | 'anchor-position'
  | 'entrance-position'
  | 'spawn-position';

export const StageSceneViewer: React.FC<StageSceneViewerProps> = ({
  stage,
  selection,
  camera,
  onSelect,
  onCameraChange,
  onChange,
  showGrid,
  previewAnimation,
  previewFrame = 0,
  sceneTake,
  onBeginEdit,
  fitRequest = 0,
  settings = defaultPreview,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const preview =
    sceneTake === undefined
      ? evaluateStageAnimation(stage, previewAnimation, previewFrame)
      : evaluateScene(stage, previewFrame, sceneTake);
  const [canDraw, setCanDraw] = useState(true);
  const onUnavailable = useCallback(() => setCanDraw(false), []);
  const openSource = useModelSource();
  const source = settings.models && canDraw ? openSource : null;
  const { part, models, lighting } = useStageModels(source, stage, preview);
  const drawn = new Map(models.map((model) => [model.key, model]));
  const pickRef = useRef<PickModel>(null);
  const sourceTransform = (model: StageModel) => stageSourceTransform(model, part(model)?.extent);
  const dragRef = useRef<{
    mode: 'none' | 'pan' | 'object';
    startX: number;
    startY: number;
    camera: CameraState;
    selection?: StageSelection;
    positions?: Vec2[] | Vec3[];
    handle?: DragHandle;
    values?: number[];
    sourceModel?: string;
    /** How much closer than the center plane it looks. */
    closer?: number;
    /** Distance already applied, so that a click without movement edits nothing. */
    moved?: Vec2;
  }>({ mode: 'none', startX: 0, startY: 0, camera });

  useEffect(() => {
    if (!containerRef.current) return;
    const update = () => {
      const bounds = containerRef.current!.getBoundingClientRect();
      setSize({ w: bounds.width, h: bounds.height });
    };
    const observer = new ResizeObserver(update);
    observer.observe(containerRef.current);
    update();
    return () => observer.disconnect();
  }, []);

  const lastFitRef = useRef(Number.NaN);
  useEffect(() => {
    if (size.w <= 0 || size.h <= 0) return;
    if (lastFitRef.current === fitRequest) return;
    lastFitRef.current = fitRequest;
    onCameraChange(cameraForStageBounds(stageWorldBounds(stage), size.w, size.h));
  }, [fitRequest, onCameraChange, size.h, size.w, stage]);

  const originX = size.w * (0.5 + camera.x * 0.5);
  const originY = size.h * (0.5 + camera.y * 0.5);
  const view: ModelView = {
    width: size.w,
    height: size.h,
    scale: camera.scale,
    originX,
    originY,
    perspective: source !== null && settings.stagePerspective,
  };
  /** Screen positions at a depth, or null behind the camera. */
  const atDepth = (z: number) => {
    const flat = viewAt(view, z);
    return (
      flat && {
        scale: flat.scale,
        toX: (x: number) => flat.originX + x * flat.scale,
        toY: (y: number) => flat.originY + y * flat.scale,
      }
    );
  };
  const { toX, toY } = atDepth(0)!;
  const worldAt = useCallback(
    (clientX: number, clientY: number) => {
      const bounds = svgRef.current!.getBoundingClientRect();
      return {
        x: (clientX - bounds.left - originX) / camera.scale,
        y: (clientY - bounds.top - originY) / camera.scale,
      };
    },
    [originX, originY, camera.scale]
  );

  const snapshotPositions = (target: StageSelection): Vec2[] | Vec3[] => {
    switch (target.kind) {
      case 'stage': {
        return [];
      }
      case 'windZone':
      case 'collision': {
        const item = (
          target.kind === 'collision' ? stage.scene.collision : stage.scene.windZones
        )?.find((value) => value.id === target.id);
        return item ? [[...item.from], [...item.to]] : [];
      }
      case 'model': {
        const item = stage.scene.models?.find((value) => value.id === target.id);
        return item ? [[...(item.position ?? [0, 0, 0])]] : [];
      }
      case 'pointLight': {
        const item = stage.scene.effects?.pointLights?.find((value) => value.id === target.id);
        const source = item?.emissionSource;
        if (source) {
          const model = stage.scene.models?.find(
            (value) => value.id.trim() === source.model.trim()
          );
          const transform = model && sourceTransform(model);
          return transform ? [transform.forward(source.localPosition ?? [0, 0, 0])] : [];
        }
        return item ? [[...(item.position ?? [0, 0, 0])]] : [];
      }
      case 'fogVolume': {
        const item = stage.scene.effects?.fogVolumes?.find((value) => value.id === target.id);
        return item ? [[...(item.position ?? [0, 0, 0])]] : [];
      }
      case 'particleEmitter': {
        const item = stage.scene.effects?.particleEmitters?.find((value) => value.id === target.id);
        return item ? [[...(item.position ?? [0, 0, 0])]] : [];
      }
      default:
        return [];
    }
  };

  /** World distance of one authored unit on each axis, for the values a drag edits. */
  const dragUnits = (target: StageSelection, handle: DragHandle): Vec2 => {
    if (target.kind === 'stage' || target.kind === 'collision' || target.kind === 'windZone')
      return stageUnits(stage);
    return target.kind === 'model' && handle === 'move' ? [1, -1] : [1, 1];
  };

  /** Apply a drag of `dx`, `dy` authored units. */
  const moveSelection = (
    target: StageSelection,
    positions: Vec2[] | Vec3[],
    dx: number,
    dy: number,
    handle: DragHandle,
    values: number[]
  ) => {
    const move3 = (position: Vec3): Vec3 => [
      tidy(position[0] + dx),
      tidy(position[1] + dy),
      position[2],
    ];
    switch (target.kind) {
      case 'stage': {
        const [index, x, y] = values;
        if (handle === 'blast-left') stage.blastLeft = tidy(index + dx);
        else if (handle === 'blast-top') stage.blastTop = tidy(index + dy);
        else if (handle === 'blast-right') stage.blastRight = tidy(index + dx);
        else if (handle === 'blast-bottom') stage.blastBottom = tidy(index + dy);
        const items =
          handle === 'anchor-position'
            ? stage.anchors
            : handle === 'entrance-position'
              ? stage.entrances
              : handle === 'spawn-position'
                ? stage.spawns
                : undefined;
        const item = items?.[index];
        if (item) {
          item.x = tidy(x + dx);
          item.y = tidy(y + dy);
        }
        break;
      }
      case 'windZone':
      case 'collision': {
        const item = (
          target.kind === 'collision' ? stage.scene.collision : stage.scene.windZones
        )?.find((value) => value.id === target.id);
        if (item && positions.length === 2) {
          if (handle !== 'collision-to') {
            item.from = [
              tidy((positions[0] as Vec2)[0] + dx),
              tidy((positions[0] as Vec2)[1] + dy),
            ];
          }
          if (handle !== 'collision-from') {
            item.to = [tidy((positions[1] as Vec2)[0] + dx), tidy((positions[1] as Vec2)[1] + dy)];
          }
        }
        break;
      }
      case 'model': {
        const item = stage.scene.models?.find((value) => value.id === target.id);
        if (item && handle === 'model-size') {
          item.size = [
            Math.max(0, tidy(values[0] + dx)),
            Math.max(0, tidy(values[1] + dy)),
            values[2],
          ];
        } else if (item && positions[0]) item.position = move3(positions[0] as Vec3);
        break;
      }
      case 'pointLight': {
        const item = stage.scene.effects?.pointLights?.find((value) => value.id === target.id);
        const source = item?.emissionSource;
        if (
          source &&
          handle === 'source-offset' &&
          positions[0] &&
          dragRef.current.sourceModel === source.model
        ) {
          const model = stage.scene.models?.find(
            (value) => value.id.trim() === source.model.trim()
          );
          const transform = model && sourceTransform(model);
          if (transform) {
            const start = positions[0] as Vec3;
            const angle = preview.rotations.get(model!.id) ?? 0;
            const c = Math.cos(angle),
              s = Math.sin(angle);
            source.localPosition = transform
              .inverse([start[0] + c * dx + s * dy, start[1] - s * dx + c * dy, start[2]])
              .map(tidy) as Vec3;
          }
        } else if (item && handle === 'light-range')
          item.range = Math.max(0.0001, tidy(values[0] + dx / 0.12));
        else if (item && handle === 'move' && !source && positions[0])
          item.position = move3(positions[0] as Vec3);
        break;
      }
      case 'fogVolume': {
        const item = stage.scene.effects?.fogVolumes?.find((value) => value.id === target.id);
        if (item && handle === 'fog-radius') item.radius = Math.max(0, tidy(values[0] + dx));
        else if (item && positions[0]) item.position = move3(positions[0] as Vec3);
        break;
      }
      case 'particleEmitter': {
        const item = stage.scene.effects?.particleEmitters?.find((value) => value.id === target.id);
        if (item && handle === 'emitter-size') {
          item.size = [
            Math.max(0, tidy(values[0] + dx)),
            Math.max(0, tidy(values[1] + dy)),
            values[2],
          ];
        } else if (item && positions[0]) item.position = move3(positions[0] as Vec3);
        break;
      }
    }
  };

  const beginObjectDrag = (
    event: React.PointerEvent,
    target: StageSelection,
    handle: DragHandle = 'move',
    values: number[] = []
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    onBeginEdit?.();
    onSelect(target);
    if (
      target.kind === 'pointLight' &&
      handle === 'move' &&
      stage.scene.effects?.pointLights?.find((light) => light.id === target.id)?.emissionSource
    )
      return;
    const start = worldAt(event.clientX, event.clientY);
    const positions = snapshotPositions(target);
    const depth = positions[0]?.[2] ?? 0;
    dragRef.current = {
      mode: 'object',
      startX: start.x,
      startY: start.y,
      camera,
      selection: target,
      positions,
      closer: (viewAt(view, depth) ?? view).scale / camera.scale,
      handle,
      values,
      sourceModel:
        target.kind === 'pointLight'
          ? stage.scene.effects?.pointLights?.find((light) => light.id === target.id)
              ?.emissionSource?.model
          : undefined,
    };
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button === 0) {
      const bounds = event.currentTarget.getBoundingClientRect();
      const key = pickRef.current?.(event.clientX - bounds.left, event.clientY - bounds.top) ?? '';
      const [kind] = key.split('/', 1);
      const id = key.slice(kind.length + 1);
      if (!key) onSelect({ kind: 'stage' });
      else if (kind !== 'model') onSelect({ kind: 'collision', id });
      else {
        const model = stage.scene.models!.find((item) => item.id.trim() === id)!;
        // Models cover most of the view, so only one that is already selected moves.
        if (selected(selection, 'model', model.id))
          beginObjectDrag(event, { kind: 'model', id: model.id });
        else onSelect({ kind: 'model', id: model.id });
      }
    }
    if (event.button !== 1 && event.button !== 2) return;
    dragRef.current = {
      mode: 'pan',
      startX: event.clientX,
      startY: event.clientY,
      camera,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (drag.mode === 'pan') {
      onCameraChange({
        x: drag.camera.x + ((event.clientX - drag.startX) * 2) / Math.max(size.w, 1),
        y: drag.camera.y + ((event.clientY - drag.startY) * 2) / Math.max(size.h, 1),
      });
    } else if (drag.mode === 'object' && drag.selection && drag.positions) {
      const current = worldAt(event.clientX, event.clientY);
      const step = event.altKey ? FINE_STEP : 1;
      const handle = drag.handle ?? 'move';
      const [unitX, unitY] = dragUnits(drag.selection, handle).map(
        (unit) => unit * (drag.closer ?? 1)
      );
      const dx = snapTo((current.x - drag.startX) / unitX, step);
      const dy = snapTo((current.y - drag.startY) / unitY, step);
      const [lastX, lastY] = drag.moved ?? [0, 0];
      if (dx === lastX && dy === lastY) return;
      drag.moved = [dx, dy];
      moveSelection(drag.selection, drag.positions, dx, dy, handle, drag.values ?? []);
      onChange();
    }
  };

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    dragRef.current.mode = 'none';
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };

  useWheelZoom(svgRef, camera, onCameraChange, ZOOM_LIMITS);

  const blast = resolveBlastBounds(stage);
  const authoredBlast = authoredBlastBounds(stage);
  const at = (point: Vec2) => {
    const [x, y] = stagePointToWorld(stage, point);
    return { x: toX(x), y: toY(y) };
  };

  return (
    <div className="stageCanvas" ref={containerRef}>
      {source && models.length > 0 && (
        <ModelLayer
          {...view}
          models={models}
          lighting={settings.stageLight ? lighting : null}
          pickRef={pickRef}
          onUnavailable={onUnavailable}
        />
      )}
      <svg
        ref={svgRef}
        role="img"
        aria-label="Stage scene editor"
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <defs>
          <pattern
            id="stage-grid"
            width={50 * camera.scale}
            height={50 * camera.scale}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${50 * camera.scale} 0 L 0 0 0 ${50 * camera.scale}`}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="1"
              strokeOpacity="0.12"
            />
          </pattern>
        </defs>
        {showGrid && <rect width="100%" height="100%" fill="url(#stage-grid)" />}
        <line x1={0} y1={originY} x2={size.w} y2={originY} stroke="rgba(255,255,255,.16)" />
        <line x1={originX} y1={0} x2={originX} y2={size.h} stroke="rgba(255,255,255,.16)" />
        {blast && (
          <rect
            className="stageBlast"
            x={toX(blast.left)}
            y={toY(blast.top)}
            width={Math.max(0, blast.right - blast.left) * camera.scale}
            height={Math.max(0, blast.bottom - blast.top) * camera.scale}
          />
        )}
        {authoredBlast && selection.kind === 'stage' && (
          <g>
            {(
              [
                ['left', stage.blastLeft!],
                ['top', stage.blastTop!],
                ['right', stage.blastRight!],
                ['bottom', stage.blastBottom!],
              ] as const
            ).map(([side, value]) => {
              const { left, top, right, bottom } = authoredBlast;
              const vertical = side === 'left' || side === 'right';
              return (
                <circle
                  key={side}
                  cx={toX(vertical ? authoredBlast[side] : (left + right) / 2)}
                  cy={toY(vertical ? (top + bottom) / 2 : authoredBlast[side])}
                  r={6}
                  className="stageResizeHandle"
                  onPointerDown={(event) =>
                    beginObjectDrag(event, { kind: 'stage' }, `blast-${side}`, [value])
                  }
                />
              );
            })}
          </g>
        )}
        {(stage.scene.models ?? []).map((model) => {
          const position =
            preview.models.get(model.id) ?? modelPositionToWorld(model.position ?? [0, 0, 0]);
          const dimensions = modelHalfExtents(model);
          const { size } = model;
          const active = selected(selection, 'model', model.id);
          const at = atDepth(position[2]);
          if (!at) return null;
          const { toX, toY, scale } = at;
          const mesh = drawn.get(`model/${model.id.trim()}`);
          const emissions = (
            stageMaterialSlots(stage, model).length ? stageMaterialSlots(stage, model) : ['']
          ).map(
            (slot) =>
              preview.materials.get(model.id)?.get(slot.trim()) ??
              stageAuthoredEmission(stage, model, slot)
          );
          const emission = emissions.sort(
            (a, b) =>
              Math.max(...b.emissive) * b.emissiveStrength -
              Math.max(...a.emissive) * a.emissiveStrength
          )[0];
          const emitting = Math.max(...emission.emissive) * emission.emissiveStrength > 0;
          const swatch = emitting
            ? emissionSwatch(emission.emissive, emission.emissiveStrength)
            : 'var(--accent)';
          return (
            <g
              key={model.id}
              className={`stageModel ${active ? 'active' : ''}`}
              data-model={model.id}
              data-emission-strength={emission.emissiveStrength}
              onPointerDown={(event) => beginObjectDrag(event, { kind: 'model', id: model.id })}
            >
              {mesh && active && (
                <rect
                  className="stageModelBounds"
                  {...screenBounds(view, mesh.part, mesh.matrix)}
                />
              )}
              {!mesh && (
                <rect
                  transform={
                    preview.rotations.has(model.id)
                      ? `rotate(${(preview.rotations.get(model.id)! * 180) / Math.PI} ${toX(position[0])} ${toY(position[1])})`
                      : undefined
                  }
                  x={toX(position[0] - dimensions[0])}
                  y={toY(position[1] - dimensions[1])}
                  width={Math.max(8, dimensions[0] * 2 * scale)}
                  height={Math.max(8, dimensions[1] * 2 * scale)}
                  fill={swatch}
                  fillOpacity={
                    emitting
                      ? Math.min(
                          0.85,
                          0.18 +
                            Math.log2(
                              1 + Math.max(...emission.emissive) * emission.emissiveStrength
                            ) *
                              0.12
                        )
                      : active
                        ? 0.3
                        : 0.1
                  }
                  stroke={swatch}
                  strokeOpacity={active ? 1 : 0.45}
                />
              )}
              <text x={toX(position[0]) + 5} y={toY(position[1]) - 6} className="stageObjectLabel">
                {model.id}
                {!mesh && !model.primitive ? ' · imported mesh proxy' : ''}
                {emitting ? ` · emission ×${Number(emission.emissiveStrength.toFixed(2))}` : ''}
              </text>
              {active && size && (
                <rect
                  x={toX(position[0] + dimensions[0]) - 5}
                  y={toY(position[1] + dimensions[1]) - 5}
                  width={10}
                  height={10}
                  className="stageResizeHandle"
                  onPointerDown={(event) =>
                    beginObjectDrag(event, { kind: 'model', id: model.id }, 'model-size', [
                      Math.abs(size[0]),
                      Math.abs(size[1]),
                      Math.abs(size[2]),
                    ])
                  }
                />
              )}
            </g>
          );
        })}
        {(stage.scene.windZones ?? []).map(({ id, from, to, wind }) => {
          const target = { kind: 'windZone' as const, id };
          const active = selected(selection, target.kind, id);
          const a = at(from),
            b = at(to);
          const [sx, sy] = stageUnits(stage);
          const angle =
            (Math.atan2(wind[1] * Math.sign(sy), wind[0] * Math.sign(sx)) * 180) / Math.PI;
          const color = active ? 'var(--accent-warm)' : '#67d8dc';
          return (
            <g
              key={id}
              data-wind-zone={id}
              stroke={color}
              fill={color}
              onPointerDown={(event) => beginObjectDrag(event, target)}
            >
              <title>{id + ' · wind ' + wind.join(', ')}</title>
              <rect
                x={Math.min(a.x, b.x)}
                y={Math.min(a.y, b.y)}
                width={Math.abs(a.x - b.x)}
                height={Math.abs(a.y - b.y)}
                fillOpacity={active ? 0.18 : 0.06}
                strokeWidth={active ? 2 : 1}
                strokeDasharray="5 4"
              />
              {Math.hypot(...wind) > 0 && (
                <path
                  transform={
                    'translate(' +
                    (a.x + b.x) / 2 +
                    ' ' +
                    (a.y + b.y) / 2 +
                    ') rotate(' +
                    angle +
                    ')'
                  }
                  d="M -12 0 H 12 M 5 -6 L 12 0 L 5 6"
                  strokeWidth="2"
                  fill="none"
                />
              )}
              {[a, b].map((corner, i) => (
                <circle
                  key={i}
                  cx={corner.x}
                  cy={corner.y}
                  r={active ? 6 : 3}
                  className="stageResizeHandle"
                  onPointerDown={(event) =>
                    beginObjectDrag(event, target, i ? 'collision-to' : 'collision-from')
                  }
                />
              ))}
            </g>
          );
        })}
        {(stage.scene.collision ?? []).map((collision) => {
          const previewCollision = preview.collision.get(collision.id);
          const from = previewCollision?.from ?? stagePointToWorld(stage, collision.from);
          const to = previewCollision?.to ?? stagePointToWorld(stage, collision.to);
          const mirrored = mirroredCollision(stage, collision);
          const [mirrorFrom, mirrorTo] = mirrored ? [at(mirrored.from), at(mirrored.to)] : [];
          const active = selected(selection, 'collision', collision.id);
          return (
            <g
              key={collision.id}
              data-collision={collision.id}
              onPointerDown={(event) =>
                beginObjectDrag(event, { kind: 'collision', id: collision.id })
              }
            >
              {mirrorFrom && mirrorTo && (
                <line
                  className="stageMirror"
                  x1={mirrorFrom.x}
                  y1={mirrorFrom.y}
                  x2={mirrorTo.x}
                  y2={mirrorTo.y}
                />
              )}
              <line
                x1={toX(from[0])}
                y1={toY(from[1])}
                x2={toX(to[0])}
                y2={toY(to[1])}
                stroke={active ? 'var(--accent-warm)' : 'var(--fg)'}
                strokeWidth={active ? 5 : 3}
                onPointerDown={(event) =>
                  beginObjectDrag(event, { kind: 'collision', id: collision.id })
                }
              />
              <circle
                cx={toX(from[0])}
                cy={toY(from[1])}
                r={active ? 6 : 4}
                fill="var(--accent-warm)"
                className="stageResizeHandle"
                onPointerDown={(event) =>
                  beginObjectDrag(event, { kind: 'collision', id: collision.id }, 'collision-from')
                }
              />
              <circle
                cx={toX(to[0])}
                cy={toY(to[1])}
                r={active ? 6 : 4}
                fill="var(--accent-warm)"
                className="stageResizeHandle"
                onPointerDown={(event) =>
                  beginObjectDrag(event, { kind: 'collision', id: collision.id }, 'collision-to')
                }
              />
            </g>
          );
        })}
        {(stage.scene.effects?.fogVolumes ?? []).map((volume) => {
          const position = volume.position ?? [0, 0, 0];
          const active = selected(selection, 'fogVolume', volume.id);
          const radius = volume.radius ?? 50;
          const at = atDepth(position[2]);
          if (!at) return null;
          const { toX, toY, scale } = at;
          return (
            <g key={volume.id}>
              <circle
                cx={toX(position[0])}
                cy={toY(position[1])}
                r={Math.max(6, radius * scale)}
                fill="var(--accent-warm)"
                fillOpacity={active ? 0.2 : source ? 0 : 0.08}
                stroke="var(--accent-warm)"
                strokeOpacity={active ? 1 : 0.45}
                pointerEvents="stroke"
                onPointerDown={(event) =>
                  beginObjectDrag(event, { kind: 'fogVolume', id: volume.id })
                }
              />
              {active && (
                <circle
                  cx={toX(position[0] + radius)}
                  cy={toY(position[1])}
                  r={6}
                  className="stageResizeHandle"
                  onPointerDown={(event) =>
                    beginObjectDrag(event, { kind: 'fogVolume', id: volume.id }, 'fog-radius', [
                      radius,
                    ])
                  }
                />
              )}
            </g>
          );
        })}
        {(stage.scene.effects?.particleEmitters ?? []).map((emitter) => {
          const position = emitter.position ?? [0, 0, 0];
          const dimensions = emitter.size ?? [20, 20, 20];
          const active = selected(selection, 'particleEmitter', emitter.id);
          const at = atDepth(position[2]);
          if (!at) return null;
          const { toX, toY, scale } = at;
          const common = {
            fill: 'var(--hit)',
            fillOpacity: active ? 0.2 : source ? 0 : 0.08,
            stroke: 'var(--hit)',
            strokeOpacity: active ? 1 : 0.5,
            pointerEvents: 'stroke' as const,
            onPointerDown: (event: React.PointerEvent) =>
              beginObjectDrag(event, { kind: 'particleEmitter', id: emitter.id }),
          };
          return (
            <g key={emitter.id}>
              {emitter.shape === 'ellipsoid' ? (
                <ellipse
                  cx={toX(position[0])}
                  cy={toY(position[1])}
                  rx={Math.max(6, dimensions[0] * scale)}
                  ry={Math.max(6, dimensions[1] * scale)}
                  {...common}
                />
              ) : (
                <rect
                  x={toX(position[0] - dimensions[0])}
                  y={toY(position[1] - dimensions[1])}
                  width={Math.max(8, dimensions[0] * 2 * scale)}
                  height={Math.max(8, dimensions[1] * 2 * scale)}
                  {...common}
                />
              )}
              {active && (
                <rect
                  x={toX(position[0] + dimensions[0]) - 5}
                  y={toY(position[1] + dimensions[1]) - 5}
                  width={10}
                  height={10}
                  className="stageResizeHandle"
                  onPointerDown={(event) =>
                    beginObjectDrag(
                      event,
                      { kind: 'particleEmitter', id: emitter.id },
                      'emitter-size',
                      [...dimensions]
                    )
                  }
                />
              )}
            </g>
          );
        })}
        {(stage.scene.effects?.pointLights ?? []).map((light) => {
          const source = light.emissionSource;
          const model =
            source && stage.scene.models?.find((item) => item.id.trim() === source.model.trim());
          const transform = model && sourceTransform(model);
          const world = transform?.forward(source?.localPosition ?? [0, 0, 0]);
          const base = model && modelPositionToWorld(model.position ?? [0, 0, 0]);
          const animated = model && preview.models.get(model.id);
          const angle = (model && preview.rotations.get(model.id)) ?? 0;
          const c = Math.cos(angle),
            s = Math.sin(angle);
          const dx = world && base ? world[0] - base[0] : 0;
          const dy = world && base ? world[1] - base[1] : 0;
          const position = source
            ? world && base
              ? [
                  (animated ?? base)[0] + c * dx - s * dy,
                  (animated ?? base)[1] + s * dx + c * dy,
                  world[2],
                ]
              : (animated ?? base)
            : (light.position ?? [0, 0, 0]);
          const at = position && atDepth(position[2]);
          if (!at) return null;
          const { toX, toY, scale } = at;
          const emission =
            model && source
              ? (preview.materials.get(model.id)?.get(source.materialSlot.trim()) ??
                stageAuthoredEmission(stage, model, source.materialSlot))
              : undefined;
          const color = emission
            ? emissionSwatch(emission.emissive, emission.emissiveStrength)
            : emissionSwatch(light.color ?? [1, 1, 1], 1);
          const energy =
            (light.intensity ?? 1) *
            (emission ? emission.emissiveStrength * Math.max(...emission.emissive) : 1);
          // Without models this stands in for the light, so it has to be seen.
          const opacity =
            Math.min(0.4, 0.04 + Math.log2(1 + Math.max(0, energy)) * 0.025) * (source ? 0.4 : 1);
          const active = selected(selection, 'pointLight', light.id);
          const displayRadius = Math.max(10, Math.min(80, (light.range ?? 100) * scale * 0.12));
          return (
            <g
              key={light.id}
              className={`stageLight ${active ? 'active' : ''}`}
              data-light={light.id}
              data-source-proxy={!!source && !transform}
              onPointerDown={(event) =>
                source && !transform
                  ? (event.stopPropagation(), onSelect({ kind: 'pointLight', id: light.id }))
                  : beginObjectDrag(
                      event,
                      { kind: 'pointLight', id: light.id },
                      source ? 'source-offset' : 'move'
                    )
              }
            >
              <circle
                cx={toX(position[0])}
                cy={toY(position[1])}
                r={displayRadius}
                fill={color}
                fillOpacity={opacity}
                stroke={color}
                strokeDasharray={source && !transform ? '4 4' : undefined}
                strokeOpacity={active ? 1 : 0.45}
                pointerEvents="stroke"
              />
              <circle
                cx={toX(position[0])}
                cy={toY(position[1])}
                r={5}
                fill={color}
                stroke="var(--accent-warm)"
                aria-label={source ? `Attached offset for ${light.id}` : `Light ${light.id}`}
              />
              <title>
                {source
                  ? `${light.id}: ${source.model} / ${source.materialSlot}. ${transform ? 'Attached local-offset handle' : 'Attachment proxy at model origin; exact mesh transform unavailable'}`
                  : light.id}
              </title>
              {source && (
                <text
                  x={toX(position[0]) + 9}
                  y={toY(position[1]) + 13}
                  className="stageObjectLabel"
                  pointerEvents="none"
                >
                  {transform ? 'attached offset' : 'attachment proxy'}
                </text>
              )}
              {active && (
                <circle
                  cx={toX(position[0]) + displayRadius}
                  cy={toY(position[1])}
                  r={6}
                  className="stageResizeHandle"
                  onPointerDown={(event) =>
                    beginObjectDrag(event, { kind: 'pointLight', id: light.id }, 'light-range', [
                      light.range ?? 100,
                    ])
                  }
                />
              )}
            </g>
          );
        })}
        {stage.anchors.map((anchor, index) => (
          <text
            key={`anchor-${index}`}
            {...at([anchor.x, anchor.y])}
            className="stageAnchorMarker"
            pointerEvents="all"
            onPointerDown={(event) =>
              beginObjectDrag(event, { kind: 'stage' }, 'anchor-position', [
                index,
                anchor.x,
                anchor.y,
              ])
            }
          >
            ◇
          </text>
        ))}
        {stage.entrances.map((entrance, index) => (
          <text
            key={`entrance-${index}`}
            {...at([entrance.x, entrance.y])}
            className="stageEntranceMarker"
            pointerEvents="all"
            onPointerDown={(event) =>
              beginObjectDrag(event, { kind: 'stage' }, 'entrance-position', [
                index,
                entrance.x,
                entrance.y,
              ])
            }
          >
            {entrance.face ? '▷' : '◁'}
          </text>
        ))}
        {stage.spawns.map((spawn, index) => (
          <text
            key={`spawn-${index}`}
            {...at([spawn.x, spawn.y])}
            className="stageSpawnMarker"
            pointerEvents="all"
            onPointerDown={(event) =>
              beginObjectDrag(event, { kind: 'stage' }, 'spawn-position', [index, spawn.x, spawn.y])
            }
          >
            {spawn.face ? '▶' : '◀'}
          </text>
        ))}
      </svg>
      <div className="stageViewerLegend">
        {models.length > 0
          ? 'Imported meshes · preview lighting'
          : settings.models && !canDraw
            ? 'WebGL unavailable · showing the authoring overlay'
            : 'SVG authoring overlay · no PBR shading or bloom'}
      </div>
    </div>
  );
};
