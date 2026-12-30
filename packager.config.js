import path from 'node:path';
import pkg from './package.json' with { type: 'json' };

const { name, version } = pkg;

export default {
  name,
  executableName: name,
  appVersion: version,
  // Uncomment and add icon when available
  // icon: './assets/icon',
  ignore: [
    /^\/(?:src|scripts|public)(?:\/|$)/,
    /^\/index\.html$/,
    /^\/\.git/,
    /^\/\.vscode/,
    /^\/\.github/,
    /^\/coverage/,
    /^\/local-artifacts/,
    /^\/release/,
    /^\/releases/,
    /tsconfig\.json/,
    /^\/(?:vite|vitest|rolldown)\.config\.\w+$/,
    /^\/\.(?:oxfmtrc|oxlintrc)\.json$/,
    /^\/\.(?:husky|npmrc|nvmrc|nojekyll)/,
    /packager\.config\.js/,
    /\.gitignore/,
    /readme\.md/i,
    /^\/docs(?:\/|$)/,
    /^\/AGENTS\.md$/i,
    /^\/package-lock\.json$/i,
  ],
  // Make the web build's notices readable without unpacking app.asar.
  extraResource: ['LICENSE', 'LICENSE.shared.md', 'NOTICE.easing.txt', 'licenses.md'].map((name) =>
    path.join(import.meta.dirname, 'dist', name)
  ),
};
