import { defineConfig } from 'vite';
import { saveJson } from './src/dev/vite-plugin-save';

// GitHub Pages serves docs/ on main, at /pure-consciousness/. For a domain of its own, build with
// SITE_BASE=/ instead.
export default defineConfig(({ command }) => ({
	base: process.env.SITE_BASE ?? (command === 'build' ? '/pure-consciousness/' : '/'),
	plugins: [saveJson()],
	build: { outDir: 'docs', emptyOutDir: true, chunkSizeWarningLimit: 1500 }
}));
