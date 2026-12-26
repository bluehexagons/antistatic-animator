/**
 * Sidebar — left panel: file list + animation list, with quick filters.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { StageSceneItem } from '../stage/document';
import type { StageSelection, StageSelectionKind } from '../stage/types';
import { CreateStage } from './CreateStage';

export type EditorMode = 'character' | 'stage';

export interface SidebarProps {
  mode: EditorMode;
  onSearch?: () => void;
  required?: boolean;
  onModeChange: (mode: EditorMode) => void;
  /** Available character files (basenames). */
  files: string[];
  /** Currently selected character file. */
  selectedFile: string | null;
  onSelectFile: (file: string) => void;

  /** Available animations within the selected character. */
  animations: string[];
  selectedAnimation: string | null;
  onSelectAnimation: (name: string) => void;

  /** Counts displayed next to each animation row. */
  animationKeyframeCounts?: Record<string, number>;
  /** Animations with unsaved changes. */
  changedAnimations: ReadonlySet<string>;

  unreadableMoves?: boolean;
  onAddAnimation: () => void;
  onDuplicateAnimation: () => void;
  onDeleteAnimation: () => void;

  stageFiles: string[];
  selectedStageFile: string | null;
  onSelectStageFile: (file: string) => void;
  onCreateStage: (name: string) => Promise<boolean>;
  stageItems: StageSceneItem[];
  selectedStageItem: StageSelection;
  onSelectStageItem: (selection: StageSelection) => void;
  onAddStageItem: (kind: Exclude<StageSelectionKind, 'stage'>) => void;
  onDeleteStageItem: () => void;
}

/** A list row that scrolls into view when something else, such as the viewport, selects it. */
const ListItem: React.FC<{
  active: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}> = ({ active, onSelect, children }) => {
  const row = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const item = row.current;
    const list = item?.parentElement;
    if (!active || !item || !list) return;
    const reveal = () => {
      const { top, bottom } = item.getBoundingClientRect();
      const bounds = list.getBoundingClientRect();
      if (top < bounds.top) list.scrollTop += top - bounds.top - 2;
      else if (bottom > bounds.bottom) list.scrollTop += bottom - bounds.bottom + 2;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [active]);
  return (
    <button
      ref={row}
      type="button"
      className={`listItem ${active ? 'active' : ''}`}
      aria-current={active || undefined}
      onClick={onSelect}
    >
      {children}
    </button>
  );
};

