/** Read a checkout's asset and registration declarations without loading its code. */
import { existsSync, readFileSync, readdirSync, realpathSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { initializer, parseRegistry, registryNames } from './registry-source';
import { kindOf, record, type Pair } from './animator/project';

export function audit(root: string, pairs: Pair[]) {
  const cache = new Map<string, string>();
  const read = (path: string) => {
    if (!cache.has(path)) {
      const file = join(root, path);
      if (!existsSync(file)) return '';
      if (realpathSync(file) !== file || !lstatSync(file).isFile())
        throw new Error('Expected a regular file at ' + path);
      cache.set(path, readFileSync(file, 'utf8'));
    }
    return cache.get(path)!;
  };
  const tables = new Map<string, string[]>();
  const entries = (path: string, key: string) => {
    const id = path + '#' + key;
    if (!tables.has(id)) {
      const value = initializer(parseRegistry(path, read(path)), key);
      tables.set(id, registryNames(value) ?? []);
    }
    return tables.get(id)!;
  };
  const catalog = (dir: string, ext: string) => {
    const folder = join(root, dir);
    return existsSync(folder) && realpathSync(folder) === folder
      ? readdirSync(folder)
          .filter((file) => file.endsWith(ext))
          .map((file) => dir + '/' + file)
      : [];
  };
  const models = new Set<string>();
  for (const file of catalog('app/assets/models', '.obj')) {
    for (const m of read(file).matchAll(/^o\s+([^\r\n]+)/gm)) models.add(m[1].trim());
    cache.delete(file);
  }
  const catalogs = catalog('node_modules/@bluehexagons/antistatic-translations', '.ftl');
  return pairs.map(({ body, file }) => {
    const name = body.name;
    const kind = kindOf(body);
    const issues: string[] = [];
    const list =
      kind === 'fighter'
        ? 'characters'
        : kind === 'item'
          ? 'itemNames'
          : kind === 'npc'
            ? 'npcNames'
            : body.projectileKind === 'burst'
              ? 'burstNames'
              : 'shotNames';
    const source =
      'app/src/game/' +
      (kind === 'fighter'
        ? 'characters'
        : kind === 'npc'
          ? 'npc-definitions'
          : 'item-definitions') +
      '.ts';
    if (!entries(source, list).includes(name))
      issues.push('Missing ' + list + ' registration in ' + source);
    if (kind === 'npc' || kind === 'item') {
      if (!entries('app/src/ui/' + kind + '-icons.ts', kind + 'Icons').includes(name))
        issues.push('Missing menu icon');
      if (kind === 'npc' && !entries('app/src/gfx/npc-rendering.ts', 'npcLooks').includes(name))
        issues.push('Missing NPC appearance');
      const label = typeof body.label === 'string' ? body.label : '';
      if (!label) issues.push('Missing translation key');
      else if (!catalogs.length) issues.push('Translation catalogs unavailable');
      else
        for (const path of catalogs)
          if (
            !read(path)
              .split('\n')
              .some((l) => l.startsWith(label + ' ='))
          )
            issues.push('Missing ' + label + ' in ' + path.split('/').at(-1));
    }
    const model = record(body.model);
    const names = [
      model.name,
      ...(Array.isArray(model.parts) ? model.parts : []),
      ...body.hurtbubbles.flatMap((b) => b.prefab?.models?.map((m) => m.name) ?? []),
    ];
    for (const part of new Set(names))
      if (typeof part === 'string' && !models.has(part)) issues.push('Missing model ' + part);
    return { file, name, source, list, issues };
  });
}
