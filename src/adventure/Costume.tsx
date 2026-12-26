import { useState } from 'react';
import { kindOf, type Project, type Pair } from '../animator/project';
import { moveLinks } from '../animator/operations/animation-map';
import { sampleFrame } from '../animator/operations/frame-data';
import { useModelSource, useParts } from '../app/models';
import { ModelLayer } from '../app/ModelLayer';
import { fighterParts } from '../models/entities';
import { fighterModels } from '../models/placement';
import { applyFinish, type Rgb } from '../models/surface';
import { stageLighting } from '../models/stage';
import type { StageDocument } from '../stage/types';
import type { Slot, Variant } from './data';

function rgb([h, s, l]: number[]): Rgb {
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}
function hsl(hex: string) {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)!
    .map((v) => parseInt(v, 16) / 255);
  const high = Math.max(r, g, b),
    low = Math.min(r, g, b),
    d = high - low,
    l = (high + low) / 2;
  const h = !d ? 0 : high === r ? (g - b) / d : high === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [((h + 6) % 6) / 6, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l].map((n) =>
    Number(n.toFixed(4))
  );
}
const hex = (c: number[]) =>
  '#' +
  rgb(c)
    .map((n) =>
      Math.round(n * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('');
const primary = [0.54, 0.65, 0.53];
const palette = (v: Variant, i: number) => {
  const [h, s, l] = v.look?.color ?? primary;
  return v.look?.slots?.[i]?.color ?? [h, s, Math.min(1, l * (0.68 + i * 0.13))];
};
function Portrait({
  pair,
  variant,
  stage,
  move,
}: {
  pair: Pair;
  variant: Variant;
  stage?: StageDocument;
  move: string;
}) {
  const source = useModelSource();
  const body = structuredClone(pair.body);
  for (const a of variant.attachments ?? []) {
    const list = body.hurtbubbles.find((b) => b.name === a.bone)?.prefab?.models;
    if (list && a.replace === undefined) list.push({ name: a.model });
    else if (list && a.replace !== undefined && list[a.replace])
      list[a.replace] = { ...list[a.replace], name: a.model };
  }
  const parts = useParts(source, fighterParts(body));
  const [unavailable, disable] = useState(false);
  const [failure] = useState(() => () => disable(true));
  const animation = pair.moves[variant.moves?.[move] ?? move] ?? pair.moves.idle;
  if (!animation || !source || unavailable || animation.keyframes.length < 2)
    return <small>Model preview unavailable</small>;
  const pose = sampleFrame(body, animation, 1).pose;
  if (!pose) return null;
  const models = fighterModels(body, pose, [], parts, source.surface);
  const styles = body.styles as
    | {
        bubbles?: Record<string, number | number[]>;
        material?: Slot['finish'];
        materials?: Slot['finish'][];
      }[]
    | undefined;
  const style = styles?.[(variant.look?.style ?? 0) % styles.length];

  for (const model of models) {
    const [bone, part] = model.key.split('/').map(Number);
    model.surfaces = model.surfaces.map((s, i) => {
      const colors = style?.bubbles?.[body.hurtbubbles[bone].name] ?? 0;
      const id = Array.isArray(colors) ? (colors[(part + i) % colors.length] ?? 0) : colors;
      const material = variant.look?.slots?.[id]?.finish;
      return applyFinish(
        { ...s, color: rgb(palette(variant, id)) },
        { ...style?.material, ...style?.materials?.[id], ...variant.look?.finish, ...material }
      );
    });
  }
  return (
    <div className="ad-portrait">
      <ModelLayer
        width={320}
        height={300}
        scale={3.65}
        originX={160}
        originY={237}
        perspective={false}
        models={models}
        lighting={stage ? stageLighting(stage, []) : null}
        onUnavailable={failure}
      />
    </div>
  );
}
function flight(pair: Pair, v: Variant) {
  const speed = v.physics?.airSpeed ?? Number(pair.body.airSpeed ?? 3);
  const gravity = v.physics?.fallSpeed ?? Number(pair.body.fallSpeed ?? 1);
  let dy = v.jumpSpeed ?? Number(pair.moves.hop?.keyframes.find((k) => k.fullJump)?.fullJump ?? 15);
  const points = [[0, 0]];
  while (points.length < 240) {
    const [x, y] = points.at(-1)!;
    if (y + dy < 0) break;
    points.push([x + speed, y + dy]);
    dy = Math.max(dy - gravity, -(v.physics?.maxFallSpeed ?? Number(pair.body.maxFallSpeed ?? 7)));
  }
  return points;
}
export function Costume({
  v,
  project,
  set,
}: {
  v: Variant;
  project: Project;
  set: (v: Variant) => void;
}) {
  const [light, choose] = useState('');
  const [move, assign] = useState('idle');
  const [other, compare] = useState('');
  const [slot, focus] = useState(-1);
  const pairs = project.pairs.filter((p) => kindOf(p.body) === 'fighter');
  const pair = pairs.find((p) => p.body.name === v.base);
  if (!pair) return <small>Select a base fighter.</small>;
  const reference = pairs.find((p) => p.body.name === other) ?? pair;
  const stages = [...project.stages.values()];
  const stage = stages.find((s) => s.name === light);
  const look = v.look ?? {};
  const styles = pair.body.styles as { rules: string[] }[] | undefined;
  const size = styles?.[(look.style ?? 0) % styles.length]?.rules?.length ?? 6;
  const mutate = (delta: Slot) => {
    if (slot < 0) set({ ...v, look: { ...look, ...delta } });
    else {
      const slots = Array.from(
        { length: Math.max(slot + 1, look.slots?.length ?? 0) },
        (_, i) => look.slots?.[i] ?? {}
      );
      slots[slot] = { ...slots[slot], ...delta };
      set({ ...v, look: { ...look, slots } });
    }
  };
  const color = slot < 0 ? (look.color ?? primary) : palette(v, slot);
  const selected = slot < 0 ? look : look.slots?.[slot];
  const paths = [flight(reference, { base: reference.body.name }), flight(pair, v)];
  const maxX = Math.max(1, ...paths.map((p) => p.at(-1)![0])),
    maxY = Math.max(1, ...paths.flatMap((p) => p.map((q) => q[1])));
  const target = pair.moves[v.moves?.[move] ?? move] ?? pair.moves.idle;
  const links = target ? moveLinks(target) : [];
  return (
    <>
      <div className="ad-tools">
        <label>
          Compare{' '}
          <select value={reference.body.name} onChange={(e) => compare(e.target.value)}>
            {pairs.map((p) => (
              <option key={p.file}>{p.body.name}</option>
            ))}
          </select>
        </label>
        <label>
          Lighting{' '}
          <select value={light} onChange={(e) => choose(e.target.value)}>
            <option value="">Studio</option>
            {stages.map((s) => (
              <option key={s.name}>{s.name}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="ad-pair">
        <Portrait
          pair={reference}
          variant={{ base: reference.body.name }}
          stage={stage}
          move={move}
        />
        <Portrait pair={pair} variant={v} stage={stage} move={move} />
      </div>
      <small>
        Base and variant · approximate slot colors. Playtest for procedural materials and seeded
        palettes.
      </small>
      <h3>Palette</h3>
      <div className="ad-tools">
        {Array.from({ length: size + 1 }, (_, i) => i - 1).map((i) => (
          <button
            key={i}
            onClick={() => focus(i)}
            aria-pressed={slot === i}
            style={{
              borderBottom: '5px solid ' + hex(i < 0 ? (look.color ?? primary) : palette(v, i)),
            }}
          >
            {i < 0 ? 'Base' : i + 1}
          </button>
        ))}
      </div>
      <div className="ad-tools">
        <input
          aria-label="Costume color"
          type="color"
          value={hex(color)}
          onChange={(e) =>
            mutate({ color: slot < 0 ? [...hsl(e.target.value), 1] : hsl(e.target.value) })
          }
        />
        <button
          onClick={() =>
            set({
              ...v,
              look: { ...look, seed: Array.from(crypto.getRandomValues(new Uint32Array(4))) },
            })
          }
        >
          New seed
        </button>
        <button
          onClick={() => {
            const [h, s, l] = color;
            set({
              ...v,
              look: {
                ...look,
                slots: Array.from({ length: size }, (_, i) => ({
                  ...look.slots?.[i],
                  color: [h, s, Number(Math.min(1, l * (0.55 + i / (size - 1 || 1))).toFixed(3))],
                })),
              },
            });
          }}
        >
          Fill gradient
        </button>
      </div>
      {['metallic', 'roughness', 'clearcoat', 'transmission', 'emissiveStrength'].map((k) => (
        <label className="ad-range" key={k}>
          {k}
          <input
            type="range"
            min="0"
            max={k === 'emissiveStrength' ? 8 : 1}
            step=".01"
            value={Number(selected?.finish?.[k] ?? look.finish?.[k] ?? 0)}
            onChange={(e) =>
              mutate({
                finish: {
                  ...selected?.finish,
                  [k]: +e.target.value,
                  ...(k === 'emissiveStrength' ? { emissiveColor: 'palette' } : {}),
                },
              })
            }
          />
        </label>
      ))}
      <h3>Move transitions</h3>
      <div className="ad-tools">
        <select aria-label="Move preview" value={move} onChange={(e) => assign(e.target.value)}>
          {Object.keys(pair.moves).map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        → {v.moves?.[move] ?? move}
        {[...new Set(links.map((l) => l.target))].map((n) => (
          <button key={n} disabled={!Object.hasOwn(pair.moves, n)} onClick={() => assign(n)}>
            → {n}
          </button>
        ))}
      </div>
      <h3>Full jump estimate</h3>
      <svg viewBox="0 0 400 108" className="ad-jump">
        {paths.map((p, i) => (
          <polyline
            fill="none"
            key={i}
            strokeWidth={2}
            stroke={i ? '#ff9654' : '#73c8ee'}
            points={p
              .map(([x, y]) => [10 + (x / maxX) * 380, 104 - (y / maxY) * 98].join(','))
              .join(' ')}
          />
        ))}
      </svg>
      <small>
        Air travel at full speed · {paths.map((p) => Math.round(p.at(-1)![0])).join(' → ')} units.
        Excludes friction, recovery moves and extra jumps.
      </small>
    </>
  );
}
