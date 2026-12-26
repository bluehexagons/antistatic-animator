import {
  spawn,
  spawnSync,
  type ChildProcess,
  type ChildProcessWithoutNullStreams,
} from 'node:child_process';
import { createInterface, type Interface } from 'node:readline';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, posix, resolve, win32 } from 'node:path';

import type {
  AgentPlayOptions,
  AgentPlayReady,
  AgentPlayRequest,
  AgentPlayResponse,
  AntistaticLaunchResult,
} from './antistatic-types';

const AGENT_PLAY_PROTOCOL_VERSION = 1;
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_DIAGNOSTICS = 12_000;

const executableName = (platform: NodeJS.Platform) =>
  platform === 'win32' ? 'Antistatic.exe' : 'Antistatic';
const nodeExecutableName = (platform: NodeJS.Platform) =>
  platform === 'win32' ? 'node.exe' : 'node';

export const antistaticExecutableCandidates = (
  rootDir: string,
  platform = process.platform
): string[] => {
  const pathApi = platform === 'win32' ? win32 : posix;
  const root = pathApi.resolve(rootDir);
  const name = executableName(platform as NodeJS.Platform);
  return [pathApi.join(root, 'Release', name), pathApi.join(root, name)];
};

export const resolveAntistaticExecutable = (
  rootDir: string,
  platform = process.platform,
  exists: (filename: string) => boolean = existsSync
): string | null => antistaticExecutableCandidates(rootDir, platform).find(exists) ?? null;

const isAntistaticSourceRoot = (rootDir: string): boolean => {
  try {
    const packageData = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8')) as {
      name?: string;
      scripts?: { start?: string };
    };
    return (
      packageData.name === 'antistatic' &&
      typeof packageData.scripts?.start === 'string' &&
      existsSync(join(rootDir, 'scripts', 'agent-play.mjs'))
    );
  } catch {
    return false;
  }
};

const hasPackagedRuntime = (launcher: string, platform: NodeJS.Platform): boolean => {
  const installDir = dirname(launcher);
  return (
    existsSync(join(installDir, nodeExecutableName(platform))) &&
    existsSync(join(installDir, 'app', 'dist', 'src', 'engine.js'))
  );
};

interface GameLaunchSpec {
  command: string;
  args: string[];
  cwd: string;
  path: string;
  source?: boolean;
}

const resolveGameLaunch = (rootDir: string): GameLaunchSpec => {
  const root = resolve(rootDir);
  const platform = process.platform;
  const executable = antistaticExecutableCandidates(root, platform).find(
    (candidate) =>
      existsSync(candidate) && hasPackagedRuntime(candidate, platform as NodeJS.Platform)
  );
  if (executable) {
    return { command: executable, args: [], cwd: dirname(executable), path: executable };
  }
  if (isAntistaticSourceRoot(root)) {
    return {
      command: nodeExecutableName(platform as NodeJS.Platform),
      args: ['scripts/run-local.mjs'],
      cwd: root,
      path: join(root, 'scripts', 'run-local.mjs'),
      source: true,
    };
  }
  throw new Error(
    'No runnable Antistatic installation was found. Select the Antistatic repository or a packaged Release directory.'
  );
};

export const buildAgentPlayArgs = (
  options: Pick<
    AgentPlayOptions,
    | 'startMode'
    | 'compile'
    | 'render'
    | 'softwareGl'
    | 'resolution'
    | 'scenarioDirectory'
    | 'transcript'
  >
): string[] => {
  const args = ['scripts/agent-play.mjs'];
  if (options.scenarioDirectory)
    args.push('--seed', '123,456,789,101', '--screenshot-dir', options.scenarioDirectory);
  if (options.transcript) args.push('--transcript', options.transcript);
  if (!options.compile) args.push('--no-compile');
  args.push('--start', options.startMode, '--timeout-ms', String(DEFAULT_TIMEOUT_MS));
  if (options.render || options.softwareGl)
    args.push('--render', '--resolution', options.resolution);
  if (options.softwareGl) args.push('--software-gl');
  return args;
};

