/**
 * Undo history and unsaved-change tracking for the open documents.
 *
 * Editors change the live animation or stage in place and then dispatch, so by
 * the time an edit is reported the live object already holds it. History
 * therefore keeps its own copy of every live object, taken when a document
 * loads and again when each step ends. Copies are never edited: steps share
 * them, and two states hold the same document exactly when they hold the same
 * copy.
 */

import type { Animation, AnimationMap, EntityData } from './types';
import type { StageDocument, StageSelection } from '../stage/types';

const MAX_STEPS = 50;

export interface Documents {
  character: EntityData | null;
  parsed: AnimationMap | null;
  stage: StageDocument | null;
}

/** What a step restores: the documents, and the place the edit was made. */
export interface EditState extends Documents {
  /** The open entry of `parsed`, whose key is `animationName`. */
  animation: Animation | null;
  animationName: string;
  stageSelection: StageSelection;
  keyframe: number;
  selectedBubble: number;
}

export class EditHistory {
  private readonly copies = new WeakMap<object, object>();
  private past: EditState[] = [];
  private future: EditState[] = [];
  /** State before the step that is still collecting edits. */
  private open: EditState | null = null;
  private saved: Documents = { character: null, parsed: null, stage: null };

  get canUndo(): boolean {
    return this.open !== null || this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  clear(): void {
    this.past = [];
    this.future = [];
    this.open = null;
  }

  /** Take a newly opened or just saved document as the unmodified one. */
  markSaved(documents: Partial<Documents>): void {
    this.saved = { ...this.saved, ...documents };
  }

  /** Record the state an edit started from. `state` still has its old identities. */
  beginStep(state: EditState): void {
    if (this.open) return;
    this.open = this.snapshot(state);
    this.future = [];
  }

  endStep(state: EditState): void {
    if (this.open) {
      this.past.push(this.open);
      if (this.past.length > MAX_STEPS) this.past.shift();
      this.open = null;
    }
    // Copy the finished documents before the next edit can reach them.
    this.snapshot(state);
  }

  undo(state: EditState): EditState | null {
    this.endStep(state);
    return this.move(this.past, this.future, state);
  }

  redo(state: EditState): EditState | null {
    this.endStep(state);
    return this.move(this.future, this.past, state);
  }

  /** The documents in `state`, as copies that later edits cannot change. */
  snapshot(state: EditState): EditState {
    const parsed = state.parsed && mapAnimations(state.parsed, (animation) => this.copy(animation));
    return {
      parsed,
      character: state.character && this.copy(state.character),
      animation: null,
      animationName: state.animationName,
      stage: state.stage && this.copy(state.stage),
      stageSelection: state.stageSelection,
      keyframe: state.keyframe,
      selectedBubble: state.selectedBubble,
    };
  }

  /** Animations edited outside the editors' own dispatches, for example from the console. */
  unreportedEdits(state: EditState): string[] {
    return Object.keys(state.parsed ?? {}).filter((name) => {
      const live = state.parsed![name];
      const copy = this.copies.get(live);
      return copy !== undefined && JSON.stringify(copy) !== JSON.stringify(live);
    });
  }

  changedAnimations(parsed: AnimationMap | null): string[] {
    const saved = this.saved.parsed ?? {};
    const current = parsed ?? {};
    return [...new Set([...Object.keys(current), ...Object.keys(saved)])].filter(
      (name) => !current[name] || !saved[name] || this.copies.get(current[name]) !== saved[name]
    );
  }

  characterChanged(character: EntityData | null): boolean {
    return (
      (character ? this.copies.get(character) : null) !== this.saved.character &&
      JSON.stringify(character) !== JSON.stringify(this.saved.character)
    );
  }

  savedCharacter(): EntityData | null {
    return this.saved.character;
  }

  stageChanged(stage: StageDocument | null): boolean {
    return (stage ? this.copies.get(stage) : null) !== this.saved.stage;
  }

  savedAnimation(name: string): Animation | undefined {
    return this.saved.parsed?.[name];
  }

  private move(from: EditState[], to: EditState[], state: EditState): EditState | null {
    const step = from.pop();
    if (!step) return null;
    to.push(this.snapshot(state));
    const parsed =
      step.parsed &&
      mapAnimations(step.parsed, (copy, name) => this.live(copy, state.parsed?.[name]));
    return {
      ...step,
      parsed,
      character: step.character && this.live(step.character, state.character),
      animation: parsed?.[step.animationName] ?? null,
      stage: step.stage && this.live(step.stage, state.stage),
    };
  }

  private copy<T extends object>(live: T): T {
    let copy = this.copies.get(live) as T | undefined;
    if (!copy) {
      copy = structuredClone(live);
      this.copies.set(live, copy);
    }
    return copy;
  }

  /** An editable object matching `copy`, keeping the current one when it already does. */
  private live<T extends object>(copy: T, current: T | null | undefined): T {
    if (current && this.copies.get(current) === copy) return current;
    const live = structuredClone(copy);
    this.copies.set(live, copy);
    return live;
  }
}

const mapAnimations = (
  parsed: AnimationMap,
  map: (animation: Animation, name: string) => Animation
): AnimationMap =>
  Object.fromEntries(Object.entries(parsed).map(([name, value]) => [name, map(value, name)]));
