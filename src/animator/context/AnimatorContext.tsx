/**
 * Animator Context and Reducer
 *
 * Provides global state management for the animator editor.
 *
 * Supports undo/redo: the provider records document edits in an EditHistory
 * before applying them, and exposes undo/redo callbacks.
 */

import React, { createContext, useCallback, useMemo, useRef, useState, ReactNode } from 'react';
import type { EntityData, Animation, AnimationMap } from '../types';
import type { StageDocument } from '../../stage/types';
import { EditHistory, type Documents, type EditState } from '../history';

/** Edits closer together than this, such as a drag, undo as one step. */
const BATCH_MS = 300;

export interface CameraState {
  x: number;
  y: number;
  scale: number;
}

export interface AppState extends EditState {
  animFile: string;
  stageFile: string;
  camera: CameraState;
}

export type AppAction =
  | { type: 'SET_CHARACTER'; payload: EntityData | null; history?: boolean }
  | { type: 'SET_PARSED'; payload: AnimationMap | null; history?: boolean }
  | { type: 'SET_ANIM_FILE'; payload: string }
  | { type: 'SET_STAGE'; payload: StageDocument | null; history?: boolean }
  | { type: 'SET_STAGE_FILE'; payload: string }
  | { type: 'SET_STAGE_SELECTION'; payload: EditState['stageSelection'] }
  // `name` present (or `animation === null`) marks a fresh selection: reset
  // the keyframe/selection. Omitting `name` is an in-place re-render after an
  // edit and preserves them.
  // `updateParsed: true` tells the reducer to also update parsed[name] with
  // the new animation (used for in-place edits).
  | {
      type: 'SET_ANIMATION';
      payload: {
        animation: Animation | null;
        name?: string;
        updateParsed?: boolean;
      };
    }
  | { type: 'SET_KEYFRAME'; payload: number }
  | { type: 'SET_SELECTED_BUBBLE'; payload: number }
  | { type: 'SET_CAMERA'; payload: Partial<CameraState> };

/** Only actual document edits belong in undo history; loading and navigation do not. */
export const isUndoTracked = (action: AppAction): boolean =>
  (action.type === 'SET_ANIMATION' && action.payload.updateParsed === true) ||
  ((action.type === 'SET_STAGE' ||
    action.type === 'SET_PARSED' ||
    action.type === 'SET_CHARACTER') &&
    action.history === true);

const initialState: AppState = {
  character: null,
  parsed: null,
  animFile: '',
  animation: null,
  animationName: '',
  stage: null,
  stageFile: '',
  stageSelection: { kind: 'stage' },
  keyframe: 0,
  selectedBubble: -1,
  camera: {
    x: 0,
    y: 0.1,
    scale: 2,
  },
};

export { initialState };

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'SET_CHARACTER':
      return { ...state, character: action.payload };

    case 'SET_PARSED':
      // An edit keeps the open animation pointing at its entry in the new map.
      return {
        ...state,
        parsed: action.payload,
        ...(action.history ? { animation: action.payload?.[state.animationName] ?? null } : {}),
      };

    case 'SET_ANIM_FILE':
      return { ...state, animFile: action.payload };

    case 'SET_STAGE':
      return { ...state, stage: action.payload };

    case 'SET_STAGE_FILE':
      return { ...state, stageFile: action.payload };

    case 'SET_STAGE_SELECTION':
      return { ...state, stageSelection: action.payload };

    case 'SET_ANIMATION': {
      const { animation, name, updateParsed } = action.payload;
      // A fresh selection (name given, or clearing) resets the playhead and
      // selection; an in-place edit re-render keeps the user where they are.
      const fresh = name !== undefined || animation === null;
      const result = {
        ...state,
        animation,
        animationName: animation === null ? '' : (name ?? state.animationName),
        ...(fresh ? { keyframe: 0, selectedBubble: -1 } : {}),
      };
      // In-place edits update the parsed map entry so save() sees the change.
      if (updateParsed && animation && result.animationName && result.parsed) {
        result.parsed = { ...result.parsed, [result.animationName]: animation };
      }
      return result;
    }

    case 'SET_KEYFRAME':
      return { ...state, keyframe: action.payload, selectedBubble: -1 };

    case 'SET_SELECTED_BUBBLE':
      return { ...state, selectedBubble: action.payload };

    case 'SET_CAMERA':
      return {
        ...state,
        camera: { ...state.camera, ...action.payload },
      };

    default:
      return state;
  }
}

interface SaveSnapshot extends Documents {
  bodyChanged: boolean;
  movesChanged: boolean;
  stageChanged: boolean;
}

