// The one control: a line from the sky to the deep, and where you are on it.
import type { Drift } from './drift';

export function createCompass(host: HTMLElement, drift: Drift) {
	const el = document.createElement('nav');
	el.className = 'compass';
	el.setAttribute('aria-label', 'Height');
	const stops: [string, number, string][] = [
		['above', 1, 'Rise above the whole lake'],
		['surface', 0, 'Rest on the water'],
		['below', -0.42, 'Sink below the surface']
	];
	const line = document.createElement('span');
	line.className = 'line';
	const dot = document.createElement('span');
	dot.className = 'dot';
	el.append(line);
	for (const [name, level, title] of stops) {
		const b = document.createElement('button');
		b.type = 'button';
		b.style.top = `${(1 - level) * 50}%`;
		b.title = title;
		b.setAttribute('aria-label', title);
		b.innerHTML = `<span>${name}</span>`;
		b.addEventListener('click', () => drift.toLevel(level));
		el.append(b);
	}
	el.append(dot);
	host.append(el);
	return {
		update(level: number) {
			dot.style.transform = `translateY(${((1 - level) * 50).toFixed(2)}cqh)`;
		},
		dispose: () => el.remove()
	};
}
