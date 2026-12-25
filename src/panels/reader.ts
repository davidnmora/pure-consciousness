// A chapter on one long sheet: what it finds, a summary, its neighbours, then the text itself.
import type { Library } from '../model/library';
import type { Block, Chapter, ChapterId, ChapterText } from '../model/types';
import type { Session } from '../session';
import { el } from '../util/dom';
import { site } from '../util/url';

/** Other people's images: not ours to republish, so only their captions are shown. (Git ignores the files.) */
const WITHHELD = ['figure-11-1.jpg', 'figure-21-1.jpg'];

export function createReader(library: Library, session: Session) {
	const sheet = el('article.sheet', { tabindex: '-1' });
	const box = el('section.reader', { 'data-panel': true, role: 'dialog', 'aria-label': 'Chapter', inert: true }, sheet);
	box.addEventListener('click', (e) => {
		if (e.target === box) session.go({ reading: false }, false);
	});
	let showing: ChapterId | null = null;
	/** The quote we came from, to open the page at. */
	let from: string | null = null;

	const block = (b: Block): HTMLElement => {
		switch (b.type) {
			case 'heading':
				return el('h3', { html: b.html });
			case 'para':
				return el('p', { html: b.html });
			case 'list':
				return el('ul', null, ...b.items.map((html) => el('li', { html })));
			case 'citation':
				return el('blockquote.citation', null, el('div', { html: b.html }), b.source && el('cite', { html: b.source }));
			case 'figure':
				return el(
					'figure',
					null,
					WITHHELD.includes(b.image)
						? el('p', null, el('a', { href: library.about.source, target: '_blank', rel: 'noopener' }, 'See this figure in the PDF'))
						: el('img', { src: site(`figures/${b.image}`), alt: '', loading: 'lazy' }),
					el('figcaption', { html: b.caption })
				);
			case 'quote': {
				const many = (library.person(b.person)?.chapters.length ?? 1) > 1;
				return el(
					b.epigraph ? 'blockquote.report.epigraph' : 'blockquote.report',
					{ 'data-quote': b.quote },
					el('div', { html: b.html }),
					el('button', { type: 'button', class: many ? 'many' : '', title: many ? 'Follow this voice through the book' : 'This voice', onclick: () => session.go({ voice: b.person, quote: b.quote, reading: false }) }, b.person)
				);
			}
		}
	};

	const text = (t: ChapterText) => {
		const notes = t.notes.length
			? el('section.notes', null, el('h3', null, 'Notes'), ...t.notes.map((n) => el('p', { id: `note-${n.n}` }, n.n ? el('b', null, `${n.n} `) : null, el('span', { html: n.html }))))
			: null;
		const body = el('section.text', null, ...t.blocks.map(block), notes);
		body.addEventListener('click', (e) => {
			const sup = (e.target as Element).closest<HTMLElement>('sup[data-note]');
			if (sup) notes?.querySelector(`#note-${sup.dataset.note}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
		});
		return body;
	};

	const page = (chapter: Chapter) => {
		const notes = library.notesOn(chapter.id);
		const all = library.chapters;
		const waiting = el('section.text', null, el('p.waiting', null, '…'));
		const jump = (n: number) => sheet.querySelectorAll('.text > h3')[n]?.scrollIntoView({ behavior: 'smooth' });
		const heads = chapter.sections.filter((s) => s.title);
		sheet.replaceChildren(
			el('button.close', { type: 'button', 'aria-label': 'Back to the water', title: 'Back to the water', onclick: () => session.go({ reading: false }, false) }, '×'),
			el('header', null, el('p.nth', null, library.label(chapter.id)), el('h2', null, library.title(chapter.id)), notes && el('p.essence', null, notes.essence)),
			...(notes ? [el('section.summary', null, ...notes.summary.map((p) => el('p', null, p)))] : []),
			...(notes?.ideas.length ? [el('section.ideas', null, el('dl', null, ...notes.ideas.flatMap((i) => [el('dt', null, i.term), el('dd', null, i.gloss)])))] : []),
			el(
				'nav.near',
				{ 'aria-label': 'Nearby chapters' },
				...library.related(chapter.id, 4).map((r) =>
					el(
						'button',
						{ type: 'button', onclick: () => session.go({ chapter: r.chapter.id, reading: false }) },
						el('em', null, library.title(r.chapter.id)),
						el('span', null, r.why ?? `${r.people.length} shared voice${r.people.length === 1 ? '' : 's'}`)
					)
				)
			),
			el('hr'),
			heads.length > 1 ? el('nav.sections', { 'aria-label': 'Sections' }, ...heads.map((s, i) => el('button', { type: 'button', onclick: () => jump(i) }, s.title))) : '',
			waiting,
			el(
				'footer',
				null,
				el('p', null, `From ${library.about.title} by ${library.about.author} (${library.about.publisher}, ${library.about.year}), pages ${chapter.page} on. The summary above is not the author's. `, el('a', { href: `${library.about.source}#page=${chapter.pdfPage}`, target: '_blank', rel: 'noopener' }, 'The book as a PDF')),
				all[chapter.order + 1] && el('button.next', { type: 'button', onclick: () => session.go({ chapter: all[chapter.order + 1].id, reading: false }) }, `${library.title(all[chapter.order + 1].id)} →`)
			)
		);
		box.scrollTop = 0;
		library.text(chapter.id).then(
			(t) => {
				if (showing !== chapter.id) return;
				const body = text(t);
				waiting.replaceWith(body);
				if (from) body.querySelector(`[data-quote="${from}"]`)?.scrollIntoView({ block: 'center' });
			},
			() => waiting.replaceChildren(el('p', null, 'The text could not be loaded.'))
		);
	};

	const update = (id: ChapterId | null) => {
		const chapter = id ? library.chapter(id) : null;
		box.classList.toggle('in', !!chapter);
		box.inert = !chapter;
		if (!chapter) return;
		if (showing !== chapter.id || from) {
			showing = chapter.id;
			page(chapter);
		}
		sheet.focus({ preventScroll: true });
	};
	session.on((now, before) => {
		if (now.reading === before.reading && now.chapter === before.chapter) return;
		from = now.reading ? before.quote : null;
		update(now.reading ? now.chapter : null);
	});
	if (session.now.reading) update(session.now.chapter);
	return { el: box };
}
