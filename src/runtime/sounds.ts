import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { parse, type ParseError } from 'jsonc-parser';

export interface Cue {
  file: string;
  volume: number;
  pitch: number;
}
export interface Clip extends Omit<Cue, 'file'> {
  bytes: Uint8Array;
}

/** Only local gameplay effects. The manifest also contains music and sound-test entries. */
export function soundCatalog(root: string) {
  const directory = join(realpathSync(root), 'app/assets/audio');
  function regular(name: string, limit: number) {
    const file = join(directory, name);
    const info = lstatSync(file);
    if (!info.isFile() || info.size > limit || realpathSync(file) !== file)
      throw new Error('Expected a regular, bounded sound asset');
    return file;
  }
  const errors: ParseError[] = [];
  const data = parse(readFileSync(regular('sfx.jsonc', 1024 * 1024), 'utf8'), errors, {
    allowTrailingComma: true,
  });
  if (errors.length || !data?.sfx) throw new Error('Invalid sound manifest');
  const cues = new Map<string, Cue>();
  for (const [name, value] of Object.entries(data.sfx)) {
    const cue = value as { bus?: string; files?: unknown[] };
    if (!cue || (cue.bus ?? 'sfx') !== 'sfx' || !Array.isArray(cue.files)) continue;
    const file = cue.files[0];
    if (typeof file !== 'string' || !/^[\w .()-]+\.(?:ogg|wav|flac)$/i.test(file)) continue;
    const setting = data.fileSettings?.[file];
    cues.set(name, {
      file,
      volume: Number.isFinite(setting?.volume) ? Math.min(3, Math.max(0, setting.volume)) : 1,
      pitch: Number.isFinite(setting?.pitch) ? Math.min(3, Math.max(0.25, setting.pitch)) : 1,
    });
  }
  return {
    names: [...cues.keys()].sort(),
    read(name: string): Clip {
      const cue = cues.get(name);
      if (!cue) throw new Error('Unknown sound effect');
      return {
        volume: cue.volume,
        pitch: cue.pitch,
        bytes: new Uint8Array(readFileSync(regular(cue.file, 8 * 1024 * 1024))),
      };
    },
  };
}
