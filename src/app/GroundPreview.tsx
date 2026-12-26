import { useState } from 'react';
import type { Animation, EntityData } from '../animator/types';
import type { GroundFrame, Support } from '../runtime/ground';
import { NumberInput } from './NumberInput';

export type Overlay = Support & { frames: GroundFrame[]; animation: Animation; body: EntityData };
export function GroundPreview({
  root,
  body,
  animation,
  overlay,
  update,
}: {
  root: string;
  body: EntityData;
  animation: Animation;
  overlay: Overlay | null;
  update: (o: Overlay | null) => void;
}) {
  const [settings, set] = useState<Support>({ slope: 0, face: 1, edge: 80 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const solve = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await window.electronAPI.solveGround(root, { body, animation, ...settings });
      if (data) update({ ...settings, frames: JSON.parse(data), animation, body });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="groundForm">
      <div className="stageHint">
        Compare the game’s grounded pose in green with the authored rig. Positive slopes rise to the
        right.
      </div>
      <label>
        Slope °
        <NumberInput
          min={-55}
          max={55}
          value={settings.slope}
          onChange={(slope) => set({ ...settings, slope })}
        />
      </label>
      <label>
        Right edge
        <NumberInput
          min={0}
          max={250}
          value={settings.edge}
          onChange={(edge) => set({ ...settings, edge })}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={settings.face < 0}
          onChange={(e) => set({ ...settings, face: e.target.checked ? -1 : 1 })}
        />{' '}
        Face left
      </label>
      <button type="button" className="btn" disabled={busy} onClick={() => void solve()}>
        {busy ? 'Solving…' : 'Preview ground'}
      </button>
      {overlay && (
        <button type="button" className="btn" onClick={() => update(null)}>
          Clear overlay
        </button>
      )}
      {error && <div role="alert">{error}</div>}
    </div>
  );
}