export const Sidebar: React.FC<SidebarProps> = ({
  mode,
  onSearch,
  required,
  onModeChange,
  files,
  selectedFile,
  onSelectFile,
  animations,
  selectedAnimation,
  onSelectAnimation,
  animationKeyframeCounts,
  changedAnimations,
  unreadableMoves,
  onAddAnimation,
  onDuplicateAnimation,
  onDeleteAnimation,
  stageFiles,
  selectedStageFile,
  onSelectStageFile,
  onCreateStage,
  stageItems,
  selectedStageItem,
  onSelectStageItem,
  onAddStageItem,
  onDeleteStageItem,
}) => {
  const [fileFilter, setFileFilter] = useState('');
  const [animFilter, setAnimFilter] = useState('');
  const [creating, setCreating] = useState(false);
  const [addKind, setAddKind] = useState<Exclude<StageSelectionKind, 'stage'>>('collision');

  const activeFiles = mode === 'stage' ? stageFiles : files;
  const activeFile = mode === 'stage' ? selectedStageFile : selectedFile;

  const filteredFiles = useMemo(
    () =>
      activeFiles.filter((f) => !fileFilter || f.toLowerCase().includes(fileFilter.toLowerCase())),
    [activeFiles, fileFilter]
  );
  const filteredAnims = useMemo(
    () =>
      animations.filter((a) => !animFilter || a.toLowerCase().includes(animFilter.toLowerCase())),
    [animations, animFilter]
  );
  const filteredStageItems = useMemo(
    () =>
      stageItems.filter(
        (item) => !animFilter || item.label.toLowerCase().includes(animFilter.toLowerCase())
      ),
    [stageItems, animFilter]
  );

  const changeMode = (next: typeof mode) => {
    if (next === mode) return;
    // A character's filter would hide the stages, and the other way around.
    setFileFilter('');
    setAnimFilter('');
    setCreating(false);
    onModeChange(next);
  };

  return (
    <aside className="sidebar">
      <div className="editorModeTabs">
        <button
          type="button"
          className={mode === 'character' ? 'active' : ''}
          aria-pressed={mode === 'character'}
          onClick={() => changeMode('character')}
        >
          Characters
        </button>
        <button
          type="button"
          className={mode === 'stage' ? 'active' : ''}
          aria-pressed={mode === 'stage'}
          onClick={() => changeMode('stage')}
        >
          Stages
        </button>
      </div>
      {onSearch && (
        <button
          type="button"
          className="projectButton"
          aria-label="Find in project"
          aria-keyshortcuts="Control+k Meta+k"
          onClick={onSearch}
        >
          Find in project <kbd>⌘ / Ctrl K</kbd>
        </button>
      )}
      <div className="sidebarSection sidebarFiles">
        <div className="sidebarHeading sidebarHeadingRow">
          <span>{mode === 'stage' ? 'Stage files' : 'Characters'}</span>
          <span className="sidebarCount">
            {filteredFiles.length}/{activeFiles.length}
          </span>
          {mode === 'stage' && (
            <button
              type="button"
              className="miniAction"
              onClick={() => setCreating(true)}
              title="Create stage"
              aria-label="Create stage"
            >
              +
            </button>
          )}
        </div>
        {creating && (
          <CreateStage
            existing={stageFiles}
            onCreate={onCreateStage}
            onClose={() => setCreating(false)}
          />
        )}
        <input
          className="filterInput"
          aria-label={mode === 'stage' ? 'Filter stage files' : 'Filter characters'}
          placeholder="filter…"
          value={fileFilter}
          onChange={(e) => setFileFilter(e.target.value)}
        />
        <div className="list">
          {filteredFiles.length === 0 && <div className="listEmpty">No files loaded</div>}
          {filteredFiles.map((f) => (
            <ListItem
              key={f}
              active={f === activeFile}
              onSelect={() => (mode === 'stage' ? onSelectStageFile(f) : onSelectFile(f))}
            >
              {f.replace(/^stages\//, '').replace(/\.jsonc?$/, '')}
            </ListItem>
          ))}
        </div>
      </div>
      <div className="sidebarSection">
        <div className="sidebarHeading sidebarHeadingRow">
          <span>{mode === 'stage' ? 'Scene objects' : 'Animations'}</span>
          <span className="sidebarCount">
            {mode === 'stage' ? filteredStageItems.length : filteredAnims.length}/
            {mode === 'stage' ? stageItems.length : animations.length}
          </span>
        </div>
        <input
          className="filterInput"
          aria-label={mode === 'stage' ? 'Filter scene objects' : 'Filter animations'}
          placeholder="filter…"
          value={animFilter}
          onChange={(e) => setAnimFilter(e.target.value)}
          disabled={mode === 'stage' ? !stageItems.length : !animations.length}
        />
        <div className="list">
          {mode === 'character' && animations.length === 0 && (
            <div className="listEmpty">
              {selectedFile ? 'No animations in this file' : 'Select a character first'}
            </div>
          )}
          {mode === 'character' &&
            filteredAnims.map((a) => (
              <ListItem
                key={a}
                active={a === selectedAnimation}
                onSelect={() => onSelectAnimation(a)}
              >
                <span>{a}</span>
                {changedAnimations.has(a) && (
                  <span className="unsavedDot" role="img" aria-label="Unsaved changes" />
                )}
                {animationKeyframeCounts && (
                  <span className="badge">{animationKeyframeCounts[a] ?? 0}</span>
                )}
              </ListItem>
            ))}
          {mode === 'stage' &&
            filteredStageItems.map((item) => (
              <ListItem
                key={`${item.selection.kind}:${item.selection.id ?? ''}`}
                active={
                  item.selection.kind === selectedStageItem.kind &&
                  item.selection.id === selectedStageItem.id
                }
                onSelect={() => onSelectStageItem(item.selection)}
              >
                <span>{item.label}</span>
                <span className="badge">{item.badge}</span>
              </ListItem>
            ))}
        </div>
        {mode === 'character' && selectedFile && (
          <div className="animationActions">
            <button
              type="button"
              className="btn"
              title="Add an animation that starts from the open pose"
              disabled={unreadableMoves}
              onClick={onAddAnimation}
            >
              New
            </button>
            <button
              type="button"
              className="btn"
              disabled={!selectedAnimation}
              onClick={onDuplicateAnimation}
            >
              Duplicate
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={!selectedAnimation || required}
              title={required ? 'Required by the game' : undefined}
              onClick={onDeleteAnimation}
            >
              Delete
            </button>
          </div>
        )}
        {mode === 'stage' && selectedStageFile && (
          <div className="stageObjectActions">
            <select
              aria-label="New stage object type"
              value={addKind}
              onChange={(event) => setAddKind(event.target.value as typeof addKind)}
            >
              <option value="collision">collision</option>
              <option value="model">model</option>
              <option value="windZone">wind zone</option>
              <option value="pointLight">point light</option>
              <option value="fogVolume">fog volume</option>
              <option value="particleEmitter">particle emitter</option>
              <option value="animation">animation</option>
            </select>
            <button type="button" className="btn" onClick={() => onAddStageItem(addKind)}>
              Add
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={selectedStageItem.kind === 'stage'}
              onClick={onDeleteStageItem}
            >
              Delete
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
