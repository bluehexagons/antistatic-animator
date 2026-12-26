import { useState, useRef, useEffect, useMemo } from 'react';
import { kindOf } from '../animator/project';
import type { EntityData } from '../animator/types';
import {
  assertions,
  differences,
  metrics,
  validateScenario,
  type Run,
  type Scenario,
} from '../runtime/scenario';
import { NumberInput } from './NumberInput';

interface Props {
  root: string;
  bodies: EntityData[];
  body?: EntityData;
  stage?: string;
  move?: string;
  frames: number;
  dirty: boolean;
  saves: number;
  open: boolean;
  close: () => void;
}

// A common camera keeps world-space movement visible when comparing two runs.
function traceBounds(runs: Run[]) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  const include = (x: number, y: number, radius: number) => {
    left = Math.min(left, x - radius);
    right = Math.max(right, x + radius);
    top = Math.min(top, y - radius);
    bottom = Math.max(bottom, y + radius);
  };
  for (const run of runs)
    for (const sample of run.samples) {
      for (const e of sample.entities) {
        include(e.x, e.y - 14, 50);
        for (const [x, y, x2, y2, r] of e.pose) {
          include(e.x + x, e.y + y, r);
          include(e.x + x2, e.y + y2, r);
        }
      }
      for (const b of sample.hits) {
        include(b.x, b.y, b.radius);
        include(b.x2, b.y2, b.radius);
      }
    }
  return [left - 6, top - 6, right - left + 12, bottom - top + 12].join(' ');
}

function Trace({
  run,
  index,
  paths,
  viewBox,
  label,
}: {
  run: Run;
  index: number;
  paths: boolean;
  viewBox: string;
  label: string;
}) {
  const sample = run.samples[index];
  return (
    <svg className="trace" aria-label={label + ' poses and hit trails'} viewBox={viewBox}>
      {sample.platforms?.map((p) => (
        <line
          key={p.index}
          x1={p.x}
          y1={p.y}
          x2={p.x2}
          y2={p.y2}
          stroke={p.hazardous ? 'var(--hit)' : 'var(--fg-mute)'}
          strokeWidth={p.top ? 1.4 : 0.7}
        >
          <title>{'#' + p.index + (p.hazardous ? ' · hazard' : '')}</title>
        </line>
      ))}
      {paths &&
        [0, 1].map((p) => (
          <polyline
            key={p}
            points={run.samples
              .map((s) => s.entities.find((e) => e.player === p))
              .map((e) => (e ? e.x + ',' + e.y : ''))
              .join(' ')}
            fill="none"
            stroke={p ? 'var(--accent-warm)' : 'var(--good)'}
            strokeWidth="1"
          />
        ))}
      {sample.entities.map((e, i) => (
        <g key={i} transform={'translate(' + e.x + ' ' + e.y + ')'}>
          {e.pose.map(([x, y, x2, y2, r], j) => (
            <line
              key={j}
              x1={x}
              y1={y}
              x2={x2}
              y2={y2}
              stroke={e.player === 1 ? '#78bcf8' : 'var(--hurt)'}
              strokeWidth={2 * r}
              strokeLinecap="round"
              opacity=".6"
            />
          ))}
          <text x="0" y="10" fill="var(--fg)" fontSize="4" textAnchor="middle">
            {e.name}
          </text>
        </g>
      ))}
      {sample.hits.map((b, i) => (
        <line
          key={i}
          x1={b.x}
          y1={b.y}
          x2={b.x2}
          y2={b.y2}
          stroke="var(--hit)"
          strokeWidth={2 * b.radius}
          strokeLinecap="round"
          opacity=".8"
        />
      ))}
    </svg>
  );
}

