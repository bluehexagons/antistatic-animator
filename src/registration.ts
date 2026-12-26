/** Source edits are deliberately confined to known, unambiguous registry declarations. */
import { readFileSync, realpathSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { initializer, parseRegistry, registryNames } from './registry-source';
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
  for (const { body, file, animFile } of [pair, template]) {
    const stem = body.name.toLowerCase();
    if (file !== stem + '.json' || animFile !== stem + '_anim.json')
      throw new Error('Registration requires game filenames for ' + body.name);
  }

  function open(file: string) {
    const path = join(root, file);
    if (realpathSync(path) !== path || !lstatSync(path).isFile())
      throw new Error('Expected a regular source file at ' + file);
    const text = readFileSync(path, 'utf8');
    const statements = parseRegistry(file, text);
    files.set(file, text);
    paths.set(file, path);
    const newline = text.includes('\r\n') ? '\r\n' : '\n';
    // Apply edits from the end, so offsets always refer to the inspected source.
    let boundary = text.length;
    const edit = (start: number, end: number, after: string) => {
      if (end > boundary) throw new Error('Overlapping edits in ' + file);
      boundary = start;
      const current = changes.get(file) ?? text;
      changes.set(file, current.slice(0, start) + after + current.slice(end));
      edits.push({ file, before: text.slice(start, end), after });
    };
    return { statements, text, newline, edit };
  }
  const src = 'app/src/';
  const roster = open(src + source);
  const array = initializer(roster.statements, key);
  const names = registryNames(array);
  if (array?.type !== 'ArrayExpression' || !names?.includes(base) || names.includes(name))
    throw new Error('Template not registered or destination already registered in ' + key);
  const last = array.elements.at(-1)!.end;
  const sep = roster.text.slice(array.start, array.end).includes('\n')
    ? roster.newline + '  '
    : ' ';
  roster.edit(last, last, ',' + sep + "'" + name + "'");
  if (key === 'characters') {
    const file = 'app/characters/' + base.toLowerCase() + '.ts';
    const { statements, text, newline, edit } = open(file);
    const builder = initializer(statements, 'build', false);
    const calls = statements.flatMap((s) =>
      s.type === 'ExpressionStatement' &&
      s.expression.type === 'CallExpression' &&
      s.expression.callee.type === 'Identifier' &&
      s.expression.callee.name === 'registerEntity'
        ? [s.expression.arguments]
        : []
    );
    const original = calls.filter(([id]) => id?.type === 'Literal' && id.value === base);
    const hook = builder?.type === 'CallExpression' ? builder.arguments[1] : undefined;
    if (
      builder?.type !== 'CallExpression' ||
      builder.callee.type !== 'Identifier' ||
      builder.callee.name !== 'characterBuilder' ||
      builder.arguments[0]?.type !== 'Literal' ||
      builder.arguments[0].value !== base ||
      builder.arguments.length > 2 ||
      (hook && hook.type !== 'ObjectExpression') ||
      original.length !== 1 ||
      original[0][1]?.type !== 'Identifier' ||
      original[0][1].name !== 'build' ||
      original[0][2]?.type !== 'ObjectExpression' ||
      calls.some(([id]) => id?.type === 'Literal' && id.value === name)
    )
      throw new Error('Cannot identify unique fighter hooks in ' + file);
    const imports = statements.flatMap((s) =>
      s.type === 'ImportDeclaration' &&
      s.importKind !== 'type' &&
      s.source.value === '../src/game/entities.js'
        ? s.specifiers
        : []
    );
    const lookup = (key: string) =>
      imports.find(
        (s) =>
          s.type === 'ImportSpecifier' &&
          s.importKind !== 'type' &&
          s.imported.type === 'Identifier' &&
          s.imported.name === key &&
          s.local.name === key
      );
    const register = lookup('registerEntity');
    if (!register) throw new Error('Cannot locate registerEntity import in ' + file);
    // Keep the template's hooks and named handlers. Other registrations in its module run only once.
    const hooks = hook ? ', ' + text.slice(hook.start, hook.end) : '';
    const extra =
      "registerEntity('" +
      name +
      "', characterBuilder('" +
      name +
      "'" +
      hooks +
      "), entityLoaders.get('" +
      base +
      "')!.handlers);";
    edit(
      text.length,
      text.length,
      (text.endsWith('\n') ? '' : newline) + newline + extra + newline
    );
    if (!lookup('entityLoaders')) edit(register.start, register.start, 'entityLoaders, ');
  } else {
    const alias = (file: string, record: string, optional = false) => {
      const { statements, newline, edit } = open(src + file);
      const table = initializer(statements, record, !optional);
      const keys = registryNames(table);
      if (table?.type !== 'ObjectExpression' || !keys || keys.includes(name))
        throw new Error('Missing or conflicting registry entry in ' + record);
      if (!keys.includes(base)) {
        if (optional) return;
        throw new Error('Template missing from ' + record);
      }
      const pos = table.start + 1;
      if (optional) {
        const prop = table.properties[keys.indexOf(base)];
        if (
          prop.type !== 'Property' ||
          prop.value.type !== 'Literal' ||
          typeof prop.value.value !== 'string'
        )
          throw new Error('Expected a model name for ' + base);
        edit(pos, pos, ' ' + name + ': ' + prop.value.raw + ',');
      } else {
        edit(
          pos,
          pos,
          ['', '  get ' + name + '() {', '    return this.' + base + ';', '  },'].join(newline)
        );
      }
    };
    if (key === 'itemNames') alias('ui/item-icons.ts', 'itemIcons');
    if (key === 'npcNames') {
      alias('ui/npc-icons.ts', 'npcIcons');
      alias('gfx/npc-rendering.ts', 'npcLooks');
    }
    if (key === 'shotNames') alias('gfx/npc-rendering.ts', 'shotModels', true);
    const rules = open(src + 'game/item-rules.ts');
    const count = initializer(rules.statements, 'itemRules');
    if (
      count?.type !== 'Literal' ||
      typeof count.value !== 'number' ||
      !Number.isSafeInteger(count.value + 1)
    )
      throw new Error('Expected a numeric itemRules version');
    rules.edit(count.start, count.end, String(count.value + 1));
  }
  for (const [file, text] of changes) parseRegistry(file, text);
  return { edits, files, paths, changes };
}
