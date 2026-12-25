// The contents: every chapter under its theme, and the voices heard in more than one chapter.
import type { Library } from '../model/library';
import type { Session } from '../session';
import { el } from '../util/dom';

export function createContents(library: Library, session: Session) {
	const close = () => {
		if (!box.classList.contains('in')) return false;
		box.classList.remove('in');
		box.inert = true;
		document.body.classList.remove('listing');
		button.setAttribute('aria-expanded', 'false');
		button.focus({ preventScroll: true });
		return true;
	};
	const button = el('button.contents-button', {
		type: 'button',
		'aria-expanded': 'false',
		onclick: () => {
			if (close()) return;
			box.classList.add('in');
			box.inert = false;
			document.body.classList.add('listing');
			button.setAttribute('aria-expanded', 'true');
		}
	}, 'contents');
	const go = (change: Parameters<Session['go']>[0]) => () => {
		close();
		session.go({ reading: false, quote: null, ...change });
	};
	const many = library.people.filter((p) => p.chapters.length > 1);
	const box = el(
		'section.contents',
		{ 'data-panel': true, role: 'dialog', 'aria-label': 'Contents', inert: true },
		el(
			'div.themes',
			null,
			...library.themes.map((t) =>
				el(
					'section',
					null,
					el('h2', null, t.name),
					el('p', null, t.about),
					el('ul', null, ...t.chapters.map((id) => el('li', null, el('button', { type: 'button', onclick: go({ chapter: id }) }, /^\d+$/.test(id) ? el('small', null, id) : null, library.chapter(id)?.title ?? id))))
				)
			)
		),
		el(
			'div.voices',
			null,
			el('h2', null, 'Voices'),
			el('p', null, `${library.people.length} meditators are quoted, each known only by a number. These ${many.length} return in more than one chapter; follow one through the book.`),
			el('div', null, ...many.map((p) => el('button', { type: 'button', style: `--n:${p.chapters.length}`, title: `${p.chapters.length} chapters`, onclick: go({ voice: p.id, chapter: p.chapters[0] }) }, p.id)))
		),
		el(
			'footer',
			null,
			`${library.about.title}: ${library.about.subtitle}. ${library.about.author}, ${library.about.publisher}, ${library.about.year}. Shown with permission. Chapter summaries were written for this site and are not the author's. `,
			el('a', { href: library.about.source, target: '_blank', rel: 'noopener' }, 'Read the book as a PDF')
		)
	);
	box.addEventListener('click', (e) => {
		if (e.target === box) close();
	});
	return { el: box, button, close };
}
