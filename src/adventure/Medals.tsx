import { useState } from 'react';
import { medalGoals, scaled, type Encounter } from './data';
import { Numeric } from './Numeric';
const names = ['Bronze', 'Silver', 'Gold', 'Platinum'];
export function Medals({
  entry,
  index,
  fighter,
  set,
}: {
  entry: Encounter;
  index: number;
  fighter: string;
  set: (entry: Encounter) => void;
}) {
  const [solo, select] = useState(false);
  const custom = solo && index < 3;
  const high = entry.score === 'distance' || entry.score === 'points';
  const basis = high ? entry.fight.sport?.target : entry.fight.timeLimit;
  const limits = custom ? entry.fighterMedals?.[fighter] : entry.medals;
  const goals = limits && basis ? medalGoals(limits, scaled(basis, index), high) : [];
  const update = (next?: number[]) => {
    const e = structuredClone(entry);
    if (custom) {
      if (next) (e.fighterMedals ??= {})[fighter] = next;
      else if (e.fighterMedals) {
        delete e.fighterMedals[fighter];
        if (!Object.keys(e.fighterMedals).length) delete e.fighterMedals;
      }
    } else if (next) e.medals = next;
    else delete e.medals;
    set(e);
  };
  return (
    <details className="ad-medals">
      <summary>Medal goals · {custom ? fighter : 'All fighters'}</summary>
      <div className="ad-tools">
        <button aria-pressed={!custom} onClick={() => select(false)}>
          Default
        </button>
        <button disabled={index >= 3} aria-pressed={custom} onClick={() => select(true)}>
          {fighter} solo
        </button>
        <button
          onClick={() =>
            update(
              limits
                ? undefined
                : custom && entry.medals
                  ? entry.medals
                  : high
                    ? [100, 120, 140, 160]
                    : [100, 75, 50, 35]
            )
          }
        >
          {limits ? 'Remove' : 'Add goals'}
        </button>
      </div>
      {limits && (
        <>
          <p>{high ? 'Percent of target, increasing' : 'Percent of time limit, decreasing'}</p>
          <div className="ad-goals">
            {names.map((name, i) => {
              const goal = goals[i];
              return (
                <label key={name}>
                  {name}
                  <Numeric
                    label={name + ' percent'}
                    value={limits[i]}
                    min={1}
                    max={2000}
                    step={1}
                    change={(v) => update(limits.with(i, v))}
                  />
                  {basis && (
                    <small>
                      {high
                        ? goal + (entry.score === 'distance' ? ' m' : ' pts')
                        : (Math.floor((goal * 100) / 60) / 100).toFixed(2) + ' s'}
                    </small>
                  )}
                </label>
              );
            })}
          </div>
          {limits.some((v, i) => i > 0 && (high ? v <= limits[i - 1] : v >= limits[i - 1])) && (
            <strong>Each goal must be harder than the last.</strong>
          )}
        </>
      )}
    </details>
  );
}
