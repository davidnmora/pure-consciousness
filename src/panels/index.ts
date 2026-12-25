// What is laid over any view: the place we have come to, a quote held close, a chapter's text, a
// voice being followed, and the contents. They follow the session, and know nothing of lakes.
import type { Library } from '../model/library';
import type { ChapterId } from '../model/types';
import type { Session } from '../session';
import { el } from '../util/dom';
import { site } from '../util/url';
import { createContents } from './contents';
import { createReader } from './reader';
import './panels.css';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function createPanels(host: HTMLElement, library: Library, session: Session) {
	const place = el('header.place', { 'aria-live': 'polite' });
	const held = el('section.held', { 'data-panel': true, role: 'dialog', 'aria-label': 'A quote' });
	const following = el('aside.following', { 'aria-label': 'A voice' });
	const reader = createReader(library, session);
	const contents = createContents(library, session);
	host.append(place, following, held, reader.el, contents.button, contents.el);

	/** Swap what an element holds, letting the old go before the new comes. */
	const timers = new WeakMap<HTMLElement, number>();
	const swap = (box: HTMLElement, make: (() => Node[]) | null, wait = 500) => {
		clearTimeout(timers.get(box));
		const was = box.classList.contains('in');
		box.classList.remove('in');
		timers.set(
			box,
			window.setTimeout(
				() => {
					box.replaceChildren(...(make?.() ?? []));
					if (!make) return;
					void box.offsetWidth;
					box.classList.add('in');
					box.querySelector<HTMLElement>('[autofocus]')?.focus({ preventScroll: true });
				},
				was ? wait : 30
			)
		);
	};

	const showPlace = (id: ChapterId | null) => {
		const chapter = id ? library.chapter(id) : null;
		swap(
			place,
			chapter
				? () => [
						el('p.nth', null, library.label(chapter.id)),
						el('h1', null, library.title(chapter.id)),
						el('p.essence', null, library.notesOn(chapter.id)?.essence ?? ''),
						el('button.open', { type: 'button', onclick: () => session.go({ reading: true, quote: null }, false) }, 'read')
					]
				: null,
			900
		);
	};

	const showQuote = (id: string | null) => {
		const quote = id ? library.quote(id) : null;
		if (!quote) return swap(held, null);
		const person = library.person(quote.person)!;
		const chapter = library.chapter(quote.chapter)!;
		const at = person.quotes.indexOf(quote);
		const others = person.quotes.length - 1;
		swap(held, () => {
			const long = quote.text.split(/\s+/).length;
			const text = el(long > 150 ? 'blockquote.long' : long > 60 ? 'blockquote.middling' : 'blockquote', { tabindex: '-1', autofocus: true }, quote.text);
			const next = person.quotes[(at + 1) % person.quotes.length];
			return [
				text,
				el(
					'footer',
					null,
					el('span', null, `Meditator ${person.id}`),
					el('button', { type: 'button', onclick: () => session.go({ chapter: chapter.id, reading: true, quote: null }, false) }, library.label(chapter.id) + (quote.page ? `, page ${quote.page}` : '')),
					others > 0 && el('button', { type: 'button', onclick: () => session.go({ quote: next.id, voice: person.id }) }, `${plural(others, 'other')} from this voice →`)
				),
				el('button.close', { type: 'button', 'aria-label': 'Let it go', title: 'Let it go', onclick: () => session.go({ quote: null }, false) }, '×')
			];
		});
	};

	const showVoice = (id: string | null) => {
		const person = id ? library.person(id) : null;
		if (!person) return swap(following, null);
		swap(following, () => [
			el('p', null, el('b', null, `Meditator ${person.id}`), ` ${plural(person.quotes.length, 'moment')} in ${plural(person.chapters.length, 'chapter')}`),
			el(
				'ol',
				null,
				...person.quotes.map((q) =>
					el('li', { 'data-quote': q.id }, el('button', { type: 'button', onclick: () => session.go({ quote: q.id }) }, el('em', null, library.title(q.chapter)), el('span', null, library.short(q, 14))))
				)
			),
			el('button.close', { type: 'button', 'aria-label': 'Stop following', title: 'Stop following', onclick: () => session.go({ voice: null }, false) }, '×')
		]);
	};
	const mark = () => {
		for (const li of following.querySelectorAll<HTMLElement>('li')) li.classList.toggle('now', li.dataset.quote === session.now.quote);
	};

	session.on((now, before) => {
		if (now.chapter !== before.chapter) showPlace(now.chapter);
		if (now.quote !== before.quote) showQuote(now.quote);
		if (now.voice !== before.voice) showVoice(now.voice);
		mark();
		classes();
	});
	const classes = () => {
		document.body.classList.toggle('holding', !!session.now.quote);
		document.body.classList.toggle('reading', session.now.reading);
		document.body.classList.toggle('voiced', !!session.now.voice);
	};
	addEventListener('keydown', (e) => {
		if (e.key !== 'Escape') return;
		if (contents.close()) return;
		const { reading, quote, voice } = session.now;
		if (reading) session.go({ reading: false }, false);
		else if (quote) session.go({ quote: null }, false);
		else if (voice) session.go({ voice: null }, false);
	});

	classes();
	if (session.now.chapter) showPlace(session.now.chapter);
	if (session.now.quote) showQuote(session.now.quote);
	if (session.now.voice) showVoice(session.now.voice);
	return { figure: (name: string) => site(`figures/${name}`) };
}
