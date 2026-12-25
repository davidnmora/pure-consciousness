import '@fontsource/eb-garamond/latin-400.css';
import '@fontsource/eb-garamond/latin-400-italic.css';
import '@fontsource/eb-garamond/latin-500.css';
import '@fontsource/eb-garamond/latin-ext-400.css';
import '@fontsource/eb-garamond/latin-ext-400-italic.css';
import './base.css';
import { loadLibrary } from './model/load';
import { open } from './opening';
import { createPanels } from './panels';
import { Session } from './session';
import type { CreateView } from './views/view';

/** Ways of showing the book. The first is the one you get; `?view=plain` asks for another. */
const VIEWS: Record<string, () => Promise<CreateView>> = {
	lake: async () => (await import('./views/lake')).createLake,
	plain: async () => (await import('./views/plain')).createPlain
};

async function start() {
	const library = loadLibrary();
	const session = new Session(library);
	const host = document.getElementById('view')!;
	const over = document.getElementById('panels')!;
	const asked = new URLSearchParams(location.search).get('view') ?? '';
	const gl = !!document.createElement('canvas').getContext('webgl2');
	const name = asked in VIEWS ? asked : gl ? Object.keys(VIEWS)[0] : 'plain';
	const create = await VIEWS[name]();
	create(host, library, session);
	createPanels(over, library, session);
	if (name === 'lake') open(over, library, session);
	else Object.assign(window, { __ready: true });
}
void start();
