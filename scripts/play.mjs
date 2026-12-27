// Explicitly trusted game execution. Keep the data-only author CLI separate.
import { createServer } from 'vite';
import { resolve, join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const root = resolve(import.meta.dirname, '..');
let vite;
try {
  const {
    positionals: [command, file, extra],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      game: { type: 'string' },
      against: { type: 'string' },
      out: { type: 'string' },
      'no-compile': { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help || !command || command === 'help') {
    console.log(
      JSON.stringify({
        ok: true,
        commands: [
          'encounter FILE [--out NEW_DIRECTORY]',
          'matrix FILE [--out NEW_DIRECTORY]',
          'scenario FILE',
          'assert FILE',
          'capture FILE --out NEW_DIRECTORY',
          'compare FILE --against OTHER_GAME [--out NEW_DIRECTORY]',
        ],
        flags: ['--game PATH', '--no-compile'],
        note: 'Runs code in the selected checkout. Use - to read scenario JSON on stdin.',
      })
    );
  } else {
    if (
      !['matrix', 'encounter', 'scenario', 'assert', 'capture', 'compare'].includes(command) ||
      !file ||
      extra ||
      (command === 'compare') !== !!values.against ||
      (!['compare', 'encounter', 'matrix'].includes(command) &&
        (command === 'capture') !== !!values.out)
    )
      throw new Error('Invalid arguments. See play help');
    const scenario = JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8'));
    if (command === 'assert' && !Object.keys(scenario.expect ?? {}).length)
      throw new Error('Provide at least one expectation');
    if (!['encounter', 'matrix'].includes(command) && values.out && !scenario.captures?.length)
      scenario.captures = [...new Set([1, Math.ceil(scenario.frames / 2), scenario.frames])];
    vite = await createServer({
      root,
      appType: 'custom',
      logLevel: 'silent',
      optimizeDeps: { noDiscovery: true },
      server: { middlewareMode: true, hmr: false, watch: null },
    });
    if (command === 'matrix') {
      const { matrix } = await vite.ssrLoadModule('/src/adventure/matrix.ts');
      const report = await matrix(
        resolve(values.game ?? '../antistatic'),
        scenario,
        !values['no-compile'],
        values.out ? resolve(values.out) : undefined
      );
      console.log(JSON.stringify(report));
      if (!report.ok) process.exitCode = 1;
    } else if (command === 'encounter') {
      const { rehearse } = await vite.ssrLoadModule('/src/adventure/play.ts');
      const report = await rehearse(
        resolve(values.game ?? '../antistatic'),
        scenario,
        undefined,
        !values['no-compile'],
        values.out ? resolve(values.out) : undefined
      );
      if (values.out) {
        report.directory = resolve(values.out);
        writeFileSync(join(report.directory, 'run.json'), JSON.stringify({ ...report, scenario }));
      }
      console.log(JSON.stringify(report));
      if (!report.ok) process.exitCode = 1;
    } else {
      const { runScenario } = await vite.ssrLoadModule('/src/runtime/run-scenario.ts');
      const { metrics, differences, assertions } = await vite.ssrLoadModule(
        '/src/runtime/scenario.ts'
      );
      const run = async (game) =>
        runScenario(resolve(game), scenario, undefined, !values['no-compile']);
      const result = await run(values.game ?? '../antistatic');
      const failures = assertions(result);
      const report = { ok: !failures.length, metrics: metrics(result), failures };
      const baseline = command === 'compare' ? await run(values.against) : null;
      if (baseline) {
        report.changedCaptures = Object.keys(result.images)
          .filter((frame) => result.images[frame] !== baseline.images[frame])
          .map(Number);
        report.baseline = metrics(baseline);
        report.differences = differences(baseline, result);
      } else if (command === 'scenario') report.samples = result.samples;
      if (values.out) {
        const out = resolve(values.out);
        mkdirSync(out);
        const columns = baseline ? 2 : 3;
        const images = Object.entries(result.images).flatMap(([frame, data]) =>
          baseline
            ? [
                { frame, data: baseline.images[frame], label: 'Before', name: 'before-' + frame },
                { frame, data, label: 'Current', name: 'current-' + frame },
              ]
            : [{ frame, data, label: 'Frame', name: frame }]
        );
        const tiles = images.map(({ frame, data, label, name }, i) => {
          writeFileSync(join(out, name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
          return (
            '<g transform="translate(' +
            (i % columns) * 480 +
            ' ' +
            Math.floor(i / columns) * 300 +
            ')"><image width="480" height="270" href="' +
            data +
            '"/><text x="8" y="292" fill="white">' +
            label +
            ' ' +
            frame +
            '</text></g>'
          );
        });
        writeFileSync(
          join(out, 'sheet.svg'),
          '<svg xmlns="http://www.w3.org/2000/svg" width="' +
            Math.min(columns, images.length) * 480 +
            '" height="' +
            Math.ceil(images.length / columns) * 300 +
            '"><rect width="100%" height="100%" fill="#171412"/>' +
            tiles.join('') +
            '</svg>'
        );
        writeFileSync(
          join(out, 'run.json'),
          JSON.stringify({
            ...report,
            scenario,
            samples: result.samples,
            baselineSamples: baseline?.samples,
          })
        );
        report.directory = out;
      }
      console.log(JSON.stringify(report));
      if (!report.ok) process.exitCode = 1;
    }
  }
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: error.message ?? String(error) }));
  process.exitCode = 1;
} finally {
  await vite?.close();
}
