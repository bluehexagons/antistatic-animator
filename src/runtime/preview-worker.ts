import { groundFrames, type GroundRequest } from './ground';
import { loadGameModules } from '../../scripts/preview-game-modules.mjs';
import { interpolatedPose } from '../animator/operations/interpolate';
import { makePreviewData } from '../../scripts/preview-data.mjs';

try {
  const game = process.argv[2];
  if (!game) throw new Error('No game folder selected');
  if (process.argv[3] === 'ground') {
    const request = await new Promise<GroundRequest>((resolve) => process.once('message', resolve));
    const solver = await loadGameModules(game, {
      modules: ['game/ground-support', 'game/character-ik'],
      entry: "export * from 'game/character-ik';",
      known: '{}',
    });
    process.send?.({
      catalog: JSON.stringify(groundFrames(request, solver as Parameters<typeof groundFrames>[1])),
    });
  } else {
    const data = await makePreviewData(game, interpolatedPose);
    if (!data.entities.length)
      throw new Error('No item or NPC data found in this version of the game');
    process.send?.({ catalog: JSON.stringify(data) });
  }
} catch (error) {
  process.send?.({
    error: String((error as Error).message)
      .split('\n')[0]
      .slice(0, 240),
  });
}
