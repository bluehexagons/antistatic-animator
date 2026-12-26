import React, { useState } from 'react';
import { NumberInput } from './NumberInput';
import { PropertiesEditor, type Obj } from './PropertiesEditor';
import type {
  StageWindZone,
  StageCollision,
  StageCollisionFlag,
  StageDocument,
  StagePointLight,
  StageModel,
  StageSelection,
  StageSpawn,
  CameraAnchor,
  Vec2,
  Vec3,
  Vec4,
} from '../stage/types';
import type { StageIssue } from '../stage/document';
import { renameStageSceneItem } from '../stage/document';
import { resolveBlastBounds } from '../stage/blast';
import { stageUnits } from '../stage/view';
import { tidy } from './keyboard';
import {
  BloomControls,
  MaterialEmissionControls,
  SourceLightControls,
} from './stage/EmissionControls';
import { CollisionInteractions } from './stage/CollisionInteractions';

interface StageInspectorProps {
  stage: StageDocument;
  selection: StageSelection;
  issues: StageIssue[];
  onSelectionChange: (selection: StageSelection) => void;
  onChange: () => void;
}

const Section: React.FC<{ title: string; count?: string | number; children: React.ReactNode }> = ({
  title,
  count,
  children,
}) => (
  <div className="section">
    <div className="sectionHeader">
      {title}
      {count !== undefined && <span className="sectionCount">{count}</span>}
    </div>
    <div className="sectionBody">{children}</div>
  </div>
);

const VectorEditor: React.FC<{
  label: string;
  value: Vec2 | Vec3 | Vec4;
  onChange: (value: number[]) => void;
}> = ({ label, value, onChange }) => (
  <div className="stageVectorRow">
    <label>{label}</label>
    <div>
      {value.map((component, index) => (
        <NumberInput
          key={index}
          value={component}
          aria-label={`${label} ${'xyzw'[index]}`}
          onChange={(changed) => onChange(value.map((old, i) => (i === index ? changed : old)))}
        />
      ))}
    </div>
  </div>
);

const axisFlags: StageCollisionFlag[] = ['top', 'bottom', 'left', 'right'];
const optionFlags: StageCollisionFlag[] = [
  'solid',
  'blastZone',
  'leftGrabbable',
  'rightGrabbable',
  'symmetric',
  'asymmetric',
  'grounded',
  'skip',
];

const CollisionFlags: React.FC<{ collision: StageCollision; onChange: () => void }> = ({
  collision,
  onChange,
}) => {
  const toggle = (flag: StageCollisionFlag, enabled: boolean) => {
    const flags = new Set(collision.flags);
    if (axisFlags.includes(flag) && enabled) axisFlags.forEach((axis) => flags.delete(axis));
    if (enabled) flags.add(flag);
    else flags.delete(flag);
    collision.flags = [...flags];
    onChange();
  };
  return (
    <div className="stageFlagGrid">
      {[...axisFlags, ...optionFlags].map((flag) => (
        <label key={flag}>
          <input
            type="checkbox"
            checked={collision.flags.includes(flag)}
            onChange={(event) => toggle(flag, event.target.checked)}
          />
          {flag}
        </label>
      ))}
    </div>
  );
};

