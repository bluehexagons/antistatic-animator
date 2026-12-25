import { statSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';

export interface GameSource {
  root: string;
  kind: 'checkout' | 'installation';
}

const isDirectory = (name: string) =>
  statSync(name, { throwIfNoEntry: false })?.isDirectory() ?? false;

/** Recognize a game folder and the common data folders a user may browse into. */
export const resolveGameSource = (selection: string): GameSource | null => {
  const selected = resolve(selection);
  let root = selected;
  for (let depth = 0; depth <= 3; depth++, root = dirname(root)) {
    const subfolder = selected.slice(root.length).split(sep).filter(Boolean).join('/');
    if (
      ![
        '',
        'app',
        'app/characters',
        'app/characters/data',
        'app/assets',
        'app/assets/stages',
        'app/assets/models',
      ].includes(subfolder)
    )
      continue;
    try {
      if (
        isDirectory(join(root, 'app/characters/data')) ||
        isDirectory(join(root, 'app/assets/stages'))
      ) {
        return {
          root: realpathSync.native(root),
          kind: isDirectory(join(root, 'app/src')) ? 'checkout' : 'installation',
        };
      }
    } catch {
      // Missing or inaccessible candidates are skipped.
    }
  }
  return null;
};

export const discoverGameSources = (near: readonly string[]): GameSource[] => {
  const home = homedir();
  const steamDirectories =
    process.platform === 'win32'
      ? [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].flatMap((directory) =>
          directory ? [join(directory, 'Steam')] : []
        )
      : process.platform === 'darwin'
        ? [join(home, 'Library', 'Application Support', 'Steam')]
        : [
            join(home, '.local/share/Steam'),
            join(home, '.steam/steam'),
            join(home, '.var/app/com.valvesoftware.Steam/data/Steam'),
          ];
  const candidates = [
    ...near.flatMap((directory) => [directory, resolve(directory, '../antistatic')]),
    ...steamDirectories.map((directory) => join(directory, 'steamapps', 'common', 'Antistatic')),
  ];
  const found = new Map<string, GameSource>();
  for (const candidate of candidates) {
    const source = resolveGameSource(candidate);
    if (source) found.set(source.root, source);
  }
  return [...found.values()];
};
