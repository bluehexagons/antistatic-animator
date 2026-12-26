/**
 * Timeline — keyframe strip at the bottom of the screen with playback.
 *
 * Owns the playback rAF loop and emits (keyframe, tick) outward via
 * callbacks so the stage viewer can interpolate the pose. Click/drag
 * inside the strip scrubs the playhead.
 */

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Animation, EntityData, Keyframe } from '../animator/types';
import { objHas } from '../utils';
import { frameData } from '../animator/operations/frame-data';
import { cloneKeyframe } from '../animator/operations/keyframe-ops';
import { mirrorAnimation } from '../animator/operations/mirror';
import {
  copyKeyframe,
  hasClipboardKeyframe,
  pasteKeyframe,
} from '../animator/operations/clipboard';
import { modifiedKeyframes } from '../animator/operations/diff';
import { Icon } from './Icon';
import { ThumbnailPreview } from './ThumbnailPreview';

export type LoopMode = 'once' | 'loop' | 'ping-pong';

const newKeyframe = (): Keyframe => ({ duration: 1 });

export interface TimelineProps {
  onCue?: (cue: unknown) => void;
  character: EntityData;
  animation: Animation;
  /** The animation as last loaded or saved, to mark unsaved keyframes. */
  savedAnimation?: Animation;
  keyframe: number;
  onKeyframeSelect: (i: number) => void;
  onAnimationChange: () => void;
  playing: boolean;
  onPlayingChange: (p: boolean) => void;
  tick: number;
  onTickChange: (t: number) => void;
  loopMode: LoopMode;
  onLoopModeChange: (m: LoopMode) => void;
}