export interface AnimatorContextType {
  state: AppState;
  dispatch: (action: AppAction) => void;
  undo: () => void;
  redo: () => void;
  clearHistory: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Names of animations with unsaved changes. */
  changedAnimations: ReadonlySet<string>;
  stageChanged: boolean;
  characterChanged: boolean;
  savedCharacter: EntityData | null;
  /** The open animation as it was last loaded or saved. */
  savedAnimation: Animation | undefined;
  /** Copies of the current documents, which edits made during a save cannot reach. */
  checkpoint: () => SaveSnapshot;
  markSaved: (documents: Partial<Documents>) => void;
  /** Record edits made directly to the live animations, such as from `window.Tools`. */
  commitDirectEdits: () => void;
}

export const AnimatorContext = createContext<AnimatorContextType | undefined>(undefined);

interface AnimatorProviderProps {
  children: ReactNode;
}

export const AnimatorProvider: React.FC<AnimatorProviderProps> = ({ children }) => {
  const [state, setState] = useState(initialState);
  // Several actions can run before React renders again. History needs the
  // state each one applies to, so keep the latest outside of rendering.
  const latest = useRef(state);
  const [history] = useState(() => new EditHistory());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // History lives outside of state; count the changes that no action reports.
  const [revision, setRevision] = useState(0);

  const apply = useCallback((next: AppState) => {
    latest.current = next;
    setState(next);
  }, []);

  const endStep = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    history.endStep(latest.current);
  }, [history]);

  const dispatch = useCallback(
    (action: AppAction) => {
      if (isUndoTracked(action)) {
        history.beginStep(latest.current);
        apply(appReducer(latest.current, action));
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(endStep, BATCH_MS);
        return;
      }
      const opens =
        action.type === 'SET_PARSED' ||
        action.type === 'SET_STAGE' ||
        action.type === 'SET_CHARACTER';
      // Edits to another animation or document are always a separate step.
      if (opens || action.type === 'SET_ANIMATION') endStep();
      apply(appReducer(latest.current, action));
      if (opens) {
        const { parsed, stage, character } = history.snapshot(latest.current);
        history.markSaved(
          action.type === 'SET_PARSED'
            ? { parsed }
            : action.type === 'SET_CHARACTER'
              ? { character }
              : { stage }
        );
      }
    },
    [apply, endStep, history]
  );

  const undo = useCallback(() => {
    endStep();
    const previous = history.undo(latest.current);
    if (previous) apply({ ...latest.current, ...previous });
  }, [apply, endStep, history]);

  const redo = useCallback(() => {
    endStep();
    const next = history.redo(latest.current);
    if (next) apply({ ...latest.current, ...next });
  }, [apply, endStep, history]);

  const clearHistory = useCallback(() => {
    endStep();
    history.clear();
    setRevision((value) => value + 1);
  }, [endStep, history]);

  const checkpoint = useCallback((): SaveSnapshot => {
    endStep();
    const { parsed, stage, character } = history.snapshot(latest.current);
    // Blur may commit a rename before the next React render. Read dirty
    // flags and documents from the same point in the undo history.
    return {
      parsed,
      stage,
      character,
      bodyChanged: history.characterChanged(latest.current.character),
      movesChanged: history.changedAnimations(latest.current.parsed).length > 0,
      stageChanged: history.stageChanged(latest.current.stage),
    };
  }, [endStep, history]);

  const markSaved = useCallback(
    (documents: Partial<Documents>) => {
      history.markSaved(documents);
      setRevision((value) => value + 1);
    },
    [history]
  );

  const commitDirectEdits = useCallback(() => {
    const names = history.unreportedEdits(latest.current);
    if (names.length === 0) return;
    const parsed = { ...latest.current.parsed };
    for (const name of names) parsed[name] = { ...parsed[name] };
    dispatch({ type: 'SET_PARSED', payload: parsed, history: true });
  }, [dispatch, history]);

  const changedAnimations = useMemo(
    () => new Set(history.changedAnimations(state.parsed)),
    [history, state.parsed, revision]
  );

  return (
    <AnimatorContext.Provider
      value={{
        state,
        dispatch,
        undo,
        redo,
        clearHistory,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        changedAnimations,
        stageChanged: history.stageChanged(state.stage),
        characterChanged: history.characterChanged(state.character),
        savedCharacter: history.savedCharacter(),
        savedAnimation: history.savedAnimation(state.animationName),
        checkpoint,
        markSaved,
        commitDirectEdits,
      }}
    >
      {children}
    </AnimatorContext.Provider>
  );
};

export function useAnimator() {
  const context = React.useContext(AnimatorContext);
  if (context === undefined) {
    throw new Error('useAnimator must be used within an AnimatorProvider');
  }
  return context;
}
