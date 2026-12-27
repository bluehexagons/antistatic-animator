type Controls = Record<string, number | boolean>;

export interface Rehearsal {
  encounter: string;
  players: string[];
  difficulty?: string;
  steps?: {
    controllers?: { port: number; input: Controls }[];
    frames: number;
    port?: number;
    input?: Controls;
  }[];
  capture?: boolean;
  expect?: 'won' | 'lost' | 'active';
}

// These names and ranges follow the game's Agent Play act and act-many protocol.
const axes = new Set(['hmove', 'vmove', 'hright', 'vright', 'uiHmove', 'uiVmove']);
const buttons = new Set([
  'attack',
  'grab',
  'jump',
  'special',
  'shield',
  'shield1',
  'shield1Hard',
  'shield2',
  'shield2Hard',
  'start',
  'select',
  'dup',
  'ddown',
  'dleft',
  'dright',
  'uiBack',
  'uiConfirm',
  'uiSaveReplay',
  'uiUp',
  'uiDown',
  'uiLeft',
  'uiRight',
]);
const isObject = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value);

function checkInput(input: Controls) {
  if (!isObject(input)) throw Error('Expected an input object');
  if ('shield' in input && 'shield1' in input) throw Error('Use only one of shield and shield1');
  for (const [key, n] of Object.entries(input)) {
    if (!buttons.has(key) && !axes.has(key)) throw Error('Unknown input ' + key);
    if (typeof n === 'boolean' && buttons.has(key)) continue;
    if (typeof n !== 'number' || !Number.isFinite(n) || n > 1 || n < (axes.has(key) ? -1 : 0))
      throw Error('Input out of range for ' + key);
  }
}

export function validateRehearsal(run: Rehearsal) {
  if (!isObject(run)) throw Error('Expected a rehearsal object');
  const { encounter, players, difficulty = 'normal', steps = [], expect, capture } = run;
  if (
    typeof encounter !== 'string' ||
    !encounter ||
    !Array.isArray(players) ||
    players.length < 1 ||
    players.length > 4 ||
    players.some((name) => typeof name !== 'string' || !name) ||
    !['easy', 'normal', 'hard'].includes(difficulty)
  )
    throw Error('Choose an encounter, difficulty and one to four fighters');
  if (expect !== undefined && !['won', 'lost', 'active'].includes(expect))
    throw Error('Invalid expected outcome');
  if (capture !== undefined && typeof capture !== 'boolean') throw Error('Invalid capture option');
  if (!Array.isArray(steps) || steps.length > 600)
    throw Error('Expected up to 600 rehearsal steps');
  let total = 0;
  const checkPort = (port: number) => {
    if (!Number.isInteger(port) || port < 0 || port >= players.length)
      throw Error('Invalid controller port');
  };
  for (const [i, step] of steps.entries()) {
    try {
      if (
        !isObject(step) ||
        !Number.isInteger(step.frames) ||
        step.frames < 1 ||
        step.frames > 3600
      )
        throw Error('Use 1 to 3600 frames');
      if (
        Object.keys(step).some((key) => !['frames', 'port', 'input', 'controllers'].includes(key))
      )
        throw Error('Unknown rehearsal field');
      total += step.frames;
      if (total > 216000) throw Error('Route exceeds 216000 frames');
      const { controllers, input, port } = step;
      if (controllers === undefined) {
        if (port !== undefined) checkPort(port);
        if (input !== undefined) checkInput(input);
        continue;
      }
      if (
        !Array.isArray(controllers) ||
        !controllers.length ||
        input !== undefined ||
        port !== undefined
      )
        throw Error('Use controllers in place of port and input');
      const seen = new Set<number>();
      for (const c of controllers) {
        if (!isObject(c) || Object.keys(c).some((k) => k !== 'port' && k !== 'input'))
          throw Error('Expected controller port and input');
        checkPort(c.port);
        if (seen.has(c.port)) throw Error('Duplicate controller port');
        seen.add(c.port);
        checkInput(c.input);
      }
    } catch (error) {
      throw Error(
        'Step ' + (i + 1) + ' · ' + (error instanceof Error ? error.message : String(error))
      );
    }
  }
}
