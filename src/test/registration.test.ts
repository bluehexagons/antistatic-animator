import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { registration } from '../registration';
import { audit } from '../audit';

let root: string;
const pair = (name: string, properties: Record<string, unknown> = { npc: true }) => ({
  file: name.toLowerCase() + '.json',
  animFile: name.toLowerCase() + '_anim.json',
  body: { name, hurtbubbles: [], ...properties },
  moves: {},
});
const write = (file: string, content: string) =>
  writeFileSync(join(root, 'app/src', file), content);
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'registration-'));
  for (const dir of ['game', 'ui', 'gfx'])
    mkdirSync(join(root, 'app/src', dir), { recursive: true });
  write('game/npc-definitions.ts', "export const npcNames = ['Dummy'] as const;");
  write('game/item-rules.ts', 'export const itemRules = 7;');
  write('ui/npc-icons.ts', 'export const npcIcons = { Dummy: icon };');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('only extends the matching appearance table and preserves comments and newlines', () => {
  const note = '// export const npcLooks = { Dummy: old };';
  write('gfx/npc-rendering.ts', note + '\r\nexport const npcLooks = { Dummy: look };\r\n');
  const { changes } = registration(root, pair('Other'), pair('Dummy'));
  expect(changes.get('app/src/gfx/npc-rendering.ts')).toBe(
    note +
      '\r\nexport const npcLooks = {\r\n  get Other() {\r\n    return this.Dummy;\r\n  }, Dummy: look };\r\n'
  );
  expect(changes.get('app/src/game/item-rules.ts')).toBe('export const itemRules = 8;');
});

it('flags missing, conflicting and dynamic entries even when another table has the name', () => {
  write(
    'gfx/npc-rendering.ts',
    'const unrelated = {\n  Dummy: look\n};\nexport const npcLooks = {};'
  );
  expect(audit(root, [pair('Dummy')])[0].issues).toContain('Missing NPC appearance');
  expect(() => registration(root, pair('Other'), pair('Dummy'))).toThrow(/Template missing/);
  for (const entry of ["'Other': look", 'get Other() {return look;}', '...others']) {
    write('gfx/npc-rendering.ts', 'export const npcLooks = {Dummy: look, ' + entry + '};');
    expect(() => registration(root, pair('Other'), pair('Dummy'))).toThrow(/conflicting/);
  }
});

it('inherits the actual shot model when registering a variant of a variant', () => {
  const shot = { type: 1, projectileKind: 'shot' };
  write('game/item-definitions.ts', "export const shotNames = ['Spark'] as const;");
  write('gfx/npc-rendering.ts', "const shotModels = { Spark: 'Electric' };");
  const { changes } = registration(root, pair('Zap', shot), pair('Spark', shot));
  expect(changes.get('app/src/gfx/npc-rendering.ts')).toContain("Zap: 'Electric'");
});
