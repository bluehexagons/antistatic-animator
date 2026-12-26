/** Read declaration spans without evaluating any of the selected game's code. */
import { parseSync } from 'rolldown/utils';

export function parseRegistry(file: string, text: string) {
  const result = parseSync(file, text);
  if (result.errors.length) throw new Error('Cannot parse registry in ' + file);
  return result.program.body;
}
type Statements = ReturnType<typeof parseRegistry>;

export function initializer(statements: Statements, name: string, exported = true) {
  const matches = statements.flatMap((statement) => {
    const declaration =
      statement.type === 'ExportNamedDeclaration'
        ? statement.declaration
        : exported
          ? null
          : statement;
    if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const') return [];
    return declaration.declarations.filter((d) => d.id.type === 'Identifier' && d.id.name === name);
  });
  if (matches.length !== 1) return;
  const value = matches[0].init;
  return value?.type === 'TSAsExpression' ? value.expression : value;
}

/** Only accept static, distinct names. Dynamic tables cannot be safely extended. */
export function registryNames(value: ReturnType<typeof initializer>) {
  let names: (string | undefined)[];
  if (value?.type === 'ArrayExpression') {
    names = value.elements.map((e) =>
      e?.type === 'Literal' && typeof e.value === 'string' ? e.value : undefined
    );
  } else if (value?.type === 'ObjectExpression') {
    names = value.properties.map((p) => {
      if (p.type !== 'Property' || p.computed) return undefined;
      if (p.key.type === 'Identifier') return p.key.name;
      if (p.key.type === 'Literal' && typeof p.key.value === 'string') return p.key.value;
    });
  } else return;
  if (names.every((n): n is string => n !== undefined) && new Set(names).size === names.length)
    return names;
}
