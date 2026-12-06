// Builds the plugin with esbuild: one CommonJS main.js, as Obsidian loads
// plugins, beside manifest.json and styles.css in dist/. Obsidian supplies
// `obsidian` and CodeMirror at runtime; @dice-plus/sdk is bundled in.
//   npm run build                                   → dist/
//   OBSIDIAN_VAULT=/path/to/vault npm run build     → also installs it into that vault
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'dist');

rmSync(out, { recursive: true, force: true });
await build({
    entryPoints: [join(here, 'src/main.ts')],
    outfile: join(out, 'main.js'),
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    external: ['obsidian', 'electron', '@codemirror/*', '@lezer/*'],
    define: { 'process.env.DICE_PLUS_EMBED_BASE': JSON.stringify(process.env.DICE_PLUS_EMBED_BASE ?? '') },
    logLevel: 'warning',
    legalComments: 'none',
});
for (const [from, to] of [['manifest.json', 'manifest.json'], ['src/styles.css', 'styles.css']]) cpSync(join(here, from), join(out, to));

const vault = process.env.OBSIDIAN_VAULT;
if (vault) {
    const target = join(vault, '.obsidian/plugins/dice-plus');
    mkdirSync(target, { recursive: true });
    for (const file of ['main.js', 'manifest.json', 'styles.css']) cpSync(join(out, file), join(target, file));
    console.log('Installed into', target);
}
