/**
 * App — top-level shell that wires together the toolbar, sidebar, stage,
 * inspector, timeline, drop zone, and source picker against the storage
 * library and animator context.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { AnimatorProvider, useAnimator } from '../animator/context/AnimatorContext';
import { ErrorBoundary } from './ErrorBoundary';
import { parseAnimationDocument, parseCharacterDocument } from '../animator/parsing';
import { save as saveFile } from '../animator/operations/file-operations';
import { createTools } from '../animator/api/tools';
import { library, StorageConflictError } from '../storage/library';
import { ElectronStorage } from '../storage/electron';
import { pickElectronSource } from '../storage/switch-electron';
import { FsAccessStorage } from '../storage/fs-access';
import { UploadStorage } from '../storage/upload';
import { detectCapabilities } from '../storage/types';
import type { AnimationMap } from '../animator/types';
import { getLocalStorageItem, setLocalStorageItem } from '../runtime/local-storage';
import type {
  AgentPlayOptions,
  AgentPlayReady,
  AgentPlayRequest,
  AgentPlayResponse,
  AntistaticLaunchResult,
} from '../runtime/antistatic-types';

import { Toolbar } from './Toolbar';
import { Sidebar } from './Sidebar';
import { Inspector } from './Inspector';
import { Timeline, type LoopMode } from './Timeline';
import { StageViewer } from './StageViewer';
import { StageSceneViewer } from './StageSceneViewer';
import { StageInspector } from './StageInspector';
import { StageTimeline } from './StageTimeline';
import { SourcePicker } from './SourcePicker';
import { DropZone } from './DropZone';
import { GameTestPanel } from './GameTestPanel';
import { useLibrary, useLatest } from './hooks';
import { isPlainShortcut, isTextEntry } from './keyboard';
import { findAnimationFile, isCharacterDataFile, isStageDataFile } from './file-names';
import { EXAMPLE_PROJECTS, EXAMPLE_WORKSPACE_FILES, exampleById } from '../examples';
import type { EditorMode } from './Sidebar';
import {
  addStageSceneItem,
  createStageDocument,
  parseStageDocument,
  removeStageSceneItem,
  renderStageFile,
  stageSceneItems,
  validateStageDocument,
} from '../stage/document';
import type { StageDocument, StageSelectionKind } from '../stage/types';

const VERSION = import.meta.env.VITE_APP_VERSION || '0.1.0';
const ELECTRON_SOURCE_KEY = 'antistatic-dir';
const LIVE_SYNC_KEY = 'antistatic-live-sync';

const Shell: React.FC = () => {
  const {
    state,
    dispatch,
    undo,
    redo,
    clearHistory,
    canUndo,
    canRedo,
    changedAnimations,
    stageChanged,
    savedAnimation,
    checkpoint,
    markSaved,
    commitDirectEdits,
  } = useAnimator();
  const charactersChanged = changedAnimations.size > 0;
  const saveDirty = charactersChanged || stageChanged;
  useLibrary(); // subscribe

  // UI-only state
  const [showGrid, setShowGrid] = useState(true);
  const [showGround, setShowGround] = useState(true);
  const [showHitboxes, setShowHitboxes] = useState(true);
  const [showOnion, setShowOnion] = useState(false);
  const [showLabels, setShowLabels] = useState(false);
  const [showShield, setShowShield] = useState(false);
  const [liveSync, setLiveSync] = useState(() => getLocalStorageItem(LIVE_SYNC_KEY) === '1');
  const [externalFiles, setExternalFiles] = useState<Set<string>>(() => new Set());
  const [showPicker, setShowPicker] = useState(!library.ready);
  const [mode, setMode] = useState<EditorMode>('character');

  // Active selection (derived from animator context)
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [selectedHitbubble, setSelectedHitbubble] = useState(-1);

  // Playback state
  const [playing, setPlaying] = useState(false);
  const [tick, setTick] = useState(0);
  const [loopMode, setLoopMode] = useState<LoopMode>('loop');
  const [stageFrame, setStageFrame] = useState(0);
  const [stagePlaying, setStagePlaying] = useState(false);
  const [stageFitRequest, setStageFitRequest] = useState(0);
  const [showGameTools, setShowGameTools] = useState(false);
  const [gamePath, setGamePath] = useState<string | null>(null);
  const [agentReady, setAgentReady] = useState<AgentPlayReady | null>(null);
  const [agentResponse, setAgentResponse] = useState<AgentPlayResponse | null>(null);
  const [gameBusy, setGameBusy] = useState(false);
  const [gameError, setGameError] = useState<string | null>(null);

  const gameAvailable = detectCapabilities().hasElectron;
  const gameRoot = library.kind === 'electron' && library.ready ? library.label : '';

  const clearOpenFile = useCallback(() => {
    clearHistory();
    setSelectedFile(null);
    setSelectedHitbubble(-1);
    setTick(0);
    setPlaying(false);
    setStageFrame(0);
    setStagePlaying(false);
    dispatch({ type: 'SET_CHARACTER', payload: null });
    dispatch({ type: 'SET_PARSED', payload: null });
    dispatch({ type: 'SET_ANIM_FILE', payload: '' });
    dispatch({ type: 'SET_ANIMATION', payload: { animation: null } });
    dispatch({ type: 'SET_STAGE', payload: null });
    dispatch({ type: 'SET_STAGE_FILE', payload: '' });
    dispatch({ type: 'SET_STAGE_SELECTION', payload: { kind: 'stage' } });
  }, [clearHistory, dispatch]);

  const confirmDiscardChanges = useCallback(
    () =>
      !saveDirty ||
      confirm('Discard unsaved edits? Any changes that have not been saved will be lost.'),
    [saveDirty]
  );

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!saveDirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [saveDirty]);

  // Bootstrap: try to restore the previous Electron directory.
  useEffect(() => {
    let cancelled = false;
    const caps = detectCapabilities();
    if (caps.hasElectron && !library.getBackend()) {
      const stored = getLocalStorageItem(ELECTRON_SOURCE_KEY);
      const backend = new ElectronStorage(stored || undefined);
      library.setBackend(backend);
      if (stored && backend.ready) {
        library
          .refresh()
          .then(() => {
            if (!cancelled) setShowPicker(false);
          })
          .catch(() => {
            if (!cancelled) setShowPicker(true);
          });
      }
    }
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!gameAvailable || !window.electronAPI?.onAntistaticGameExit) return;
    return window.electronAPI.onAntistaticGameExit(() => setGamePath(null));
  }, [gameAvailable]);

  // Derive file list (only character files, not _anim).
  const files = useMemo(() => {
    return library
      .files()
      .map((f) => f.name)
      .filter(isCharacterDataFile)
      .sort();
  }, [library.version]); // re-evaluated when library changes via useLibrary

  const stageFiles = useMemo(
    () =>
      library
        .files()
        .map((file) => file.name)
        .filter(isStageDataFile)
        .sort(),
    [library.version]
  );

  const liveSyncAvailable = library.kind === 'electron' && library.canSave;

  // Both editors can hold an open document, whichever one is showing.
  const openSourceNames = useMemo(
    () => [selectedFile ?? '', state.animFile, state.stageFile].filter(Boolean),
    [selectedFile, state.animFile, state.stageFile]
  );
  const externalChange = openSourceNames.some((name) => externalFiles.has(name));

  // Animation map list for the current file.
  const animationKeyframeCounts = useMemo(() => {
    if (!state.parsed) return {};
    const out: Record<string, number> = {};
    for (const k of Object.keys(state.parsed)) {
      out[k] = state.parsed[k]?.keyframes?.length ?? 0;
    }
    return out;
  }, [state.parsed]);

  const openCharacterFile = useCallback(
    (file: string, { reset = true } = {}): AnimationMap | undefined => {
      if (reset) clearOpenFile();
      setMode('character');
      setSelectedFile(file);
      const content = library.get(file);
      if (!content) return;
      try {
        const character = parseCharacterDocument(content);
        dispatch({ type: 'SET_CHARACTER', payload: character });
      } catch (err) {
        console.error('failed to parse character', err);
        alert(`Unable to load character: ${(err as Error).message ?? String(err)}`);
        return;
      }
      const animFile = findAnimationFile(file, (name) => library.has(name));
      dispatch({ type: 'SET_ANIM_FILE', payload: animFile });
      const animContent = library.get(animFile);
      if (animContent) {
        try {
          const parsed = parseAnimationDocument(animContent);
          dispatch({ type: 'SET_PARSED', payload: parsed });
          return parsed;
        } catch (err) {
          console.error('failed to parse animations', err);
          alert(`Unable to load animations: ${(err as Error).message ?? String(err)}`);
          dispatch({ type: 'SET_PARSED', payload: null });
        }
      } else {
        dispatch({ type: 'SET_PARSED', payload: null });
      }
    },
    [clearOpenFile, dispatch]
  );

  const handleSelectFile = useCallback(
    (file: string) => {
      if (file === selectedFile) return;
      if (confirmDiscardChanges()) openCharacterFile(file);
    },
    [confirmDiscardChanges, openCharacterFile, selectedFile]
  );

  const openStageFile = useCallback(
    (file: string, { reset = true, fit = true } = {}): StageDocument | undefined => {
      if (reset) clearOpenFile();
      setMode('stage');
      const content = library.get(file);
      if (!content) return;
      const parsed = parseStageDocument(content);
      if (!parsed.document) {
        alert(`Unable to parse stage:\n${parsed.issues.map((issue) => issue.message).join('\n')}`);
        return;
      }
      dispatch({ type: 'SET_STAGE_FILE', payload: file });
      dispatch({ type: 'SET_STAGE', payload: parsed.document });
      dispatch({ type: 'SET_STAGE_SELECTION', payload: { kind: 'stage' } });
      if (fit) setStageFitRequest((value) => value + 1);
      return parsed.document;
    },
    [clearOpenFile, dispatch]
  );

  const handleSelectStageFile = useCallback(
    (file: string) => {
      if (file === state.stageFile) return;
      if (confirmDiscardChanges()) openStageFile(file);
    },
    [confirmDiscardChanges, openStageFile, state.stageFile]
  );

  const handleLoadExample = useCallback(
    async (id: string) => {
      const example = exampleById(id);
      if (!example) return;
      if (!confirmDiscardChanges()) return;
      const previous = library.getBackend();
      try {
        const backend = new UploadStorage();
        await backend.loadContents(EXAMPLE_WORKSPACE_FILES, `Example workspace: ${example.name}`);
        library.setBackend(backend);
        await library.refresh();
        clearOpenFile();
        setExternalFiles(new Set());
        const names = await backend.list();
        const exampleCharacter = example.files.find((file) => {
          const basename = file.path.split('/').pop() ?? '';
          return !/(?:^|\/)app\/assets\/stages\//i.test(file.path) && isCharacterDataFile(basename);
        });
        const characterFile =
          exampleCharacter?.path.split('/').pop() ?? names.find(isCharacterDataFile);
        const exampleStage = example.files.find((file) =>
          /(?:^|\/)app\/assets\/stages\//i.test(file.path)
        );
        const stageFile = exampleStage?.path.split('/').pop();
        const selectedStageFile = stageFile ? `stages/${stageFile}` : names.find(isStageDataFile);
        if (characterFile) openCharacterFile(characterFile, { reset: false });
        if (selectedStageFile) openStageFile(selectedStageFile, { reset: false });
        setMode(
          exampleCharacter
            ? 'character'
            : exampleStage
              ? 'stage'
              : characterFile
                ? 'character'
                : 'stage'
        );
        setShowPicker(false);
      } catch (err) {
        if (library.getBackend() !== previous) {
          library.setBackend(previous);
          await library.refresh().catch(() => undefined);
        }
        console.error('example load failed', err);
        alert(`Unable to load example: ${(err as Error).message ?? err}`);
      }
    },
    [clearOpenFile, confirmDiscardChanges, openCharacterFile, openStageFile]
  );

  useEffect(() => {
    const unwatch = openSourceNames.map((name) =>
      library.watch(name, () => {
        setExternalFiles((files) => {
          const next = new Set(files);
          next.add(name);
          return next;
        });
      })
    );
    return () => unwatch.forEach((stop) => stop());
  }, [openSourceNames, library.backendVersion]);

  const animationList = useMemo(
    () => (state.parsed ? Object.getOwnPropertyNames(state.parsed).sort() : []),
    [state.parsed]
  );

  const handleSelectAnimation = useCallback(
    (name: string) => {
      if (!state.parsed || !state.parsed[name]) return;
      const animation = state.parsed[name];
      if (!Array.isArray(animation.keyframes)) {
        console.error(`animation "${name}" has no keyframes array`);
        return;
      }
      dispatch({ type: 'SET_ANIMATION', payload: { animation, name } });
      setSelectedHitbubble(-1);
    },
    [state.parsed, dispatch]
  );

  const onAnimationChange = useCallback(() => {
    if (state.animation) {
      // Re-render with a shallow clone so identity-keyed memos recompute
      // (the keyframes array reference is retained, so keyframe edits stay
      // shared). updateParsed tells the reducer to also repoint the parsed
      // map entry, keeping save() and the editor view consistent.
      // Omitting `name` preserves the current keyframe/selection.
      const clone = { ...state.animation };
      dispatch({ type: 'SET_ANIMATION', payload: { animation: clone, updateParsed: true } });
    }
  }, [state.animation, dispatch]);

  const onStageChange = useCallback(() => {
    if (state.stage)
      dispatch({ type: 'SET_STAGE', payload: structuredClone(state.stage), history: true });
  }, [state.stage, dispatch]);

  const stageItems = useMemo(
    () => (state.stage ? stageSceneItems(state.stage) : []),
    [state.stage]
  );
  const stageIssues = useMemo(
    () => (state.stage ? validateStageDocument(state.stage) : []),
    [state.stage]
  );
  const selectedStageAnimation = useMemo(
    () =>
      state.stageSelection.kind === 'animation'
        ? state.stage?.scene.animations?.find(
            (animation) => animation.id === state.stageSelection.id
          )
        : undefined,
    [state.stage, state.stageSelection]
  );

  useEffect(() => {
    setStageFrame(0);
    setStagePlaying(false);
  }, [state.stageFile, selectedStageAnimation?.id]);

  const handleAddStageItem = useCallback(
    (kind: Exclude<StageSelectionKind, 'stage'>) => {
      if (!state.stage) return;
      const selection = addStageSceneItem(state.stage, kind);
      // Report the edit first: undo restores the selection held before it.
      onStageChange();
      dispatch({ type: 'SET_STAGE_SELECTION', payload: selection });
    },
    [state.stage, dispatch, onStageChange]
  );

  const handleDeleteStageItem = useCallback(() => {
    if (!state.stage || !removeStageSceneItem(state.stage, state.stageSelection)) return;
    onStageChange();
    dispatch({ type: 'SET_STAGE_SELECTION', payload: { kind: 'stage' } });
  }, [state.stage, state.stageSelection, dispatch, onStageChange]);

  const handleCreateStage = useCallback(async () => {
    if (!confirmDiscardChanges()) return;
    try {
      const name = prompt('Stage name', 'New Stage')?.trim();
      if (!name) return;
      const suggested = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'stage'}.json`;
      const fileName = prompt('Stage file name', suggested)?.trim();
      if (!fileName) return;
      const safeFileName = fileName
        .replace(/^stages\//, '')
        .replace(/\.jsonc?$/i, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '-');
      const path = `stages/${safeFileName || 'stage'}.json`;
      if (library.has(path) && !confirm(`${path} already exists. Replace it?`)) return;
      const document = createStageDocument(name);
      await library.save(path, renderStageFile(undefined, document));
      clearOpenFile();
      setMode('stage');
      dispatch({ type: 'SET_STAGE_FILE', payload: path });
      dispatch({ type: 'SET_STAGE', payload: document });
      dispatch({ type: 'SET_STAGE_SELECTION', payload: { kind: 'stage' } });
      setStageFitRequest((value) => value + 1);
    } catch (err) {
      console.error('stage creation failed', err);
      alert(`Unable to create stage: ${(err as Error).message ?? err}`);
    }
  }, [clearOpenFile, confirmDiscardChanges, dispatch]);

  const onSelectBubble = useCallback(
    (i: number) => dispatch({ type: 'SET_SELECTED_BUBBLE', payload: i }),
    [dispatch]
  );

  const onKeyframeSelect = useCallback(
    (i: number) => {
      dispatch({ type: 'SET_KEYFRAME', payload: i });
      setSelectedHitbubble(-1);
    },
    [dispatch]
  );

  // Reset playback when a *different* animation is opened. Keyed on the name
  // (not the animation object, which is re-cloned on every in-place edit) so
  // editing doesn't stop playback or snap the playhead to 0.
  useEffect(() => {
    setTick(0);
    setPlaying(false);
  }, [state.animationName]);

  const updateCamera = useCallback(
    (cam: Partial<typeof state.camera>) => dispatch({ type: 'SET_CAMERA', payload: cam }),
    [dispatch]
  );

  const handleSave = useCallback(async () => {
    if (externalChange) {
      alert('The source changed externally. Reload it before saving.');
      return;
    }
    const documents = checkpoint();
    // Save every document with changes, or the one showing when none has any.
    const saveStage = stageChanged || (!charactersChanged && mode === 'stage');
    const saveCharacter = charactersChanged || (!stageChanged && mode === 'character');
    try {
      if (saveStage && state.stageFile && documents.stage) {
        const issues = validateStageDocument(documents.stage);
        if (issues.length > 0) {
          throw new Error(
            `Stage has ${issues.length} schema or reference issue${issues.length === 1 ? '' : 's'}`
          );
        }
        await library.save(
          state.stageFile,
          renderStageFile(library.get(state.stageFile), documents.stage)
        );
        markSaved({ stage: documents.stage });
      }
      if (saveCharacter && state.animFile && documents.parsed) {
        await saveFile(state.animFile, documents.parsed);
        markSaved({ parsed: documents.parsed });
      }
    } catch (err) {
      if (err instanceof StorageConflictError) {
        setExternalFiles((files) => new Set(files).add(err.filename));
      }
      console.error('save failed', err);
      alert(`Save failed: ${(err as Error).message ?? err}`);
    }
  }, [
    charactersChanged,
    checkpoint,
    externalChange,
    markSaved,
    mode,
    stageChanged,
    state.animFile,
    state.stageFile,
  ]);

  useEffect(() => {
    if (!liveSync || !liveSyncAvailable || !saveDirty || externalChange) return;
    // Keep incomplete stage edits in the editor; Issues explains them without
    // interrupting every keystroke with an autosave error dialog.
    if (stageChanged && stageIssues.length > 0) return;
    const timer = setTimeout(() => void handleSave(), 250);
    return () => clearTimeout(timer);
  }, [
    externalChange,
    handleSave,
    liveSync,
    liveSyncAvailable,
    saveDirty,
    stageChanged,
    stageIssues,
    // Each further edit restarts the delay.
    state.parsed,
    state.stage,
  ]);

  const handleToggleLiveSync = useCallback(() => {
    setLiveSync((enabled) => {
      const next = !enabled;
      setLocalStorageItem(LIVE_SYNC_KEY, next ? '1' : '0');
      return next;
    });
  }, []);

  const handleReloadSource = useCallback(async () => {
    if (saveDirty && !confirm('Discard unsaved edits and reload the changed source?')) return;
    try {
      // Refresh before selecting: the cache intentionally remains old while
      // the conflict banner is visible so a manual save cannot overwrite it.
      await library.refresh();
      setExternalFiles(new Set());
      clearOpenFile();
      // Reopen where the user was, as far as the new content still has it.
      if (state.stageFile) {
        const stage = openStageFile(state.stageFile, { reset: false, fit: false });
        const { kind, id } = state.stageSelection;
        const items = stage ? stageSceneItems(stage) : [];
        const selection = items.find(
          (item) => item.selection.kind === kind && item.selection.id === id
        )?.selection;
        if (selection) dispatch({ type: 'SET_STAGE_SELECTION', payload: selection });
      }
      if (selectedFile) {
        const name = state.animationName;
        const animation = openCharacterFile(selectedFile, { reset: false })?.[name];
        if (animation) {
          dispatch({ type: 'SET_ANIMATION', payload: { animation, name } });
          const keyframe = Math.min(state.keyframe, animation.keyframes.length - 1);
          dispatch({ type: 'SET_KEYFRAME', payload: Math.max(0, keyframe) });
        }
      }
      setMode(mode);
    } catch (err) {
      alert(`Reload failed: ${(err as Error).message ?? err}`);
    }
  }, [
    clearOpenFile,
    dispatch,
    mode,
    openCharacterFile,
    openStageFile,
    saveDirty,
    selectedFile,
    state.animationName,
    state.keyframe,
    state.stageFile,
    state.stageSelection,
  ]);

  const openSource = useCallback(async () => {
    setShowPicker(true);
  }, []);

  const handlePickElectron = useCallback(async () => {
    try {
      const backend = await pickElectronSource(library, confirmDiscardChanges);
      if (!backend) return;
      clearOpenFile();
      setExternalFiles(new Set());
      if (backend.ready) {
        setLocalStorageItem(ELECTRON_SOURCE_KEY, backend.label);
        setShowPicker(false);
      }
    } catch (err) {
      console.error('directory selection failed', err);
      alert(`Unable to open directory: ${(err as Error).message ?? err}`);
    }
  }, [clearOpenFile, confirmDiscardChanges]);

  const handlePickFsAccess = useCallback(async () => {
    const previous = library.getBackend();
    const backend = new FsAccessStorage();
    try {
      const ok = await backend.pickRoot();
      if (ok) {
        if (!confirmDiscardChanges()) return;
        library.setBackend(backend);
        await library.refresh();
        clearOpenFile();
        setExternalFiles(new Set());
        setShowPicker(false);
      }
    } catch (err) {
      if (library.getBackend() !== previous) {
        library.setBackend(previous);
        await library.refresh().catch(() => undefined);
      }
      console.error(err);
      alert(`Unable to open folder: ${(err as Error).message ?? err}`);
    }
  }, [clearOpenFile, confirmDiscardChanges]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const handlePickUpload = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleUploadFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      if (!confirmDiscardChanges()) return;
      const previous = library.getBackend();
      const backend = new UploadStorage();
      try {
        await backend.loadFiles(files);
        library.setBackend(backend);
        await library.refresh();
        clearOpenFile();
        setExternalFiles(new Set());
        setShowPicker(!backend.ready);
      } catch (err) {
        if (library.getBackend() !== previous) {
          library.setBackend(previous);
          await library.refresh().catch(() => undefined);
        }
        console.error('upload failed', err);
        alert(`Upload failed: ${(err as Error).message ?? err}`);
      }
    },
    [clearOpenFile, confirmDiscardChanges]
  );

  const resetCamera = useCallback(() => {
    if (mode === 'stage') setStageFitRequest((value) => value + 1);
    else updateCamera({ x: 0, y: 0.1, scale: 2 });
  }, [mode, updateCamera]);

  const handleLaunchGame = useCallback(async (): Promise<AntistaticLaunchResult | null> => {
    if (!gameRoot || !gameAvailable) return null;
    setGameBusy(true);
    setGameError(null);
    try {
      const result = await window.electronAPI.launchAntistatic(gameRoot);
      setGamePath(result.path);
      return result;
    } catch (err) {
      const message = (err as Error).message ?? String(err);
      setGameError(message);
      alert(`Unable to launch Antistatic: ${message}`);
      return null;
    } finally {
      setGameBusy(false);
    }
  }, [gameAvailable, gameRoot]);

  const handleStopGame = useCallback(async () => {
    setGameBusy(true);
    try {
      await window.electronAPI.stopAntistatic();
      setGamePath(null);
    } catch (err) {
      setGameError((err as Error).message ?? String(err));
    } finally {
      setGameBusy(false);
    }
  }, []);

  const handleStartAgentPlay = useCallback(
    async (options: Omit<AgentPlayOptions, 'rootDir'>) => {
      if (!gameRoot || !gameAvailable) return;
      setGameBusy(true);
      setGameError(null);
      setAgentResponse(null);
      try {
        const ready = await window.electronAPI.startAntistaticAgentPlay({
          ...options,
          rootDir: gameRoot,
        });
        setAgentReady(ready);
        if (options.character) {
          const response = await window.electronAPI.requestAntistaticAgentPlay({
            command: 'add-controller',
            port: 0,
            character: options.character,
          });
          setAgentResponse(response);
        }
        if (options.autoStartBattle) {
          const selection = await window.electronAPI.requestAntistaticAgentPlay({
            command: 'input-timeline',
            port: 0,
            events: [
              { frame: 0, input: { start: 1 } },
              { frame: 65, input: {} },
              { frame: 90, input: { start: 1 } },
              { frame: 155, input: {} },
            ],
          });
          setAgentResponse(selection);
          if (!selection.ok)
            throw new Error(selection.error?.message ?? 'Unable to enter the versus battle flow');
          const battle = await window.electronAPI.requestAntistaticAgentPlay({
            command: 'wait',
            maxFrames: 600,
            until: { scene: 'battle', playerCount: 2 },
          });
          setAgentResponse(battle);
        }
      } catch (err) {
        setAgentReady(null);
        setGameError((err as Error).message ?? String(err));
      } finally {
        setGameBusy(false);
      }
    },
    [gameAvailable, gameRoot]
  );

  const handleAgentRequest = useCallback(async (request: AgentPlayRequest) => {
    setGameBusy(true);
    setGameError(null);
    try {
      const response = await window.electronAPI.requestAntistaticAgentPlay(request);
      setAgentResponse(response);
      if (request.command === 'quit') setAgentReady(null);
    } catch (err) {
      setGameError((err as Error).message ?? String(err));
    } finally {
      setGameBusy(false);
    }
  }, []);

  const handleCaptureBatch = useCallback(async (frames: number[]): Promise<string | null> => {
    setGameBusy(true);
    setGameError(null);
    try {
      let response = await window.electronAPI.requestAntistaticAgentPlay({ command: 'observe' });
      setAgentResponse(response);
      if (!response.ok) throw new Error(response.error?.message ?? 'Unable to observe the game');
      let currentFrame = response.observation?.frame ?? 0;
      let lastPath: string | null = null;
      for (const frame of frames) {
        if (frame < currentFrame) continue;
        if (frame > currentFrame) {
          response = await window.electronAPI.requestAntistaticAgentPlay({
            command: 'step',
            frames: frame - currentFrame,
          });
          setAgentResponse(response);
          if (!response.ok)
            throw new Error(response.error?.message ?? `Unable to reach frame ${frame}`);
          currentFrame = response.observation?.frame ?? frame;
        }
        response = await window.electronAPI.requestAntistaticAgentPlay({
          command: 'screenshot',
          name: `animator-frame-${String(frame).padStart(6, '0')}`,
        });
        setAgentResponse(response);
        if (!response.ok)
          throw new Error(response.error?.message ?? `Unable to capture frame ${frame}`);
        const result = response.result as { path?: unknown } | undefined;
        if (typeof result?.path === 'string') lastPath = result.path;
      }
      return lastPath;
    } catch (err) {
      setGameError((err as Error).message ?? String(err));
      return null;
    } finally {
      setGameBusy(false);
    }
  }, []);

  const handleStopAgentPlay = useCallback(async () => {
    setGameBusy(true);
    try {
      await window.electronAPI.stopAntistaticAgentPlay();
      setAgentReady(null);
      setAgentResponse(null);
    } catch (err) {
      setGameError((err as Error).message ?? String(err));
    } finally {
      setGameBusy(false);
    }
  }, []);

  // Expose editing state for console power-users (dev-only; use window.Tools
  // for scripting in production).
  useEffect(() => {
    if (import.meta.env.DEV) {
      window.editing = {
        character: state.character,
        animation: state.animation,
        keyframe: state.keyframe,
        bubble: state.selectedBubble,
      };
      window.parsed = state.parsed ?? {};
    }
  }, [state]);

  // Wire the documented window.Tools console API (batch keyframe/bubble ops).
  const stateRef = useLatest(state);
  useEffect(() => {
    window.Tools = createTools(
      () => stateRef.current.parsed,
      () => stateRef.current.animation,
      () => stateRef.current.animFile,
      {
        onEdited: commitDirectEdits,
        saveAnimations: async (animFile, parsed) => {
          commitDirectEdits();
          const documents = checkpoint();
          await saveFile(animFile, documents.parsed ?? parsed);
          markSaved({ parsed: documents.parsed });
        },
      }
    );
  }, [checkpoint, commitDirectEdits, markSaved]);

  // Stale refs keep the keyboard listener stable — the effect mounts once and
  // reads the latest callbacks/state via refs instead of forcing a re-attach
  // on every render.
  const undoRef = useLatest(undo);
  const redoRef = useLatest(redo);
  const handleSaveRef = useLatest(handleSave);
  const onKeyframeSelectRef = useLatest(onKeyframeSelect);
  const setTickRef = useLatest(setTick);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = stateRef.current;
      // Save works everywhere (incl. while editing a field): commit the
      // focused input first by blurring it, then save. Always preventDefault
      // so the browser's "save page" dialog never appears.
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        void handleSaveRef.current();
        return;
      }
      // Typing in a text field uses the browser's own undo, not a document step.
      if (isTextEntry(e.target)) return;
      // Undo/redo
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redoRef.current();
        } else {
          undoRef.current();
        }
        return;
      }
      // Keyframe stepping on , / . (video-style) — arrows are reserved for
      // nudging the selected hurtbubble(s).
      const kfs = mode === 'character' ? s.animation?.keyframes : undefined;
      if (kfs && (e.key === ',' || e.key === '.') && isPlainShortcut(e) && !e.altKey) {
        const next = s.keyframe + (e.key === '.' ? 1 : -1);
        if (next >= 0 && next < kfs.length) {
          e.preventDefault();
          onKeyframeSelectRef.current(next);
          setTickRef.current(0);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);

  // Empty / loading states
  const hasAnimation = !!state.animation && !!state.character;
  const hasStage = !!state.stage && !!state.stageFile;

  return (
    <div className="shell">
      <Toolbar
        appName="Antistatic"
        version={VERSION}
        sourceLabel={library.label}
        sourceKind={library.kind}
        ready={library.ready}
        canSave={library.canSave}
        saveBlocked={externalChange}
        saveDirty={saveDirty}
        liveSync={liveSync}
        liveSyncAvailable={liveSyncAvailable}
        onToggleLiveSync={handleToggleLiveSync}
        externalChange={externalChange}
        onReloadSource={handleReloadSource}
        editorMode={mode}
        onOpenSource={openSource}
        onSave={handleSave}
        showGrid={showGrid}
        onToggleGrid={() => setShowGrid((v) => !v)}
        showGround={showGround}
        onToggleGround={() => setShowGround((v) => !v)}
        showHitboxes={showHitboxes}
        onToggleHitboxes={() => setShowHitboxes((v) => !v)}
        showOnion={showOnion}
        onToggleOnion={() => setShowOnion((v) => !v)}
        showLabels={showLabels}
        onToggleLabels={() => setShowLabels((v) => !v)}
        showShield={showShield}
        onToggleShield={() => setShowShield((v) => !v)}
        onResetCamera={resetCamera}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        gameAvailable={gameAvailable}
        gameActive={agentReady !== null || gamePath !== null}
        onOpenGameTools={() => setShowGameTools(true)}
      />

      <Sidebar
        mode={mode}
        onModeChange={setMode}
        files={files}
        selectedFile={selectedFile}
        onSelectFile={handleSelectFile}
        animations={animationList}
        selectedAnimation={state.animationName || null}
        onSelectAnimation={handleSelectAnimation}
        animationKeyframeCounts={animationKeyframeCounts}
        changedAnimations={changedAnimations}
        stageFiles={stageFiles}
        selectedStageFile={state.stageFile || null}
        onSelectStageFile={handleSelectStageFile}
        onCreateStage={() => void handleCreateStage()}
        stageItems={stageItems}
        selectedStageItem={state.stageSelection}
        onSelectStageItem={(selection) =>
          dispatch({ type: 'SET_STAGE_SELECTION', payload: selection })
        }
        onAddStageItem={handleAddStageItem}
        onDeleteStageItem={handleDeleteStageItem}
      />

      <main className="stage">
        <div className="stageHeader">
          <div className="stageIdentity">
            <span className="stageModeTag">
              {mode === 'stage' ? 'Scene workspace' : 'Animation workspace'}
            </span>
            <div className="crumbs">
              <span>
                {mode === 'stage'
                  ? state.stageFile.replace(/^stages\//, '') || 'No stage'
                  : (selectedFile ?? 'No character')}
              </span>
              <span className="sep">›</span>
              <strong>
                {mode === 'stage'
                  ? (state.stageSelection.id ?? state.stageSelection.kind)
                  : state.animationName || '—'}
              </strong>
            </div>
          </div>
          <div className="stageStats">
            <span>
              <strong>{state.camera.scale.toFixed(1)}×</strong> zoom
            </span>
            {mode === 'character' && (
              <span>
                <strong>{state.selectedBubble >= 0 ? `#${state.selectedBubble}` : '—'}</strong>{' '}
                bubble
              </span>
            )}
            {mode === 'stage' && (
              <span>
                <strong>{stageIssues.length}</strong> issues
              </span>
            )}
          </div>
        </div>
        {mode === 'stage' && hasStage ? (
          <ErrorBoundary label="Stage scene">
            <StageSceneViewer
              stage={state.stage!}
              selection={state.stageSelection}
              camera={state.camera}
              onSelect={(selection) =>
                dispatch({ type: 'SET_STAGE_SELECTION', payload: selection })
              }
              onCameraChange={updateCamera}
              onChange={onStageChange}
              showGrid={showGrid}
              previewAnimation={selectedStageAnimation}
              previewFrame={stageFrame}
              onBeginEdit={() => {
                setStageFrame(0);
                setStagePlaying(false);
              }}
              fitRequest={stageFitRequest}
            />
          </ErrorBoundary>
        ) : mode === 'character' && hasAnimation ? (
          <ErrorBoundary label="Stage">
            <StageViewer
              character={state.character!}
              animation={state.animation!}
              keyframe={state.keyframe}
              tick={tick}
              camera={state.camera}
              selectedBubble={state.selectedBubble}
              onSelectBubble={onSelectBubble}
              selectedHitbubble={selectedHitbubble}
              onSelectHitbubble={setSelectedHitbubble}
              onCameraChange={updateCamera}
              onBubbleChange={onAnimationChange}
              showGrid={showGrid}
              showGround={showGround}
              showHitboxes={showHitboxes}
              showOnion={showOnion}
              showLabels={showLabels}
              showShield={showShield}
            />
          </ErrorBoundary>
        ) : (
          <div className="stageEmpty">
            <h2>
              {library.ready
                ? `Pick ${mode === 'stage' ? 'a stage' : 'an animation'} to start`
                : 'No source loaded'}
            </h2>
            <p>
              {library.ready
                ? mode === 'stage'
                  ? 'Choose a stage on the left, or create a new scene document.'
                  : 'Choose a character on the left, then select one of its animations to begin editing.'
                : 'Use the source button up top to open a game directory, pick a folder, or drag files into the window.'}
            </p>
          </div>
        )}
      </main>

      {mode === 'stage' && hasStage ? (
        <ErrorBoundary label="Stage inspector">
          <StageInspector
            stage={state.stage!}
            selection={state.stageSelection}
            issues={stageIssues}
            onSelectionChange={(selection) =>
              dispatch({ type: 'SET_STAGE_SELECTION', payload: selection })
            }
            onChange={onStageChange}
          />
        </ErrorBoundary>
      ) : mode === 'character' && hasAnimation && state.character && state.animation ? (
        <ErrorBoundary label="Inspector">
          <Inspector
            character={state.character}
            animation={state.animation}
            keyframe={state.keyframe}
            selectedBubble={state.selectedBubble}
            onSelectBubble={onSelectBubble}
            selectedHitbubble={selectedHitbubble}
            onSelectHitbubble={setSelectedHitbubble}
            onAnimationChange={onAnimationChange}
          />
        </ErrorBoundary>
      ) : (
        <aside className="inspector">
          <div className="section">
            <div className="sectionHeader">Inspector</div>
            <div className="sectionBody" style={{ color: 'var(--fg-mute)', fontSize: 12 }}>
              Select {mode === 'stage' ? 'a stage' : 'an animation'} to view its properties.
            </div>
          </div>
        </aside>
      )}

      {mode === 'stage' && hasStage ? (
        <ErrorBoundary label="Stage timeline">
          <StageTimeline
            stage={state.stage!}
            selection={state.stageSelection}
            frame={stageFrame}
            playing={stagePlaying}
            onFrameChange={setStageFrame}
            onPlayingChange={setStagePlaying}
            onChange={onStageChange}
          />
        </ErrorBoundary>
      ) : mode === 'character' && hasAnimation && state.character && state.animation ? (
        <ErrorBoundary label="Timeline">
          <Timeline
            character={state.character}
            animation={state.animation}
            savedAnimation={savedAnimation}
            keyframe={state.keyframe}
            onKeyframeSelect={onKeyframeSelect}
            onAnimationChange={onAnimationChange}
            playing={playing}
            onPlayingChange={setPlaying}
            tick={tick}
            onTickChange={setTick}
            loopMode={loopMode}
            onLoopModeChange={setLoopMode}
          />
        </ErrorBoundary>
      ) : (
        <div
          className="timeline"
          style={{ alignItems: 'center', justifyContent: 'center', color: 'var(--fg-mute)' }}
        >
          <div style={{ padding: 20, fontSize: 12 }}>
            {mode === 'stage'
              ? 'Stage animation tracks appear here.'
              : 'Timeline appears once an animation is open.'}
          </div>
        </div>
      )}

      <DropZone onFiles={handleUploadFiles} />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".json,.jsonc"
        style={{ display: 'none' }}
        onChange={(e) => {
          const list = e.target.files;
          if (!list) return;
          const arr: File[] = [];
          for (let i = 0; i < list.length; i++) arr.push(list[i]);
          void handleUploadFiles(arr);
          e.target.value = '';
        }}
      />

      {showPicker && !library.ready && (
        <SourcePicker
          onElectron={handlePickElectron}
          onFsAccess={handlePickFsAccess}
          onUpload={handlePickUpload}
          examples={EXAMPLE_PROJECTS}
          onExample={(id) => void handleLoadExample(id)}
        />
      )}
      {showPicker && library.ready && (
        <div
          className="sourcePicker"
          role="dialog"
          aria-modal="true"
          aria-labelledby="switch-source-title"
          style={{ background: 'rgba(20,23,28,0.85)' }}
          onClick={() => setShowPicker(false)}
        >
          <div className="sourceCard" onClick={(e) => e.stopPropagation()}>
            <h1 id="switch-source-title">Switch source</h1>
            <p>
              Currently loaded: <strong>{library.label}</strong>
            </p>
            <div className="sourceOptions">
              <button
                className="sourceOption"
                onClick={handlePickElectron}
                disabled={!detectCapabilities().hasElectron}
                aria-label="Open game directory (Electron)"
              >
                <span className="icon" aria-hidden="true">
                  📁
                </span>
                <span className="text">
                  <strong>Open game directory…</strong>
                  <small>Native (Electron)</small>
                </span>
              </button>
              <button
                className="sourceOption"
                onClick={handlePickFsAccess}
                disabled={!detectCapabilities().hasFsAccess}
                aria-label="Pick folder (File System Access)"
              >
                <span className="icon" aria-hidden="true">
                  📁
                </span>
                <span className="text">
                  <strong>Pick folder…</strong>
                  <small>File System Access API</small>
                </span>
              </button>
              <button className="sourceOption" onClick={handlePickUpload} aria-label="Upload files">
                <span className="icon" aria-hidden="true">
                  📥
                </span>
                <span className="text">
                  <strong>Drag &amp; drop / upload</strong>
                  <small>
                    Files stay local in your browser. Nothing is uploaded. Saves via download.
                  </small>
                </span>
              </button>
              {EXAMPLE_PROJECTS.map((example) => (
                <button
                  key={example.id}
                  type="button"
                  className="sourceOption"
                  onClick={() => void handleLoadExample(example.id)}
                  aria-label={`Try ${example.name}`}
                >
                  <span className="icon" aria-hidden="true">
                    ✨
                  </span>
                  <span className="text">
                    <strong>{example.name}</strong>
                    <small>{example.description}</small>
                  </span>
                </button>
              ))}
            </div>
            <div style={{ marginTop: 16, textAlign: 'right' }}>
              <button className="btn ghost" onClick={() => setShowPicker(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {showGameTools && gameAvailable && (
        <GameTestPanel
          rootDir={gameRoot}
          gamePath={gamePath}
          ready={agentReady}
          response={agentResponse}
          busy={gameBusy}
          error={gameError}
          onLaunchGame={handleLaunchGame}
          onStopGame={handleStopGame}
          onStartAgentPlay={handleStartAgentPlay}
          onRequest={handleAgentRequest}
          onCaptureBatch={handleCaptureBatch}
          onStopAgentPlay={handleStopAgentPlay}
          onClose={() => setShowGameTools(false)}
        />
      )}
    </div>
  );
};

export const App: React.FC = () => (
  <AnimatorProvider>
    <Shell />
  </AnimatorProvider>
);
