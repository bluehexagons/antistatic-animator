import { app, BrowserWindow, dialog, ipcMain, screen } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'node:url';
import { isApplicationUrl } from './runtime/renderer-policy';
import { AntistaticProcessManager } from './runtime/antistatic';
import { discoverGameSources, resolveGameSource } from './runtime/game-source';
import { importPreview } from './runtime/import-preview';
import { writeFileAtomic } from './storage/atomic-write';
import { isModelAsset, MODEL_FILE_RE, PREVIEW_DATA } from './storage/types';

import { soundCatalog } from './runtime/sounds';
import { runScenario } from './runtime/run-scenario';
import type { Scenario } from './runtime/scenario';
import { openAdventure, saveAdventure } from './adventure/files';
import type { Adventure } from './adventure/data';
import { rehearse, type Rehearsal } from './adventure/play';
const tests = new AntistaticProcessManager();
let testing = false;
const antistatic = new AntistaticProcessManager();
const applicationUrl = pathToFileURL(path.join(import.meta.dirname, 'index.html')).href;

type StorageResponse<T> = { ok: true; value: T } | { ok: false; error: string };
type StorageIpcEvent = Electron.IpcMainEvent | Electron.IpcMainInvokeEvent;
type StorageRoot = { requested: string; real?: string };

const storageRoots = new Map<number, StorageRoot>();
const previewImports = new Set<number>();
const storageWatchers = new Map<string, { sender: Electron.WebContents; watcher: fs.FSWatcher }>();

const assertTrustedRenderer = (event: StorageIpcEvent): void => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (
    !win ||
    win.isDestroyed() ||
    event.senderFrame !== event.sender.mainFrame ||
    !isApplicationUrl(event.sender.getURL(), applicationUrl)
  ) {
    throw new Error('IPC request did not originate from the application renderer');
  }
};

/** Directories the renderer can both read and write, inside the selected project. */
const dataDirectories = ['app/characters/data', 'app/assets/stages'];
/** Models can only be read, and only through the channels below. */
const modelDirectory = 'app/assets/models';

const storagePath = (
  event: StorageIpcEvent,
  value: unknown,
  directories: readonly string[] = dataDirectories
): string => {
  assertTrustedRenderer(event);
  if (typeof value !== 'string' || value.trim() === '') throw new Error('storage path is required');
  const root = storageRoots.get(event.sender.id);
  if (!root) throw new Error('storage root has not been selected');
  const candidate = path.resolve(value);
  const allowedDirectories = directories.map((directory) =>
    path.resolve(root.requested, directory)
  );
  if (
    !allowedDirectories.some(
      (directory) => candidate === directory || candidate.startsWith(`${directory}${path.sep}`)
    )
  ) {
    throw new Error('storage path is outside the selected project data directories');
  }
  if (!root.real) {
    try {
      if (fs.statSync(root.requested).isDirectory()) root.real = fs.realpathSync(root.requested);
    } catch {
      // A missing/stale root may still be recreated by the user later.
    }
  }
  if (root.real) {
    let existing = candidate;
    const missingSegments: string[] = [];
    while (!fs.existsSync(existing)) {
      const parent = path.dirname(existing);
      if (parent === existing) break;
      missingSegments.unshift(path.basename(existing));
      existing = parent;
    }
    try {
      const realExisting = fs.realpathSync(existing);
      const realCandidate = path.join(realExisting, ...missingSegments);
      const relative = path.relative(root.real, realCandidate);
      if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error('storage path resolves outside the selected project');
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('storage path resolves')) {
        throw error;
      }
      throw new Error('unable to verify storage path');
    }
  }
  return candidate;
};

const selectedRoot = (event: StorageIpcEvent, value: unknown): string => {
  assertTrustedRenderer(event);
  const requested = path.resolve(requireString(value, 'rootDir'));
  const selected = storageRoots.get(event.sender.id);
  if (!selected || requested !== selected.requested) {
    throw new Error('game root must match the selected storage project');
  }
  return requested;
};

const response = <T>(operation: () => T): StorageResponse<T> => {
  try {
    return { ok: true, value: operation() };
  } catch (error) {
    return { ok: false, error: (error as Error).message ?? String(error) };
  }
};

