/** Source edits are deliberately confined to known, unambiguous registry declarations. */
import { readFileSync, realpathSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { kindOf, type Pair } from './animator/project';

const identifier = /^[A-Za-z][A-Za-z0-9_]*$/;
const registry = (pair: Pair) => {
  switch (kindOf(pair.body)) {
    case 'fighter':
      return ['game/characters.ts', 'characters'];
    case 'npc':
      return ['game/npc-definitions.ts', 'npcNames'];
    case 'item':
      return ['game/item-definitions.ts', 'itemNames'];
    default:
      if (!['shot', 'burst'].includes(String(pair.body.projectileKind)))
        throw new Error('Choose a shot or burst template');
      return ['game/item-definitions.ts', pair.body.projectileKind + 'Names'];
  }
};
export function registration(root: string, pair: Pair, template: Pair) {
  const { name } = pair.body;
  const base = template.body.name;
  if (
    !identifier.test(name) ||
    !identifier.test(base) ||
    name === base ||
    name === 'constructor' ||
    name === 'prototype'
  )
    throw new Error('Expected two distinct entity identifiers');
  const [source, key] = registry(pair);
  if (registry(template)[1] !== key || pair.body.category !== template.body.category)
    throw new Error('Registration needs a matching template');
  const files = new Map<string, string>();
  const paths = new Map<string, string>();
  const changes = new Map<string, string>();
  const edits: { file: string; before: string; after: string }[] = [];
  function edit(file: string, match: RegExp, replace: (block: string) => string) {
    const path = join(root, file);
    if (realpathSync(path) !== path || !lstatSync(path).isFile())
      throw new Error('Expected a regular source file at ' + file);
    const text = readFileSync(path, 'utf8');
    const blocks = text.match(new RegExp(match.source, 'gm'));
    if (blocks?.length !== 1) throw new Error('Cannot locate a unique registry in ' + file);
    const before = blocks[0];
    const after = replace(before);
    if (before === after) throw new Error('Cannot apply registration in ' + file);
    files.set(file, text);
    paths.set(file, path);
    changes.set(
      file,
      text.replace(before, () => after)
    );
    edits.push({ file, before, after });
  }
  const src = 'app/src/';
  edit(
    src + source,
    new RegExp('^export const ' + key + '(?:\\: string\\[\\])? = \\[[^\\]]*\\]'),
    (block) => {
      if (!block.includes("'" + base + "'") || block.includes("'" + name + "'"))
        throw new Error('Template not registered or destination already registered');
      return block.replace(
        /,?\s*\]$/,
        block.includes('\n') ? ",\n  '" + name + "',\n]" : ", '" + name + "']"
      );
    }
  );
  if (key === 'characters') {
    const file = 'app/characters/' + base.toLowerCase() + '.ts';
    // Keep the template's hooks and named handlers. Other registrations in its module run only once.
    const path = join(root, file);
    if (realpathSync(path) !== path) throw new Error('Linked fighter source');
    const text = readFileSync(path, 'utf8');
    const declaration = text.match(
      new RegExp("const build = characterBuilder\\('" + base + "'(, \\{[\\w, ]+\\})?\\);")
    );
    if (!declaration || !text.includes("registerEntity('" + base + "', build, {"))
      throw new Error('Cannot identify fighter hooks in ' + file);
    if (!/import \{ [^}]*\bentityLoaders\b[^}]* \} from '\.\.\/src\/game\/entities.js';/.test(text))
      edit(
        file,
        /^import \{ [^\n]*registerEntity[^\n]* \} from '\.\.\/src\/game\/entities.js';/,
        (line) => line.replace('registerEntity', 'entityLoaders, registerEntity')
      );
    const extra =
      "registerEntity('" +
      name +
      "', characterBuilder('" +
      name +
      "'" +
      (declaration[1] ?? '') +
      "), entityLoaders.get('" +
      base +
      "')!.handlers);";
    files.set(file, text);
    paths.set(file, path);
    changes.set(file, (changes.get(file) ?? text).trimEnd() + '\n\n' + extra + '\n');
    edits.push({ file, before: '', after: extra });
  } else {
    const alias = (file: string, record: string) =>
      edit(
        src + file,
        new RegExp('^export const ' + record + ': [^\\n]+ = \\{'),
        (block) => block + '\n  get ' + name + '() {\n    return this.' + base + ';\n  },'
      );
    if (key === 'itemNames') alias('ui/item-icons.ts', 'itemIcons');
    if (key === 'npcNames') {
      alias('ui/npc-icons.ts', 'npcIcons');
      alias('gfx/npc-rendering.ts', 'npcLooks');
    }
    if (key === 'shotNames' && base === 'PingerPulse')
      edit(
        src + 'gfx/npc-rendering.ts',
        /^const shotModels: [^\n]+ = \{/,
        (block) => block + ' ' + name + ": 'NpcPingerPulse',"
      );
    edit(src + 'game/item-rules.ts', /^export const itemRules = \d+;/, (line) =>
      line.replace(/\d+/, (n) => String(Number(n) + 1))
    );
  }
  return { edits, files, paths, changes };
}
