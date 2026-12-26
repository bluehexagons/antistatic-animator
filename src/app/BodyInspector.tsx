import { useState } from 'react';
import { useAnimator } from '../animator/context/AnimatorContext';
import { applyPatch, pointer } from '../animator/operations/document-patch';
import { kindOf, type Problem } from '../animator/project';
import { NumberInput } from './NumberInput';

type Field = { path: string[]; value: string | number | boolean; saved: unknown };
const identity = new Set([
  'name',
  'type',
  'projectileKind',
  'npc',
  'category',
  'hurtbubbles',
  'bystander',
]);
function fields(value: unknown, saved: unknown, path: string[] = []): Field[] {
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean')
    return [{ path, value, saved }];
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) =>
    (!path.length && identity.has(key)) || (path.length === 1 && key === 'kind')
      ? []
      : fields(child, (saved as Record<string, unknown> | null)?.[key], [...path, key])
  );
}

export function BodyInspector({
  file,
  issues,
  onClone,
}: {
  file: string;
  issues: Problem[];
  onClone?: (name: string) => Promise<string>;
}) {
  const { state, savedCharacter, dispatch } = useAnimator();
  const [query, setQuery] = useState('');
  const [onlyChanges, setOnlyChanges] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const body = state.character!;
  const groups = new Map<string, Field[]>();
  for (const field of fields(body, savedCharacter)) {
    if (onlyChanges && field.saved === field.value) continue;
    if (!field.path.join('.').toLowerCase().includes(query.trim().toLowerCase())) continue;
    const group = field.path.length > 1 ? field.path[0] : 'General';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(field);
  }
  const change = (path: string[], value: unknown) => {
    dispatch({
      type: 'SET_CHARACTER',
      payload: applyPatch(body, [{ op: 'replace', path: pointer(path), value }]),
      history: true,
    });
  };
  return (
    <div className="inspector bodyEditor">
      <div className="bodyHead">
        <div className="sidebarHeadingRow">
          <strong>{body.name}</strong>
          <span className="entityKind">
            {body.type === 1 && typeof body.projectileKind === 'string'
              ? body.projectileKind
              : kindOf(body)}
          </span>
        </div>
        <div className="stageHint">
          {file} · {body.hurtbubbles.length} bones
        </div>
        <input
          type="search"
          className="filterInput"
          placeholder="Find a body field…"
          aria-label="Filter body fields"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label className="changesOnly">
          <input
            type="checkbox"
            checked={onlyChanges}
            onChange={(e) => setOnlyChanges(e.target.checked)}
          />{' '}
          Changed fields only
        </label>
        {issues.map(({ path, message }, i) => (
          <div className="stageIssue" key={i} role="alert">
            {path} · {message}
          </div>
        ))}
      </div>
      {onClone && (
        <details className="section">
          <summary className="sectionHeader">Clone entity</summary>
          <form
            className="sectionBody"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!name || busy) return;
              setBusy(true);
              try {
                setMessage(await onClone(name.trim()));
                setName('');
              } catch (error) {
                setMessage((error as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <p className="stageHint">
              Copy the saved body and moves into a new file pair. Registration in the game is
              separate.
            </p>
            <div className="cloneLine">
              <input
                aria-label="New entity name"
                className="filterInput"
                placeholder="New entity name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <button className="btn" disabled={busy || !name.trim()}>
                Clone
              </button>
            </div>
            {message && (
              <p role="status" className="stageHint">
                {message}
              </p>
            )}
          </form>
        </details>
      )}
      {groups.size === 0 && (
        <div className="listEmpty">{onlyChanges ? 'No matching changes' : 'No fields found'}</div>
      )}
      {[...groups.entries()].map(([group, rows]) => (
        <details open key={group} className="section">
          <summary className="sectionHeader">
            {group}
            <span className="sectionCount">{rows.length}</span>
          </summary>
          <div className="sectionBody">
            {rows.map(({ path, value, saved }) => {
              const id = path.join('.');
              const label = 'Body ' + id;
              const dirty = saved !== value;
              return (
                <div key={id} className={'bodyField' + (dirty ? ' modified' : '')} title={id}>
                  <span>{path.length > 1 ? path.slice(1).join('.') : id}</span>
                  {typeof value === 'number' ? (
                    <NumberInput
                      aria-label={label}
                      value={value}
                      onChange={(next) => change(path, next)}
                    />
                  ) : typeof value === 'boolean' ? (
                    <input
                      type="checkbox"
                      aria-label={label}
                      checked={value}
                      onChange={(e) => change(path, e.target.checked)}
                    />
                  ) : (
                    <input
                      aria-label={label}
                      value={value}
                      onChange={(e) => change(path, e.target.value)}
                    />
                  )}
                  {dirty && saved !== undefined && (
                    <button
                      type="button"
                      className="miniAction"
                      title={'Restore ' + String(saved)}
                      aria-label={'Restore ' + id}
                      onClick={() => change(path, saved)}
                    >
                      ↶
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </details>
      ))}
    </div>
  );
}
