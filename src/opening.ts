// The first moments: a blank sheet, a few words, and then the lake is simply there.
import type { Library } from './model/library';
import type { Session } from './session';
import { el } from './util/dom';

export function open(host: HTMLElement, library: Library, session: Session) {
	if (session.now.chapter || new URLSearchParams(location.search).has('shot')) return;
	const touch = matchMedia('(pointer: coarse)').matches;
	const box = el(
		'section.prologue',
		null,
		el('h1', null, library.about.title),
		el('p.by', null, `${library.quotes.length} moments of pure consciousness, gathered by ${library.about.author}`),
		el('p.how', null, touch ? 'drag to look · tap to drift · pinch to rise or sink' : 'drag to look · click to drift · scroll to rise or sink')
	);
	host.append(box);
	document.body.classList.add('opening');
	const beats = [...box.children].map((c, i) => setTimeout(() => c.classList.add('in'), 500 + i * 1700));
	const end = () => {
		beats.forEach(clearTimeout);
		clearTimeout(over);
		for (const type of ['pointerdown', 'wheel', 'keydown']) removeEventListener(type, end);
		box.classList.add('out');
		document.body.classList.remove('opening');
		setTimeout(() => box.remove(), 2600);
	};
	const over = setTimeout(end, 13000);
	setTimeout(() => {
		for (const type of ['pointerdown', 'wheel', 'keydown']) addEventListener(type, end, { passive: true });
	}, 600);
}
