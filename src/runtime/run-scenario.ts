import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AntistaticProcessManager } from './antistatic';
import type { AgentPlayRequest } from './antistatic-types';
import { validateScenario, type Run, type Sample, type Scenario } from './scenario';

export async function runScenario(
  rootDir: string,
  scenario: Scenario,
  game = new AntistaticProcessManager(),
  compile = true
): Promise<Run> {
  validateScenario(scenario);
  const { fighter, opponent, stage, frames, setup, captures = [] } = scenario;
  const request = async (command: string, fields: Omit<AgentPlayRequest, 'command'> = {}) => {
    const r = await game.requestAgentPlay({ command, ...fields });
    if (!r.ok) throw new Error(r.error?.message ?? 'Game rejected ' + command);
    return r;
  };
  const directory = mkdtempSync(join(tmpdir(), 'animator-'));
  try {
    await game.startAgentPlay({
      rootDir,
      startMode: 'main',
      compile,
      render: !!captures.length,
      softwareGl: false,
      resolution: '960x540',
      scenarioDirectory: directory,
    });
    for (const [port, character] of [fighter, opponent].entries())
      await request('add-controller', { port, character });
    await request('setup', { scenario: 'training', stage });
    const ready = await request('wait', {
      until: { scene: 'training', playerCount: 2, sceneInputReady: true },
      maxFrames: 90,
    });
    if (
      ready.observation?.players?.length !== 2 ||
      ready.observation.players.some((p, i) => p.name !== [fighter, opponent][i])
    )
      throw new Error('Requested fighter or opponent is unavailable');
    const world = (await request('inspect-world')).result as { stage?: { name: string } };
    if (world.stage?.name !== stage) throw new Error('Stage unavailable: ' + stage);
    await request('animator', { setup });
    const run: Run = { scenario, samples: [], images: {} };
    for (let i = 1; i <= frames; i++) {
      await request('step');
      const sample = (await request('animator')).result as Sample;
      if (sample.truncated || (i > 1 && sample.frame !== run.samples[i - 2].frame + 1))
        throw new Error('Incomplete sample at frame ' + i);
      if (scenario.geometry) {
        const current = (await request('inspect-world')).result as {
          stage: { elements: Sample['platforms']; elementsTruncated: boolean };
          frame: number;
        };
        if (current.frame !== sample.frame || !current.stage?.elements)
          throw new Error('Missing stage sample at frame ' + i);
        sample.platforms = current.stage.elements;
        sample.platformsTruncated = current.stage.elementsTruncated;
      }
      run.samples.push(sample);
      if (captures.includes(i)) {
        const name = 'shot-' + i + '.png';
        await request('screenshot', { name, hideUi: true });
        run.images[i] =
          'data:image/png;base64,' + readFileSync(join(directory, name)).toString('base64');
      }
    }
    return run;
  } finally {
    try {
      await game.stopAgentPlay();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}
