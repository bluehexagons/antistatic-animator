/**
 * Empty-state picker shown when no source has been loaded.
 * Offers the relevant entry points depending on runtime capabilities.
 */

import React from 'react';
import { Icon } from './Icon';
import { detectCapabilities } from '../storage/types';
import type { ExampleProject } from '../examples';
import type { GameSource } from '../runtime/game-source';

export interface SourcePickerProps {
  onElectron: (root?: string) => void;
  onFsAccess: () => void;
  onUpload: () => void;
  onUploadFolder?: () => void;
  gameSources?: GameSource[];
  activeSource?: string;
  onClose?: () => void;
  examples: ExampleProject[];
  onExample: (id: string) => void;
}

export const SourcePicker: React.FC<SourcePickerProps> = ({
  onElectron,
  onFsAccess,
  onUpload,
  onUploadFolder,
  gameSources = [],
  activeSource,
  onClose,
  examples,
  onExample,
}) => {
  const caps = detectCapabilities();
  const [showExamples, setShowExamples] = React.useState(Boolean(activeSource));

  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="sourcePicker"
      onCancel={(event) => {
        event.preventDefault();
        onClose?.();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if ((event.ctrlKey || event.metaKey) && ['k', 's'].includes(event.key.toLowerCase()))
          event.preventDefault();
      }}
      aria-modal="true"
      aria-labelledby="source-picker-title"
    >
      <div className="sourceCard">
        <h1 id="source-picker-title">{activeSource ? 'Switch source' : 'Open Antistatic'}</h1>
        {activeSource && (
          <p>
            Current source <strong>{activeSource}</strong>
          </p>
        )}
        <div className="sourceOptions">
          {gameSources
            .filter(({ root }) => root !== activeSource)
            .map(({ root, kind }) => (
              <button className="sourceOption" key={root} onClick={() => onElectron(root)}>
                <Icon name="project" size={20} />
                <span className="text">
                  <strong>Open detected {kind === 'checkout' ? 'checkout' : 'installation'}</strong>
                  <small>{root}</small>
                </span>
              </button>
            ))}
          {caps.hasElectron && (
            <button
              className="sourceOption"
              onClick={() => onElectron()}
              aria-label="Open game directory"
            >
              <Icon name="folder" size={20} />
              <span className="text">
                <strong>Browse for Antistatic…</strong>
                <small>
                  Open an installation or development checkout to edit its files directly.
                </small>
              </span>
            </button>
          )}
          {caps.hasFsAccess && !caps.hasElectron && (
            <button className="sourceOption" onClick={onFsAccess} aria-label="Pick a folder">
              <Icon name="folder" size={20} />
              <span className="text">
                <strong>Open game folder…</strong>
                <small>
                  Give the browser access to your game folder for direct saves and 3D models.
                </small>
              </span>
            </button>
          )}
          {onUploadFolder && (
            <button className="sourceOption" onClick={onUploadFolder}>
              <Icon name="files" size={20} />
              <span className="text">
                <strong>Import a folder…</strong>
                <small>Load the game’s files and models locally. Save edits as downloads.</small>
              </span>
            </button>
          )}
          <button className="sourceOption" onClick={onUpload} aria-label="Upload files">
            <Icon name="import" size={20} />
            <span className="text">
              <strong>Import loose files…</strong>
              <small>
                Pick JSON or JSONC files, or drop a game folder on this window. Files stay on this
                device.
              </small>
            </span>
          </button>
          <button
            type="button"
            className="sourceOption exampleLauncher"
            onClick={() => setShowExamples((visible) => !visible)}
            aria-expanded={showExamples}
            aria-controls="example-options"
          >
            <Icon name="examples" size={20} />
            <span className="text">
              <strong>Try examples</strong>
              <small>Explore a character and stage workspace without a game checkout.</small>
            </span>
          </button>
        </div>
        {showExamples && (
          <div className="exampleOptions" id="example-options">
            {examples.map((example) => (
              <button
                key={example.id}
                type="button"
                className="exampleOption"
                aria-label={`Try ${example.name}`}
                onClick={() => onExample(example.id)}
              >
                <strong>{example.name}</strong>
                <small>{example.description}</small>
              </button>
            ))}
          </div>
        )}
        {onClose && (
          <button className="btn ghost" type="button" onClick={onClose}>
            Close
          </button>
        )}
      </div>
    </dialog>
  );
};
