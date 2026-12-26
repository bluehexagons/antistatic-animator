/**
 * App — top-level shell that wires together the toolbar, sidebar, stage,
 * inspector, timeline, drop zone, and source picker against the storage
 * library and animator context.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Links } from './MoveStudy';
import { GroundPreview, type Overlay } from './GroundPreview';
import { Studio } from '../adventure/Studio';
import { Playtest } from './Playtest';
import { frameData } from '../animator/operations/frame-data';
import { ProjectSearch } from './ProjectSearch';
import { BodyInspector } from './BodyInspector';
import { clonePair, templateMoves } from '../animator/operations/clone-pair';
import { savePair, InvalidEdit } from '../animator/operations/save-pair';
import {
  pairProblems,
  bodyProblems,
  dependencyProblems,
  requiredMoves,
  type SearchRow,
} from '../animator/project';
import { AnimatorProvider, useAnimator } from '../animator/context/AnimatorContext';
import { ErrorBoundary } from './ErrorBoundary';
import { parseAnimationDocument, parseCharacterDocument } from '../animator/parsing';
import { handlerSuggestions } from '../animator/constants';
import { createTools } from '../animator/api/tools';
import { library, StorageConflictError } from '../storage/library';
import { ElectronStorage } from '../storage/electron';
import { pickElectronSource } from '../storage/switch-electron';
import { FsAccessStorage } from '../storage/fs-access';
import { UploadStorage } from '../storage/upload';
import { detectCapabilities } from '../storage/types';
import {
  addAnimation,
  animationsMentioning,
  bodyLinks,
  renameBodyLinks,
  defaultPose,
  freeAnimationName,
  removeAnimation,
  renameAnimation,
} from '../animator/operations/animation-map';
import { resolvedPose } from '../animator/operations/interpolate';
import type { Animation, AnimationMap } from '../animator/types';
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
import { useModelSource, usePreviewCatalog } from './models';
import type { PreviewFighter } from '../models/entities';
import { EntityPreview } from './EntityPreview';
import { defaultPreview } from './preview';
import { StageSceneViewer } from './StageSceneViewer';
import { StageInspector } from './StageInspector';
import { checkStageAssets } from '../models/source';
import type { StageIssue } from '../stage/document';
import { SoundPreview, useSoundPreview } from './SoundPreview';
import { StageTimeline } from './StageTimeline';
import { SourcePicker } from './SourcePicker';
import type { GameSource } from '../runtime/game-source';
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
  stagePathFor,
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
    characterChanged,
    stageChanged,
    savedAnimation,
    checkpoint,
    markSaved,
    commitDirectEdits,
  } = useAnimator();
  const charactersChanged = changedAnimations.size > 0;
  const saveDirty = charactersChanged || characterChanged || stageChanged;
  useLibrary(); // subscribe
  const modelSource = useModelSource();
  const imported = usePreviewCatalog(modelSource);
  const [previewName, setPreviewName] = useState('');
  const [heldItemName, setHeldItemName] = useState('');
  const assets = imported.loaded?.catalog?.entities ?? [];
  const moves = state.character && imported.loaded?.catalog?.fighterMoves.get(state.character.name);
  const fighterPreview: PreviewFighter | undefined =
    state.character && moves && Object.keys(moves).length
      ? { kind: 'fighter', character: state.character, animations: moves }
      : undefined;
  const entityPreview =
    previewName === 'moves'
      ? fighterPreview
      : assets.find(({ character }) => `asset:${character.name}` === previewName);
  useEffect(() => {
    setPreviewName('');
    setHeldItemName('');
  }, [modelSource]);
  const held = assets.find(({ character }) => character.name === heldItemName);
  const heldItem = held?.kind === 'item' ? held : undefined;

  const [previewSettings, setPreviewSettings] = useState(defaultPreview);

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
  const [gameSources, setGameSources] = useState<GameSource[]>([]);
  const [mode, setMode] = useState<EditorMode>('character');

  // Active selection (derived from animator context)
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [bodyOpen, setBodyOpen] = useState(false);
  const bodies = useMemo(
    () =>
      library.files().flatMap(({ name, content }) => {
        if (!isCharacterDataFile(name)) return [];
        try {
          return [parseCharacterDocument(content)];
        } catch {
          return [];
        } // Search reports malformed files separately.
      }),
    [library.version]
  );
  const bodyIssues = useMemo(() => {
    if (!state.character || !selectedFile) return [];
    const body = state.character;
    return [
      ...bodyProblems(body, state.parsed ?? {}, selectedFile),
      ...dependencyProblems(
        { body, file: selectedFile, animFile: state.animFile, moves: {} },
        bodies
      ),
    ];
  }, [state.character, state.parsed, state.animFile, selectedFile, bodies]);
  const [selectedHitbubble, setSelectedHitbubble] = useState(-1);

  // Playback state
  const [playing, setPlaying] = useState(false);
  const [tick, setTick] = useState(0);
  const [loopMode, setLoopMode] = useState<LoopMode>('loop');
  const [sceneTake, setSceneTake] = useState<number>();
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
  const [studio, openStudio] = useState(false);
  const gameRoot = library.kind === 'electron' && library.ready ? library.label : '';
  const sound = useSoundPreview(gameRoot, state.animation);
  const [ground, setGround] = useState<Overlay | null>(null);
  const overlay =
    ground && ground.animation === state.animation && ground.body === state.character
      ? ground
      : null;
  useEffect(() => setGround(null), [gameRoot, state.animation, state.character]);
  const [testing, setTesting] = useState(false);
  const [saves, setSaves] = useState(0);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    setNotice('');
    if (!gameRoot || !window.electronAPI?.onReload) return;
    return window.electronAPI.onReload((root, r) => {
      if (root !== gameRoot || typeof r?.target !== 'string' || typeof r.status !== 'string')
        return;
      setNotice(
        [
          r.target,
          r.status,
          Number.isInteger(r.frame) ? 'frame ' + r.frame : '',
          r.slotCleared ? 'Training slot cleared' : '',
          typeof r.reason === 'string' ? r.reason : '',
        ]
          .filter(Boolean)
          .join(' · ')
      );
    });
  }, [gameRoot]);

  useEffect(() => {
    if (!showPicker || !gameAvailable || !window.electronAPI?.listGameSources) return;
    let active = true;
    void window.electronAPI
      .listGameSources()
      .then((sources) => {
        if (active) setGameSources(sources);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [showPicker, gameAvailable]);

  const documentVersion = useRef(0);
  const unreadableMoves = Boolean(state.animFile && !state.parsed && library.has(state.animFile));
  const clearOpenFile = useCallback(() => {
    documentVersion.current++;
    clearHistory();
    setSelectedFile(null);
    setBodyOpen(false);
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
      if (animContent !== undefined) {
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

  const handlers = useMemo(() => handlerSuggestions(state.parsed ?? {}), [state.parsed]);
  const animationList = useMemo(
    () => (state.parsed ? Object.getOwnPropertyNames(state.parsed).sort() : []),
    [state.parsed]
  );

  const handleSelectAnimation = useCallback(
    (name: string) => {
      if (!state.parsed || !state.parsed[name]) return;
      setBodyOpen(false);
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

  /** Replace the animation list as one undo step, then open `name` in it. */
  const editAnimationList = useCallback(
    (parsed: AnimationMap, name: string) => {
      setBodyOpen(false);
      // Report the edit first: undo restores the selection held before it.
      dispatch({ type: 'SET_PARSED', payload: parsed, history: true });
      dispatch({ type: 'SET_ANIMATION', payload: { animation: parsed[name] ?? null, name } });
      setSelectedHitbubble(-1);
    },
    [dispatch]
  );

  const handleAddAnimation = useCallback(() => {
    if (!state.character || unreadableMoves) return;
    const parsed = state.parsed ?? {};
    const pose = state.animation && resolvedPose(state.animation, state.keyframe);
    const opening = state.character.defaultAnimation;
    const name = freeAnimationName(
      parsed,
      Object.keys(parsed).length
        ? 'new-animation'
        : typeof opening === 'string' && opening
          ? opening
          : 'idle'
    );
    const hurtbubbles = pose ? [...pose] : defaultPose(state.character);
    const animation: Animation = { keyframes: [{ duration: 1, hurtbubbles }, { duration: 1 }] };
    editAnimationList(addAnimation(parsed, name, animation), name);
  }, [
    editAnimationList,
    state.animation,
    state.character,
    state.keyframe,
    state.parsed,
    unreadableMoves,
  ]);

  const handleDuplicateAnimation = useCallback(() => {
    const { parsed, animation, animationName } = state;
    if (!parsed || !animation) return;
    const name = freeAnimationName(parsed, `${animationName}-copy`);
    editAnimationList(addAnimation(parsed, name, structuredClone(animation), animationName), name);
  }, [editAnimationList, state]);

  const handleDeleteAnimation = useCallback(() => {
    const { parsed, animation, animationName } = state;
    if (!parsed || !animation) return;
    const references = animationsMentioning(parsed, animationName);
    if (state.character)
      references.push(
        ...bodyLinks(state.character)
          .filter((link) => link.target === animationName)
          .map((link) => link.field)
      );
    if (
      references.length &&
      !confirm(
        'Delete ' + animationName + '? This leaves references in ' + references.join(', ') + '.'
      )
    )
      return;
    const index = animationList.indexOf(animationName);
    const next = animationList[index + 1] ?? animationList[index - 1] ?? '';
    editAnimationList(removeAnimation(parsed, animationName), next);
  }, [animationList, editAnimationList, state]);

  const handleRenameAnimation = useCallback(
    (name: string): boolean => {
      const { parsed, animationName } = state;
      if (!parsed || !state.character || Object.hasOwn(parsed, name) || name === '__proto__')
        return false;
      const renamed = renameAnimation(parsed, animationName, name);
      const body = renameBodyLinks(state.character, animationName, name);
      if (body !== state.character)
        dispatch({ type: 'SET_CHARACTER', payload: body, history: true });
      editAnimationList(renamed, name);
      return true;
    },
    [dispatch, editAnimationList, state]
  );

  const mentionedBy = useMemo(
    () => (state.parsed ? animationsMentioning(state.parsed, state.animationName) : []),
    [state.parsed, state.animationName]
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
  const [assetIssues, setAssetIssues] = useState<StageIssue[]>([]);
  useEffect(() => {
    let active = true;
    setAssetIssues([]);
    if (modelSource && state.stage)
      void checkStageAssets(modelSource, state.stage).then((issues) => {
        if (active) setAssetIssues(issues);
      });
    return () => {
      active = false;
    };
  }, [state.stage, modelSource]);
  const stageIssues = useMemo(
    () => (state.stage ? [...validateStageDocument(state.stage), ...assetIssues] : []),
    [state.stage, assetIssues]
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
    setSceneTake(undefined);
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

  const handleCreateStage = useCallback(
    async (name: string): Promise<boolean> => {
      if (!confirmDiscardChanges()) return false;
      try {
        const path = stagePathFor(name);
        const document = createStageDocument(name);
        const version = library.backendVersion;
        await library.verifySources([], [path]);
        if (version !== library.backendVersion) return false;
        await library.save(path, renderStageFile(undefined, document));
        if (version !== library.backendVersion) return false;
        openStageFile(path);
        return true;
      } catch (err) {
        console.error('stage creation failed', err);
        alert(`Unable to create stage: ${(err as Error).message ?? err}`);
        return false;
      }
    },
    [confirmDiscardChanges, openStageFile]
  );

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

  const handleSave = useCallback(
    async (via: 'manual' | 'live' | 'tools' = 'manual') => {
      const generation = documentVersion.current;
      const backend = library.backendVersion;
      const stillOpen = () =>
        generation === documentVersion.current && backend === library.backendVersion;
      try {
        if (externalChange)
          throw new Error('The source changed externally. Reload it before saving.');
        const documents = checkpoint();
        const { bodyChanged, movesChanged, stageChanged } = documents;
        const clean = !bodyChanged && !movesChanged && !stageChanged;
        const saveStage = via !== 'tools' && (stageChanged || (clean && mode === 'stage'));
        const saveMoves = movesChanged || via === 'tools' || (clean && mode === 'character');
        if (saveStage && state.stageFile && documents.stage) {
          const issues = validateStageDocument(documents.stage);
          if (!issues.length && modelSource)
            issues.push(...(await checkStageAssets(modelSource, documents.stage)));
          if (!stillOpen()) return;
          if (issues.length)
            throw new InvalidEdit(
              `Stage has ${issues.length} schema or reference issue${issues.length === 1 ? '' : 's'}`
            );
          await library.verifySources([state.stageFile]);
          if (!stillOpen()) return;
        }
        if ((bodyChanged || saveMoves) && selectedFile && state.animFile && documents.character) {
          if (unreadableMoves)
            throw new InvalidEdit('Fix ' + state.animFile + ' and reload before saving.');
          if (documents.parsed || bodyChanged) {
            await savePair(
              {
                file: selectedFile,
                animFile: state.animFile,
                body: documents.character,
                moves: documents.parsed ?? {},
              },
              bodies,
              bodyChanged,
              saveMoves && documents.parsed !== null
            );
            if (!stillOpen()) return;
            markSaved({ character: documents.character, parsed: documents.parsed });
          }
        }
        if (saveStage && state.stageFile && documents.stage) {
          await library.save(
            state.stageFile,
            renderStageFile(library.get(state.stageFile), documents.stage)
          );
          if (stillOpen()) markSaved({ stage: documents.stage });
        }
        if (stillOpen() && !clean) {
          setSaves((v) => v + 1);
          if (gamePath?.startsWith(gameRoot) && gamePath.endsWith('run-local.mjs'))
            setNotice('Saved · awaiting game reload');
          else if (liveSync && gameRoot)
            setNotice('Saved · launch the source game from Game tools for reload reports');
        }
      } catch (err) {
        if (err instanceof StorageConflictError && stillOpen()) {
          setExternalFiles((files) => new Set(files).add(err.filename));
        }
        if (via === 'tools') throw err;
        if (via === 'live' && err instanceof InvalidEdit) return;
        console.error('save failed', err);
        alert(`Save failed: ${(err as Error).message ?? err}`);
      }
    },
    [
      bodies,
      modelSource,
      checkpoint,
      gameRoot,
      gamePath,
      liveSync,
      externalChange,
      markSaved,
      mode,
      selectedFile,
      state.animFile,
      state.stageFile,
      unreadableMoves,
    ]
  );

  const handleSaveRef = useLatest(handleSave);
  useEffect(() => {
    if (!liveSync || !liveSyncAvailable || !saveDirty || externalChange) return;
    // Keep incomplete stage edits in the editor; Issues explains them without
    // interrupting every keystroke with an autosave error dialog.
    if (stageChanged && stageIssues.length > 0) return;
    const timer = setTimeout(() => void handleSaveRef.current('live'), 250);
    return () => clearTimeout(timer);
  }, [
    externalChange,
    handleSaveRef,
    liveSync,
    liveSyncAvailable,
    saveDirty,
    stageChanged,
    stageIssues,
    // Each further edit restarts the delay.
    characterChanged,
    state.character,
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

  const handlePickElectron = useCallback(
    async (directory?: string) => {
      try {
        const backend = await pickElectronSource(
          library,
          confirmDiscardChanges,
          directory,
          gameRoot || gameSources[0]?.root
        );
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
    },
    [clearOpenFile, confirmDiscardChanges, gameRoot, gameSources]
  );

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
  const folderInputRef = useRef<HTMLInputElement>(null);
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

  /** Send one request, showing its response. A refused request throws `failure` or the reason. */
  const requestAgentPlay = useCallback(async (request: AgentPlayRequest, failure: string) => {
    const response = await window.electronAPI.requestAntistaticAgentPlay(request);
    setAgentResponse(response);
    if (!response.ok) throw new Error(response.error?.message ?? failure);
    return response;
  }, []);

  const handleStartAgentPlay = useCallback(
    async (options: Omit<AgentPlayOptions, 'rootDir'>) => {
      if (!gameRoot || !gameAvailable) return;
      setGameBusy(true);
      setGameError(null);
      setAgentResponse(null);
      try {
        // Once this resolves the session runs until it is stopped, even if a later step fails.
        setAgentReady(
          await window.electronAPI.startAntistaticAgentPlay({ ...options, rootDir: gameRoot })
        );
        if (options.character) {
          await requestAgentPlay(
            { command: 'add-controller', port: 0, character: options.character },
            `Unable to add ${options.character}`
          );
        }
        if (options.autoStartBattle) {
          await requestAgentPlay(
            {
              command: 'input-timeline',
              port: 0,
              events: [
                { frame: 0, input: { start: 1 } },
                { frame: 65, input: {} },
                { frame: 90, input: { start: 1 } },
                { frame: 155, input: {} },
              ],
            },
            'Unable to enter the versus battle flow'
          );
          await requestAgentPlay(
            { command: 'wait', maxFrames: 600, until: { scene: 'battle', playerCount: 2 } },
            'The battle did not start'
          );
        }
      } catch (err) {
        setGameError((err as Error).message ?? String(err));
      } finally {
        setGameBusy(false);
      }
    },
    [gameAvailable, gameRoot, requestAgentPlay]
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

  const handleCaptureBatch = useCallback(
    async (frames: number[]): Promise<string | null> => {
      setGameBusy(true);
      setGameError(null);
      try {
        const start = await requestAgentPlay({ command: 'observe' }, 'Unable to observe the game');
        let currentFrame = start.observation?.frame ?? 0;
        let lastPath: string | null = null;
        for (const frame of frames) {
          if (frame < currentFrame) continue;
          if (frame > currentFrame) {
            const step = await requestAgentPlay(
              { command: 'step', frames: frame - currentFrame },
              `Unable to reach frame ${frame}`
            );
            currentFrame = step.observation?.frame ?? frame;
          }
          const capture = await requestAgentPlay(
            { command: 'screenshot', name: `animator-frame-${String(frame).padStart(6, '0')}` },
            `Unable to capture frame ${frame}`
          );
          const result = capture.result as { path?: unknown } | undefined;
          if (typeof result?.path === 'string') lastPath = result.path;
        }
        return lastPath;
      } catch (err) {
        setGameError((err as Error).message ?? String(err));
        return null;
      } finally {
        setGameBusy(false);
      }
    },
    [requestAgentPlay]
  );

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
        saveAnimations: async () => {
          commitDirectEdits();
          await handleSave('tools');
        },
      }
    );
  }, [commitDirectEdits, handleSave]);

  // Stale refs keep the keyboard listener stable — the effect mounts once and
  // reads the latest callbacks/state via refs instead of forcing a re-attach
  // on every render.
  const undoRef = useLatest(undo);
  const redoRef = useLatest(redo);
  const onKeyframeSelectRef = useLatest(onKeyframeSelect);
  const setTickRef = useLatest(setTick);
  const assetPreviewRef = useLatest(entityPreview);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = stateRef.current;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && library.ready) {
        e.preventDefault();
        setFindOpen(true);
        return;
      }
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
      const kfs =
        mode === 'character' && !assetPreviewRef.current ? s.animation?.keyframes : undefined;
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

  const jumpTo = (row: SearchRow) => {
    if (!library.has(row.file)) return false;
    if (row.kind === 'stage') {
      if (row.file !== state.stageFile && !confirmDiscardChanges()) return false;
      if (row.file !== state.stageFile && !openStageFile(row.file)) return false;
      if (row.selection) dispatch({ type: 'SET_STAGE_SELECTION', payload: row.selection });
      setMode('stage');
    } else {
      if (!isCharacterDataFile(row.file)) return false;
      if (row.file !== selectedFile && !confirmDiscardChanges()) return false;
      const moves = row.file === selectedFile ? state.parsed : openCharacterFile(row.file);
      const animation = moves && row.move && Object.hasOwn(moves, row.move) && moves[row.move];
      setMode('character');
      setBodyOpen(!animation);
      if (animation && row.move) {
        dispatch({ type: 'SET_ANIMATION', payload: { animation, name: row.move } });
        onKeyframeSelect(Math.max(0, row.keyframe ?? 0));
        setTick(0);
        setPlaying(false);
      }
    }
    setPreviewName('');
    return true;
  };

  const cloneEntity = async (name: string, template?: string) => {
    if (!selectedFile || !state.animFile || saveDirty || externalChange)
      throw new Error('Save or reload the current files before cloning.');
    const files = new Map(library.files().map((f) => [f.name, f.content]));
    const source = template ?? selectedFile;
    const anim =
      source === selectedFile ? state.animFile : findAnimationFile(source, (f) => files.has(f));
    const copy = clonePair(files, source, anim, name);
    const body = parseCharacterDocument(copy.text);
    const generated = templateMoves(body, copy.moves);
    const moves = parseAnimationDocument(generated.moves);
    const pair = { file: copy.file, animFile: copy.animFile, body, moves };
    const problems = [...pairProblems(pair), ...dependencyProblems(pair, bodies)];
    const errors = problems.filter((p) => p.severity === 'error');
    if (errors.length) throw new Error(errors[0].message);

    const version = library.backendVersion;
    await library.verifySources([source, anim], [copy.file, copy.animFile]);
    if (version !== library.backendVersion) throw new Error('Source changed before cloning.');
    await library.save(copy.file, copy.text);
    if (version !== library.backendVersion)
      throw new Error('Source changed after copying the body.');
    try {
      await library.save(copy.animFile, generated.moves);
    } catch (error) {
      throw new Error(
        'Created ' + copy.file + ' but could not create ' + copy.animFile + '. ' + String(error)
      );
    }
    return [
      'Created ' + copy.file + ' and ' + copy.animFile + '.',
      generated.missing.length ? 'Review generated poses: ' + generated.missing.join(', ') : '',
      ...problems.map((p) => p.message),
      'Register after reviewing the preview from npm run --silent author -- register ' +
        name +
        ' ' +
        parseCharacterDocument(files.get(source)!).name,
    ]
      .filter(Boolean)
      .join(' ');
  };

  const required = state.character
    ? requiredMoves(state.character).includes(state.animationName)
    : false;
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
        onSave={() => void handleSave()}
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
        onAdventure={
          gameRoot
            ? () => {
                setPlaying(false);
                openStudio(true);
              }
            : undefined
        }
        onPlaytest={
          gameRoot && (mode === 'stage' ? hasStage : !!state.character)
            ? () => setTesting(!testing)
            : undefined
        }
        onOpenGameTools={() => setShowGameTools(true)}
      />

      {studio && gameRoot && <Studio root={gameRoot} close={() => openStudio(false)} />}
      {notice && (
        <button
          type="button"
          className="reloadNotice"
          onClick={() => setNotice('')}
          title="Dismiss status"
        >
          <span role="status">{notice}</span> ×
        </button>
      )}
      {gameRoot && (mode === 'stage' ? hasStage : !!state.character) && (
        <Playtest
          key={JSON.stringify([gameRoot, mode, selectedFile, state.animationName, state.stageFile])}
          open={testing}
          close={() => setTesting(false)}
          root={gameRoot}
          saves={saves}
          dirty={saveDirty || externalChange}
          bodies={bodies}
          body={mode === 'character' ? (state.character ?? undefined) : undefined}
          stage={mode === 'stage' ? state.stage?.name : undefined}
          move={mode === 'character' ? state.animationName : undefined}
          frames={
            mode === 'character' && state.animation ? frameData(state.animation).duration : 30
          }
        />
      )}
      {findOpen && (
        <ErrorBoundary label="Project search">
          <ProjectSearch
            selectedFile={selectedFile}
            onClose={() => setFindOpen(false)}
            onSelect={jumpTo}
          />
        </ErrorBoundary>
      )}
      <Sidebar
        onSearch={library.ready ? () => setFindOpen(true) : undefined}
        required={required}
        mode={mode}
        onModeChange={(next) => {
          setPreviewName('');
          setMode(next);
        }}
        files={files}
        selectedFile={selectedFile}
        onSelectFile={(file) => {
          setPreviewName('');
          handleSelectFile(file);
        }}
        animations={animationList}
        selectedAnimation={state.animationName || null}
        onSelectAnimation={(name) => {
          setPreviewName('');
          handleSelectAnimation(name);
        }}
        animationKeyframeCounts={animationKeyframeCounts}
        changedAnimations={changedAnimations}
        unreadableMoves={unreadableMoves}
        onAddAnimation={handleAddAnimation}
        onDuplicateAnimation={handleDuplicateAnimation}
        onDeleteAnimation={handleDeleteAnimation}
        stageFiles={stageFiles}
        selectedStageFile={state.stageFile || null}
        onSelectStageFile={handleSelectStageFile}
        onCreateStage={handleCreateStage}
        stageItems={stageItems}
        selectedStageItem={state.stageSelection}
        onSelectStageItem={(selection) =>
          dispatch({ type: 'SET_STAGE_SELECTION', payload: selection })
        }
        onAddStageItem={handleAddStageItem}
        onDeleteStageItem={handleDeleteStageItem}
      />

      <main className={entityPreview && mode === 'character' ? 'stage assetPreview' : 'stage'}>
        <div className="stageHeader">
          <div className="stageIdentity">
            <span className="stageModeTag">
              {mode === 'stage'
                ? 'Scene workspace'
                : entityPreview
                  ? 'Read-only preview'
                  : 'Animation workspace'}
            </span>
            <div className="crumbs">
              <span>
                {mode === 'stage'
                  ? state.stageFile.replace(/^stages\//, '') || 'No stage'
                  : (entityPreview?.character.name ?? selectedFile ?? 'No character')}
              </span>
              <span className="sep">›</span>
              <strong>
                {mode === 'stage'
                  ? (state.stageSelection.id ?? state.stageSelection.kind)
                  : entityPreview
                    ? entityPreview.kind === 'fighter'
                      ? 'Item moves'
                      : entityPreview.kind === 'npc'
                        ? 'NPC'
                        : 'Item'
                    : state.animationName || '—'}
              </strong>
            </div>
          </div>
          <div className="stageStats" hidden={Boolean(entityPreview && mode === 'character')}>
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
        {modelSource && (mode === 'stage' ? hasStage : true) && (
          <div className="previewControls">
            <label>
              <input
                type="checkbox"
                checked={previewSettings.models}
                onChange={(event) =>
                  setPreviewSettings({ ...previewSettings, models: event.target.checked })
                }
              />
              3D preview
            </label>
            {mode === 'character' && !entityPreview && sound.names.length > 0 && (
              <label title={sound.error || 'Play local sound effects on move and keyframe entry'}>
                <input
                  type="checkbox"
                  checked={sound.enabled}
                  onChange={(e) => sound.toggle(e.target.checked)}
                />{' '}
                Sound
              </label>
            )}
            {mode === 'character' && assets.length > 0 && (
              <label>
                Preview
                <select
                  value={entityPreview ? previewName : ''}
                  onChange={(event) => {
                    setPlaying(false);
                    setPreviewName(event.target.value);
                  }}
                >
                  <option value="">Open animation</option>
                  {fighterPreview && <option value="moves">Fighter item moves</option>}
                  <optgroup label="Items">
                    {assets
                      .filter(({ kind }) => kind === 'item')
                      .map(({ character }) => (
                        <option key={character.name} value={`asset:${character.name}`}>
                          {character.name}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="NPCs">
                    {assets
                      .filter(({ kind }) => kind === 'npc')
                      .map(({ character }) => (
                        <option key={character.name} value={`asset:${character.name}`}>
                          {character.name}
                        </option>
                      ))}
                  </optgroup>
                </select>
              </label>
            )}
            {mode === 'character' &&
              hasAnimation &&
              (!entityPreview || entityPreview.kind === 'fighter') &&
              Boolean(state.character?.itemGrip) &&
              assets.some(({ kind }) => kind === 'item') && (
                <label>
                  Held item
                  <select
                    value={heldItem?.character.name ?? ''}
                    onChange={(event) => setHeldItemName(event.target.value)}
                  >
                    <option value="">None</option>
                    {assets
                      .filter(({ kind }) => kind === 'item')
                      .map(({ character }) => (
                        <option key={character.name}>{character.name}</option>
                      ))}
                  </select>
                </label>
              )}
            {mode === 'character' && gameRoot && imported.loaded && (
              <button
                className="btn ghost"
                type="button"
                disabled={imported.importing}
                onClick={() => void imported.importFromGame(gameRoot)}
              >
                {imported.importing
                  ? 'Loading previews…'
                  : assets.length
                    ? 'Refresh previews'
                    : 'Load items & NPCs'}
              </button>
            )}
            {mode === 'character' && (imported.importError || imported.loaded?.invalid) && (
              <span role="status">
                {imported.importError ?? 'Invalid item and NPC preview data'}
              </span>
            )}
            {mode === 'stage' && previewSettings.models && (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={previewSettings.stagePerspective}
                    onChange={(event) =>
                      setPreviewSettings({
                        ...previewSettings,
                        stagePerspective: event.target.checked,
                      })
                    }
                  />
                  Perspective
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={previewSettings.stageLight}
                    onChange={(event) =>
                      setPreviewSettings({ ...previewSettings, stageLight: event.target.checked })
                    }
                  />
                  Stage lighting
                </label>
              </>
            )}
          </div>
        )}
        {mode === 'character' && entityPreview && modelSource ? (
          <ErrorBoundary label="Entity preview">
            <EntityPreview
              key={previewName}
              entity={entityPreview}
              source={modelSource}
              showModels={previewSettings.models}
              showHitboxes={showHitboxes}
              heldItem={heldItem}
              onClose={() => setPreviewName('')}
            />
          </ErrorBoundary>
        ) : mode === 'stage' && hasStage ? (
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
              sceneTake={sceneTake}
              previewFrame={stageFrame}
              onBeginEdit={() => {
                setSceneTake(undefined);
                setStageFrame(0);
                setStagePlaying(false);
              }}
              fitRequest={stageFitRequest}
              settings={previewSettings}
            />
          </ErrorBoundary>
        ) : mode === 'character' && hasAnimation ? (
          <ErrorBoundary label="Stage">
            <StageViewer
              overlay={overlay}
              showModels={previewSettings.models}
              heldItem={heldItem}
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

      {mode === 'character' && entityPreview ? (
        <aside className="inspector">
          <div className="section">
            <div className="sectionHeader">
              {entityPreview.kind === 'item'
                ? 'Item preview'
                : entityPreview.kind === 'npc'
                  ? 'NPC preview'
                  : 'Fighter item moves'}
            </div>
            <div className="sectionBody">Read-only data from the open game source.</div>
          </div>
        </aside>
      ) : mode === 'stage' && hasStage ? (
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
      ) : mode === 'character' && state.character && selectedFile ? (
        <div className="entityInspector">
          <div className="editorModeTabs">
            <button
              type="button"
              disabled={!state.animation}
              className={!bodyOpen && state.animation ? 'active' : ''}
              aria-pressed={Boolean(!bodyOpen && state.animation)}
              onClick={() => setBodyOpen(false)}
            >
              Move
            </button>
            <button
              type="button"
              className={bodyOpen || !state.animation ? 'active' : ''}
              aria-pressed={bodyOpen || !state.animation}
              onClick={() => setBodyOpen(true)}
            >
              Body{characterChanged ? ' *' : ''}
            </button>
          </div>
          {bodyOpen || !state.animation ? (
            <ErrorBoundary label="Body inspector">
              <BodyInspector
                templates={bodies}
                links={<Links file={selectedFile} select={jumpTo} />}
                key={selectedFile}
                file={selectedFile}
                issues={bodyIssues}
                onClone={library.canSave && state.parsed ? cloneEntity : undefined}
              />
            </ErrorBoundary>
          ) : (
            <ErrorBoundary label="Inspector">
              <Inspector
                audio={
                  gameRoot && sound.names.length > 0 ? (
                    <SoundPreview
                      key={state.animationName + ':' + state.keyframe}
                      sound={sound}
                      animation={state.animation}
                      index={state.keyframe}
                      changed={onAnimationChange}
                    />
                  ) : undefined
                }
                cues={sound.names}
                links={<Links file={selectedFile} select={jumpTo} />}
                ground={
                  gameRoot ? (
                    <GroundPreview
                      root={gameRoot}
                      animation={state.animation}
                      body={state.character}
                      overlay={overlay}
                      update={setGround}
                    />
                  ) : null
                }
                character={state.character}
                animation={state.animation}
                animationName={state.animationName}
                animationNames={animationList}
                handlers={handlers}
                mentionedBy={mentionedBy}
                required={required}
                onFollow={handleSelectAnimation}
                onJump={(index, tick) => {
                  setPlaying(false);
                  onKeyframeSelect(index);
                  setTick(tick);
                }}
                onRenameAnimation={handleRenameAnimation}
                keyframe={state.keyframe}
                selectedBubble={state.selectedBubble}
                onSelectBubble={onSelectBubble}
                selectedHitbubble={selectedHitbubble}
                onSelectHitbubble={setSelectedHitbubble}
                onAnimationChange={onAnimationChange}
              />
            </ErrorBoundary>
          )}
        </div>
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

      {mode === 'character' && entityPreview ? null : mode === 'stage' && hasStage ? (
        <ErrorBoundary label="Stage timeline">
          <StageTimeline
            stage={state.stage!}
            selection={state.stageSelection}
            sceneTake={sceneTake}
            onSceneTake={setSceneTake}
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
            onCue={sound.play}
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

      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        hidden
        onChange={(event) => {
          if (event.target.files) void handleUploadFiles(Array.from(event.target.files));
          event.target.value = '';
        }}
      />

      {showPicker && (
        <SourcePicker
          onElectron={handlePickElectron}
          onFsAccess={handlePickFsAccess}
          onUpload={handlePickUpload}
          onUploadFolder={() => folderInputRef.current?.click()}
          gameSources={gameSources}
          activeSource={library.ready ? library.label : undefined}
          onClose={library.ready ? () => setShowPicker(false) : undefined}
          examples={EXAMPLE_PROJECTS}
          onExample={(id) => void handleLoadExample(id)}
        />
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
