import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Animation } from '../animator/types';
import type { Clip } from '../runtime/sounds';

type Sample = Omit<Clip, 'bytes'> & { buffer: AudioBuffer };

class SoundBank {
  private context?: AudioContext;
  private samples = new Map<string, Promise<Sample>>();
  private voices = new Set<AudioBufferSourceNode>();
  constructor(private root: string) {}
  private load(name: string) {
    const context = (this.context ??= new AudioContext());
    const sample =
      this.samples.get(name) ??
      window.electronAPI.soundClip(this.root, name).then(async ({ volume, pitch, bytes }) => ({
        volume,
        pitch,
        buffer: await context.decodeAudioData(new Uint8Array(bytes).buffer),
      }));
    if (this.samples.size >= 64 && !this.samples.has(name))
      this.samples.delete(this.samples.keys().next().value!);
    this.samples.set(name, sample);
    return sample;
  }
  async enable() {
    this.context ??= new AudioContext();
    await this.context.resume();
  }
  warm(name: string) {
    void this.load(name).catch(() => this.samples.delete(name));
  }
  async play(name: string) {
    const context = this.context;
    if (!context) return;
    const { volume, pitch, buffer } = await this.load(name);
    if (context !== this.context || this.voices.size >= 8) return;
    const voice = context.createBufferSource();
    voice.buffer = buffer;
    voice.playbackRate.value = pitch;
    const gain = context.createGain();
    gain.gain.value = volume * 0.16;
    voice.connect(gain).connect(context.destination);
    this.voices.add(voice);
    voice.onended = () => this.voices.delete(voice);
    voice.start();
  }
  close() {
    this.samples.clear();
    for (const voice of this.voices) voice.stop();
    this.voices.clear();
    void this.context?.close();
    this.context = undefined;
  }
}

export function useSoundPreview(root: string, animation: Animation | null | undefined) {
  const [names, setNames] = useState<string[]>([]);
  const [enabled, set] = useState(false);
  const [error, report] = useState('');
  const bank = useMemo(() => new SoundBank(root), [root]);
  useEffect(() => {
    let active = true;
    setNames([]);
    set(false);
    report('');
    if (root && window.electronAPI?.soundCues)
      void window.electronAPI.soundCues(root).then(
        (cues) => {
          if (active) setNames(cues);
        },
        () => {
          if (active) report('Sound manifest unavailable');
        }
      );
    return () => {
      active = false;
      bank.close();
    };
  }, [root, bank]);
  useEffect(() => {
    if (!enabled || !animation) return;
    for (const cue of new Set([animation.audio, ...animation.keyframes.map((k) => k.audio)])) {
      if (typeof cue === 'string' && names.includes(cue)) bank.warm(cue);
    }
  }, [enabled, animation, names, bank]);
  const play = useCallback(
    (cue: unknown) => {
      if (typeof cue === 'string' && cue) {
        if (!names.includes(cue)) {
          report('Unknown effect · ' + cue);
          return;
        }
        report('');
        void bank.play(cue).catch(() => report('Cannot play ' + cue));
      }
    },
    [bank, names]
  );
  return {
    enabled,
    names,
    error,
    play: enabled ? play : undefined,
    toggle(value: boolean) {
      set(value);
      report('');
      if (value)
        void bank.enable().catch(() => {
          set(false);
          report('Audio unavailable');
        });
      else bank.close();
    },
    listen(name: string) {
      void bank.enable().then(
        () => play(name),
        () => report('Audio unavailable')
      );
    },
  };
}

export function SoundPreview({
  sound,
  animation,
  index,
  changed,
}: {
  sound: ReturnType<typeof useSoundPreview>;
  animation: Animation;
  index: number;
  changed: () => void;
}) {
  const [scope, setScope] = useState('keyframe');
  const entry = scope === 'move' ? animation : animation.keyframes[index];
  const [choice, choose] = useState('');
  const cue = choice || (typeof entry?.audio === 'string' ? entry.audio : '');
  if (!entry) return null;
  return (
    <div className="groundForm">
      <label>
        Assign to
        <select
          value={scope}
          onChange={(event) => {
            setScope(event.target.value);
            choose('');
          }}
        >
          <option value="keyframe">Keyframe {index + 1}</option>
          <option value="move">Move start</option>
        </select>
      </label>
      <label>
        Effect
        <select
          aria-label="Sound effect"
          value={cue}
          onChange={(event) => choose(event.target.value)}
        >
          <option value="" disabled>
            Choose an effect
          </option>
          {cue && !sound.names.includes(cue) && <option value={cue}>{cue} (unavailable)</option>}
          {sound.names.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <div className="gamePanelActions">
        <button
          className="btn"
          disabled={!sound.names.includes(cue)}
          onClick={() => sound.listen(cue)}
        >
          Listen
        </button>
        <button
          className="btn"
          disabled={!cue || cue === entry.audio || !sound.names.includes(cue)}
          onClick={() => {
            entry.audio = cue;
            changed();
          }}
        >
          Assign
        </button>
        <button
          className="btn"
          disabled={entry.audio === undefined}
          onClick={() => {
            delete entry.audio;
            choose('');
            changed();
          }}
        >
          Clear
        </button>
      </div>
      <p className="stageHint">
        {entry.audio ? 'Assigned · ' + String(entry.audio) : 'No effect assigned'}
      </p>
      {sound.error && (
        <div role="alert" className="stageIssue">
          {sound.error}
        </div>
      )}
    </div>
  );
}