export const buildAgentPlayEnvironment = (
  options: Pick<
    AgentPlayOptions,
    | 'headlessMenu'
    | 'stage'
    | 'versusPlayers'
    | 'versusCpus'
    | 'versusCpuLevel'
    | 'versusCpuCharacter'
  >,
  baseEnvironment: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv => {
  const environment = { ...baseEnvironment };
  if (options.headlessMenu) environment.ANTISTATIC_HEADLESS_MENU = options.headlessMenu;
  else delete environment.ANTISTATIC_HEADLESS_MENU;
  if (options.stage) environment.ANTISTATIC_HEADLESS_STAGE = options.stage;
  else delete environment.ANTISTATIC_HEADLESS_STAGE;
  if (options.versusPlayers && options.versusPlayers.length > 0) {
    environment.ANTISTATIC_HEADLESS_VERSUS_PLAYERS = options.versusPlayers.join(',');
  } else delete environment.ANTISTATIC_HEADLESS_VERSUS_PLAYERS;
  if (typeof options.versusCpus === 'number') {
    environment.ANTISTATIC_HEADLESS_VERSUS_CPUS = String(options.versusCpus);
  } else delete environment.ANTISTATIC_HEADLESS_VERSUS_CPUS;
  if (typeof options.versusCpuLevel === 'number') {
    environment.ANTISTATIC_HEADLESS_VERSUS_CPU_LEVEL = String(options.versusCpuLevel);
  } else delete environment.ANTISTATIC_HEADLESS_VERSUS_CPU_LEVEL;
  if (options.versusCpuCharacter) {
    environment.ANTISTATIC_HEADLESS_VERSUS_CPU_CHARACTER = options.versusCpuCharacter;
  } else delete environment.ANTISTATIC_HEADLESS_VERSUS_CPU_CHARACTER;
  return environment;
};

const isRunning = (child: ChildProcess): boolean =>
  child.exitCode === null && child.signalCode === null;

const signalProcessTree = (child: ChildProcess, signal: NodeJS.Signals) => {
  if (!isRunning(child) || !child.pid) return;
  if (process.platform === 'win32') {
    const result = spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      timeout: 2_000,
      windowsHide: true,
    });
    if (result.status !== 0) child.kill(signal);
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
};