function Result({ run, baseline }: { run: Run; baseline: Run | null }) {
  const viewBox = useMemo(() => traceBounds(baseline ? [baseline, run] : [run]), [run, baseline]);
  const data = useMemo(() => metrics(run), [run]);
  const [frame, setFrame] = useState(data.firstHit ?? 1);
  const [paths, setPaths] = useState(true);
  const n = Math.min(frame, run.samples.length);
  const current = run.samples[n - 1];
  const changes = useMemo(
    () =>
      baseline && baseline.samples.length === run.samples.length
        ? differences(baseline, run)
        : null,
    [run, baseline]
  );
  const failed = useMemo(() => assertions(run), [run]);
  return (
    <>
      <p className="playSummary">
        First hit {data.firstHit ?? '—'} · Damage {Number(data.damage.toFixed(3))} ·{' '}
        {data.active.length} active frames
      </p>
      {failed.length > 0 && (
        <div className="gamePanelError">
          {failed
            .map(
              (f) =>
                f.key +
                ' expected ' +
                JSON.stringify(f.expected) +
                ', got ' +
                JSON.stringify(f.actual)
            )
            .join(' · ')}
        </div>
      )}
      {baseline && !changes && (
        <p>
          Baseline has {baseline.samples.length} frames. Use the same length to count changed
          frames.
        </p>
      )}
      {changes && (
        <p>
          {changes.length} changed {changes.length === 1 ? 'frame' : 'frames'}{' '}
          {changes[0] && (
            <button className="btn" onClick={() => setFrame(changes[0].frame)}>
              First difference · {changes[0].frame}
            </button>
          )}
        </p>
      )}
      {baseline &&
        Object.keys(run.images).some(
          (f) => baseline.images[+f] && baseline.images[+f] !== run.images[+f]
        ) && (
          <div className="gamePanelActions">
            Changed captures{' '}
            {Object.keys(run.images)
              .filter((f) => baseline.images[+f] && baseline.images[+f] !== run.images[+f])
              .map((f) => (
                <button key={f} className="btn" onClick={() => setFrame(+f)}>
                  {f}
                </button>
              ))}
          </div>
        )}
      <div className="traces">
        {baseline && baseline.samples[n - 1] && (
          <Trace viewBox={viewBox} label="Baseline" run={baseline} index={n - 1} paths={paths} />
        )}
        <Trace viewBox={viewBox} label="Current" run={run} index={n - 1} paths={paths} />
      </div>
      <div className="gamePanelActions">
        <button
          className="btn"
          aria-label="Previous test frame"
          disabled={n === 1}
          onClick={() => setFrame(n - 1)}
        >
          ‹
        </button>
        <input
          type="range"
          min={1}
          max={run.samples.length}
          value={n}
          aria-label="Test frame"
          onChange={(e) => setFrame(+e.target.value)}
        />
        <button
          className="btn"
          aria-label="Next test frame"
          disabled={n === run.samples.length}
          onClick={() => setFrame(n + 1)}
        >
          ›
        </button>
        {n} / {run.samples.length}
        <label>
          <input type="checkbox" checked={paths} onChange={() => setPaths(!paths)} /> Paths
        </label>
      </div>
      {current.platforms && (
        <details>
          <summary>
            Collision · {current.platforms.length} segments
            {current.platformsTruncated ? ' (truncated)' : ''}
          </summary>
          <div className="testReadout">
            {current.platforms.map((p) => (
              <div key={p.index}>
                #{p.index} {p.top ? 'floor' : ''} {p.hazardous ? 'hazard' : ''} · ({p.x.toFixed(1)},{' '}
                {p.y.toFixed(1)}) → ({p.x2.toFixed(1)}, {p.y2.toFixed(1)})
              </div>
            ))}
          </div>
        </details>
      )}
      <div className="testReadout">
        {current.entities.map((e, i) => (
          <div key={i}>
            {e.name} / {e.move} · {Number(e.damage.toFixed(2))}% · ({e.x.toFixed(1)},{' '}
            {e.y.toFixed(1)}) · Δ ({e.dx.toFixed(1)}, {e.dy.toFixed(1)})
          </div>
        ))}
      </div>
      {Object.keys(run.images).length > 0 && (
        <div className="gamePanelActions">
          Captures{' '}
          {Object.keys(run.images).map((f) => (
            <button key={f} className="btn" onClick={() => setFrame(+f)}>
              {f}
            </button>
          ))}
        </div>
      )}
      {run.images[n] && (
        <div className="traces">
          {baseline?.images[n] && <img alt="Before" src={baseline.images[n]} />}
          <img alt="Current" src={run.images[n]} />
        </div>
      )}
    </>
  );
}

