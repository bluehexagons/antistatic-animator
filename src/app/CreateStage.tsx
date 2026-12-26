import React, { useState } from 'react';
import { stagePathFor } from '../stage/document';
import { dataFileKey } from '../utils';

/** Asks for a stage name in place, since Electron has no `prompt()`. */
export const CreateStage: React.FC<{
  existing: string[];
  onCreate: (name: string) => Promise<boolean>;
  onClose: () => void;
}> = ({ existing, onCreate, onClose }) => {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const trimmed = name.trim();
  const path = stagePathFor(trimmed);
  const conflict = existing.find((file) => dataFileKey(file) === dataFileKey(path));
  const taken = trimmed !== '' && conflict !== undefined;
  return (
    <form
      className="createStage"
      onSubmit={(event) => {
        event.preventDefault();
        if (!trimmed || taken || busy) return;
        setBusy(true);
        void onCreate(trimmed).then((created) => {
          setBusy(false);
          if (created) onClose();
        });
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <input
        className="filterInput"
        aria-label="New stage name"
        placeholder="stage name"
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <button type="submit" className="btn" disabled={!trimmed || taken || busy}>
        Create
      </button>
      <button type="button" className="btn ghost" onClick={onClose}>
        Cancel
      </button>
      {trimmed && (
        <div className={taken ? 'stageIssue' : 'stageHint'}>
          {taken ? `${conflict} already exists` : path}
        </div>
      )}
    </form>
  );
};
