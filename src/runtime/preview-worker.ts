import { interpolatedPose } from '../animator/operations/interpolate';
import { makePreviewData } from '../../scripts/preview-data.mjs';

try {
  const game = process.argv[2];
  if (!game) throw new Error('No game folder selected');
  const data = await makePreviewData(game, interpolatedPose);
  if (!data.entities.length)
    throw new Error('No item or NPC data found in this version of the game');
  process.send?.({ catalog: JSON.stringify(data) });
} catch (error) {
  process.send?.({
    error: String((error as Error).message)
      .split('\n')[0]
      .slice(0, 240),
  });
}
