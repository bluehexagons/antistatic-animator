import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StageSceneViewer } from '../app/StageSceneViewer';
import { StageInspector } from '../app/StageInspector';
import {
  addStageSceneItem,
  createStageDocument,
  removeStageSceneItem,
  renameStageSceneItem,
  stageSceneItems,
  validateStageDocument,
} from '../stage/document';
import { evaluateScene, sceneFrame } from '../stage/animation';
import { mirrorMotion } from '../stage/mirror';
import { stageWorldBounds } from '../stage/view';
import { ModelSource, checkStageAssets } from '../models/source';
it('edits wind in stage units and flips its direction with the stage', () => {
  const stage = createStageDocument('Lab');
  stage.scaleX = -3;
  const selection = renameStageSceneItem(stage, addStageSceneItem(stage, 'windZone'), 'gust');
  expect(stageSceneItems(stage).some((i) => i.selection.id === 'gust')).toBe(true);
  stage.scene.windZones![0].from[0] = 1700;
  expect(stageWorldBounds(stage).minX).toBe(-5100);
  const svg = renderToStaticMarkup(
    <StageSceneViewer
      stage={stage}
      selection={selection}
      camera={{ x: 0, y: 0, scale: 1 }}
      onSelect={() => {}}
      onCameraChange={() => {}}
      onChange={() => {}}
      showGrid
    />
  );
  expect(svg).toContain('data-wind-zone="gust"');
  expect(svg).toContain('rotate(180)');
  expect(
    renderToStaticMarkup(
      <StageInspector
        stage={stage}
        selection={selection}
        onSelectionChange={() => {}}
        issues={[]}
        onChange={() => {}}
      />
    )
  ).toContain('Wind uses world units');
  removeStageSceneItem(stage, selection);
  expect(stage.scene.windZones).toEqual([]);
});
it('generates world-space tracks for a mirrored sloping hazard and runs scene autoplay together', () => {
  const stage = createStageDocument('Lab');
  stage.pivot = 5;
  stage.scaleX = 2;
  stage.scaleY = 3;
  stage.scene.collision = [
    {
      id: 'ramp',
      from: [-20, -4],
      to: [-10, -2],
      flags: ['symmetric', 'top', 'leftGrabbable'],
      hazard: { damage: 2, angle: 45 },
    },
  ];
  stage.scene.animations = [
    {
      id: 'lift',
      autoplay: true,
      duration: 11,
      tracks: [
        {
          target: { kind: 'collision', id: 'ramp' },
          keyframes: [
            { time: 0, position: [-40, -12] },
            { time: 10, position: [-30, -6] },
          ],
        },
      ],
    },
  ];
  const track = stage.scene.animations[0].tracks[0];
  mirrorMotion(stage, track)!();
  expect(mirrorMotion(stage, track)).toBeUndefined();
  expect(stage.scene.collision[1]).toMatchObject({
    id: 'ramp-right',
    flags: ['top', 'rightGrabbable', 'asymmetric'],
    hazard: { angle: 135 },
  });
  expect(validateStageDocument(stage)).toEqual([]);
  addStageSceneItem(stage, 'model');
  stage.scene.animations.push({
    id: 'drift',
    autoplay: true,
    tracks: [
      { target: { kind: 'model', id: 'model-0' }, keyframes: [{ time: 0, position: [1, 2, 3] }] },
    ],
  });
  const preview = evaluateScene(stage, 5, 1);
  expect(preview.models.get('model-0')).toEqual([1, -2, 3]);
  expect(preview.collision.get('ramp-right')).toEqual({ from: [35, -3], to: [55, -9] });
});
it('replays repeatable random starts and reflects a ping-pong track at both ends', () => {
  const animation = { id: 'a', duration: 5, loop: true, pingPong: true, tracks: [] };
  expect([3, 4, 5, 8, 9].map((t) => sceneFrame(animation, t, 1))).toEqual([3, 4, 3, 0, 1]);
  const random = { ...animation, randomStart: true };
  const takes = Array.from({ length: 8 }, (_, i) => sceneFrame(random, 0, i));
  expect(new Set(takes).size).toBeGreaterThan(1);
  expect(sceneFrame(random, 0, 4)).toBe(takes[4]);
});
it('validates the resolved procedural material, including replacements and recolors', async () => {
  const source = new ModelSource({
    list: async () => [],
    read: async () => 'newmtl Grain\nprocedural_surface oak\nnewmtl Plain\nKd 1 1 1',
  });
  const stage = createStageDocument('Lab');
  addStageSceneItem(stage, 'model');
  const model = stage.scene.models![0];
  model.material = { name: 'Grain', file: 'test.mtl', opacity: 0.5 };
  expect(await checkStageAssets(source, stage)).toMatchObject([
    { message: expect.stringContaining('oak') },
  ]);
  model.materialSlots = { PrimitiveDefault: { name: 'Plain', file: 'test.mtl', opacity: 0.3 } };
  expect(await checkStageAssets(source, stage)).toEqual([]);
  model.materialSlots.PrimitiveDefault = {
    name: 'Grain',
    file: 'test.mtl',
    recolor: { name: 'ink', rgba: [0, 0, 0, 0.25] },
  };
  expect(await checkStageAssets(source, stage)).toHaveLength(1);
});
