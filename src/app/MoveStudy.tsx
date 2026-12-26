import { useMemo, useState } from 'react';
import { analyze } from '../animator/operations/analysis';
import { sampleFrame } from '../animator/operations/frame-data';
import { entityLinks, kindOf, readProject, type SearchRow } from '../animator/project';
import { useAnimator } from '../animator/context/AnimatorContext';
import { library } from '../storage/library';

type Study = ReturnType<typeof analyze>;
function Coverage({ a, b }: { a: Study; b: Study | null }) {
  if (!a.coverage.length && !b?.coverage.length) return null;
  const bounds = [a.bounds, b?.bounds];
  const x = Math.min(0, ...bounds.map((v) => v?.left ?? 0)) - 5;
  const y = Math.min(0, ...bounds.map((v) => v?.bottom ?? 0)) - 5;
  const w = Math.max(0, ...bounds.map((v) => v?.right ?? 0)) - x + 5;
  const h = Math.max(0, ...bounds.map((v) => v?.top ?? 0)) - y + 5;
  return (
    <svg
      aria-label="Combined hit coverage"
      className="coverage"
      viewBox={[x, -y - h, w, h].join(' ')}
    >
      <path
        d={'M' + x + ' 0h' + w + ' M0 ' + (-y - h) + 'v' + h}
        stroke="var(--fg-mute)"
        strokeWidth=".3"
      />
      {[a, b].map((s, i) => (
        <g key={i} opacity=".6" stroke={i ? '#69c6f6' : 'var(--accent)'}>
          {s?.coverage.slice(0, 5000).map((p, k) => (
            <line
              key={k}
              x1={p.x}
              y1={-p.y}
              x2={p.x2}
              y2={-p.y2}
              strokeWidth={p.r * 2}
              strokeLinecap="round"
            />
          ))}
        </g>
      ))}
    </svg>
  );
}

export function MoveStudy({ jump }: { jump?: (k: number, tick: number) => void }) {
  const { state } = useAnimator();
  const body = state.character!,
    animation = state.animation!;
  const [compare, set] = useState('');
  const second =
    state.parsed && Object.hasOwn(state.parsed, compare) ? state.parsed[compare] : undefined;
  const a = useMemo(() => analyze(body, animation), [animation, body]);
  const b = useMemo(() => (second ? analyze(body, second) : null), [body, second]);
  const laneNames = [...new Set(a.markers.map((m) => m.kind))];
  return (
    <>
      <select
        className="filterInput"
        value={compare}
        aria-label="Compare move"
        onChange={(e) => set(e.target.value)}
      >
        <option value="">Compare with…</option>
        {Object.keys(state.parsed ?? {})
          .filter((n) => n !== state.animationName)
          .map((n) => (
            <option key={n}>{n}</option>
          ))}
      </select>
      <table className="studyTable">
        <thead>
          <tr>
            <th>Frames</th>
            <th>{state.animationName}</th>
            {b && <th>{compare}</th>}
          </tr>
        </thead>
        <tbody>
          {(['duration', 'windup', 'recovery', 'interruptibleFrom'] as const).map((k, i) => (
            <tr key={k}>
              <td>{['Length', 'Windup', 'Recovery', 'Interruptible'][i]}</td>
              <td>{a.timing[k] ?? '—'}</td>
              {b && <td>{b.timing[k] ?? '—'}</td>}
            </tr>
          ))}
          <tr>
            <td>Reach X</td>
            {[a, ...(b ? [b] : [])].map((s, i) => (
              <td key={i}>
                {s.bounds ? s.bounds.left.toFixed(1) + '…' + s.bounds.right.toFixed(1) : '—'}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <Coverage a={a} b={b} />
      {(a.coverage.length > 5000 || (b?.coverage.length ?? 0) > 5000) && (
        <p>Showing the first 5000 hit samples per move. Reach includes all samples.</p>
      )}
      {(a.limited || b?.limited) && <p>Coverage available for moves up to 3000 frames.</p>}
      <p className="stageHint">
        Pose units at a fixed origin. Use Playtest for motion, conditions and launch paths.
      </p>
      {laneNames.map((kind) => (
        <div className="studyLane" key={kind}>
          <span>{kind}</span>
          <div>
            {a.markers
              .filter((m) => m.kind === kind)
              .map((m, i) => (
                <button
                  type="button"
                  key={i}
                  title={'F' + m.first + '–' + m.last + ' · ' + m.label}
                  onClick={() => {
                    const frame = sampleFrame(body, animation, m.first);
                    jump?.(frame.keyframe, frame.tick);
                  }}
                >
                  <span
                    style={{
                      left: (100 * (m.first - 1)) / a.timing.duration + '%',
                      width: (100 * (m.last - m.first + 1)) / a.timing.duration + '%',
                    }}
                  />
                  {m.first} · {m.label}
                </button>
              ))}
          </div>
        </div>
      ))}
    </>
  );
}
export function Links({ select, file }: { select: (row: SearchRow) => boolean; file: string }) {
  const { state } = useAnimator();
  const body = state.character!;
  const project = useMemo(
    () =>
      readProject(new Map(library.files().map((f) => [f.name, f.content])), {
        body,
        moves: state.parsed ?? {},
        file,
      }),
    [file, body, state.parsed, library.version]
  );
  const links = entityLinks(project.pairs, body.name);
  return (
    <>
      {!links.length && <div className="stageHint">No linked entities</div>}
      {links.map((link, i) => {
        const incoming = body.name === link.to;
        const file = incoming ? link.source : link.destination;
        const pair = project.pairs.find((p) => p.file === file);
        const move = incoming
          ? link.move
          : pair && ['airborne', 'idle'].find((name) => Object.hasOwn(pair.moves, name));
        return (
          <button
            key={i}
            type="button"
            className="hitRange"
            disabled={!pair}
            onClick={() =>
              pair &&
              select({
                file: pair.file,
                entity: pair.body.name,
                kind: kindOf(pair.body),
                move,
                keyframe: incoming ? link.keyframe : 0,
                detail: link.path,
              })
            }
          >
            <strong>{incoming ? '← ' + link.from : '→ ' + link.to}</strong> {link.move} ·{' '}
            {link.path}
          </button>
        );
      })}
    </>
  );
}
