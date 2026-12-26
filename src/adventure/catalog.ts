import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { initializer, parseRegistry, registryNames } from '../registry-source';
import { soundCatalog } from '../runtime/sounds';
import { MODEL_FILE_RE } from '../storage/types';
import { objectNames } from '../models/object-names';
import type { Catalog } from './data';

export function regular(file: string) {
  if (realpathSync(file) !== file || !statSync(file).isFile())
    throw Error('Expected a regular project file ' + file);
  return file;
}

// Installed copies can lack TypeScript sources. Never execute code from a selected checkout.
function registry(dir: string, file: string, ...fields: string[]) {
  const path = join(dir, file);
  if (!existsSync(path)) return [];
  const statements = parseRegistry(file, readFileSync(regular(path), 'utf8'));
  return fields.map((field) => {
    const names = registryNames(initializer(statements, field));
    if (!names) throw Error('Cannot read ' + field + ' from ' + file);
    return names;
  });
}

// Index the base OBJ sources. The high-detail manifest only covers some models.
const cache = new Map<string, { stamp: string; names: string[] }>();
function modelNames(dir: string) {
  if (!existsSync(dir)) return;
  if (realpathSync(dir) !== dir) throw Error('Expected a local models directory');
  const models = new Set(['PrimitiveBox', 'PrimitiveSmoothSphere', 'PrimitiveSmoothSphere-32x16']);
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.obj') || !MODEL_FILE_RE.test(file)) continue;
    const path = regular(join(dir, file));
    const stat = statSync(path);
    const stamp = [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('/');
    if (cache.get(path)?.stamp !== stamp) {
      const names = objectNames(readFileSync(path, 'utf8'));
      cache.set(path, { stamp, names: names.length ? names : [file] });
    }
    for (const name of cache.get(path)!.names) models.add(name);
  }
  return [...models].sort();
}

export function catalog(root: string): Catalog {
  const app = join(realpathSync(root), 'app');
  const src = join(app, 'src/game');
  const [fighter] = registry(src, 'characters.ts', 'characters');
  const [item, projectile] = registry(src, 'item-definitions.ts', 'itemNames', 'shotNames');
  const [npc] = registry(src, 'npc-definitions.ts', 'npcNames');
  return {
    fighter,
    item,
    projectile,
    npc,
    sounds: existsSync(join(app, 'assets/audio/sfx.jsonc')) ? soundCatalog(root).names : undefined,
    models: modelNames(join(app, 'assets/models')),
  };
}
