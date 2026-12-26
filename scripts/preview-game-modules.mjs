// Run chosen modules of the game's source outside its engine.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { compileFunction } from 'node:vm';
import { dirname, normalize, relative, resolve, sep } from 'node:path';
import { build } from 'rolldown';

/** Stands in for anything a check does not depend on. */
const ANYTHING = `
const anything = new Proxy(function () {}, {
  get: (_, key) => (key === 'prototype' ? {} : key === Symbol.toPrimitive ? () => 0 : anything),
  apply: () => 0,
  construct: () => ({}),
});
`;

/**
 * Bundle `modules`, named by their path in the game source or compiled installation, and import the exports that
 * `entry` lists. Every other module they import is replaced: by what `known`
 * defines, an object literal in source form, and otherwise by a value that
 * accepts any use.
 */
export const loadGameModules = async (game, { modules, entry, known }, previewSession = {}) => {
  const authored = resolve(game, 'app/src');
  const useSource = existsSync(resolve(authored, 'game/item-entities.ts'));
  const sources = useSource ? authored : resolve(game, 'app/dist/src');
  const file = (name) => resolve(sources, `${name}.${useSource ? 'ts' : 'js'}`);
  const available = modules.filter((name) => existsSync(file(name)));
  const availableFiles = new Set(available.map(file));
  const nameOf = (id, from) =>
    relative(sources, resolve(dirname(from), id))
      .split(sep)
      .join('/')
      .replace(/\.js$/, '');
  const imported = new Map();
  for (const module of available) {
    const text = readFileSync(file(module), 'utf8');
    const namesFrom = (id) => {
      const name = nameOf(id, file(module));
      if (!imported.has(name)) imported.set(name, new Set());
      return imported.get(name);
    };
    for (const [, list, id] of text.matchAll(
      /(?:im|ex)port (?:type )?\{([^}]*)\} from '(\.[^']+)'/g
    )) {
      for (const item of list.split(',')) {
        const [exported] = item
          .trim()
          .replace(/^type /, '')
          .split(' as ');
        if (exported) namesFrom(id).add(exported);
      }
    }
    for (const [, space, id] of text.matchAll(/import \* as (\w+) from '(\.[^']+)'/g)) {
      for (const [, name] of text.matchAll(new RegExp(`\\b${space}\\.(\\w+)`, 'g'))) {
        namesFrom(id).add(name);
      }
    }
  }
  const { output } = await build({
    input: '\0game',
    logLevel: 'silent',
    platform: 'node',
    output: { format: 'cjs' },
    write: false,
    plugins: [
      {
        name: 'game',
        resolveId(id, from) {
          if (id === '\0game') return id;
          if (from === '\0game') return file(id);
          if (id.startsWith('node:')) return { id, external: true };
          // Packages come from here: the game's own may not be installed.
          if (!id.startsWith('.')) return { id, external: true };
          if (!availableFiles.has(normalize(from))) return null;
          const name = nameOf(id, from);
          return available.includes(name) ? file(name) : `\0stub:${name}`;
        },
        load(id) {
          if (id === '\0game') return entry;
          if (!id.startsWith('\0stub:')) return null;
          const names = [...(imported.get(id.slice('\0stub:'.length)) ?? [])];
          return `import * as glMatrix from 'gl-matrix';
            ${ANYTHING}
            const known = ${known};
            ${names.map((name) => `const _${name} = known.${name} ?? anything; export { _${name} as ${name} };`).join('\n')}`;
        },
      },
    ],
  });
  // A cached module would retain the first folder's definitions and renderer.
  // Run the trusted game code once per import, with its own files and draw state.
  const run = compileFunction(output[0].code, ['require', 'module', 'exports', 'previewSession']);
  /** @type {{ exports: Record<string, unknown> }} */
  const module = { exports: {} };
  run(createRequire(import.meta.url), module, module.exports, previewSession);
  return module.exports;
};
