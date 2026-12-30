import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageOptions } from '../../scripts/package-app.js';

describe('desktop packaging', () => {
  it('loads exclusions while preserving release archive directory names', () => {
    const options = packageOptions(['--platform=linux', '--arch=x64', '--out=release']);
    expect(options.name).toBe('antistatic-animator');
    expect(options.executableName).toBe('antistatic-animator');
    expect(options.platform).toBe('linux');
    expect(options.arch).toBe('x64');
    expect(options.out).toBe('release');
    for (const file of ['/local-artifacts/private.txt', '/src/electron.ts', '/release/old-app']) {
      expect(options.ignore.some((pattern: RegExp) => pattern.test(file))).toBe(true);
    }
    expect(options.ignore.some((pattern: RegExp) => pattern.test('/dist/electron.js'))).toBe(false);
  });

  it('keeps the web notices readable outside the application archive', () => {
    const options = packageOptions(['--platform=win32', '--arch=x64']);
    expect(options.asar).toBe(true);
    for (const name of ['LICENSE', 'LICENSE.shared.md', 'NOTICE.easing.txt', 'licenses.md']) {
      expect(options.extraResource).toContain(path.join(options.dir, 'dist', name));
    }
  });

  it('rejects unsupported options instead of silently ignoring configuration', () => {
    expect(() => packageOptions(['--config=missing.js'])).toThrow();
  });
});
