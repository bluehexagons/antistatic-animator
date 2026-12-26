import { useEffect, useMemo, useRef, useState } from 'react';
import { useAnimator } from '../animator/context/AnimatorContext';
import {
  matchesRow,
  problemRows,
  projectRows,
  readProject,
  type SearchRow,
} from '../animator/project';
import { library } from '../storage/library';

export function ProjectSearch({
  selectedFile,
  onSelect,
  onClose,
}: {
  selectedFile: string | null;
  onSelect: (row: SearchRow) => boolean;
  onClose: () => void;
}) {
  const { state } = useAnimator();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [issues, setIssues] = useState(false);
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(60);
  const [notice, setNotice] = useState('');
  const index = useMemo(() => {
    const project = readProject(new Map(library.files().map((f) => [f.name, f.content])), {
      standalone: library.kind === 'upload',
      file: selectedFile ?? undefined,
      body: state.character ?? undefined,
      moves: state.parsed ?? undefined,
      stageFile: state.stageFile,
      stage: state.stage,
    });
    return { rows: projectRows(project), issues: problemRows(project) };
  }, [library.version, selectedFile, state.character, state.parsed, state.stageFile, state.stage]);
  const rows = useMemo(
    () =>
      (issues ? index.issues : index.rows).filter(
        (row) =>
          (!kind || row.kind === kind) &&
          (query.trim() ? matchesRow(row, query) : issues || (!row.move && !row.reference))
      ),
    [index, kind, query, issues]
  );
  const reset = () => {
    setActive(0);
    setLimit(60);
    setNotice('');
    if (results.current) results.current.scrollTop = 0;
  };
  const choose = (row: SearchRow) => {
    if (onSelect(row)) onClose();
    else if (row.severity) setNotice(row.file + ' · ' + row.detail);
  };
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector('input')?.focus();
    return () => el.close();
  }, []);
  useEffect(() => {
    results.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  return (
    <dialog
      className="projectSearch"
      ref={dialog}
      aria-label="Find in project"
      onCancel={onClose}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
        if (event.target !== dialog.current?.querySelector('input') || !rows.length) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          if (rows[active]) choose(rows[active]);
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const next = Math.max(
            0,
            Math.min(rows.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1))
          );
          setActive(next);
          setLimit((prev) => Math.max(prev, next + 1));
        }
      }}
    >
      <div className="searchTop">
        <input
          className="filterInput"
          aria-label="Search project"
          role="combobox"
          aria-expanded="true"
          aria-controls="projectResults"
          aria-activedescendant={rows[active] ? 'match-' + active : undefined}
          type="search"
          placeholder="Find a move, handler, model or stage…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            reset();
          }}
        />
        <button className="btn ghost" onClick={onClose} aria-label="Close project search">
          Esc
        </button>
      </div>
      <div className="searchTools">
        <select
          aria-label="Entity kind"
          value={kind}
          onChange={(event) => {
            setKind(event.target.value);
            reset();
          }}
        >
          <option value="">All kinds</option>
          {['fighter', 'item', 'npc', 'projectile', 'stage'].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <button
          type="button"
          className="btn"
          aria-pressed={issues}
          onClick={() => {
            setIssues(!issues);
            reset();
          }}
        >
          Issues · {index.issues.length}
        </button>
        <span>
          {rows.length} {rows.length === 1 ? 'result' : 'results'}
        </span>
      </div>
      <div
        className="searchResults"
        ref={results}
        role="listbox"
        id="projectResults"
        aria-label="Project matches"
      >
        {rows.slice(0, limit).map((row, i) => (
          <button
            role="option"
            type="button"
            tabIndex={-1}
            id={'match-' + i}
            key={i}
            aria-selected={active === i}
            onClick={() => choose(row)}
          >
            <span className="entityKind">{row.severity ?? row.kind}</span>
            <span>
              <strong>
                {row.entity}
                {row.move && ' / ' + row.move}
              </strong>
              <small>{row.detail}</small>
            </span>
            {row.keyframe !== undefined && row.keyframe >= 0 && (
              <span className="entityKind">KF {row.keyframe + 1}</span>
            )}
          </button>
        ))}
        {!rows.length && (
          <div className="listEmpty">
            {issues && !index.issues.length
              ? 'No project issues found'
              : 'No matches. Try a move or callback name.'}
          </div>
        )}
      </div>
      <div className="searchFoot">
        {notice || '↑ ↓  Navigate     Enter  Open     Esc  Close'}
        {rows.length > limit && (
          <button className="btn" onClick={() => setLimit(limit + 60)}>
            Show more
          </button>
        )}
      </div>
    </dialog>
  );
}
