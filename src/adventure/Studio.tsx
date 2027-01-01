import { useEffect, useMemo, useRef, useState } from 'react';
import { readProject, kindOf } from '../animator/project';
import { library } from '../storage/library';
import { Numeric } from './Numeric';
import { playable, reservedEncounterIds, safeId } from './data';
import { Medals } from './Medals';
import { validateRehearsal } from './route';
import { Recorder, type Steps } from './Recorder';
import { Inspector } from './Inspector';
import { Placement, Routes } from './Map';
import { Costume } from './Costume';
import type { Adventure, Source, Ability, Variant, Encounter, ChapterNode } from './data';
import type { Outcome } from './play';
import './studio.css';
const tabs = {
  encounter: 'Encounters',
  variant: 'Variants',
  node: 'Campaign',
  ability: 'Abilities',
};
type Tab = keyof typeof tabs;
type History = { past: Adventure[]; now: Adventure; future: Adventure[] };
type Props = { root: string; close: () => void };
const rows = (d: Adventure, k: Tab) =>
  k === 'node'
    ? d.campaign.nodes
    : k === 'encounter'
      ? d.encounters
      : Object.entries(k === 'variant' ? d.variants : d.abilities).map(([id]) => ({ id }));

export function Studio({ root, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [source, open] = useState<Source>();
  const [history, record] = useState<History>();
  const [status, message] = useState('Loading adventure…');
  const [busy, work] = useState(false);
  const [result, show] = useState<Outcome>();
  const [tab, mode] = useState<Tab>('encounter');
  const [index, focus] = useState(0);
  const [id, name] = useState('');
  const [template, baseRoom] = useState('');
  const [recording, setRecording] = useState(false);
  const [routes, saveRoute] = useState<Record<string, Steps>>({});
  const [difficulty, level] = useState(1);
  const [lead, choose] = useState('');
  const [partner, join] = useState('');
  const [frames, length] = useState(30);
  const [input, control] = useState('idle');
  const [preset, text] = useState<string>();
  const [settings, toggle] = useState(false);
  const [room, pickRoom] = useState('');
  const [selectedTest, test] = useState('');
  const libraryProject = useMemo(
    () => readProject(new Map(library.files().map((f) => [f.name, f.content]))),
    []
  );
  const project = useMemo(
    () => playable(libraryProject, source?.catalog),
    [libraryProject, source?.catalog]
  );
  const fighters = project.pairs
    .filter((p) => kindOf(p.body) === 'fighter')
    .map((p) => p.body.name);
  const player = lead || (fighters.includes('Silicon') ? 'Silicon' : fighters[0]);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    let live = true;
    window.electronAPI
      .openAdventure(root)
      .then((s) => {
        if (live) {
          if (
            !s.schema?.definitions?.fight ||
            !Array.isArray(s.data?.encounters) ||
            !s.data.encounters.length ||
            !s.data.campaign?.nodes?.length
          )
            throw Error('Open a game checkout with a supported adventure schema');
          open(s);
          record({ now: s.data, past: [], future: [] });
          message('Adventure loaded');
        }
      })
      .catch((error) => message(String(error)));
    return () => {
      live = false;
      el.close();
    };
  }, [root]);
  const dirty = source && JSON.stringify(source.data) !== JSON.stringify(history?.now);
  useEffect(() => {
    if (!dirty && !busy) return;
    const guard = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty, busy]);
  const exit = () => {
    if (!busy && (!dirty || confirm('Discard unsaved adventure changes?'))) close();
  };
  function body(h: History, src: Source) {
    const d = h.now;
    const list = rows(d, tab);
    const i = Math.min(index, list.length - 1);
    const key = list[i]?.id;
    const variant = tab === 'variant' ? d.variants[key] : undefined;
    const node = tab === 'node' ? d.campaign.nodes[i] : undefined;
    const ability = tab === 'ability' ? d.abilities[key] : undefined;
    const entry = tab === 'encounter' ? d.encounters[i] : undefined;
    const value = settings ? d.campaign : (variant ?? node ?? ability ?? entry);
    const matches = d.encounters.filter((e) =>
      variant
        ? e.fight.player?.variants?.includes(key) ||
          e.fight.fighters?.some((a) => a.variant === key)
        : ability
          ? e.fight.player?.abilities?.includes(key) ||
            e.fight.player?.variants?.some((name) => d.variants[name]?.abilities?.includes(key)) ||
            e.fight.phases?.some((p) => p.abilities.includes(key)) ||
            e.fight.fighters?.some(
              (a) =>
                a.abilities?.includes(key) ||
                (a.variant && d.variants[a.variant]?.abilities?.includes(key))
            )
          : false
    );
    const target =
      entry?.id ??
      node?.encounter ??
      matches.find((e) => e.id === selectedTest)?.id ??
      matches[0]?.id;
    const steps = entry && target && Object.hasOwn(routes, target) ? routes[target] : [];
    const clearResult = () => {
      if (result) message(dirty ? 'Unsaved changes' : 'Ready to playtest');
      show(undefined);
    };
    const select = (n: number) => {
      focus(n);
      text(undefined);
      toggle(false);
      clearResult();
      test('');
    };
    // A rename, including Undo and Redo, keeps a route with its encounter.
    const followRename = (next: Adventure) => {
      if (next.encounters.length !== d.encounters.length) return;
      const index = d.encounters.findIndex((e, j) => e.id !== next.encounters[j].id);
      if (index < 0) return;
      const from = d.encounters[index].id;
      const to = next.encounters[index].id;
      if (
        !Object.hasOwn(routes, from) ||
        next.encounters.some((e) => e.id === from) ||
        d.encounters.some((e) => e.id === to)
      )
        return;
      const updated = { ...routes, [to]: routes[from] };
      delete updated[from];
      saveRoute(updated);
    };
    const commit = (next: Adventure) => {
      if (JSON.stringify(next) === JSON.stringify(d)) return;
      followRename(next);
      record({ past: [...h.past.slice(-79), d], now: next, future: [] });
      message('Unsaved changes');
      show(undefined);
    };
    const edit = (v: unknown) => {
      const next = structuredClone(d);
      if (settings) next.campaign = v as Adventure['campaign'];
      else if (variant) next.variants[key] = v as Variant;
      else if (ability) next.abilities[key] = v as Ability;
      else if (node) {
        const changed = v as ChapterNode;
        next.campaign.nodes[i] = changed;
        if (node.id !== changed.id && list.filter((r) => r.id === node.id).length === 1) {
          const rename = (id: string) => (id === node.id ? changed.id : id);
          for (const other of next.campaign.nodes) {
            if (other === changed) continue;
            other.after = other.after.map(rename);
            if (other.requires) other.requires = other.requires.map(rename);
          }
        }
      } else {
        const changed = v as Encounter;
        next.encounters[i] = changed;
        if (
          entry &&
          entry.id !== changed.id &&
          list.filter((r) => r.id === entry.id).length === 1
        ) {
          for (const n of next.campaign.nodes)
            if (n.encounter === entry.id) n.encounter = changed.id;
        }
      }
      commit(next);
    };
    const importPreset = async () => {
      if (!preset || (!variant && !ability)) return;
      work(true);
      try {
        const next = structuredClone(d);
        const parsed = JSON.parse(preset);
        if (variant) next.variants[key] = parsed;
        else next.abilities[key] = parsed;
        await window.electronAPI.saveAdventure(root, next, src.revision, false);
        commit(next);
        text(undefined);
      } catch (error) {
        message(String(error));
      } finally {
        work(false);
      }
    };
    const unassigned = d.encounters.filter(
      (e) => e.kind !== 'minigame' && !d.campaign.nodes.some((n) => n.encounter === e.id)
    );
    const chosen = unassigned.find((e) => e.id === room);
    const create = (copy: boolean) => {
      if (tab === 'encounter' && reservedEncounterIds.includes(id)) {
        message('That ID is reserved by the Challenges menu.');
        return;
      }
      if (!safeId.test(id) || list.some((r) => r.id === id)) {
        message(
          'Enter a unique ID beginning with a letter. Use letters, digits, underscores and hyphens.'
        );
        return;
      }
      const next = structuredClone(d);
      if (tab === 'variant')
        next.variants[id] = copy && variant ? structuredClone(variant) : { base: player };
      if (tab === 'ability')
        next.abilities[id] =
          copy && ability
            ? structuredClone(ability)
            : { on: 'start', actions: [{ type: 'armor', ticks: 60 }] };
      if (tab === 'node') {
        if (!chosen) {
          message(
            unassigned.length
              ? 'Choose an encounter for this checkpoint.'
              : 'Create another encounter first. Each checkpoint needs its own encounter.'
          );
          return;
        }
        next.campaign.nodes.push({
          id,
          encounter: chosen.id,
          dialogue: chosen.goal,
          after: node ? [node.id] : [],
        });
      }
      if (tab === 'encounter') {
        const source =
          !copy && d.encounters.find((c) => c.kind === 'minigame' && c.id === template);
        const e = structuredClone(source || entry || d.encounters[0]);
        if (!copy && !source) {
          delete e.medals;
          delete e.fighterMedals;
          const template = d.encounters.find((c) => c.fight.goal === 'survive') ?? e;
          e.kind = 'scenario';
          e.score = 'damage';
          e.title = template.title;
          e.goal = template.goal;
          e.fight = {
            goal: 'survive',
            timeLimit: 1800,
            label: template.fight.label,
            ...(e.level && { entrances: e.fight.entrances }),
          };
        }
        next.encounters.push({ ...e, id });
        pickRoom(id);
      }
      commit(next);
      select(list.length);
      name('');
    };
    const remove = () => {
      if (!confirm('Remove ' + key + '? Check references before saving.')) return;
      const next = structuredClone(d);
      if (tab === 'variant') delete next.variants[key];
      else if (tab === 'ability') delete next.abilities[key];
      else if (tab === 'node') next.campaign.nodes.splice(i, 1);
      else next.encounters.splice(i, 1);
      commit(next);
      select(Math.max(0, i - 1));
    };
    const run = async (action: 'save' | 'validate' | 'test') => {
      work(true);
      if (action === 'test') show(undefined);
      message(action === 'test' ? 'Preparing offline battle…' : 'Validating…');
      try {
        const rehearsal =
          action === 'test' && target
            ? {
                encounter: target,
                players: partner ? [player, partner] : [player],
                difficulty: ['easy', 'normal', 'hard'][difficulty],
                capture: true,
                steps: steps.length
                  ? steps
                  : [
                      {
                        frames,
                        ...(input === 'idle'
                          ? {}
                          : { input: { hmove: input === 'left' ? -1 : 1 } }),
                      },
                    ],
              }
            : undefined;
        if (rehearsal) validateRehearsal(rehearsal);
        const write = action === 'save' || (action === 'test' && !!dirty);
        const saved = await window.electronAPI.saveAdventure(root, d, src.revision, write);
        if (write) open(saved);
        if (rehearsal) {
          const outcome = await window.electronAPI.rehearse(root, rehearsal);
          show(outcome);
          document.querySelector('.ad-studio section')?.scrollTo(0, 0);
          const progress = outcome.progress.encounter;
          const timing =
            progress.frames === undefined
              ? 'frame ' + outcome.frame
              : progress.frames +
                ' ticks' +
                (progress.course?.split ? ' · last split ' + progress.course.split : '');
          message(target + ' · ' + outcome.outcome + ' · ' + timing);
        } else
          message(
            write ? 'Saved adventure.json' : 'Checked project links and all six configurations'
          );
      } catch (error) {
        message(String(error));
      } finally {
        work(false);
      }
    };
    const travel = (undo: boolean) => {
      const now = undo ? h.past.at(-1) : h.future[0];
      if (now) {
        followRename(now);
        text(undefined);
        record(
          undo
            ? { past: h.past.slice(0, -1), now, future: [d, ...h.future] }
            : { past: [...h.past, d], now, future: h.future.slice(1) }
        );
        show(undefined);
        message(undo ? 'Undone' : 'Redone');
      }
    };
    return (
      <>
        <header>
          <strong>Adventure {dirty ? '*' : ''}</strong>
          <nav>
            {(Object.keys(tabs) as Tab[]).map((t) => (
              <button
                aria-pressed={tab === t}
                key={t}
                onClick={() => {
                  mode(t);
                  select(0);
                }}
              >
                {tabs[t]}
              </button>
            ))}
          </nav>
          <button disabled={!h.past.length} onClick={() => travel(true)}>
            Undo
          </button>
          <button disabled={!h.future.length} onClick={() => travel(false)}>
            Redo
          </button>
          <button onClick={() => void run('validate')}>Validate</button>
          <button className="ad-save" disabled={!dirty} onClick={() => void run('save')}>
            Save
          </button>
          <button onClick={exit}>Close</button>
        </header>
        <div className="ad-columns">
          <aside>
            <h3>
              {tabs[tab]} · {list.length}
            </h3>
            {tab === 'node' && (
              <button onClick={() => toggle(!settings)} aria-pressed={settings}>
                Chapter settings
              </button>
            )}
            {list.map((a, j) => (
              <button key={j} aria-pressed={j === i && !settings} onClick={() => select(j)}>
                {a.id}
                <small>
                  {tab === 'encounter'
                    ? (d.encounters[j].kind === 'minigame' ? 'Mini-game · ' : '') +
                      d.encounters[j].fight.goal
                    : tab === 'node'
                      ? d.campaign.nodes[j].encounter
                      : tab === 'variant'
                        ? d.variants[a.id].base
                        : d.abilities[a.id].on}
                </small>
              </button>
            ))}
            <div className="ad-create">
              {tab === 'node' && (
                <label>
                  Link encounter
                  <select
                    aria-label="Link encounter"
                    value={chosen?.id ?? ''}
                    onChange={(e) => pickRoom(e.target.value)}
                  >
                    <option value="" disabled>
                      Choose…
                    </option>
                    {unassigned.map((e) => (
                      <option key={e.id}>{e.id}</option>
                    ))}
                  </select>
                </label>
              )}

              {tab === 'encounter' && (
                <label>
                  New encounter template
                  <select
                    aria-label="New encounter template"
                    value={template}
                    onChange={(e) => baseRoom(e.target.value)}
                  >
                    <option value="">Survival</option>
                    {d.encounters
                      .filter((c) => c.kind === 'minigame')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.id} · {c.fight.sport?.mode ?? c.fight.goal}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <input
                placeholder="New ID"
                aria-label="New ID"
                value={id}
                onChange={(e) => name(e.target.value)}
              />
              <div className="ad-tools">
                <button onClick={() => create(false)}>New</button>
                {tab !== 'node' && (
                  <button disabled={!value} onClick={() => create(true)}>
                    Duplicate
                  </button>
                )}
              </div>
              <button
                disabled={
                  !value ||
                  settings ||
                  ((tab === 'encounter' || tab === 'node') && list.length === 1)
                }
                onClick={remove}
              >
                Remove selected
              </button>
            </div>
          </aside>
          <section key={tab === 'node' ? tab : tab + i}>
            {result && (
              <div className="ad-result">
                <div className="ad-row">
                  <b>
                    {result.progress.id} · {result.outcome}
                    {result.progress.encounter.total > 0 &&
                      ' · ' +
                        result.progress.encounter.done +
                        ' / ' +
                        result.progress.encounter.total}
                  </b>
                  <button onClick={clearResult}>Back to editing</button>
                </div>
                <img src={result.image} alt="In-game encounter capture" />
              </div>
            )}
            {entry && (
              <Placement
                entry={entry}
                fighter={player}
                index={difficulty + (partner ? 3 : 0)}
                project={project}
                set={edit}
              />
            )}
            {entry && target && (
              <Recorder
                key={target}
                onRecording={setRecording}
                run={{
                  encounter: target,
                  players: partner ? [player, partner] : [player],
                  difficulty: ['easy', 'normal', 'hard'][difficulty],
                }}
                steps={steps}
                set={(steps) => {
                  saveRoute((current) => ({ ...current, [target]: steps }));
                  clearResult();
                }}
                load={(data) => {
                  const levelIndex = ['easy', 'normal', 'hard'].indexOf(
                    data.difficulty ?? 'normal'
                  );
                  if (
                    levelIndex < 0 ||
                    !Array.isArray(data.players) ||
                    data.players.length < 1 ||
                    data.players.length > 2 ||
                    data.players.some((name) => !fighters.includes(name))
                  )
                    throw Error('Choose a solo or two-player route with available fighters.');
                  level(levelIndex);
                  choose(data.players[0]);
                  join(data.players[1] ?? '');
                  saveRoute((current) => ({ ...current, [target]: data.steps! }));
                  clearResult();
                }}
                error={message}
              />
            )}
            {variant && <Costume v={variant} project={project} set={edit} />}
            {node && !settings && (
              <Routes nodes={d.campaign.nodes} selected={i} select={select} set={edit} />
            )}
            {settings && (
              <p>
                Each checkpoint uses a separate challenge score. Select a route on the left to edit
                its conditions.
              </p>
            )}
            {ability && (
              <>
                <h3>Trigger</h3>
                <div className="ad-rule">
                  <strong>{ability.on}</strong>
                  {Object.entries(ability)
                    .filter(([k]) => !['actions', 'on'].includes(k))
                    .map(([k, v]) => (
                      <span key={k}>
                        {k} · {String(v)}
                      </span>
                    ))}
                </div>
                <h3>Action order</h3>
                {ability.actions.map((a, j) => (
                  <div className="ad-rule" key={j}>
                    <b>
                      {j + 1} · {a.type}
                    </b>
                    {Object.entries(a)
                      .filter(([k]) => k !== 'type')
                      .map(([k, v]) => (
                        <span key={k}>
                          {k} · {v}
                        </span>
                      ))}
                    <button
                      disabled={!j}
                      onClick={() =>
                        edit({
                          ...ability,
                          actions: ability.actions.with(j - 1, a).with(j, ability.actions[j - 1]),
                        })
                      }
                    >
                      Move up
                    </button>
                  </div>
                ))}
              </>
            )}
            {(ability || variant) && (
              <>
                <h3>Used by</h3>
                <div className="ad-tools">
                  {matches.map((e) => (
                    <button
                      key={e.id}
                      aria-pressed={target === e.id}
                      onClick={() => {
                        test(e.id);
                        clearResult();
                      }}
                    >
                      {e.id}
                    </button>
                  ))}
                  {!matches.length && <small>Assign this {tab} in an encounter to test it.</small>}
                </div>
              </>
            )}
            {!value && <p>Enter a new ID to create the first {tab}.</p>}
          </section>
          <article key={tab + i + settings}>
            <h3>{settings ? 'Chapter' : (key ?? 'Inspector')}</h3>
            {(variant || ability) && (
              <div className="ad-tools">
                {preset === undefined ? (
                  <button onClick={() => text(JSON.stringify(value, null, 2))}>
                    Share or paste preset
                  </button>
                ) : (
                  <>
                    <textarea
                      aria-label="Preset JSON"
                      rows={12}
                      value={preset}
                      onChange={(e) => text(e.target.value)}
                      onFocus={(e) => e.target.select()}
                    />
                    <button onClick={() => void importPreset()}>Check and apply</button>
                    <button onClick={() => text(undefined)}>Cancel</button>
                  </>
                )}
              </div>
            )}
            {entry &&
              src.schema.definitions.medals &&
              (entry.kind === 'minigame' || entry.medals || entry.fighterMedals) && (
                <Medals
                  entry={entry}
                  fighter={player}
                  index={difficulty + (partner ? 3 : 0)}
                  set={edit}
                />
              )}
            {value && (
              <Inspector
                catalog={src.catalog}
                data={d}
                project={project}
                schema={src.schema}
                kind={settings ? 'campaign' : tab}
                value={value}
                set={edit}
              />
            )}
          </article>
        </div>
        <footer>
          <div className="ad-tools">
            <select
              aria-label="Difficulty"
              value={difficulty}
              onChange={(e) => {
                level(+e.target.value);
                clearResult();
              }}
            >
              {['Easy', 'Normal', 'Hard'].map((s, j) => (
                <option key={s} value={j}>
                  {s}
                </option>
              ))}
            </select>
            <select
              aria-label="Player one"
              value={player}
              onChange={(e) => {
                clearResult();
                choose(e.target.value);
              }}
            >
              {fighters.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select
              aria-label="Player two"
              value={partner}
              onChange={(e) => {
                join(e.target.value);
                clearResult();
              }}
            >
              <option value="">Solo</option>
              {fighters.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select
              disabled={recording || steps.length > 0}
              aria-label="Input"
              value={input}
              onChange={(e) => {
                clearResult();
                control(e.target.value);
              }}
            >
              <option value="idle">Idle</option>
              <option value="left">Run left</option>
              <option value="right">Run right</option>
            </select>
            {steps.length ? (
              <span>{steps.reduce((sum, s) => sum + s.frames, 0)} route frames</span>
            ) : (
              <label>
                <Numeric
                  label="Frames"
                  value={frames}
                  min={1}
                  max={3600}
                  step={1}
                  change={(n) => {
                    clearResult();
                    length(n);
                  }}
                />{' '}
                frames
              </label>
            )}
            <button
              className="ad-save"
              title="Runs the selected game checkout in a private worker"
              disabled={
                recording ||
                !target ||
                !player ||
                (!steps.length && (!Number.isInteger(frames) || frames < 1 || frames > 3600))
              }
              onClick={() => void run('test')}
            >
              {dirty ? 'Save + test' : result ? 'Retry' : 'Playtest'} {target}
            </button>
          </div>
          <output>{status}</output>
        </footer>
      </>
    );
  }
  return (
    <dialog
      ref={dialog}
      className="ad-studio"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        exit();
      }}
    >
      <fieldset disabled={busy}>
        {source && history ? (
          body(history, source)
        ) : (
          <header>
            {status}
            <button onClick={exit}>Close</button>
          </header>
        )}
      </fieldset>
    </dialog>
  );
}
