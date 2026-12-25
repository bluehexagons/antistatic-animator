#!/usr/bin/env node

import path from 'node:path';
import { parseArgs } from 'node:util';
import config from '../packager.config.js';

export function packageOptions(args) {
  const { values } = parseArgs({
    args,
    options: {
      platform: { type: 'string' },
      arch: { type: 'string' },
      out: { type: 'string', default: 'release' },
      overwrite: { type: 'boolean', default: false },
    },
  });
  return { ...config, ...values, dir: path.resolve(import.meta.dirname, '..'), asar: true };
}

if (process.argv[1] === import.meta.filename) {
  const { packager } = await import('@electron/packager');
  const paths = await packager(packageOptions(process.argv.slice(2)));
  console.log(paths.join('\n'));
}
