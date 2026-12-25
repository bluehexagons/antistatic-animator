/**
 * In-memory storage backend for browsers without the File System Access API.
 * Populated from drag-and-drop or an <input type="file" webkitdirectory> picker.
 *
 * Save isn't truly persistent — it triggers a browser download of the modified
 * JSON, which the user can drop back into their project.
 */

import { DATA_FILE_RE } from '../utils';
import { parse } from 'jsonc-parser';
import { isModelAsset, MODEL_FILE_RE, type ModelFiles, type StorageBackend } from './types';

export interface UploadContent {
  path: string;
  content: string;
}

const MODEL_DIRECTORY = /(?:^|[\\/])app[\\/]assets[\\/]models[\\/]/i;
const GAME_DATA_DIRECTORY = /(?:^|\/)app\/(?:characters\/data|assets\/stages)\/[^/]+$/i;

export class UploadStorage implements StorageBackend {
  readonly kind = 'upload' as const;
  readonly canSave = true; // saves through download

  private files = new Map<string, string>();
  private modelAssets = new Map<string, File>();
  private dirLabel = '';

  get models(): ModelFiles | undefined {
    const assets = this.modelAssets;
    if (!assets.size) return undefined;
    return {
      list: async () => [...assets.keys()].filter((name) => MODEL_FILE_RE.test(name)),
      read: async (name) => {
        const file = assets.get(name);
        if (!file) throw new Error(`model asset not loaded: ${name}`);
        return file.text();
      },
    };
  }

  get ready() {
    return this.files.size > 0;
  }

  get label() {
    return this.dirLabel || '(drop a folder to load)';
  }

  /** Load a flat list of files (basename → content) into memory. */
  async loadFiles(files: File[], label?: string): Promise<number> {
    const contents: UploadContent[] = [];
    const modelAssets = new Map<string, File>();
    const entries = files.map((file) => ({
      file,
      path: (file.webkitRelativePath || file.name).replaceAll('\\', '/'),
    }));
    const gameFolder = entries.some(({ path }) => GAME_DATA_DIRECTORY.test(path));
    for (const { file, path } of entries) {
      const asset = path.split(MODEL_DIRECTORY)[1];
      if (asset !== undefined) {
        if (isModelAsset(asset)) {
          if (modelAssets.has(asset)) throw new Error(`Duplicate uploaded model asset: ${asset}`);
          modelAssets.set(asset, file);
        }
      } else if (
        DATA_FILE_RE.test(file.name) &&
        (!gameFolder || !path.includes('/') || GAME_DATA_DIRECTORY.test(path))
      ) {
        contents.push({ path, content: await file.text() });
      }
    }
    const count = await this.loadContents(
      contents,
      label || (contents.length ? guessDirLabel(contents) : '')
    );
    this.modelAssets = modelAssets;
    return count;
  }

  /** Load bundled or otherwise already-read files without using browser File APIs. */
  async loadContents(files: readonly UploadContent[], label?: string): Promise<number> {
    const next = new Map<string, string>();
    for (const file of files) {
      const normalizedPath = file.path.replaceAll('\\', '/');
      if (MODEL_DIRECTORY.test(normalizedPath)) continue;
      const basename = normalizedPath.split('/').pop();
      if (!basename || !DATA_FILE_RE.test(basename)) continue;
      const document: unknown = parse(file.content);
      const standaloneStage =
        document !== null &&
        typeof document === 'object' &&
        'name' in document &&
        'scene' in document &&
        document.scene !== null &&
        typeof document.scene === 'object' &&
        'schemaVersion' in document.scene;
      const stageFile = /(?:^|\/)app\/assets\/stages\//i.test(normalizedPath) || standaloneStage;
      const name = stageFile ? `stages/${basename}` : basename;
      if (next.has(name)) {
        throw new Error(`Duplicate uploaded file name: ${name}`);
      }
      next.set(name, file.content);
    }
    this.files = next;
    this.modelAssets = new Map();
    this.dirLabel = label || (files.length ? `${files.length} example files` : '');
    return this.files.size;
  }

  async list(): Promise<string[]> {
    return [...this.files.keys()];
  }

  async read(name: string): Promise<string> {
    const v = this.files.get(name);
    if (v === undefined) throw new Error(`file not loaded: ${name}`);
    return v;
  }

  async write(name: string, content: string): Promise<void> {
    this.files.set(name, content);
    triggerDownload(name, content);
  }
}

function guessDirLabel(files: readonly UploadContent[]): string {
  for (const { path } of files) {
    const [directory, child] = path.split(/[\\/]/);
    if (child) return directory;
  }
  return `${files.length} file${files.length === 1 ? '' : 's'}`;
}

function triggerDownload(name: string, content: string) {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name.replace(/^stages\//, '');
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/**
 * Recursively gather File objects from a DataTransferItemList (drag-and-drop folder).
 */
export async function collectFilesFromDrop(items: DataTransferItemList): Promise<File[]> {
  const out: File[] = [];
  const promises: Promise<void>[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const entry = (
      it as DataTransferItem & {
        webkitGetAsEntry?: () => FileSystemEntry | null;
      }
    ).webkitGetAsEntry?.();
    if (entry) {
      promises.push(walkEntry(entry, out));
    } else {
      const file = it.getAsFile();
      if (file) out.push(file);
    }
  }
  await Promise.all(promises);
  return out;
}

interface FileSystemEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
}
interface FileSystemFileEntry extends FileSystemEntry {
  file(cb: (f: File) => void, err?: (e: unknown) => void): void;
}
interface FileSystemDirectoryEntry extends FileSystemEntry {
  createReader(): FileSystemDirectoryReader;
}
interface FileSystemDirectoryReader {
  readEntries(cb: (entries: FileSystemEntry[]) => void, err?: (e: unknown) => void): void;
}

async function walkEntry(entry: FileSystemEntry, out: File[]): Promise<void> {
  if (entry.isFile) {
    const f = await new Promise<File>((resolve, reject) => {
      (entry as FileSystemFileEntry).file(resolve, reject);
    });
    if (!(f as File & { webkitRelativePath?: string }).webkitRelativePath) {
      Object.defineProperty(f, 'webkitRelativePath', { value: entry.fullPath.replace(/^\//, '') });
    }
    out.push(f);
    return;
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const all: FileSystemEntry[] = [];
    // readEntries returns up to N entries at a time; loop until empty.
    while (true) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
        reader.readEntries(resolve, reject);
      });
      if (!batch.length) break;
      all.push(...batch);
    }
    await Promise.all(all.map((e) => walkEntry(e, out)));
  }
}
