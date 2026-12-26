import type { EntityData, Animation, AnimationMap } from '../animator/types';
import type { createTools } from '../animator/api/tools';
import type { ModelFiles } from '../storage/types';
import type { GameSource } from '../runtime/game-source';
import type {
  AgentPlayOptions,
  AgentPlayReady,
  AgentPlayRequest,
  AgentPlayResponse,
  AntistaticLaunchResult,
} from '../runtime/antistatic-types';

export {};

declare global {
  interface Window {
    electronAPI: {
      listGameSources: () => Promise<GameSource[]>;
      resolveGameSource: (directory: string) => Promise<GameSource | null>;
      soundCues: (root: string) => Promise<string[]>;
      soundClip: (root: string, cue: string) => Promise<import('../runtime/sounds').Clip>;
      solveGround: (
        root: string,
        ground: import('../runtime/ground').GroundRequest
      ) => Promise<string | null>;
      importGamePreview: (root: string) => Promise<string | null>;
      showOpenDialog: (
        config: Electron.OpenDialogOptions
      ) => Promise<Electron.OpenDialogReturnValue>;
      launchAntistatic: (rootDir: string) => Promise<AntistaticLaunchResult>;
      stopAntistatic: () => Promise<void>;
      openAdventure: (root: string) => Promise<import('../adventure/data').Source>;
      saveAdventure: (
        root: string,
        data: import('../adventure/data').Adventure,
        revision: string,
        write: boolean
      ) => Promise<import('../adventure/data').Source>;
      rehearse: (
        root: string,
        run: import('../adventure/play').Rehearsal
      ) => Promise<import('../adventure/play').Outcome>;
      runScenario: (
        root: string,
        scenario: import('../runtime/scenario').Scenario
      ) => Promise<import('../runtime/scenario').Run>;
      onReload: (
        listener: (
          root: string,
          report: {
            target: string;
            status: string;
            frame?: number;
            slotCleared?: boolean;
            reason?: string;
          }
        ) => void
      ) => () => void;
      onAntistaticGameExit: (listener: () => void) => () => void;
      startAntistaticAgentPlay: (options: AgentPlayOptions) => Promise<AgentPlayReady>;
      requestAntistaticAgentPlay: (request: AgentPlayRequest) => Promise<AgentPlayResponse>;
      stopAntistaticAgentPlay: () => Promise<void>;
    };
    nodeAPI: {
      fs: {
        setRoot?: (rootDir: string) => void;
        existsSync: (filename: string) => boolean;
        readdirSync: (directory: string) => string[];
        isDirectory?: (directory: string) => boolean;
        readFileSync: (filename: string, encoding: BufferEncoding) => string;
        writeFileAtomic: (filename: string, content: string) => void;
        writeFileAtomicIfUnchanged?: (
          filename: string,
          content: string,
          expectedContent?: string
        ) => void;
        watch: {
          (
            filename: string,
            listener?: (event: string, filename: string | null) => void,
            onError?: (error: Error) => void
          ): () => void;
          (
            filename: string,
            options: BufferEncoding,
            listener?: (event: string, filename: string | null) => void,
            onError?: (error: Error) => void
          ): () => void;
        };
      };
      /** Read-only access to the selected project's models. */
      models?: ModelFiles;
      path: {
        resolve: typeof import('path').resolve;
        join: typeof import('path').join;
        dirname: typeof import('path').dirname;
        basename: typeof import('path').basename;
        extname: typeof import('path').extname;
      };
      process: {
        cwd: () => string;
        platform: NodeJS.Platform;
      };
    };
    editing: {
      character: EntityData | null;
      animation: Animation | null;
      keyframe: number;
      bubble: number;
    };
    parsed: AnimationMap;
    /** Console API for power users (batch keyframe/bubble ops). */
    Tools: ReturnType<typeof createTools>;
  }
}
