import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const outfile = fileURLToPath(new URL(`../${pkg.main}`, import.meta.url));

await build({
  entryPoints: [fileURLToPath(new URL('../src/index.js', import.meta.url))],
  bundle: true,
  minify: true,
  sourcemap: false,
  format: 'esm',
  target: ['es2022'],
  define: { __CARD_VERSION__: JSON.stringify(pkg.version) },
  outfile,
  banner: { js: `/* UNiNUS Greenhouse Rollup Causal Card v${pkg.version} | MIT */` },
  legalComments: 'none',
});

const built = await readFile(outfile, 'utf8');
await writeFile(outfile, `${built.split('\n').map((line) => line.trimEnd()).join('\n').trimEnd()}\n`);
console.log(`Built ${pkg.main} v${pkg.version}`);