export const Timeline: React.FC<TimelineProps> = ({
  onCue,
  character,
  animation,
  savedAnimation,
  keyframe,
  onKeyframeSelect,
  onAnimationChange,
  playing,
  onPlayingChange,
  tick,
  onTickChange,
  loopMode,
  onLoopModeChange,
}) => {
  const hasKeyframes = animation.keyframes.length > 0;
  const lastPlayableKeyframe = Math.max(0, animation.keyframes.length - 2);
  const { duration: total, hits } = useMemo(() => frameData(animation), [animation]);
  const activeFrames = useMemo(() => new Set(hits.map((hit) => hit.keyframe)), [hits]);

  const modifiedFlags = useMemo(
    () => modifiedKeyframes(savedAnimation?.keyframes, animation.keyframes),
    [animation, savedAnimation]
  );
  const [clipReady, setClipReady] = useState(hasClipboardKeyframe());

  const copyAt = (i: number) => {
    if (!animation.keyframes[i]) return;
    copyKeyframe(animation.keyframes[i]);
    setClipReady(true);
  };
  const pasteAfter = (i: number) => {
    const kf = pasteKeyframe();
    if (!kf) return;
    animation.keyframes.splice(i + 1, 0, kf);
    onAnimationChange();
    onKeyframeSelect(i + 1);
  };

  // Animation loop. Direction = +1 normally, flipped for ping-pong reverse leg.
  // We read tick / keyframe through refs so the rAF loop doesn't tear down
  // and restart on every frame.
  const dirRef = useRef(1);
  const tickRef = useRef(tick);
  const keyframeRef = useRef(keyframe);
  useEffect(() => {
    // A new animation can inherit the previous animation's reverse leg when
    // ping-pong playback was paused. Always start a new animation forwards.
    dirRef.current = 1;
  }, [animation]);
  useEffect(() => {
    tickRef.current = tick;
  }, [tick]);
  useEffect(() => {
    keyframeRef.current = keyframe;
  }, [keyframe]);

  useEffect(() => {
    if (!playing || !onCue || tickRef.current !== 0 || keyframeRef.current > lastPlayableKeyframe)
      return;
    if (keyframeRef.current === 0) onCue(animation.audio);
    onCue(animation.keyframes[keyframeRef.current]?.audio);
  }, [playing, onCue, animation.keyframes, lastPlayableKeyframe]);
  useEffect(() => {
    if (!playing || animation.keyframes.length < 2) return;
    let raf = 0;
    let last = performance.now();
    const fps = 60;
    const tickStep = (now: number) => {
      const dt = ((now - last) / (1000 / fps)) * dirRef.current;
      last = now;
      let nt = tickRef.current + dt;
      let kf = keyframeRef.current;
      let safe = 0;
      while (animation.keyframes[kf] && safe++ < 256) {
        const previous = kf;
        if (kf > lastPlayableKeyframe) {
          if (loopMode === 'loop') {
            kf = 0;
            nt = 0;
            onCue?.(animation.audio);
            onCue?.(animation.keyframes[0]?.audio);
          } else if (loopMode === 'ping-pong' && lastPlayableKeyframe > 0) {
            dirRef.current = -1;
            kf = lastPlayableKeyframe;
            nt = (animation.keyframes[kf].duration ?? 1) - 0.0001;
          } else {
            onPlayingChange(false);
            kf = animation.keyframes.length - 1;
            nt = 0;
          }
          break;
        }
        const dur = animation.keyframes[kf].duration ?? 1;
        if (dirRef.current > 0) {
          if (nt < dur) break;
          nt -= dur;
          kf = kf + 1;
          if (kf > lastPlayableKeyframe) {
            if (loopMode === 'loop') kf = 0;
            else if (loopMode === 'ping-pong') {
              dirRef.current = -1;
              kf = lastPlayableKeyframe;
              nt = (animation.keyframes[kf].duration ?? 1) - 0.0001;
            } else {
              onPlayingChange(false);
              kf = animation.keyframes.length - 1;
              nt = 0;
              break;
            }
          }
        } else {
          if (nt >= 0) break;
          kf = kf - 1;
          if (kf < 0) {
            if (loopMode === 'ping-pong') {
              dirRef.current = 1;
              kf = 0;
              nt = 0;
            } else if (loopMode === 'loop') {
              kf = lastPlayableKeyframe;
              nt = (animation.keyframes[kf].duration ?? 1) - 0.0001;
            } else {
              onPlayingChange(false);
              kf = 0;
              nt = 0;
              break;
            }
          } else {
            nt += animation.keyframes[kf].duration ?? 1;
          }
        }
        if (onCue && dirRef.current > 0 && (previous !== kf || loopMode === 'loop') && safe <= 8) {
          if (kf === 0) onCue(animation.audio);
          onCue(animation.keyframes[kf]?.audio);
        }
      }
      tickRef.current = nt;
      if (kf !== keyframeRef.current) {
        keyframeRef.current = kf;
        onKeyframeSelect(kf);
      }
      onTickChange(nt);
      raf = requestAnimationFrame(tickStep);
    };
    raf = requestAnimationFrame(tickStep);
    return () => cancelAnimationFrame(raf);
  }, [
    onCue,
    playing,
    animation.keyframes,
    lastPlayableKeyframe,
    loopMode,
    onPlayingChange,
    onKeyframeSelect,
    onTickChange,
  ]);

  const cumulativeFrame = useMemo(() => {
    let f = 0;
    for (let i = 0; i < Math.min(keyframe, lastPlayableKeyframe + 1); i++) {
      f += animation.keyframes[i].duration ?? 0;
    }
    return Math.min(total, Math.floor(f + tick) + 1);
  }, [keyframe, tick, animation, lastPlayableKeyframe, total]);

  const step = (delta: number) => {
    const i = keyframe + delta;
    if (i < 0 || i >= animation.keyframes.length) return;
    onKeyframeSelect(i);
    onTickChange(0);
  };

  const addKeyframe = (src: Keyframe) => {
    animation.keyframes.push(src);
    onAnimationChange();
    onKeyframeSelect(animation.keyframes.length - 1);
  };
  const cloneLastAndAdd = () => {
    const last = animation.keyframes.length - 1;
    const src = last >= 0 ? cloneKeyframe(animation.keyframes[last]) : newKeyframe();
    addKeyframe(src);
  };
  const cloneAt = (i: number, side: 'left' | 'right') => {
    const src = animation.keyframes[i] ? cloneKeyframe(animation.keyframes[i]) : newKeyframe();
    animation.keyframes.splice(side === 'left' ? i : i + 1, 0, src);
    onAnimationChange();
    onKeyframeSelect(side === 'left' ? i : i + 1);
  };
  const swap = (i: number, side: 'left' | 'right') => {
    const j = side === 'left' ? i - 1 : i + 1;
    if (j < 0 || j >= animation.keyframes.length) return;
    const tmp = animation.keyframes[i];
    animation.keyframes[i] = animation.keyframes[j];
    animation.keyframes[j] = tmp;
    onAnimationChange();
    onKeyframeSelect(j);
  };
  const remove = (i: number) => {
    if (animation.keyframes.length <= 1) return;
    animation.keyframes.splice(i, 1);
    onAnimationChange();
    onKeyframeSelect(Math.max(0, i - 1));
  };

  // Scrub support: pointerdown on the strip background (not on a thumb) sets
  // keyframe+tick to the point under the cursor.
  const stripRef = useRef<HTMLDivElement>(null);
  const scrubRef = useRef(false);

  const scrubTo = (clientX: number) => {
    if (!stripRef.current) return;
    const thumbs = stripRef.current.querySelectorAll<HTMLElement>('[data-kf]');
    if (!thumbs.length) return;
    const stripRect = stripRef.current.getBoundingClientRect();
    const localX = clientX - stripRect.left;
    for (let i = 0; i < thumbs.length; i++) {
      const el = thumbs[i];
      const r = el.getBoundingClientRect();
      const left = r.left - stripRect.left;
      const right = r.right - stripRect.left;
      if (localX >= left && localX <= right) {
        const fraction = (localX - left) / Math.max(1, right - left);
        const kfIdx = parseInt(el.dataset.kf || '0', 10);
        const dur = animation.keyframes[kfIdx].duration ?? 1;
        onKeyframeSelect(kfIdx);
        onTickChange(fraction * dur);
        return;
      }
    }
  };

  const onStripPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // Only scrub on background; bail if clicking inside a thumb (it handles its own click).
    if (!(e.target instanceof HTMLElement)) return;
    const t = e.target;
    if (t.closest('[data-kf], button')) return;
    onPlayingChange(false);
    scrubRef.current = true;
    stripRef.current?.setPointerCapture(e.pointerId);
    scrubTo(e.clientX);
  };
  const onStripPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubRef.current) return;
    scrubTo(e.clientX);
  };
  const onStripPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubRef.current) return;
    scrubRef.current = false;
    stripRef.current?.releasePointerCapture(e.pointerId);
  };

  useLayoutEffect(() => {
    const strip = stripRef.current;
    const el = strip?.querySelector<HTMLElement>(`[data-kf="${keyframe}"]`);
    if (!strip || !el) return;
    const reveal = () => {
      if (scrubRef.current) return;
      const left = el.offsetLeft - strip.scrollLeft;
      const right = left + el.offsetWidth;
      if (left < 4) strip.scrollLeft += left - 4;
      else if (right > strip.clientWidth - 4) strip.scrollLeft += right - strip.clientWidth + 4;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [keyframe, animation]);

  return (
    <div className="timeline">
      <div className="timelineHeader">
        <div className="transport">
          <button
            type="button"
            aria-label="Previous keyframe"
            onClick={() => step(-1)}
            title="Previous keyframe ( , )"
            disabled={keyframe <= 0}
          >
            ⏮
          </button>
          <button
            type="button"
            aria-label={playing ? 'Pause animation' : 'Play animation'}
            onClick={() => {
              if (!playing && keyframe >= animation.keyframes.length - 1) {
                dirRef.current = 1;
                onKeyframeSelect(0);
                onTickChange(0);
              }
              onPlayingChange(!playing);
            }}
            className={playing ? 'playing' : ''}
            disabled={!hasKeyframes || animation.keyframes.length < 2}
            title={playing ? 'Pause' : 'Play'}
          >
            {playing ? '⏸' : '▶'}
          </button>
          <button
            type="button"
            aria-label="Next keyframe"
            onClick={() => step(1)}
            title="Next keyframe ( . )"
            disabled={keyframe >= animation.keyframes.length - 1}
          >
            ⏭
          </button>
        </div>
        <select
          className="loopSelect"
          aria-label="Loop mode"
          value={loopMode}
          onChange={(e) => onLoopModeChange(e.target.value as LoopMode)}
          title="Loop mode"
        >
          <option value="loop">↻ loop</option>
          <option value="once">→ once</option>
          <option value="ping-pong">⇄ ping-pong</option>
        </select>
        <div className="frameCounter">
          <span className="label">frame</span>
          <strong>{cumulativeFrame}</strong>
          <span className="label">/ {total}</span>
        </div>
        <div className="frameCounter">
          <span className="label">kf</span>
          <strong>{hasKeyframes ? keyframe + 1 : 0}</strong>
          <span className="label">/ {animation.keyframes.length}</span>
        </div>
        <div className="grow" />
        <button
          type="button"
          className="btn ghost keyCommand"
          aria-label="Copy"
          title="Copy the current keyframe to the clipboard (reusable across animations)"
          disabled={!animation.keyframes[keyframe]}
          onClick={() => copyAt(keyframe)}
        >
          <Icon name="copy" size={15} /> <span>Copy</span>
        </button>
        <button
          type="button"
          className="btn ghost keyCommand"
          aria-label="Paste"
          title="Paste copied keyframe after the current one"
          disabled={!clipReady}
          onClick={() => pasteAfter(keyframe)}
        >
          <Icon name="paste" size={15} /> <span>Paste</span>
        </button>
        <button
          type="button"
          className="btn ghost keyCommand"
          aria-label="Mirror"
          title="Mirror the whole animation horizontally (flip-X). Reversible — click again to undo."
          onClick={() => {
            mirrorAnimation(character, animation);
            onAnimationChange();
          }}
        >
          <Icon name="mirror" size={15} /> <span>Mirror</span>
        </button>
        <button
          type="button"
          className="btn ghost keyCommand"
          aria-label="Add keyframe"
          title="Append a copy of the last keyframe"
          onClick={cloneLastAndAdd}
        >
          <Icon name="add" size={15} /> <span>Add keyframe</span>
        </button>
      </div>
      <div
        className="timelineStrip"
        ref={stripRef}
        onPointerDown={onStripPointerDown}
        onPointerMove={onStripPointerMove}
        onPointerUp={onStripPointerUp}
        onPointerCancel={onStripPointerUp}
      >
        {animation.keyframes.map((kf, i) => {
          const active = i === keyframe;
          const width = Math.max(70, Math.min(140, 64 + (kf.duration ?? 1) * 4));
          const hasHits = activeFrames.has(i);
          const terminal = i === animation.keyframes.length - 1;
          const tween = (kf as { tween?: string }).tween;
          const modified = modifiedFlags[i];
          return (
            <div
              key={i}
              data-kf={i}
              className={`kfThumb ${active ? 'active' : ''} ${modified ? 'modified' : ''}`}
              role="group"
              tabIndex={0}
              aria-current={active ? 'step' : undefined}
              aria-label={`Keyframe ${i + 1}${active ? ', selected' : ''}, ${terminal ? 'destination pose' : 'duration ' + kf.duration + ' frames'}. Press Enter or Space to select.`}
              onClick={() => {
                onKeyframeSelect(i);
                onTickChange(0);
              }}
              onKeyDown={(event) => {
                if (event.currentTarget !== event.target) return;
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onKeyframeSelect(i);
                  onTickChange(0);
                }
              }}
              style={{ width }}
            >
              {active && (
                <div
                  className="timelinePlayhead"
                  style={{
                    left: `clamp(1px, ${(tick * 100) / Math.max(1, kf.duration ?? 1)}%, 100% - 1px)`,
                  }}
                />
              )}
              <div className="kfBadges">
                {modified && (
                  <span className="kfBadge mod" title="Unsaved changes">
                    ●
                  </span>
                )}
                {hasHits && <span className="kfBadge hit">HIT</span>}
                {tween && tween !== 'linear' && (
                  <span className="kfBadge">{String(tween).slice(0, 6)}</span>
                )}
                {objHas(kf, 'interpolate') && (
                  <span className="kfBadge" title="Interpolated">
                    ~
                  </span>
                )}
              </div>
              <div className="kfPreview">
                <ThumbnailPreview character={character} animation={animation} keyframeIndex={i} />
              </div>
              <div className="kfMeta">
                <span className="num">#{i + 1}</span>
                <span
                  className="dur"
                  title={
                    terminal
                      ? 'Destination pose. Its duration is excluded from playback.'
                      : undefined
                  }
                >
                  {terminal ? 'end' : kf.duration + 'f'}
                </span>
              </div>
              {active && (
                <div className="kfActions">
                  <button
                    type="button"
                    aria-label="Swap keyframe left"
                    onClick={(e) => (e.stopPropagation(), swap(i, 'left'))}
                    title="Swap left"
                  >
                    ⇐
                  </button>
                  <button
                    type="button"
                    aria-label="Swap keyframe right"
                    onClick={(e) => (e.stopPropagation(), swap(i, 'right'))}
                    title="Swap right"
                  >
                    ⇒
                  </button>
                  <button
                    type="button"
                    aria-label="Clone keyframe"
                    onClick={(e) => (e.stopPropagation(), cloneAt(i, 'right'))}
                    title="Clone"
                  >
                    ⎘
                  </button>
                  <button
                    type="button"
                    aria-label="Delete keyframe"
                    onClick={(e) => (e.stopPropagation(), remove(i))}
                    title="Delete"
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>
          );
        })}
        <button
          type="button"
          className="kfAdd"
          title="Add new keyframe"
          aria-label="Add new keyframe"
          onClick={cloneLastAndAdd}
        >
          +
        </button>
      </div>
    </div>
  );
};
