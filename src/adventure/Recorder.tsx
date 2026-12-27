import { useEffect, useRef, useState } from 'react';
import { validateRehearsal, type Rehearsal } from './route';

export type Steps = NonNullable<Rehearsal['steps']>;
export function recordKeys(keys: Set<string>) {
  const input: Record<string, number> = {};
  const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b));
  const x = axis('KeyD', 'KeyA'),
    y = axis('KeyS', 'KeyW');
  if (x) input.hmove = x;
  if (y) input.vmove = y;
  if (keys.has('KeyJ')) input.attack = 1;
  if (keys.has('KeyK')) input.jump = 1;
  if (keys.has('KeyL')) input.special = 1;
  if (keys.has('KeyI')) input.shield = 1;
  return input;
}

export function Recorder({
  run,
  onRecording,
  steps,
  set,
  load,
  error,
}: {
  run: Rehearsal;
  onRecording: (value: boolean) => void;
  steps: Steps;
  set: (s: Steps) => void;
  load: (run: Rehearsal) => void;
  error: (msg: string) => void;
}) {
  const [recording, record] = useState(false);
  const [frames, count] = useState(0);
  const changes = useRef(set);
  changes.current = set;
  useEffect(() => {
    if (!recording) return;
    onRecording(true);
    const keys = new Set<string>();
    const start = performance.now();
    const route: Steps = [];
    let frame = 0;
    const sample = () => {
      const end = Math.min(3600, Math.round(((performance.now() - start) * 60) / 1000));
      if (end > frame) {
        const input = recordKeys(keys);
        const last = route.at(-1);
        const move = Object.keys(input).length ? input : undefined;
        if (last && JSON.stringify(last.input) === JSON.stringify(move)) last.frames += end - frame;
        else route.push({ frames: end - frame, input: move });
        frame = end;
        count(frame);
      }
      if (end >= 3600 || route.length >= 600) record(false);
    };
    const key = (event: KeyboardEvent) => {
      if (!/^Key[WASDJKLI]$/.test(event.code)) return;
      event.preventDefault();
      event.stopPropagation();
      sample();
      if (event.type === 'keydown') keys.add(event.code);
      else keys.delete(event.code);
    };
    const stop = () => record(false);
    const interval = window.setInterval(sample, 50);
    window.addEventListener('keydown', key, true);
    window.addEventListener('keyup', key, true);
    window.addEventListener('blur', stop);
    return () => {
      onRecording(false);
      clearInterval(interval);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('keyup', key, true);
      window.removeEventListener('blur', stop);
      sample();
      if (route.length) changes.current(route.slice(0, 600));
    };
  }, [recording, onRecording]);
  const save = () => {
    try {
      validateRehearsal({ ...run, steps });
    } catch (e) {
      error(String(e));
      return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify({ ...run, steps }, null, 2)], { type: 'application/json' })
    );
    link.download = run.encounter + '-' + run.players[0] + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  return (
    <details className="ad-recorder">
      <summary>
        Controller route ·{' '}
        {steps.length ? steps.reduce((n, s) => n + s.frames, 0) + ' frames' : 'single input'}
      </summary>
      <p>
        Record P1 from the start signal. WASD moves, J attacks, K jumps, L uses special and I
        shields. Playtest uses the recorded route in place of the single input.
      </p>
      <div className="ad-tools">
        <button onClick={() => record(!recording)}>
          {recording ? 'Stop · ' + frames + ' frames' : 'Record'}
        </button>
        <button disabled={recording || !steps.length} onClick={() => set([])}>
          Clear
        </button>
        <button disabled={recording || !steps.length} onClick={save}>
          Save route
        </button>
        <input
          type="file"
          accept=".json"
          aria-label="Load route"
          disabled={recording}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              if (file.size > 1048576) throw Error('Route exceeds 1 MB');
              const data: Rehearsal = JSON.parse(await file.text());
              validateRehearsal(data);
              if (data.encounter !== run.encounter || !data.steps?.length)
                throw Error('Select a valid route for ' + run.encounter);
              load(data);
            } catch (e) {
              error(String(e));
            }
          }}
        />
      </div>
    </details>
  );
}
