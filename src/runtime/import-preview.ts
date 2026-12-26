import { fork } from 'node:child_process';

export function importPreview(worker: string, root: string, ground?: unknown): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = fork(worker, ground ? [root, 'ground'] : [root], {
      execArgv: [],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: undefined },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    if (ground) child.send(ground);
    const deadline = setTimeout(() => {
      child.kill();
      reject(new Error('Preview import timed out'));
    }, 30_000);
    child.once('message', (message: { catalog?: string; error?: string }) => {
      clearTimeout(deadline);
      if (typeof message?.catalog === 'string') resolve(message.catalog);
      else reject(new Error(message?.error || 'The game did not provide preview data'));
      child.kill();
    });
    child.once('error', () => {
      clearTimeout(deadline);
      reject(new Error('Could not start the preview importer'));
    });
    child.once('exit', () => {
      clearTimeout(deadline);
      reject(new Error('The preview importer exited before returning data'));
    });
  });
}