export function Playtest({
  root,
  bodies,
  body,
  move,
  stage,
  frames,
  saves,
  dirty,
  open,
  close,
}: Props) {
  const fighter = body && kindOf(body) === 'fighter' ? body.name : 'Silicon';
  const [scenario, setScenario] = useState<Scenario>({
    fighter,
    opponent: fighter === 'Carbon' ? 'Silicon' : 'Carbon',
    stage: stage || 'Plane',
    geometry: !!stage,
    frames: Math.min(300, Math.max(1, frames || 30)),
    setup: {
      entity: body?.name ?? fighter,
      move: move || undefined,
      face: 1,
      distance: 28,
      damage: 0,
      height: 0,
      speed: 5,
    },
  });
  const [result, setResult] = useState<{ run: Run; saves: number } | null>(null);
  const run = result?.run;
  const [baseline, setBaseline] = useState<Run | null>(null);
  const [auto, setAuto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [json, setJson] = useState('');
  const [capture, setCapture] = useState((scenario.captures ?? []).join(','));
  const seen = useRef(saves);
  const { setup } = scenario;
  const change = (patch: Partial<typeof setup>) =>
    setScenario({ ...scenario, setup: { ...setup, ...patch } });
  const request = { ...scenario, captures: capture.trim() ? capture.split(',').map(Number) : [] };
  const stale =
    result &&
    (dirty ||
      saves !== result.saves ||
      JSON.stringify(request) !== JSON.stringify(result.run.scenario));
  const start = async () => {
    if (busy || dirty) return;
    setError('');
    setBusy(true);
    try {
      validateScenario(request);
      const next = await window.electronAPI.runScenario(root, request);
      metrics(next);
      setResult({ run: next, saves });
    } catch (e) {
      setError((e as Error).message);
      setAuto(false);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!auto) {
      seen.current = saves;
      return;
    }
    if (seen.current !== saves && !dirty && !busy) {
      seen.current = saves;
      void start();
    }
  }, [saves, auto, dirty, busy]);
  const list = (kind: 'item' | 'fighter') =>
    bodies.filter((b) => kindOf(b) === kind).map((b) => <option key={b.name}>{b.name}</option>);
  if (!open) return null;
  return (
    <aside
      className="playtest"
      aria-label="Playtest"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
        e.stopPropagation();
      }}
    >
      <header>
        <strong>
          Training · {setup.entity} {setup.move}
        </strong>
        <button className="iconBtn" aria-label="Hide playtest" onClick={close}>
          ×
        </button>
      </header>
      <p className="gamePanelHint">
        Runs the selected checkout with a fixed seed. Only run game code you trust.
      </p>
      <details open={!run}>
        <summary>Test conditions</summary>
        <div className="gamePanelForm">
          <label>
            Stage
            <input
              value={scenario.stage}
              onChange={(e) => setScenario({ ...scenario, stage: e.target.value })}
            />
          </label>
          {(stage || !body || kindOf(body) !== 'fighter' || setup.entity !== body.name) && (
            <label>
              Fighter
              <select
                value={scenario.fighter}
                onChange={(e) =>
                  setScenario({
                    ...scenario,
                    fighter: e.target.value,
                    setup:
                      setup.entity === scenario.fighter
                        ? { ...setup, entity: e.target.value }
                        : setup,
                  })
                }
              >
                {list('fighter')}
              </select>
            </label>
          )}
          <label>
            Opponent
            <select
              value={scenario.opponent}
              onChange={(e) => setScenario({ ...scenario, opponent: e.target.value })}
            >
              {list('fighter')}
            </select>
          </label>
          <label>
            Frames
            <NumberInput
              min={1}
              max={300}
              value={scenario.frames}
              onChange={(frames) => setScenario({ ...scenario, frames })}
            />
          </label>
          <label>
            Facing
            <select value={setup.face ?? 1} onChange={(e) => change({ face: +e.target.value })}>
              <option value="1">Right</option>
              <option value="-1">Left</option>
            </select>
          </label>
          {(['distance', 'damage', 'height', 'speed', 'floor', 'x'] as const).map((k) => (
            <label key={k}>
              {
                {
                  distance: 'Target distance',
                  damage: 'Target damage',
                  height: 'Start height',
                  speed: 'Launch speed',
                  floor: 'Floor index',
                  x: 'Start X',
                }[k]
              }
              <NumberInput
                aria-label={'Playtest ' + k}
                value={setup[k]}
                placeholder="Auto"
                onClear={() => change({ [k]: undefined })}
                onChange={(v) => change({ [k]: v })}
              />
            </label>
          ))}
          {run?.scenario.stage === scenario.stage && run.samples[0]?.platforms && (
            <label>
              Start on segment
              <select
                aria-label="Start on segment"
                value={setup.floor ?? ''}
                onChange={(e) =>
                  change({
                    x: undefined,
                    floor: e.target.value === '' ? undefined : Number(e.target.value),
                  })
                }
              >
                <option value="">Longest floor</option>
                {run.samples[0].platforms
                  .filter((p) => p.top && p.x2 > p.x)
                  .map((p) => (
                    <option key={p.index} value={p.index}>
                      #{p.index} {p.hazardous ? 'hazard ' : ''}· X {p.x.toFixed(0)}…
                      {p.x2.toFixed(0)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label>
            Equip
            <select
              value={setup.equip ?? ''}
              onChange={(e) => change({ equip: e.target.value || undefined })}
            >
              <option value="">None</option>
              {list('item')}
            </select>
          </label>
          <label>
            Capture frames
            <input
              placeholder="1,5,12"
              value={capture}
              onChange={(e) => setCapture(e.target.value)}
            />
          </label>
        </div>
        <div className="gamePanelActions">
          <button
            className="btn"
            onClick={() =>
              setCapture(
                [...new Set([1, Math.ceil(scenario.frames / 2), scenario.frames])].join(',')
              )
            }
          >
            Capture start, middle and end
          </button>
          <label>
            <input
              type="checkbox"
              checked={scenario.geometry ?? false}
              onChange={(e) => setScenario({ ...scenario, geometry: e.target.checked })}
            />{' '}
            Show collision
          </label>
        </div>
        <label>
          <input
            type="checkbox"
            checked={setup.hold ?? false}
            onChange={(e) => change({ hold: e.target.checked })}
          />{' '}
          Start holding the opponent
        </label>
      </details>
      <div className="gamePanelActions">
        <button className="btn primary" disabled={busy || dirty} onClick={() => void start()}>
          {busy ? 'Running…' : dirty ? 'Save to test' : 'Run test'}
        </button>
        <label>
          <input
            type="checkbox"
            checked={auto}
            disabled={!run}
            onChange={(e) => setAuto(e.target.checked)}
          />{' '}
          Repeat on save
        </label>
        {run && (
          <button
            className="btn"
            disabled={busy || (!baseline && !!stale)}
            onClick={() => setBaseline(baseline ? null : run)}
          >
            {baseline ? 'Clear baseline' : 'Pin baseline'}
          </button>
        )}
      </div>
      {error && (
        <div role="alert" className="gamePanelError">
          {error}
        </div>
      )}
      {stale && (
        <p role="status" className="gamePanelHint">
          Showing the last run. Run again to test the current settings and saved files.
        </p>
      )}
      {run && <Result run={run} baseline={baseline} />}
      <details>
        <summary>Scenario JSON</summary>
        <p>Copy this test to a file for the play CLI, or paste a saved test here.</p>
        <div className="gamePanelActions">
          <button
            className="btn"
            onClick={() => {
              try {
                validateScenario(request);
                setJson(JSON.stringify(request, null, 2));
                setError('');
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Export setup
          </button>
          {run && (
            <button
              className="btn"
              disabled={busy || !!stale}
              onClick={() =>
                setJson(JSON.stringify({ ...run.scenario, expect: metrics(run) }, null, 2))
              }
            >
              Record assertions
            </button>
          )}
          <button
            className="btn"
            disabled={!json || busy}
            onClick={() => {
              try {
                const next = JSON.parse(json);
                validateScenario(next);
                setScenario(next);
                setCapture((next.captures ?? []).join(','));
                setAuto(false);
                setResult(null);
                setBaseline(null);
                setError('');
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Load setup
          </button>
        </div>
        <textarea
          aria-label="Scenario JSON"
          value={json}
          onChange={(e) => setJson(e.target.value)}
        />
      </details>
    </aside>
  );
}
