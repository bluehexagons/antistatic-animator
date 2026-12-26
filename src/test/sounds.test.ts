import { mkdtempSync, writeFileSync, symlinkSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it, expect } from 'vitest';
import { soundCatalog } from '../runtime/sounds';

it('lists local effects only, bounds playback settings and rejects path and bus substitutions', () => {
  const root = mkdtempSync(join(tmpdir(), 'cues-'));
  try {
    const dir = join(root, 'app/assets/audio');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'sfx.jsonc'),
      JSON.stringify({
        fileSettings: { 'a.ogg': { volume: 90, pitch: 1.1 } },
        sfx: {
          effect: { files: ['a.ogg'] },
          music: { bus: 'music', files: ['m.ogg'] },
          subdir: { files: ['d/m.ogg'] },
          unsafe: { files: ['../m.ogg'] },
          ui: { bus: 'ui', files: ['ui.wav'] },
        },
      })
    );
    writeFileSync(join(dir, 'a.ogg'), 'a');
    const sounds = soundCatalog(root);
    expect(sounds.names).toEqual(['effect']);
    expect(sounds.read('effect')).toEqual({ volume: 3, pitch: 1.1, bytes: new Uint8Array([97]) });
    expect(() => sounds.read('music')).toThrow();
    expect(() => sounds.read('a.ogg')).toThrow();
    if (process.platform !== 'win32') {
      rmSync(join(dir, 'a.ogg'));
      symlinkSync(join(dir, 'sfx.jsonc'), join(dir, 'a.ogg'));
      expect(() => sounds.read('effect')).toThrow();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