const StagePointList: React.FC<{
  label: string;
  items: StageSpawn[] | CameraAnchor[];
  kind: 'spawn' | 'anchor';
  onChange: () => void;
}> = ({ label, items, kind, onChange }) => (
  <Section title={label} count={items.length}>
    <div className="stagePointList">
      {items.map((item, index) => (
        <div className="stagePointRow" key={index}>
          <span>#{index + 1}</span>
          {(['x', 'y'] as const).map((axis) => (
            <label key={axis}>
              {axis}
              <NumberInput
                value={item[axis]}
                onChange={(value) => {
                  item[axis] = value;
                  onChange();
                }}
              />
            </label>
          ))}
          {kind === 'anchor' ? (
            <label>
              weight
              <NumberInput
                min={0}
                value={(item as CameraAnchor).weight}
                onChange={(value) => {
                  (item as CameraAnchor).weight = value;
                  onChange();
                }}
              />
            </label>
          ) : (
            <label className="stagePointFace">
              <input
                type="checkbox"
                checked={(item as StageSpawn).face}
                onChange={(event) => {
                  (item as StageSpawn).face = event.target.checked;
                  onChange();
                }}
              />
              face right
            </label>
          )}
          <button
            className="miniAction danger"
            title={`Delete ${label.toLowerCase()} ${index + 1}`}
            onClick={() => {
              items.splice(index, 1);
              onChange();
            }}
          >
            ×
          </button>
        </div>
      ))}
      <button
        className="btn ghost"
        onClick={() => {
          if (kind === 'anchor') (items as CameraAnchor[]).push({ x: 0, y: 0, weight: 1 });
          else (items as StageSpawn[]).push({ x: 0, y: 0, face: true });
          onChange();
        }}
      >
        + {label.toLowerCase().replace(/s$/, '')}
      </button>
    </div>
  </Section>
);

const BlastBoundsEditor: React.FC<{ stage: StageDocument; onChange: () => void }> = ({
  stage,
  onChange,
}) => {
  const fields = [
    ['left', 'blastLeft'],
    ['top', 'blastTop'],
    ['right', 'blastRight'],
    ['bottom', 'blastBottom'],
  ] as const;
  const [unitX, unitY] = stageUnits(stage);
  const resolved = resolveBlastBounds(stage);
  const inGame =
    resolved &&
    fields
      .map(([label, key]) => {
        const value = tidy(
          resolved[label] / (label === 'left' || label === 'right' ? unitX : unitY)
        );
        return value === stage[key] ? '' : `${label} ${value}`;
      })
      .filter(Boolean)
      .join(', ');
  return (
    <Section title="Blast bounds">
      <div className="stageBoundsGrid">
        {fields.map(([label, key]) => (
          <label key={key}>
            {label}
            <NumberInput
              value={stage[key]}
              placeholder="unset"
              onChange={(value) => {
                stage[key] = value;
                onChange();
              }}
              onClear={() => {
                delete stage[key];
                onChange();
              }}
            />
          </label>
        ))}
      </div>
      {inGame && (
        <div className="stageHint">
          Collision marked blastZone widens these. The game uses {inGame}.
        </div>
      )}
      <div className="stageBoundsActions">
        <button
          className="btn ghost"
          onClick={() => {
            const scaleX = stage.scaleX ?? 1;
            const scaleY = stage.scaleY ?? 1;
            stage.blastLeft = -590 / scaleX;
            stage.blastTop = -730 / scaleY;
            stage.blastRight = 590 / scaleX;
            stage.blastBottom = 425 / scaleY;
            onChange();
          }}
        >
          Set common bounds
        </button>
        <button
          className="btn ghost"
          onClick={() => {
            delete stage.blastLeft;
            delete stage.blastTop;
            delete stage.blastRight;
            delete stage.blastBottom;
            onChange();
          }}
        >
          Clear
        </button>
      </div>
    </Section>
  );
};