const writeFileAtomicIfUnchanged = (
  filename: string,
  content: string,
  expectedContent: string | undefined
): void => {
  let current: string | undefined;
  try {
    current = fs.readFileSync(filename, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (current !== expectedContent) throw new Error('File changed externally');
  writeFileAtomic(filename, content);
};

const watcherKey = (sender: Electron.WebContents, id: string): string => `${sender.id}:${id}`;

const closeStorageWatcher = (sender: Electron.WebContents, id: string): void => {
  const key = watcherKey(sender, id);
  const entry = storageWatchers.get(key);
  if (!entry) return;
  storageWatchers.delete(key);
  entry.watcher.close();
};

const closeStorageWatchers = (sender: Electron.WebContents): void => {
  for (const [key, entry] of storageWatchers) {
    if (entry.sender === sender) {
      storageWatchers.delete(key);
      entry.watcher.close();
    }
  }
};

const requireString = (value: unknown, name: string): string => {
  if (typeof value !== 'string' || value.trim() === '')
    throw new Error(`${name} must be a non-empty string`);
  return value;
};

function createWindow() {
  // Create the browser window.
  // Leave room for all three panels on displays that have it.
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: Math.min(1440, workArea.width),
    height: Math.min(900, workArea.height),
    webPreferences: {
      preload: path.join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!isApplicationUrl(url, applicationUrl)) event.preventDefault();
  });
  // The renderer blocks closing while it has unsaved edits. Unlike a browser,
  // Electron then keeps the window open without asking anything.
  win.webContents.on('will-prevent-unload', (event) => {
    const discard = dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: 'Discard unsaved edits?',
      detail: 'Any changes that have not been saved will be lost.',
      buttons: ['Discard edits', 'Keep editing'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (discard === 0) event.preventDefault();
  });
  win.webContents.on('destroyed', () => {
    closeStorageWatchers(win.webContents);
    storageRoots.delete(win.webContents.id);
  });
  win.loadFile(path.join(import.meta.dirname, 'index.html'));
}

ipcMain.handle('showOpenDialog', (event, config) => {
  assertTrustedRenderer(event);
  return dialog.showOpenDialog(config);
});

ipcMain.handle('openAdventure', (event, root) => openAdventure(selectedRoot(event, root)));
ipcMain.handle('saveAdventure', (event, root, data: Adventure, revision: string, write: boolean) =>
  saveAdventure(selectedRoot(event, root), data, revision, write === true)
);
ipcMain.handle('rehearse', (event, root, run: Rehearsal) =>
  testGame(event, root, (game, compile) => rehearse(game, run, tests, compile))
);
ipcMain.handle('runScenario', (event, root, scenario: Scenario) =>
  testGame(event, root, (game, compile) => runScenario(game, scenario, tests, compile))
);
async function testGame<T>(
  event: StorageIpcEvent,
  rootDir: unknown,
  run: (root: string, compile: boolean) => Promise<T>
) {
  const root = selectedRoot(event, rootDir);
  if (testing) throw new Error('A playtest is already running');
  testing = true;
  try {
    const prepared = ['app/dist/src/netplay-worker.js', 'build/Release/antistatic.node'].every(
      (file) => fs.existsSync(path.join(root, file))
    );
    return await run(root, !prepared);
  } finally {
    testing = false;
  }
}

ipcMain.handle('launchAntistatic', (event, rootDir: unknown) => {
  const root = selectedRoot(event, rootDir);
  return antistatic.launchGame(
    root,
    () => {
      if (!event.sender.isDestroyed()) event.sender.send('antistatic-game-exit');
    },
    (report) => {
      if (!event.sender.isDestroyed() && storageRoots.get(event.sender.id)?.requested === root)
        event.sender.send('animator-reload', root, report);
    }
  );
});

ipcMain.handle('stopAntistatic', (event) => {
  assertTrustedRenderer(event);
  return antistatic.stopGame();
});

ipcMain.handle('startAntistaticAgentPlay', (event, options: unknown) => {
  assertTrustedRenderer(event);
  if (!options || typeof options !== 'object')
    throw new Error('agent-play options must be an object');
  const value = options as Record<string, unknown>;
  const rootDir = selectedRoot(event, value.rootDir);
  const startMode = value.startMode;
  if (!['press-start', 'main', 'versus', 'training', 'blank'].includes(String(startMode))) {
    throw new Error('startMode must be a supported Antistatic start mode');
  }
  return antistatic.startAgentPlay({
    rootDir,
    startMode: String(startMode) as 'press-start' | 'main' | 'versus' | 'training' | 'blank',
    compile: value.compile !== false,
    render: value.render === true,
    softwareGl: value.softwareGl === true,
    resolution:
      typeof value.resolution === 'string' && value.resolution ? value.resolution : '1280x720',
    headlessMenu: typeof value.headlessMenu === 'string' ? value.headlessMenu : undefined,
    stage: typeof value.stage === 'string' ? value.stage : undefined,
    character: typeof value.character === 'string' ? value.character : undefined,
    versusPlayers: Array.isArray(value.versusPlayers)
      ? value.versusPlayers.filter((entry): entry is string => typeof entry === 'string')
      : undefined,
    versusCpus: typeof value.versusCpus === 'number' ? value.versusCpus : undefined,
    versusCpuLevel: typeof value.versusCpuLevel === 'number' ? value.versusCpuLevel : undefined,
    versusCpuCharacter:
      typeof value.versusCpuCharacter === 'string' ? value.versusCpuCharacter : undefined,
    autoStartBattle: value.autoStartBattle === true,
  });
});

ipcMain.handle('requestAntistaticAgentPlay', (event, request: unknown) => {
  assertTrustedRenderer(event);
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    throw new Error('agent-play request must be an object');
  }
  const value = request as Record<string, unknown>;
  if (typeof value.command !== 'string' || value.command.trim() === '') {
    throw new Error('agent-play request.command must be a non-empty string');
  }
  return antistatic.requestAgentPlay(value as { command: string; [key: string]: unknown });
});