const waitForExit = (child: ChildProcess, timeoutMs: number): Promise<void> =>
  new Promise((resolveExit, rejectExit) => {
    if (!isRunning(child)) {
      resolveExit();
      return;
    }
    const timer = setTimeout(() => {
      child.removeListener('exit', onExit);
      rejectExit(new Error(`Antistatic process did not exit within ${timeoutMs}ms`));
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolveExit();
    };
    child.once('exit', onExit);
  });

const stopProcessTree = async (child: ChildProcess): Promise<void> => {
  if (!isRunning(child)) return;
  signalProcessTree(child, 'SIGTERM');
  try {
    await waitForExit(child, 1_500);
  } catch {
    signalProcessTree(child, 'SIGKILL');
    await waitForExit(child, 1_500).catch(() => undefined);
  }
};

type RecordWaiter = {
  resolve: (record: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

class AgentPlaySession {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly lines: Interface;
  private readonly queuedRecords: Record<string, unknown>[] = [];
  private readonly waiters: RecordWaiter[] = [];
  // A response can still arrive after its request timed out. It must not answer the next one.
  private readonly unanswered = new Set<unknown>();
  private diagnosticsText = '';
  private terminalError: Error | null = null;
  private requestActive = false;
  private nextRequestId = 1;
  private closed = false;

  private constructor(child: ChildProcessWithoutNullStreams) {
    this.child = child;
    this.lines = createInterface({ crlfDelay: Infinity, input: child.stdout });
    this.lines.on('line', (line) => {
      this.appendDiagnostics(line);
      if (this.closed) return;
      try {
        const record = JSON.parse(line) as Record<string, unknown>;
        if (record.type === 'response' && this.unanswered.delete(record.id)) return;
        const waiter = this.waiters.shift();
        if (waiter) {
          clearTimeout(waiter.timer);
          waiter.resolve(record);
        } else {
          this.queuedRecords.push(record);
        }
      } catch (error) {
        this.fail(
          new Error(`Antistatic agent-play emitted invalid JSON: ${(error as Error).message}`)
        );
      }
    });
    child.stderr.on('data', (chunk) => this.appendDiagnostics(String(chunk)));
    child.stdin.on('error', (error) =>
      this.fail(new Error(`Antistatic agent-play input closed: ${error.message}`))
    );
    child.on('error', (error) =>
      this.fail(new Error(`Unable to start Antistatic agent-play: ${error.message}`))
    );
    child.on('exit', (code, signal) => {
      if (!this.closed) {
        const reason = signal === null ? `code ${code}` : `signal ${signal}`;
        this.fail(new Error(`Antistatic agent-play exited with ${reason}${this.diagnostics()}`));
      }
    });
  }

  static start(options: AgentPlayOptions): AgentPlaySession {
    const runnerArgs = buildAgentPlayArgs(options);
    // Electron's process.execPath is the desktop app, not the project's Node.
    const node = nodeExecutableName(process.platform);
    const renderEnabled = options.render || options.softwareGl;
    let command = node;
    let args = runnerArgs;
    if (renderEnabled && process.platform === 'linux' && !process.env.DISPLAY) {
      command = 'xvfb-run';
      args = ['-a', node, ...runnerArgs];
    }
    const child = spawn(command, args, {
      cwd: resolve(options.rootDir),
      detached: process.platform !== 'win32',
      env: buildAgentPlayEnvironment(options),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return new AgentPlaySession(child);
  }

  async waitUntilReady(): Promise<AgentPlayReady> {
    const ready = (await this.readRecord('agent-play startup')) as AgentPlayReady;
    if (ready.type !== 'ready' || ready.protocolVersion !== AGENT_PLAY_PROTOCOL_VERSION) {
      throw new Error(
        `Antistatic agent-play returned an invalid ready record${this.diagnostics()}`
      );
    }
    return ready;
  }

  async request(request: AgentPlayRequest): Promise<AgentPlayResponse> {
    if (this.closed || !isRunning(this.child))
      throw this.terminalError ?? new Error('Antistatic agent-play is not running');
    if (this.requestActive)
      throw new Error('Antistatic agent-play requests must be sent sequentially');
    this.requestActive = true;
    const id = request.id ?? `animator-${this.nextRequestId++}`;
    try {
      await new Promise<void>((resolveWrite, rejectWrite) => {
        this.child.stdin.write(`${JSON.stringify({ ...request, id })}\n`, (error) => {
          if (error) rejectWrite(error);
          else resolveWrite();
        });
      });
      const response = (await this.readRecord(
        `agent-play ${request.command}`,
        id
      )) as AgentPlayResponse;
      if (response.type !== 'response' || response.id !== id) {
        throw new Error(
          `Antistatic agent-play returned an unexpected response${this.diagnostics()}`
        );
      }
      return response;
    } finally {
      this.requestActive = false;
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.queuedRecords.length = 0;
    this.fail(new Error('Antistatic agent-play was stopped'));
    try {
      if (isRunning(this.child)) {
        // EOF also works before ready or while a request is active. The
        // runner handles it by asking its engine worker to shut down.
        this.child.stdin.end();
        await waitForExit(this.child, 3_000).catch(() => undefined);
      }
    } finally {
      this.lines.close();
      await stopProcessTree(this.child);
    }
  }

  private readRecord(label: string, requestId?: string | number): Promise<Record<string, unknown>> {
    if (this.queuedRecords.length > 0) return Promise.resolve(this.queuedRecords.shift()!);
    if (this.terminalError) return Promise.reject(this.terminalError);
    return new Promise((resolveRecord, rejectRecord) => {
      const waiter = {
        resolve: resolveRecord,
        reject: rejectRecord,
        timer: setTimeout(() => {
          const index = this.waiters.indexOf(waiter);
          if (index !== -1) this.waiters.splice(index, 1);
          if (requestId !== undefined) this.unanswered.add(requestId);
          rejectRecord(
            new Error(`${label} timed out after ${DEFAULT_TIMEOUT_MS}ms${this.diagnostics()}`)
          );
        }, DEFAULT_TIMEOUT_MS),
      };
      this.waiters.push(waiter);
    });
  }

  private fail(error: Error) {
    if (this.terminalError) return;
    this.terminalError = error;
    while (this.waiters.length > 0) {
      const waiter = this.waiters.shift()!;
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
  }

  private appendDiagnostics(text: string) {
    this.diagnosticsText = `${this.diagnosticsText}${text}`.slice(-MAX_DIAGNOSTICS);
  }

  private diagnostics() {
    return this.diagnosticsText ? `\n${this.diagnosticsText}` : '';
  }
}

type AgentPlayLaunch = { session: AgentPlaySession | null; ready: boolean };

export class AntistaticProcessManager {
  private gameProcess: ChildProcess | null = null;
  private gamePath = '';
  private gameRoot = '';
  private gameStopping: Promise<void> | null = null;
  private agentLaunch: AgentPlayLaunch | null = null;
  private agentStopping: Promise<void> = Promise.resolve();

  async launchGame(
    rootDir: string,
    onExit?: () => void,
    onReload?: (report: unknown) => void
  ): Promise<AntistaticLaunchResult> {
    if (this.gameStopping) await this.gameStopping;
    if (this.gameProcess && isRunning(this.gameProcess)) {
      if (this.gameRoot !== resolve(rootDir))
        throw new Error('Stop the running game before launching another checkout');
      return { command: this.gamePath, path: this.gamePath };
    }
    const launch = resolveGameLaunch(rootDir);
    const child = spawn(launch.command, launch.args, {
      cwd: launch.cwd,
      env: launch.source ? { ...process.env, ANTISTATIC_ANIMATOR: '1' } : process.env,
      detached: process.platform !== 'win32',
      stdio: launch.source ? ['ignore', 'ignore', 'ignore', 'ipc'] : 'ignore',
    });
    child.channel?.unref();
    child.on('message', (message: unknown) => {
      if (this.gameProcess === child && (message as { type?: string })?.type === 'animator-reload')
        onReload?.((message as { report: unknown }).report);
    });
    this.gameProcess = child;
    this.gamePath = launch.path;
    this.gameRoot = resolve(rootDir);
    let exitNotified = false;
    const notifyExit = () => {
      if (exitNotified) return;
      exitNotified = true;
      onExit?.();
    };
    child.once('exit', () => {
      notifyExit();
      if (this.gameProcess === child) {
        this.gameProcess = null;
        this.gamePath = '';
      }
    });
    child.once('error', () => {
      notifyExit();
      if (this.gameProcess === child) {
        this.gameProcess = null;
        this.gamePath = '';
      }
    });
    try {
      await new Promise<void>((resolveSpawn, rejectSpawn) => {
        child.once('spawn', resolveSpawn);
        child.once('error', rejectSpawn);
      });
    } catch (error) {
      await stopProcessTree(child);
      throw error;
    }
    child.unref();
    return { command: launch.command, path: launch.path };
  }

  async stopGame(): Promise<void> {
    if (this.gameStopping) return this.gameStopping;
    if (!this.gameProcess) return;
    const child = this.gameProcess;
    this.gameProcess = null;
    this.gamePath = '';
    this.gameStopping = this.stopDesktopGame(child);
    try {
      await this.gameStopping;
    } finally {
      this.gameStopping = null;
    }
  }

  private async stopDesktopGame(child: ChildProcess): Promise<void> {
    if (child.connected && isRunning(child)) {
      const sent = await new Promise<boolean>((resolveSend) => {
        child.send({ type: 'quit' }, (error) => resolveSend(!error));
      });
      if (sent) await waitForExit(child, 5_500).catch(() => undefined);
    }
    await stopProcessTree(child);
  }

  async startAgentPlay(options: AgentPlayOptions): Promise<AgentPlayReady> {
    const stopping = this.stopAgentPlay();
    const launch: AgentPlayLaunch = { session: null, ready: false };
    this.agentLaunch = launch;
    try {
      await stopping;
      if (this.agentLaunch !== launch) throw new Error('Antistatic agent-play was stopped');
      const session = AgentPlaySession.start(options);
      launch.session = session;
      const ready = await session.waitUntilReady();
      if (this.agentLaunch !== launch) throw new Error('Antistatic agent-play was stopped');
      launch.ready = true;
      return ready;
    } catch (error) {
      if (this.agentLaunch === launch) await this.stopAgentPlay();
      throw error;
    }
  }

  async requestAgentPlay(request: AgentPlayRequest): Promise<AgentPlayResponse> {
    const launch = this.agentLaunch;
    if (!launch?.ready || !launch.session)
      throw new Error('No Antistatic headless test session is running');
    return launch.session.request(request);
  }

  async stopAgentPlay(): Promise<void> {
    const session = this.agentLaunch?.session;
    this.agentLaunch = null;
    if (session) this.agentStopping = session.close();
    await this.agentStopping;
  }

  async dispose(): Promise<void> {
    await Promise.all([this.stopGame(), this.stopAgentPlay()]);
  }
}
