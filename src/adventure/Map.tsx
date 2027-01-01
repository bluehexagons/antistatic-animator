import { outline, surfaces } from './level';
import { courseHints } from './course';
import { Numeric } from './Numeric';
import { useRef, useState } from 'react';
import { kindOf, type Project } from '../animator/project';
import { stagePointToWorld, mirroredCollision } from '../stage/view';
import {
  scaled,
  reachable,
  type ChapterNode,
  type Encounter,
  type Point,
  type Scale,
} from './data';
const setCell = (old: Scale, i: number, n: number) =>
  typeof old === 'number' ? n : { scale: old.scale.with(i % old.scale.length, n) };
type Marker = { name: string; point: Point; color: string; pin?: (point: Point) => void };
const gold = '#f8cf62',
  orange = '#ff9258',
  blue = '#6ad0ef',
  green = '#86db9a';
export function Placement({
  entry,
  fighter,
  index,
  project,
  set,
}: {
  entry: Encounter;
  fighter?: string;
  index: number;
  project: Project;
  set: (next: Encounter) => void;
}) {
  const stage = [...project.stages.values()].find((s) => s.name === entry.stage);
  const draft = structuredClone(entry);
  const f = draft.fight;
  const markers: Marker[] = [];
  const mark = (name: string, point?: Point, color = blue) => {
    if (point) markers.push({ name, point, color });
  };
  const active = (row: { enabled?: Scale }) => scaled(row.enabled ?? 1, index) > 0;
  function actor(title: string, point: Point | undefined, pin: (point: Point) => void) {
    if (point) {
      mark(title, point, orange);
      return;
    }
    const count = markers.filter((m) => m.pin).length;
    const hint = stage?.entrances[count];
    const [x, y] =
      stage && hint ? stagePointToWorld(stage, [hint.x, hint.y]) : [count * 60 - 130, -70];
    markers.push({ name: title + ' · auto', point: { x, y }, color: orange, pin });
  }
  f.entrances?.forEach((p, i) => mark('P' + (i + 1), p));
  if (!f.entrances?.length) mark('Start', f.player?.at);
  f.fighters?.filter(active).forEach((a) =>
    actor(a.variant ?? a.character, a.at, (p) => {
      a.at = p;
    })
  );
  const targets = (f.targets ?? []).filter(
    (t) => active(t) && (!t.fighter || !fighter || fighter === t.fighter)
  );
  const rounds = [...new Set(targets.map((t) => t.round ?? 1))].sort((a, b) => a - b);
  const [preview, showRound] = useState(0);
  const round = rounds.length > 1 && rounds.includes(preview) ? preview : 0;
  const route = f.goal === 'route';
  f.targets?.forEach((t, i) => {
    if (!targets.includes(t)) return;
    const n = t.round ?? 1;
    const label = (route ? (t.grounded ? 'Pad ' : 'Ring ') : 'T') + (i + 1);
    mark(rounds.length > 1 ? 'R' + n + ' · ' + label : label, t, gold);
  });
  f.pickups?.forEach((t) => mark(t.name, t, green));
  mark('Reach', f.beacon, gold);
  mark(f.ally?.name ?? 'Ally', f.ally, blue);
  const waves = f.waves?.filter(active) ?? [];
  waves.forEach((w, i) =>
    w.npcs.filter(active).forEach((n) =>
      actor('W' + (i + 1) + ' ' + n.name, n.at, (p) => {
        n.at = p;
      })
    )
  );
  const pieces = draft.level?.pieces ?? [];
  const ground = draft.level
    ? pieces.flatMap((p) => {
        const points = outline(p).map(([x, y]) => [p.left + x, p.y + y]);
        if (points.length > 2) points.push(points[0]);
        return points.slice(1).map((b, i) => ({ a: points[i], b }));
      })
    : (stage?.scene.collision ?? [])
        .flatMap((c) => [c, mirroredCollision(stage!, c)])
        .flatMap((c) =>
          c ? [{ a: stagePointToWorld(stage!, c.from), b: stagePointToWorld(stage!, c.to) }] : []
        );
  const hints = courseHints(f, index, ground, fighter);
  const x = ground.flatMap((g) => [g.a[0], g.b[0]]),
    y = ground.flatMap((g) => [g.a[1], g.b[1]]);
  for (const piece of pieces) {
    if (piece.travel) {
      x.push(piece.left + piece.travel.x, piece.right + piece.travel.x);
      y.push(piece.y + piece.travel.y);
    }
  }
  for (const { point: p } of markers) {
    x.push(scaled(p.x, index));
    y.push(scaled(p.y, index));
  }
  for (const t of targets) {
    if (!t.glide || !active(t.glide)) continue;
    x.push(scaled(t.x, index) + scaled(t.glide.x ?? 0, index));
    y.push(scaled(t.y, index) + scaled(t.glide.y ?? 0, index));
  }
  const left = Math.min(-220, ...x) - 65,
    top = Math.min(-140, ...y) - 60;
  const width = Math.max(220, ...x) + 65 - left,
    height = Math.max(65, ...y) + 55 - top;
  const svg = useRef<SVGSVGElement>(null);
  const [drag, move] = useState<{ marker: number; x: number; y: number } | null>(null);
  const unit = width / 560;
  const [pieceDrag, place] = useState<{
    slot: number;
    anchor: number;
    offsetY: number;
    left: number;
    y: number;
  } | null>(null);
  const pointer = (e: React.PointerEvent) =>
    new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
  const first = (k: string) => project.pairs.find((p) => kindOf(p.body) === k)?.body.name ?? k;
  const point = { x: Math.round(((markers.length % 6) - 2.5) * 50), y: -50 };
  const actions: Record<string, () => void> = {
    Entrance: () => {
      (f.entrances ??= []).push(point);
    },
    Fighter: () => {
      (f.fighters ??= []).push({
        character: first('fighter'),
        level: 5,
        stocks: 1,
        at: point,
        marked: true,
      });
    },
    Wave: () => {
      (f.waves ??= []).push({
        after: f.waves?.length ? 180 : 0,
        npcs: [{ name: first('npc'), at: point, count: 1, marked: true }],
      });
    },
    Item: () => {
      let id = 1;
      while (f.pickups?.some((a) => a.id === 'item' + id)) id++;
      (f.pickups ??= []).push({ ...point, name: first('item'), id: 'item' + id });
    },
    [route ? 'Ring' : 'Target']: () => {
      (f.targets ??= []).push({ ...point, ...(round && { round }) });
    },
    ...(route && {
      Pad: () => {
        (f.targets ??= []).push({ ...point, grounded: true, ...(round && { round }) });
      },
    }),
    Ally: () => {
      f.ally = { ...point, name: first('npc'), health: 100 };
    },
    Beacon: () => {
      f.beacon = { ...point, radius: 36 };
    },
  };
  let clock = 0;
  return (
    <>
      <div className="ad-row">
        <b>{draft.level ? draft.level.site + ' · ' + pieces.length + ' pieces' : draft.stage}</b>
        <span>
          {f.goal} · {f.timeLimit ? scaled(f.timeLimit, index) / 60 + ' s' : 'No time limit'}
        </span>
      </div>
      <div className="ad-tools">
        {Object.entries(actions).map(([name, add]) => (
          <button
            key={name}
            disabled={(name === 'Ally' && !!f.ally) || (name === 'Beacon' && !!f.beacon)}
            onClick={() => {
              add();
              set(draft);
            }}
          >
            + {name}
          </button>
        ))}
      </div>
      {hints.length > 0 && (
        <ul className="ad-hints">
          {hints.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      {rounds.length > 1 && (
        <div className="ad-tools">
          <label>
            Preview round{' '}
            <select value={round} onChange={(e) => showRound(Number(e.target.value))}>
              <option value={0}>All</option>
              {rounds.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <svg
        aria-label="Stage placement"
        className="ad-board"
        ref={svg}
        viewBox={[left, top, width, height].join(' ')}
        onPointerMove={(e) => {
          if (!drag && !pieceDrag) return;
          const p = pointer(e);
          if (pieceDrag) {
            place({
              ...pieceDrag,
              left: Math.round(p.x - pieceDrag.anchor),
              y: Math.round(p.y - pieceDrag.offsetY),
            });
            return;
          }
          if (!drag) return;
          move({ ...drag, x: Math.round(p.x), y: Math.round(p.y) });
        }}
        onPointerCancel={() => {
          move(null);
          place(null);
        }}
        onPointerUp={() => {
          if (pieceDrag) {
            const piece = pieces[pieceDrag.slot];
            piece.right += pieceDrag.left - piece.left;
            piece.left = pieceDrag.left;
            piece.y = pieceDrag.y;
            place(null);
            set(draft);
            return;
          }
          if (!drag) return;
          const p = markers[drag.marker].point;
          markers[drag.marker].pin?.(p);

          p.x = setCell(p.x, index, drag.x);
          p.y = setCell(p.y, index, drag.y);
          move(null);
          set(draft);
        }}
      >
        <defs>
          <pattern id="ad-grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M0 40V0H40" stroke="#282f38" fill="none" />
          </pattern>
        </defs>
        <rect x={left} y={top} width={width} height={height} fill="url(#ad-grid)" />
        {pieces.map(({ kind, left, right, y, travel }, i) => {
          const active = pieceDrag?.slot === i;
          const points = outline(pieces[i]);
          const edges = surfaces(pieces[i], points);
          const tip = points[1][1];
          const color = points.length > 2 ? gold : blue;
          const width = right - left;
          return (
            <g
              key={i}
              transform={`translate(${active ? pieceDrag.left : left} ${active ? pieceDrag.y : y})`}
              style={{ cursor: active ? 'grabbing' : 'grab' }}
              onPointerDown={(e) => {
                const p = pointer(e);
                svg.current!.setPointerCapture(e.pointerId);
                place({ slot: i, anchor: p.x - left, offsetY: p.y - y, left, y });
              }}
            >
              <title>{[kind, left + ' – ' + right, y].join(' · ')}</title>
              {travel && (
                <g stroke={blue} strokeDasharray="5 4" pointerEvents="none">
                  <line x1={width / 2} x2={width / 2 + travel.x} y2={travel.y} />
                  <line
                    x1={travel.x}
                    x2={width + travel.x}
                    y1={travel.y}
                    y2={travel.y}
                    strokeWidth={2 * unit}
                  />
                </g>
              )}
              {points.length > 2 && (
                <polygon
                  points={points.map((pair) => pair.join(',')).join(' ')}
                  fill={color}
                  fillOpacity={0.1}
                  stroke={color}
                  strokeOpacity={0.55}
                />
              )}
              {kind === 'scaffold' && (
                <path
                  d={`M0 0 L${width} ${points[2][1]} M${width} 0 L0 ${points[2][1]}`}
                  stroke={color}
                  strokeOpacity={0.45}
                />
              )}
              {edges.map(([[x1, y1], [x2, y2]], edge) => (
                <g key={edge}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={3 * unit} />
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="transparent"
                    strokeWidth={14 * unit}
                  />
                </g>
              ))}
              <text
                x={(points[0][0] + points[1][0]) / 2}
                y={tip / 2 + 14 * unit}
                textAnchor="middle"
                fontSize={11 * unit}
                fill={color}
              >
                {active ? pieceDrag.left + ', ' + pieceDrag.y : i + 1 + ' · ' + kind}
              </text>
            </g>
          );
        })}
        {!draft.level &&
          ground.map(({ a, b }, i) => (
            <line
              key={i}
              x1={a[0]}
              y1={a[1]}
              x2={b[0]}
              y2={b[1]}
              stroke="#778899"
              strokeWidth={3 * unit}
            />
          ))}
        {markers.map(({ point: p, name, color }, i) => {
          const held = drag?.marker === i;
          const px = held ? drag.x : scaled(p.x, index),
            py = held ? drag.y : scaled(p.y, index);
          const target = targets.find((t) => t === p);
          if (target && round && (target.round ?? 1) !== round) return null;
          const glide = target?.glide;
          const shot = target?.shot;
          return (
            <g
              key={i}
              transform={'translate(' + px + ' ' + py + ')'}
              fill={color}
              onPointerDown={(e) => {
                svg.current!.setPointerCapture(e.pointerId);
                move({ marker: i, x: px, y: py });
              }}
              style={{ cursor: 'grab' }}
            >
              <title>{name + ' · ' + px + ', ' + py + (shot ? ' · ' + shot : '')}</title>
              {glide && active(glide) && (
                <line
                  x2={scaled(glide.x ?? 0, index)}
                  y2={scaled(glide.y ?? 0, index)}
                  stroke={color}
                  strokeWidth={2 * unit}
                  strokeDasharray="5 3"
                  pointerEvents="none"
                />
              )}
              {target &&
                (target.grounded ? (
                  <rect
                    x={-34}
                    y={-12}
                    width={68}
                    height={12}
                    rx={6}
                    stroke={gold}
                    fillOpacity=".3"
                  />
                ) : (
                  <circle r={18} stroke={color} fillOpacity=".14" />
                ))}
              {p === f.beacon && <circle r={f.beacon.radius} fillOpacity=".14" stroke={gold} />}
              {p === f.ally && f.repair && (
                <circle
                  r={f.repair.radius}
                  fillOpacity=".10"
                  stroke={blue}
                  strokeDasharray="5 3"
                  pointerEvents="none"
                />
              )}
              <circle r={unit * 7} stroke="#121417" strokeWidth={2 * unit} />
              <text y={-13 * unit} fontSize={13 * unit} textAnchor="middle">
                {held ? px + ', ' + py : name}
              </text>
            </g>
          );
        })}
      </svg>
      <small>
        {draft.level
          ? 'Drag pieces by their top edge. Gold is solid. Braced walls support wall jumps. Blue platforms allow drop-through. Dashes show lift travel.'
          : 'Drag markers in world units. Auto markers show suggested spawns. Drag to pin them.'}
      </small>
      <h3>Reinforcements</h3>
      {waves.map((w, i) => {
        clock += scaled(w.after ?? 0, index);
        return (
          <div className="ad-wave" key={i}>
            <span>
              {(clock / 60).toFixed(1)} s{' '}
              {w.left !== undefined ? '· ≤ ' + scaled(w.left, index) + ' left' : ''}
            </span>
            <b>
              Wave {i + 1}
              {w.repeat && ' · repeats'}
            </b>{' '}
            {w.npcs
              .filter(active)
              .map((n) => scaled(n.count, index) + ' × ' + n.name)
              .join(' + ')}
            <label>
              Delay
              <Numeric
                min={0}
                step={1}
                label={'Wave ' + (i + 1) + ' delay'}
                value={scaled(w.after ?? 0, index)}
                change={(n) => {
                  w.after = setCell(w.after ?? 0, index, n);
                  set(draft);
                }}
              />
            </label>
          </div>
        );
      })}
      {!waves.length && <small>All fighters and pickups enter at the start.</small>}
      {waves.length > 0 && (
        <small>Earliest arrival at 60 ticks/s. Enemy thresholds can delay subsequent waves.</small>
      )}
    </>
  );
}
export function Routes({
  nodes,
  selected,
  select,
  set,
}: {
  nodes: ChapterNode[];
  selected: number;
  select: (n: number) => void;
  set: (v: ChapterNode) => void;
}) {
  const [cleared, update] = useState(new Set<string>());
  const [note, report] = useState('');
  async function inspect(file: File) {
    try {
      const save = JSON.parse(await file.text());
      if (save?.version !== 1 || !save.results || typeof save.results !== 'object')
        throw Error('Expected version 1 challenge-results');
      const wins = new Set(
        Object.keys(save.results)
          .filter((k) => Number.isFinite(save.results[k]?.score) && save.results[k].score >= 0)
          .map((k) => k.split('/')[0])
      );
      const ids = nodes.filter((n) => wins.has(n.encounter)).map((n) => n.id);
      update(new Set(ids));
      report(ids.length + ' checkpoints cleared in ' + file.name);
    } catch (error) {
      report(String(error));
    }
  }
  const current = nodes[selected];
  const available = reachable(nodes, cleared);
  const open = new Set<string>();
  const points: { x: number; y: number }[] = [];
  let level = 0;
  while (open.size < nodes.length) {
    const layer = reachable(nodes, open).filter((n) => !open.has(n.id));
    layer.forEach((n, i) => {
      points[nodes.indexOf(n)] = { x: 82 + level * 164, y: i * 74 + 54 };
      open.add(n.id);
    });
    if (!layer.length) break;
    level++;
  }
  nodes.forEach((_, i) => (points[i] ??= { x: 82 + level * 164, y: i * 74 + 54 }));
  const width = Math.max(...points.map((p) => p.x)) + 84;
  const height = Math.max(...points.map((p) => p.y)) + 42;
  const toggle = (key: 'after' | 'requires', id: string) => {
    const old = current[key] ?? [];
    set({ ...current, [key]: old.includes(id) ? old.filter((n) => n !== id) : [...old, id] });
  };
  return (
    <>
      <h3>Chapter routes</h3>
      <div className="ad-map">
        <svg
          viewBox={'0 0 ' + width + ' ' + height}
          style={{ width: '100%', minWidth: width * 0.86, maxWidth: width * 1.1 }}
        >
          {nodes.map((n, i) =>
            [...n.after, ...(n.requires ?? [])].map((id, j) => {
              const from = points[nodes.findIndex((a) => a.id === id)],
                to = points[i];
              return (
                from && (
                  <path
                    key={i + '-' + j}
                    d={'M' + from.x + ' ' + from.y + 'L' + to.x + ' ' + to.y}
                    stroke={j < n.after.length ? orange : blue}
                    strokeDasharray={j < n.after.length ? '' : '5 4'}
                    strokeWidth={2}
                  />
                )
              );
            })
          )}
          {nodes.map((n, i) => (
            <g
              key={i}
              onClick={() => select(i)}
              style={{ cursor: 'pointer' }}
              transform={'translate(' + points[i].x + ' ' + points[i].y + ')'}
            >
              <rect
                x="-60"
                y="-24"
                width="120"
                height="48"
                rx="8"
                fill="#232830"
                stroke={selected === i ? orange : '#515c6a'}
                strokeWidth="2"
              />
              <text y="-3" textAnchor="middle" fill="white">
                {n.id.slice(0, 16)}
              </text>
              <text
                y="14"
                textAnchor="middle"
                fill={cleared.has(n.id) ? green : available.includes(n) ? blue : '#9ca6b3'}
              >
                {cleared.has(n.id) ? 'Cleared' : available.includes(n) ? 'Available' : 'Locked'}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <h3>Link {current.id}</h3>
      {(['after', 'requires'] as const).map((key) => (
        <div key={key} className="ad-tools">
          <span style={{ color: key === 'after' ? orange : blue }}>
            {key === 'after' ? 'Any of' : 'All of'}
          </span>
          {nodes
            .filter((n) => n !== current)
            .map((n, i) => (
              <button
                key={i}
                aria-pressed={current[key]?.includes(n.id) ?? false}
                onClick={() => toggle(key, n.id)}
              >
                {n.id}
              </button>
            ))}
        </div>
      ))}
      <h3>Simulate checkpoints</h3>
      <div className="ad-tools">
        {nodes.map((n, i) => (
          <label key={i}>
            <input
              type="checkbox"
              checked={cleared.has(n.id)}
              onChange={(e) => {
                const next = new Set(cleared);
                if (e.target.checked) next.add(n.id);
                else next.delete(n.id);
                update(next);
              }}
            />
            {n.id}
          </label>
        ))}
        <button onClick={() => update(new Set())}>Reset</button>
      </div>
      <label>
        Inspect challenge-results{' '}
        <input
          type="file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void inspect(file);
          }}
        />
      </label>
      <p>{note}</p>
      <small>
        Simulation is local. Launch any selected checkpoint without changing a player save.
      </small>
    </>
  );
}