ipcMain.handle('stopAntistaticAgentPlay', (event) => {
  assertTrustedRenderer(event);
  return antistatic.stopAgentPlay();
});

ipcMain.handle('list-game-sources', (event) => {
  assertTrustedRenderer(event);
  return discoverGameSources([app.getAppPath(), process.cwd(), path.dirname(app.getPath('exe'))]);
});

ipcMain.handle('resolve-game-source', (event, directory: unknown) => {
  assertTrustedRenderer(event);
  return resolveGameSource(requireString(directory, 'directory'));
});

ipcMain.handle(
  'sound-cues',
  (event, root: unknown) => soundCatalog(selectedRoot(event, root)).names
);
ipcMain.handle('sound-clip', (event, root: unknown, name: unknown) =>
  soundCatalog(selectedRoot(event, root)).read(requireString(name, 'cue'))
);
ipcMain.handle('import-game-preview', async (event, rootDir: unknown, ground?: unknown) => {
  const root = selectedRoot(event, rootDir);
  const sender = event.sender.id;
  if (previewImports.has(sender)) throw new Error('A preview import is already in progress');
  previewImports.add(sender);
  try {
    const { response: choice } = await dialog.showMessageBox(
      BrowserWindow.fromWebContents(event.sender)!,
      {
        type: 'question',
        title: ground ? 'Solve grounded poses' : 'Load item and NPC previews',
        message: 'Run the local game code to load preview data?',
        detail: `Only continue if you trust this copy of Antistatic.\n\n${root}`,
        buttons: ['Cancel', 'Load previews'],
        defaultId: 0,
        cancelId: 0,
      }
    );
    if (choice !== 1) return null;
    selectedRoot(event, root);
    return await importPreview(path.join(import.meta.dirname, 'preview-worker.js'), root, ground);
  } finally {
    previewImports.delete(sender);
  }
});

ipcMain.on('storage-set-root', (event, rootDir: unknown) => {
  event.returnValue = response(() => {
    assertTrustedRenderer(event);
    const root = requireString(rootDir, 'rootDir');
    const requested = path.resolve(root);
    let real: string | undefined;
    try {
      if (fs.statSync(requested).isDirectory()) real = fs.realpathSync(requested);
    } catch {
      // A previously selected directory may have been removed. Keep the
      // logical path so the renderer can report an empty/stale source.
    }
    storageRoots.set(event.sender.id, { requested, real });
    return undefined;
  });
});

ipcMain.on('storage-fs-exists', (event, filename: unknown) => {
  event.returnValue = response(() => fs.existsSync(storagePath(event, filename)));
});

ipcMain.on('storage-fs-readdir', (event, directory: unknown) => {
  event.returnValue = response(() => fs.readdirSync(storagePath(event, directory)));
});

ipcMain.on('storage-fs-is-directory', (event, directory: unknown) => {
  event.returnValue = response(() => fs.statSync(storagePath(event, directory)).isDirectory());
});

ipcMain.on('storage-fs-read', (event, filename: unknown, encoding: unknown) => {
  event.returnValue = response(() => {
    if (encoding !== 'utf8') throw new Error('only utf8 storage reads are supported');
    return fs.readFileSync(storagePath(event, filename), 'utf8');
  });
});

const modelPath = (event: StorageIpcEvent, name = ''): string => {
  assertTrustedRenderer(event);
  const root = storageRoots.get(event.sender.id);
  if (!root) throw new Error('storage root has not been selected');
  return storagePath(event, path.resolve(root.requested, modelDirectory, name), [modelDirectory]);
};

