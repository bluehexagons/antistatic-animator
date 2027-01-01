import { useState } from 'react';
import { safeId, reservedEncounterIds } from './data';
import { Numeric } from './Numeric';
import { kindOf, type Project } from '../animator/project';
import type { Adventure, Schema, Source, Variant } from './data';

type Row = Record<string, unknown>;
interface Props {
  catalog?: Source['catalog'];
  schema: Source['schema'];
  data: Adventure;
  project: Project;
  kind: string;
  value: unknown;
  set: (next: unknown) => void;
}
const label = (key: string) =>
  key.replace(/[A-Z]/g, (m) => ' ' + m.toLowerCase()).replace(/^./, (m) => m.toUpperCase());
const describe = (entry: unknown) => {
  if (!entry || typeof entry !== 'object') return String(entry);
  const r = entry as Row;
  return String(
    (r.left !== undefined ? [r.kind, r.left, '–', r.right, 'at', r.y].join(' ') : undefined) ??
      r.id ??
      r.type ??
      r.name ??
      r.character ??
      r.bone ??
      (r.x !== undefined ? [r.x, r.y].map((n) => (typeof n === 'number' ? n : '…')).join(', ') : '')
  );
};
// Keep intermediate duplicate IDs out of the graph while a rename is in progress.
function IdField({
  path,
  value,
  ids,
  change,
}: {
  path: string;
  value: string;
  ids: string[];
  change: (s: string) => void;
}) {
  const [draft, set] = useState<string>();
  return (
    <>
      <input
        type="text"
        aria-label={path}
        value={draft ?? value}
        aria-invalid={draft !== undefined}
        onBlur={() => set(undefined)}
        onChange={(e) => {
          const id = e.target.value;
          if (id !== value && (!safeId.test(id) || ids.includes(id))) set(id);
          else {
            set(undefined);
            change(id);
          }
        }}
      />
      {draft !== undefined && <small>Enter a unique, valid ID.</small>}
    </>
  );
}
export function Inspector({ catalog, schema, data, project, kind, value, set }: Props) {
  const def = (s: Schema): Schema => (s.$ref ? schema.definitions[s.$ref.split('/').pop()!] : s);
  const variant = kind === 'variant' ? (value as Variant) : undefined;
  const base = project.pairs.find((p) => p.body.name === variant?.base);
  const moves = Object.keys(base?.moves ?? {});
  const names = (key: string, parent: Row, path: string) => {
    const entities = (k: string) =>
      project.pairs
        .filter(
          (p) => kindOf(p.body) === k && (k !== 'projectile' || p.body.projectileKind === 'shot')
        )
        .map((p) => p.body.name);
    const abilityMoves = () =>
      [
        ...new Set(
          project.pairs
            .filter((p) => kindOf(p.body) === 'fighter')
            .flatMap((p) => [
              ...Object.keys(p.moves),
              ...(p.body.itemGrip ? (catalog?.itemMoves ?? []) : []),
            ])
        ),
      ].sort();
    switch (key) {
      case 'stage':
        return [...project.stages.values()].map((s) => s.name);
      case 'encounter':
        return data.encounters.filter((e) => e.kind !== 'minigame').map((e) => e.id);
      case 'after':
      case 'requires':
        return kind === 'node'
          ? data.campaign.nodes.filter((n) => n !== value).map((n) => n.id)
          : undefined;
      case 'variants':
        return Object.keys(data.variants);
      case 'variant':
        return Object.keys(data.variants).filter((n) => data.variants[n].base === parent.character);
      case 'shot':
        return entities('projectile');
      case 'character':
        return [...entities('fighter'), 'Mirror'];
      case 'fighter':
      case 'base':
        return entities('fighter');
      case 'abilities':
        return Object.keys(data.abilities);
      case 'names':
      case 'held':
      case 'equip':
        return entities('item');
      case 'bone':
        return base?.body.hurtbubbles.filter((b) => b.prefab?.models).map((b) => b.name);
      case 'phase':
        return [...new Set(data.encounters.flatMap((e) => e.fight.phases?.map((p) => p.id) ?? []))];
      case 'move':
        return abilityMoves();
      case 'model':
        if (catalog?.models) return catalog.models;
        return Array.from(
          new Set(
            project.pairs.flatMap(
              (p) =>
                p.body.hurtbubbles?.flatMap((b) => b.prefab?.models?.map((m) => m.name) ?? []) ?? []
            )
          )
        );
      case 'name':
        if (parent.type === 'sound') return catalog?.sounds;
        if (parent.type === 'move') return abilityMoves();
        if (parent.type === 'shot') return entities('projectile');
        if (parent.type === 'equip' || path.includes('pickups')) return entities('item');
        if (parent.type === 'summon' || path.includes('npcs') || path.includes('ally'))
          return entities('npc');
    }
    return undefined;
  };
  const initial = (s: Schema, key: string, path: string, parent: Row = {}): unknown => {
    const x = def(s);
    if (x.const !== undefined) return x.const;
    if (key === 'pieces' && x.type === 'object')
      return { kind: 'girder', left: -180, right: 180, y: 0 };
    if (key === 'height' && (parent.kind === 'scaffold' || parent.kind === 'bay')) return 240;
    if (key === 'roof' && parent.kind === 'bay')
      return Math.min(
        1000,
        Math.max(164, Math.round((Number(parent.right) - Number(parent.left)) * 0.7))
      );
    if (key === 'travel' && x.type === 'object') return { x: 0, y: -100, ticks: 150 };
    if (x.oneOf || x.anyOf) return initial((x.oneOf ?? x.anyOf)![0], key, path, parent);
    if (x.type === 'array')
      return Array.from({ length: x.minItems ?? 0 }, () => initial(x.items!, key, path, parent));
    if (x.type === 'object') {
      const o: Row = {};
      for (const k of x.required ?? []) o[k] = initial(x.properties![k], k, path + '.' + k, o);
      return o;
    }
    if (x.type === 'boolean') return true;
    if (x.type === 'integer' || x.type === 'number')
      return key === 'enabled' ? 1 : Math.max(0, x.minimum ?? 0);
    return x.enum?.[0] ?? names(key, parent, path)?.[0] ?? key;
  };
  function field(
    s: Schema,
    v: unknown,
    key: string,
    path: string,
    change: (v: unknown) => void,
    parent: Row = {}
  ): React.ReactNode {
    const x = def(s);
    if (x.oneOf) {
      const options = x.oneOf;
      const type = (v as Row).type;
      const option = options.find((o) => o.properties!.type.const === type) ?? options[0];
      return (
        <>
          <select
            aria-label="Action"
            value={String(type)}
            onChange={(e) => change(initial(options[e.target.selectedIndex], key, path))}
          >
            {options.map((o) => (
              <option key={o.properties!.type.const}>{o.properties!.type.const}</option>
            ))}
          </select>
          {field(option, v, key, path, change)}
        </>
      );
    }
    if (x.anyOf) {
      const cells = (v as { scale?: number[] }).scale;
      return (
        <div className="ad-scale">
          {cells ? (
            <>
              <small>Easy · Normal · Hard {cells.length === 6 ? ' / Co-op ↓' : ''}</small>
              <div>
                {cells.map((n, i) => (
                  <Numeric
                    key={i}
                    label={path + ' ' + i}
                    value={n}
                    change={(n) => change({ scale: cells.with(i, n) })}
                  />
                ))}
              </div>
              <button
                onClick={() =>
                  change({ scale: cells.length === 3 ? [...cells, ...cells] : cells.slice(0, 3) })
                }
              >
                {cells.length === 3 ? '+ Co-op' : 'Share'}
              </button>
              <button onClick={() => change(cells[1])}>Fixed</button>
            </>
          ) : (
            <>
              {field(x.anyOf[0], v, key, path, change)}
              <button onClick={() => change({ scale: [v, v, v] })}>Scale</button>
            </>
          )}
        </div>
      );
    }
    if (x.type === 'array') {
      const arr = v as unknown[];
      const fixed = x.minItems === x.maxItems;
      return (
        <div className={fixed ? 'ad-fixed' : ''}>
          {arr.map((item, i) => {
            const edit = (n: unknown) => change(arr.with(i, n));
            const input = field(x.items!, item, key, path + '.' + i, edit, parent);
            return fixed ? (
              <div key={i}>{input}</div>
            ) : (
              <div className="ad-entry" key={i}>
                <div className="ad-row">
                  <b>
                    {i + 1} · {describe(item)}
                  </b>
                  {i > 0 && (
                    <button
                      title="Move up"
                      onClick={() => change(arr.with(i, arr[i - 1]).with(i - 1, item))}
                    >
                      ↑
                    </button>
                  )}
                  {arr.length > (x.minItems ?? 0) && (
                    <button
                      title="Remove entry"
                      onClick={() => change(arr.filter((_, j) => i !== j))}
                    >
                      ×
                    </button>
                  )}
                </div>
                {input}
              </div>
            );
          })}
          {!fixed && arr.length < (x.maxItems ?? 100) && (
            <button onClick={() => change([...arr, initial(x.items!, key, path, parent)])}>
              + Add to {label(key)}
            </button>
          )}
        </div>
      );
    }
    if (x.type === 'object') {
      const row = v as Row;
      if (key === 'moves') {
        const available = moves.filter((k) => !Object.hasOwn(row, k));
        return (
          <>
            {Object.keys(row).map((k) => (
              <div className="ad-row" key={k}>
                {k} →{' '}
                <select
                  aria-label={k}
                  value={String(row[k])}
                  onChange={(e) => change({ ...row, [k]: e.target.value })}
                >
                  {moves.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
                <button
                  onClick={() => {
                    const copy = { ...row };
                    delete copy[k];
                    change(copy);
                  }}
                >
                  ×
                </button>
              </div>
            ))}
            <select
              aria-label="Assign move"
              value=""
              onChange={(e) => change({ ...row, [e.target.value]: e.target.value })}
            >
              <option value="" disabled>
                + Assign move
              </option>
              {available.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </>
        );
      }
      const dedicated = (k: string) =>
        kind === 'encounter' && (k === 'medals' || k === 'fighterMedals');
      const piece = key === 'pieces';
      const supported = (k: string) => {
        if (!piece) return true;
        if (k === 'height') return row.kind === 'scaffold' || row.kind === 'bay';
        if (k === 'wall' || k === 'roof') return row.kind === 'bay';
        if (k === 'decking') return row.kind === 'walk';
        if (k === 'travel') return row.kind === 'lift';
        if (k === 'rise')
          return row.kind !== 'lift' && row.kind !== 'scaffold' && row.kind !== 'bay';
        return true;
      };
      const optional = Object.keys(x.properties ?? {}).filter(
        (k) => !dedicated(k) && supported(k) && !Object.hasOwn(row, k)
      );
      return (
        <>
          {Object.entries(x.properties ?? {}).map(([k, sub]) => {
            if (dedicated(k)) return null;
            if (
              !Object.hasOwn(row, k) ||
              sub.const !== undefined ||
              (kind === 'campaign' && k === 'nodes')
            )
              return null;
            const next = path + '.' + k;
            const child = field(
              sub,
              row[k],
              k,
              next,
              (n) => {
                const updated = { ...row, [k]: n };
                if (piece && k === 'kind') {
                  if (n === 'lift' || n === 'scaffold' || n === 'bay') delete updated.rise;
                  if (n !== 'walk') delete updated.decking;
                  if (n === 'bay') {
                    updated.wall ??= 'left';
                    updated.height = Math.max(144, Number(updated.height ?? 240));
                  } else {
                    delete updated.wall;
                    delete updated.roof;
                  }
                  if (n === 'scaffold' || n === 'bay') updated.height ??= 240;
                  else delete updated.height;
                  if (n === 'lift')
                    updated.travel ??= initial(x.properties!.travel, 'travel', path, row);
                  else delete updated.travel;
                }
                change(updated);
              },
              row
            );
            const remove = !x.required?.includes(k) && (
              <button
                title={'Remove ' + k}
                onClick={() => {
                  const copy = { ...row };
                  delete copy[k];
                  change(copy);
                }}
              >
                ×
              </button>
            );
            const heading = label(k);
            if (['object', 'array'].includes(def(sub).type ?? ''))
              return (
                <div className="ad-block" key={k} data-field={next}>
                  <div className="ad-row">
                    <strong>{heading}</strong>
                    {remove}
                  </div>
                  {child}
                </div>
              );
            return (
              <div key={k} className="ad-field">
                <span title={next}>{heading}</span>
                {child}
                {remove}
              </div>
            );
          })}
          {optional.length > 0 && (
            <select
              className="ad-add"
              aria-label={'Add to ' + path}
              value=""
              onChange={(e) => {
                const k = e.target.value;
                change({ ...row, [k]: initial(x.properties![k], k, path + '.' + k, row) });
              }}
            >
              <option value="" disabled>
                + Add {label(key)} field
              </option>
              {optional.map((k) => (
                <option key={k} value={k}>
                  {label(k)}
                </option>
              ))}
            </select>
          )}
        </>
      );
    }
    if (x.type === 'boolean')
      return (
        <input
          aria-label={path}
          type="checkbox"
          checked={Boolean(v)}
          onChange={(e) => change(e.target.checked)}
        />
      );
    if (path === 'node.id' || path === 'encounter.id') {
      const ids =
        path === 'node.id'
          ? data.campaign.nodes.map((n) => n.id)
          : [...reservedEncounterIds, ...data.encounters.map((e) => e.id)];
      return <IdField path={path} value={String(v)} ids={ids} change={change} />;
    }
    const choices = x.enum ?? names(key, parent, path);
    if (choices?.length)
      return (
        <select aria-label={path} value={String(v)} onChange={(e) => change(e.target.value)}>
          {!choices.includes(String(v)) && <option>{String(v)}</option>}
          {choices.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      );
    if (x.type === 'number' || x.type === 'integer')
      return (
        <Numeric
          label={path}
          step={x.type === 'integer' ? 1 : 'any'}
          min={x.minimum}
          max={x.maximum}
          value={Number(v)}
          change={change}
        />
      );
    return (
      <input
        aria-label={path}
        type="text"
        value={String(v)}
        onChange={(e) => change(e.target.value)}
      />
    );
  }
  return <>{field(schema.definitions[kind], value, kind, kind, set)}</>;
}
