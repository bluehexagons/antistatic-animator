/**
 * Browser storage backend using the File System Access API.
 * Provides read+write to a user-selected character data directory.
 */

import { DATA_FILE_RE } from '../utils';
import { isModelAsset, MODEL_FILE_RE, type ModelFiles, type StorageBackend } from './types';

const CHAR_PATH = ['characters', 'data'];
const STAGE_PATH = ['assets', 'stages'];
const MODEL_PATH = ['assets', 'models'];
const STAGE_FILE_PREFIX = 'stages/';

// File System Access API typings vary by TS lib version; declare what we need.
export interface FsHandle {
  kind: 'file' | 'directory';
  name: string;
}
export interface FsDirHandle extends FsHandle {
  kind: 'directory';
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FsDirHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FsFileHandle>;
  values(): AsyncIterableIterator<FsHandle>;
  queryPermission?(d?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?(d?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
}
export interface FsFileHandle extends FsHandle {
  kind: 'file';
  getFile(): Promise<File>;
  createWritable(): Promise<FsWritable>;
}
export interface FsWritable {
  write(data: string | Blob | ArrayBuffer): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

declare global {
  interface Window {
    showDirectoryPicker?: (opts?: {
      mode?: 'read' | 'readwrite';
      id?: string;
    }) => Promise<FsDirHandle>;
  }
}

export class FsAccessStorage implements StorageBackend {
  readonly kind = 'fs-access' as const;
  readonly canSave = true;
  private charHandle: FsDirHandle | null = null;
  private stageHandle: FsDirHandle | null = null;
  private rootHandle: FsDirHandle | null = null;
  private rootName = '';

  get models(): ModelFiles | undefined {
    const root = this.rootHandle;
    if (!root) return undefined;
    const open = async (segments: string[]): Promise<FsDirHandle> => {
      let directory = root;
      for (const segment of [...MODEL_PATH, ...segments]) {
        directory = await directory.getDirectoryHandle(segment);
      }
      return directory;
    };
    return {
      list: async () => {
        const names: string[] = [];
        for await (const entry of (await open([])).values()) {
          if (entry.kind === 'file' && MODEL_FILE_RE.test(entry.name)) names.push(entry.name);
        }
        return names;
      },
      read: async (name) => {
        if (!isModelAsset(name)) throw new Error('unsupported model asset');
        const segments = name.split('/');
        const file = segments.pop()!;
        return (await (await (await open(segments)).getFileHandle(file)).getFile()).text();
      },
    };
  }

  get ready() {
    return !!this.charHandle || !!this.stageHandle;
  }

  get label() {
    return this.rootName || '(no folder selected)';
  }

  async pickRoot(): Promise<boolean> {
    if (!window.showDirectoryPicker) return false;
    const handle = await window.showDirectoryPicker({ mode: 'readwrite', id: 'antistatic-root' });
    await this.useHandle(handle);
    return true;
  }

  async pickCharacterDir(): Promise<boolean> {
    if (!window.showDirectoryPicker) return false;
    const handle = await window.showDirectoryPicker({ mode: 'readwrite', id: 'antistatic-chars' });
    this.charHandle = handle;
    this.stageHandle = null;
    this.rootHandle = null;
    this.rootName = handle.name;
    return true;
  }

  private async useHandle(handle: FsDirHandle) {
    this.rootName = handle.name;
    const app =
      handle.name.toLowerCase() === 'app'
        ? handle
        : await handle.getDirectoryHandle('app').catch(() => null);
    const findDirectory = async (segments: string[]): Promise<FsDirHandle | null> => {
      if (!app) return null;
      let current = app;
      try {
        for (const segment of segments) current = await current.getDirectoryHandle(segment);
        return current;
      } catch {
        return null;
      }
    };
    this.charHandle = await findDirectory(CHAR_PATH);
    this.stageHandle = await findDirectory(STAGE_PATH);
    this.rootHandle = this.charHandle || this.stageHandle ? app : null;
    // A directly selected character directory retains the previous behavior.
    if (!this.rootHandle) {
      if (handle.name.toLowerCase() === 'stages') this.stageHandle = handle;
      else this.charHandle = handle;
    }
  }

  async list(): Promise<string[]> {
    const out: string[] = [];
    if (this.charHandle) {
      for await (const entry of this.charHandle.values()) {
        if (entry.kind === 'file' && DATA_FILE_RE.test(entry.name)) out.push(entry.name);
      }
    }
    if (this.stageHandle) {
      for await (const entry of this.stageHandle.values()) {
        if (entry.kind === 'file' && DATA_FILE_RE.test(entry.name)) {
          out.push(`${STAGE_FILE_PREFIX}${entry.name}`);
        }
      }
    }
    return out;
  }

  private fileLocation(name: string): { directory: FsDirHandle | null; name: string } {
    if (name.startsWith(STAGE_FILE_PREFIX)) {
      return { directory: this.stageHandle, name: name.slice(STAGE_FILE_PREFIX.length) };
    }
    return { directory: this.charHandle, name };
  }

  private async writableLocation(
    name: string
  ): Promise<{ directory: FsDirHandle | null; name: string }> {
    const location = this.fileLocation(name);
    if (location.directory || !this.rootHandle) return location;
    const segments = name.startsWith(STAGE_FILE_PREFIX) ? STAGE_PATH : CHAR_PATH;
    let directory = this.rootHandle;
    for (const segment of segments) {
      directory = await directory.getDirectoryHandle(segment, { create: true });
    }
    if (name.startsWith(STAGE_FILE_PREFIX)) this.stageHandle = directory;
    else this.charHandle = directory;
    return { directory, name: name.replace(/^stages\//, '') };
  }

  async read(name: string): Promise<string> {
    const location = this.fileLocation(name);
    if (!location.directory) throw new Error('no directory selected for this file type');
    const file = await location.directory.getFileHandle(location.name);
    const blob = await file.getFile();
    return blob.text();
  }

  async write(name: string, content: string): Promise<void> {
    const location = await this.writableLocation(name);
    if (!location.directory) throw new Error('no directory selected for this file type');
    const file = await location.directory.getFileHandle(location.name, { create: true });
    await this.writeStaged(file, content);
  }

  private async writeStaged(
    file: FsFileHandle,
    content: string,
    beforeCommit?: () => Promise<void>
  ): Promise<void> {
    const w = await file.createWritable();
    try {
      await w.write(content);
      await beforeCommit?.();
      await w.close();
    } catch (error) {
      // Closing commits the temporary file. Abort a failed save and preserve
      // its original error even if the stream has already errored.
      await w.abort().catch(() => undefined);
      throw error;
    }
  }

  async writeIfUnchanged(name: string, content: string, expectedContent?: string): Promise<void> {
    const location = await this.writableLocation(name);
    if (!location.directory) throw new Error('no directory selected for this file type');
    let file: FsFileHandle;
    let current: string | undefined;
    try {
      file = await location.directory.getFileHandle(location.name);
      current = await (await file.getFile()).text();
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'NotFoundError') throw error;
    }
    if (current !== expectedContent) throw new Error(`File changed externally: ${name}`);
    if (current === undefined) {
      file = await location.directory.getFileHandle(location.name, { create: true });
      // Creating a new file exposes an empty original before the staged commit.
      current = '';
    }
    const handle = file!;
    await this.writeStaged(handle, content, async () => {
      // Writes are staged until close. Re-read after staging to detect external
      // edits during the asynchronous write, and fail closed on read errors.
      if ((await (await handle.getFile()).text()) !== current) {
        throw new Error(`File changed externally: ${name}`);
      }
    });
  }
}
