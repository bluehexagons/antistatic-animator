/**
 * Platform-agnostic storage interface.
 *
 * Backends:
 *  - electron: native fs through window.nodeAPI (used by the desktop app)
 *  - fs-access: File System Access API (Chromium-based browsers)
 *  - upload: drag-and-drop / file picker fallback (in-memory)
 */

export type StorageKind = 'electron' | 'fs-access' | 'upload';

export interface StorageBackend {
  readonly kind: StorageKind;
  /** Human-readable label for the current source (e.g. directory name). */
  readonly label: string;
  /** True once the user has granted access to a source. */
  readonly ready: boolean;
  /** Whether saving back is supported by this backend. */
  readonly canSave: boolean;

  /** List all file basenames in the character-data directory. */
  list(): Promise<string[]>;
  /** Read a file's text content by basename. */
  read(name: string): Promise<string>;
  /** Write a file's text content. May reject when {@link canSave} is false. */
  write(name: string, content: string): Promise<void>;
  /** Write only when the file still contains the expected content. */
  writeIfUnchanged?(name: string, content: string, expectedContent?: string): Promise<void>;

  /** Optional cooperative watch — returns an unsubscribe handle. */
  watch?(name: string, listener: () => void): () => void;

  /** The project's 3D models, when this source can reach them. They are only ever read. */
  readonly models?: ModelFiles;
}

/** Read-only access to the OBJ and MTL files in `app/assets/models`. */
export interface ModelFiles {
  /** File names, without the directory. */
  list(): Promise<string[]>;
  /** Text of one of those files, or of {@link MODEL_MANIFEST}. */
  read(name: string): Promise<string>;
}

/** Lists the objects inside each generated model file. */
export const MODEL_MANIFEST = 'high/manifest.json';
export const PREVIEW_DATA = 'animator-preview.json';
export const MODEL_FILE_RE = /^[\w.-]+\.(?:obj|mtl)$/i;
export const isModelAsset = (name: string): boolean =>
  name === MODEL_MANIFEST ||
  name === PREVIEW_DATA ||
  MODEL_FILE_RE.test(name.replace(/^high\//, ''));

export interface StorageCapabilities {
  hasElectron: boolean;
  hasFsAccess: boolean;
}

export const detectCapabilities = (): StorageCapabilities => ({
  hasElectron: typeof window !== 'undefined' && !!window.nodeAPI && !!window.electronAPI,
  hasFsAccess:
    typeof window !== 'undefined' &&
    'showDirectoryPicker' in window &&
    typeof (window as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function',
});
