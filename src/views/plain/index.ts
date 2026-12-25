// The plainest view: every chapter and its best lines, as a page. For when there is no WebGL, and
// as the smallest example of what a view is.
import { el } from '../../util/dom';
import type { CreateView } from '../view';
import './plain.css';

export const createPlain: CreateView = (host, library, session) => {
	host.classList.add('plain');
	const page = el(
		'main',
		{ 'data-panel': true },
		...library.themes.map((theme) =>
			el(
				'section',
				null,
				el('h2', null, theme.name),
				...theme.chapters.map((id) =>
					el(
						'article',
						null,
						el('h3', null, el('button', { type: 'button', onclick: () => session.go({ chapter: id, reading: true, quote: null }) }, library.chapter(id)!.title)),
						el('p', null, library.notesOn(id)?.essence ?? ''),
						...library.quotesOf(id).slice(0, 4).map((q) => el('button.line', { type: 'button', onclick: () => session.go({ quote: q.id }) }, library.short(q), el('small', null, ` ${q.person}`)))
					)
				)
			)
		)
	);
	host.append(page);
	return {
		dispose() {
			host.replaceChildren();
			host.classList.remove('plain');
		}
	};
};
