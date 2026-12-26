import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { ModelSource, checkStageAssets } from './models/source';
import { MODEL_MANIFEST } from './storage/types';
import type { Project } from './animator/project';

export async function auditStages(root: string, project: Project, selected?: string[]) {
  const dir = join(root, 'app/assets/models');
  if (!existsSync(dir) || realpathSync(dir) !== dir) return;
  const source = new ModelSource({
    list: async () => readdirSync(dir),
    read: async (name) => {
      if (name !== MODEL_MANIFEST && !/^[^/\\:]+\.(?:mtl|obj)$/i.test(name))
        throw new Error('Invalid asset name');
      const path = join(dir, name);
      if (realpathSync(path) !== path || !lstatSync(path).isFile())
        throw new Error('Expected regular model file');
      return readFileSync(path, 'utf8');
    },
  });
  for (const [file, stage] of project.stages) {
    if (selected && !selected.includes(file)) continue;
    for (const issue of await checkStageAssets(source, stage))
      project.problems.push({ ...issue, file, severity: 'error', keyframe: -1 });
  }
}
