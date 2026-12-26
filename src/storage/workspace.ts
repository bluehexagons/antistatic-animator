import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
export function workspace(root: string) {
  const files = new Map<string, string>();
  const paths = new Map<string, string>();
  for (const [prefix, folder] of [
    ['', 'app/characters/data'],
    ['stages/', 'app/assets/stages'],
  ]) {
    const directory = join(root, folder);
    if (!existsSync(directory)) continue;
    if (realpathSync(directory) !== directory)
      throw new Error('Refusing linked data directory ' + folder);
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name, 'en')
    )) {
      if (!/\.jsonc?$/i.test(entry.name)) continue;
      if (!entry.isFile()) throw new Error('Expected a regular file at ' + entry.name);
      const file = prefix + entry.name;
      const path = join(directory, entry.name);
      paths.set(file, path);
      files.set(file, readFileSync(path, 'utf8'));
    }
  }
  if (!files.size) throw new Error('No character or stage data under ' + root);
  return { files, paths };
}
