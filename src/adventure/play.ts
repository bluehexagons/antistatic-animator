import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { AntistaticProcessManager } from '../runtime/antistatic';
import type { AgentPlayObservation } from '../runtime/antistatic-types';
export interface Rehearsal {
  encounter: string;
  players: string[];
  difficulty?: string;
  steps?: {
    controllers?: { port: number; input: Record<string, number> }[];
    frames: number;
    port?: number;
    input?: Record<string, number>;
  }[];
  capture?: boolean;
  expect?: 'won' | 'lost' | 'active';
}
type Progress = {
  id: string;
  encounter: {
    done: number;
    total: number;
    won: boolean | null;
    frames?: number;
    sport?: {
      mode: string;
      x: number;
      y: number;
      vx: number;
      vy: number;
      power: number;
      chain: number;
      away: number;
      hits: Record<string, number>;
    };
    course?: { goal: 'break' | 'route'; split: number; perSlot: Record<number, number> };
  };
};
export interface Outcome {
  ok: boolean;
  outcome: string;
  frame?: number;
  image?: string;
  progress: Progress;
  players: AgentPlayObservation['players'];
}
const state = (o?: AgentPlayObservation) => (o?.sceneState as { challenge?: Progress })?.challenge;
export async function rehearse(
  rootDir: string,
  run: Rehearsal,
  game = new AntistaticProcessManager(),
  compile = true,
  output?: string
): Promise<Outcome> {
  const { encounter, players, difficulty = 'normal', steps = [], capture, expect } = run;
  if (
    !encounter ||
    typeof encounter !== 'string' ||
    !Array.isArray(players) ||
    players.length < 1 ||
    players.length > 4 ||
    players.some((n) => typeof n !== 'string' || !n) ||
    !['easy', 'normal', 'hard'].includes(difficulty)
  )
    throw Error('Choose an encounter, difficulty and one to four fighters');
  if (
    !Array.isArray(steps) ||
    steps.length > 600 ||
    steps.some(
      (s) =>
        !s ||
        !Number.isInteger(s.frames) ||
        s.frames < 1 ||
        s.frames > 3600 ||
        (s.controllers !== undefined &&
          (!Array.isArray(s.controllers) ||
            !s.controllers.length ||
            s.input ||
            s.port !== undefined ||
            s.controllers.some((c) => !Number.isInteger(c.port) || !players[c.port]))) ||
        !Number.isInteger(s.port ?? 0) ||
        !players[s.port ?? 0] ||
        (s.input !== undefined &&
          (!s.input ||
            typeof s.input !== 'object' ||
            Array.isArray(s.input) ||
            Object.values(s.input).some((n) => !Number.isFinite(n))))
    ) ||
    steps.reduce((n, s) => n + s.frames, 0) > 216000
  )
    throw Error('Invalid rehearsal steps');
  if (output) mkdirSync(output, { mode: 0o700 });
  const directory = output || mkdtempSync(join(tmpdir(), 'animator-challenge-'));
  const request = async (command: string, fields: Record<string, unknown> = {}) => {
    const response = await game.requestAgentPlay({ command, ...fields });
    if (!response.ok) throw Error(response.error?.message ?? command + ' failed');
    return response.observation;
  };
  try {
    await game.startAgentPlay({
      rootDir,
      startMode: 'main',
      compile,
      render: !!capture,
      softwareGl: false,
      resolution: '960x540',
      scenarioDirectory: directory,
      transcript: output ? join(output, 'transcript.ndjson') : undefined,
    });
    for (const [port, character] of players.entries())
      await request('add-controller', { port, character, kind: 'standard' });
    await request('animator', { encounter, difficulty });
    let view = await request('wait', {
      until: { scene: 'battle', battleStarted: true },
      maxFrames: 600,
    });
    if (
      players.some((name, i) => view?.players?.[i]?.name !== name) ||
      state(view)?.id !== encounter
    )
      throw Error('Unexpected encounter or player selection');
    for (const { frames, port = 0, input, controllers } of steps) {
      if (state(view)?.encounter.won != null) break;
      // Avoid simulating past the results screen on long input scripts.
      for (let left = frames; left > 0 && state(view)?.encounter.won == null; left -= 120) {
        const count = Math.min(120, left);
        view = await request(
          controllers ? 'act-many' : input ? 'act' : 'step',
          controllers
            ? { controllers, frames: count }
            : input
              ? { frames: count, port, input }
              : { frames: count }
        );
      }
    }
    const progress = state(view);
    if (!progress?.encounter) throw Error('Missing objective state');
    const outcome =
      progress.encounter.won === null ? 'active' : progress.encounter.won ? 'won' : 'lost';
    const result: Outcome = {
      ok: !expect || expect === outcome,
      outcome,
      progress,
      frame: view?.frame,
      players: view?.players,
    };
    if (capture) {
      await request('screenshot', { name: 'battle.png' });
      if (!output)
        result.image =
          'data:image/png;base64,' + readFileSync(join(directory, 'battle.png')).toString('base64');
    }
    return result;
  } finally {
    try {
      await game.stopAgentPlay();
    } finally {
      if (!output) rmSync(directory, { recursive: true, force: true });
    }
  }
}