ipcMain.handle('storage-models-list', async (event) => {
  const entries = await fs.promises.readdir(modelPath(event), { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && MODEL_FILE_RE.test(entry.name))
    .map((entry) => entry.name);
});

ipcMain.handle('storage-models-read', async (event, name: unknown) => {
  if (typeof name !== 'string' || !isModelAsset(name)) {
    throw new Error('only model files can be read from the models directory');
  }
  const file = modelPath(event, name);
  try {
    return await fs.promises.readFile(file, 'utf8');
  } catch (error) {
    // Most game checkouts have no exported catalog. Electron logs every rejected IPC call.
    if (name === PREVIEW_DATA && (error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
});

ipcMain.on('storage-fs-write', (event, filename: unknown, content: unknown) => {
  event.returnValue = response(() => {
    if (typeof content !== 'string') throw new Error('storage content must be a string');
    writeFileAtomic(storagePath(event, filename), content);
    return undefined;
  });
});

ipcMain.on(
  'storage-fs-write-if-unchanged',
  (event, filename: unknown, content: unknown, expectedContent: unknown) => {
    event.returnValue = response(() => {
      if (typeof content !== 'string') throw new Error('storage content must be a string');
      if (expectedContent !== undefined && typeof expectedContent !== 'string') {
        throw new Error('expected storage content must be a string');
      }
      writeFileAtomicIfUnchanged(
        storagePath(event, filename),
        content,
        expectedContent as string | undefined
      );
      return undefined;
    });
  }
);

ipcMain.on('storage-watch-start', (event, id: unknown, filename: unknown) => {
  try {
    assertTrustedRenderer(event);
    if (typeof id !== 'string' || id === '') throw new Error('watch id is required');
    const key = watcherKey(event.sender, id);
    closeStorageWatcher(event.sender, id);
    const watcher = fs.watch(storagePath(event, filename), (eventType, changedName) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('storage-watch-event', id, eventType, changedName?.toString() ?? null);
      }
    });
    watcher.on('error', (error) => {
      storageWatchers.delete(key);
      if (!event.sender.isDestroyed()) {
        event.sender.send('storage-watch-error', id, error.message);
      }
    });
    storageWatchers.set(key, { sender: event.sender, watcher });
  } catch (error) {
    if (!event.sender.isDestroyed()) {
      event.sender.send('storage-watch-error', id, (error as Error).message ?? String(error));
    }
  }
});

ipcMain.on('storage-watch-stop', (event, id: unknown) => {
  if (typeof id !== 'string' || id === '') return;
  try {
    assertTrustedRenderer(event);
    closeStorageWatcher(event.sender, id);
  } catch {
    // The renderer is already untrusted or gone; there is nothing to clean up.
  }
});

const pathArguments = (parts: unknown[]): string[] => {
  if (!parts.every((part) => typeof part === 'string'))
    throw new Error('path arguments must be strings');
  return parts as string[];
};

ipcMain.on('path-resolve', (event, ...parts: unknown[]) => {
  event.returnValue = response(() => {
    assertTrustedRenderer(event);
    return path.resolve(...pathArguments(parts));
  });
});

ipcMain.on('path-join', (event, ...parts: unknown[]) => {
  event.returnValue = response(() => {
    assertTrustedRenderer(event);
    return path.join(...pathArguments(parts));
  });
});

ipcMain.on('path-dirname', (event, value: unknown) => {
  event.returnValue = response(() => {
    assertTrustedRenderer(event);
    return path.dirname(requireString(value, 'path'));
  });
});

ipcMain.on('path-basename', (event, value: unknown) => {
  event.returnValue = response(() => {
    assertTrustedRenderer(event);
    return path.basename(requireString(value, 'path'));
  });
});

ipcMain.on('path-extname', (event, value: unknown) => {
  event.returnValue = response(() => {
    assertTrustedRenderer(event);
    return path.extname(requireString(value, 'path'));
  });
});

ipcMain.on('process-cwd', (event) => {
  event.returnValue = response(() => {
    assertTrustedRenderer(event);
    return process.cwd();
  });
});

ipcMain.on('process-platform', (event) => {
  event.returnValue = response(() => {
    assertTrustedRenderer(event);
    return process.platform;
  });
});

app.whenReady().then(async () => {
  createWindow();

  // Extension installation can require network access and is unnecessary for
  // normal source builds. Keep it explicit so manual testers get a quiet,
  // deterministic startup while developers can still opt in.
  if (!app.isPackaged && process.env.ANTISTATIC_ANIMATOR_DEVTOOLS === '1') {
    try {
      const { installExtension, REACT_DEVELOPER_TOOLS } =
        await import('electron-devtools-installer');
      const name = await installExtension(REACT_DEVELOPER_TOOLS);
      console.log(`Added Extension: ${name}`);
    } catch (err) {
      console.log('Failed to install devtools extension:', err);
    }
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Stop the game only once every window has closed: unsaved edits can still
// cancel the quit before that.
let disposing = false;
app.on('will-quit', (event) => {
  if (disposing) return;
  event.preventDefault();
  disposing = true;
  void Promise.all([antistatic.dispose(), tests.dispose()]).finally(() => app.quit());
});