export const StageInspector: React.FC<StageInspectorProps> = ({
  stage,
  selection,
  issues,
  onSelectionChange,
  onChange,
}) => {
  const [, refresh] = useState(0);
  const changed = () => {
    if (selection.kind === 'pointLight') {
      const light = stage.scene.effects?.pointLights?.find((item) => item.id === selection.id);
      if (light?.emissionSource) {
        delete light.position;
        delete light.color;
      }
    }
    refresh((value) => value + 1);
    onChange();
  };
  const selectedObject = (() => {
    switch (selection.kind) {
      case 'model':
        return stage.scene.models?.find((item) => item.id === selection.id);
      case 'collision':
        return stage.scene.collision?.find((item) => item.id === selection.id);
      case 'windZone':
        return stage.scene.windZones?.find((item) => item.id === selection.id);
      case 'pointLight':
        return stage.scene.effects?.pointLights?.find((item) => item.id === selection.id);
      case 'fogVolume':
        return stage.scene.effects?.fogVolumes?.find((item) => item.id === selection.id);
      case 'particleEmitter':
        return stage.scene.effects?.particleEmitters?.find((item) => item.id === selection.id);
      case 'animation':
        return stage.scene.animations?.find((item) => item.id === selection.id);
      default:
        return stage;
    }
  })();

  if (!selectedObject) {
    return (
      <aside className="inspector">
        <Section title="Inspector">Selection no longer exists.</Section>
      </aside>
    );
  }

  const record = selectedObject as unknown as Obj;
  const emissionSource =
    selection.kind === 'pointLight'
      ? (selectedObject as StagePointLight).emissionSource
      : undefined;
  const position =
    !emissionSource && 'position' in selectedObject
      ? (selectedObject.position as Vec3 | undefined)
      : undefined;
  const zone = selection.kind === 'windZone' ? (selectedObject as StageWindZone) : null;
  const collision = selection.kind === 'collision' ? (selectedObject as StageCollision) : null;
  const lighting = (stage.lighting ?? {}) as unknown as Obj;
  const collisionModel = (stage.scene.collisionModel ?? {}) as unknown as Obj;
  const collisionPath = collision
    ? `/scene/collision/${stage.scene.collision!.indexOf(collision)}`
    : undefined;
  const selectedIssues = issues.filter(
    (issue) =>
      selection.kind === 'stage' ||
      !selection.id ||
      issue.path.includes(selection.id) ||
      (collisionPath &&
        (issue.path === collisionPath || issue.path.startsWith(`${collisionPath}/`)))
  );

  return (
    <aside className="inspector">
      <Section title="Issues" count={issues.length || 'clean'}>
        {issues.length === 0 ? (
          <div className="stageIssue clean">Stage matches scene schema v2.</div>
        ) : selectedIssues.length === 0 ? (
          <div className="stageIssue clean">No issues for the selected object.</div>
        ) : (
          selectedIssues.map((issue, index) => (
            <div className="stageIssue" key={`${issue.path}:${index}`}>
              <strong>{issue.path}</strong> {issue.message}
            </div>
          ))
        )}
      </Section>
      {selection.kind === 'stage' ? (
        <>
          <Section title="Stage document">
            <PropertiesEditor
              obj={record}
              hideKeys={[
                'scene',
                'lighting',
                'anchors',
                'entrances',
                'spawns',
                'blastLeft',
                'blastTop',
                'blastBottom',
                'blastRight',
              ]}
              suggestions={['kind', 'scaleX', 'scaleY', 'symmetric', 'pivot', 'reverbPreset']}
              onChange={changed}
            />
          </Section>
          <BlastBoundsEditor stage={stage} onChange={changed} />
          <StagePointList
            label="Camera anchors"
            items={stage.anchors}
            kind="anchor"
            onChange={changed}
          />
          <StagePointList
            label="Entrances"
            items={stage.entrances}
            kind="spawn"
            onChange={changed}
          />
          <StagePointList label="Spawns" items={stage.spawns} kind="spawn" onChange={changed} />
          <Section title="Lighting">
            <PropertiesEditor
              obj={lighting}
              hideKeys={['bloom']}
              managedKeys={['bloom']}
              suggestions={[
                'sunDirection',
                'sunColor',
                'sunIntensity',
                'ambientColor',
                'backgroundColor',
                'environmentMap',
                'environmentRotation',
                'fogNear',
                'atmosphere',
                'colorGrading',
              ]}
              onChange={() => {
                stage.lighting = lighting;
                changed();
              }}
            />
          </Section>
          <Section title="Bloom">
            <BloomControls stage={stage} onChange={changed} />
          </Section>
          <Section title="Collision model">
            <PropertiesEditor
              obj={collisionModel}
              suggestions={['depth', 'thickness', 'z', 'castsShadows', 'material']}
              onChange={() => {
                stage.scene.collisionModel = collisionModel;
                changed();
              }}
            />
          </Section>
        </>
      ) : (
        <>
          <Section title={selection.kind} count={selectedIssues.length || undefined}>
            <div className="propRow">
              <label>id</label>
              <input
                key={`${selection.kind}:${selection.id ?? ''}`}
                type="text"
                defaultValue={selection.id}
                onBlur={(event) => {
                  const next = renameStageSceneItem(stage, selection, event.target.value);
                  event.target.value = next.id ?? '';
                  if (next.id === selection.id) return;
                  // Report the edit first: undo restores the selection held before it.
                  changed();
                  onSelectionChange(next);
                }}
              />
            </div>
            {position && (
              <>
                <VectorEditor
                  label="position"
                  value={position}
                  onChange={(value) => {
                    (selectedObject as { position?: Vec3 }).position = value as Vec3;
                    changed();
                  }}
                />
                {selection.kind === 'model' && (
                  <div className="stageIssue clean">
                    Model positions use Y-up; collision and spawn positions use Y-down.
                  </div>
                )}
              </>
            )}
            {zone && (
              <>
                {(['from', 'to', 'wind'] as const).map((key) => (
                  <VectorEditor
                    key={key}
                    label={key}
                    value={zone[key]}
                    onChange={(value) => {
                      zone[key] = value as Vec2;
                      changed();
                    }}
                  />
                ))}
                <p className="stageHint">
                  Corners use stage units. Wind uses world units with positive Y down. Negative
                  stage scales flip direction.
                </p>
              </>
            )}
            {collision && (
              <>
                <VectorEditor
                  label="from"
                  value={collision.from}
                  onChange={(value) => {
                    collision.from = value as Vec2;
                    changed();
                  }}
                />
                <VectorEditor
                  label="to"
                  value={collision.to}
                  onChange={(value) => {
                    collision.to = value as Vec2;
                    changed();
                  }}
                />
                <CollisionFlags collision={collision} onChange={changed} />
                <CollisionInteractions
                  key={collision.id}
                  collision={collision}
                  onChange={changed}
                />
              </>
            )}
            <PropertiesEditor
              obj={record}
              hideKeys={[
                'id',
                'position',
                'from',
                'to',
                'flags',
                ...(zone ? ['wind'] : []),
                'tracks',
                ...(selection.kind === 'model' ? ['material', 'materialSlots'] : []),
                ...(selection.kind === 'pointLight'
                  ? ['emissionSource', 'intensity', 'range', 'sourceRadius']
                  : []),
              ]}
              managedKeys={
                emissionSource
                  ? ['position', 'color', 'emissionSource', 'intensity', 'range', 'sourceRadius']
                  : collision
                    ? ['friction', 'hazard']
                    : selection.kind === 'model'
                      ? ['material', 'materialSlots']
                      : selection.kind === 'pointLight'
                        ? ['emissionSource', 'intensity', 'range', 'sourceRadius']
                        : undefined
              }
              onChange={changed}
            />
          </Section>
          {selection.kind === 'model' && (
            <Section title="Emission">
              <MaterialEmissionControls
                key={selection.id}
                stage={stage}
                model={selectedObject as StageModel}
                onChange={changed}
              />
            </Section>
          )}
          {selection.kind === 'pointLight' && (
            <Section title="Light">
              <SourceLightControls
                key={selection.id}
                stage={stage}
                light={selectedObject as StagePointLight}
                onChange={changed}
              />
            </Section>
          )}
          {selection.kind === 'animation' && (
            <Section title="Tracks" count={(selectedObject as { tracks: unknown[] }).tracks.length}>
              <div className="stageIssue clean">
                Edit animation tracks and keyframes in the timeline.
              </div>
            </Section>
          )}
        </>
      )}
    </aside>
  );
};
