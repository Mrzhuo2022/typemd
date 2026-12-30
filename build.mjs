import { build } from 'esbuild'
import pkg from './package.json' with { type: 'json' }
import { mkdir, copyFile, cp, rm } from 'node:fs/promises'
await rm('dist', { force: true, recursive: true })
await mkdir('dist')
await Promise.all([
  build({
    entryPoints: [
      'src/index.ts',
      'src/stats.ts',
      'src/find-worker.ts',
      'src/code-worker.ts',
    ],
    outdir: 'dist',
    bundle: true,
    format: 'esm',
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    splitting: true,
    chunkNames: 'chunks/[name]-[hash]',
    minify: true,
    target: 'chrome138',
    legalComments: 'linked',
  }),
  ...['index.html', 'style.css'].map((x) => copyFile('src/' + x, 'dist/' + x)),
  copyFile('node_modules/katex/dist/katex.min.css', 'dist/katex.css'),
  cp('node_modules/katex/dist/fonts', 'dist/fonts', { recursive: true }),
  copyFile('build/icon.png', 'dist/icon.png'),
  // The notices travel beside the bundle so the About box can show them.
  copyFile('THIRD-PARTY-NOTICES.md', 'dist/THIRD-PARTY-NOTICES.md').catch(
    () => {},
  ),
])
