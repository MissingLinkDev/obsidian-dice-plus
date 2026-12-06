// The rules Obsidian's plugin review runs (eslint-plugin-obsidianmd).
import { defineConfig, globalIgnores } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';

export default defineConfig([
    globalIgnores(['node_modules', 'dist', 'esbuild.config.mjs', 'eslint.config.mjs']),
    ...obsidianmd.configs.recommended,
    { languageOptions: { parserOptions: { project: './tsconfig.json', tsconfigRootDir: import.meta.dirname } } },
]);
