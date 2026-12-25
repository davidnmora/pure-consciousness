// The whole book, joined up and indexed. Views ask this for everything and never read the files.
import type { BookFile, Chapter, ChapterId, ChapterLink, ChapterNotes, ChapterText, GlossaryEntry, PersonId, Quote, Theme } from './types';

export interface Person {
	id: PersonId;
	/** Everything of theirs in the book, in reading order. */
	quotes: Quote[];
	/** The chapters they speak in, in reading order. */
	chapters: ChapterId[];
}

export interface Relation {
	chapter: Chapter;
	/** 0..1, against the strongest pair in the book. */
	strength: number;
	/** Meditators the two chapters share. */
	people: PersonId[];
	/** In words, when a reader wrote it down. */
	why?: string;
}

export class Library {
	readonly chapters: Chapter[];
	readonly quotes: Quote[];
	readonly people: Person[];
	readonly themes: Theme[];
	readonly links: (ChapterLink & { strength: number })[];
	readonly glossary: GlossaryEntry[];
	readonly about: Pick<BookFile, 'title' | 'subtitle' | 'author' | 'publisher' | 'year' | 'source'>;

	private byChapter = new Map<ChapterId, Chapter>();
	private byQuote = new Map<string, Quote>();
	private byPerson = new Map<PersonId, Person>();
	private quotesIn = new Map<ChapterId, Quote[]>();
	private themeOf = new Map<ChapterId, Theme>();
	private notes: Map<ChapterId, ChapterNotes>;
	private texts = new Map<ChapterId, Promise<ChapterText>>();

	constructor(book: BookFile, themes: Theme[], notes: ChapterNotes[], private loadText: (id: ChapterId) => Promise<ChapterText>) {
		this.about = book;
		this.chapters = [...book.chapters].sort((a, b) => a.order - b.order);
		this.quotes = book.quotes;
		this.themes = themes;
		this.glossary = book.glossary;
		this.notes = new Map(notes.map((n) => [n.id, n]));
		for (const c of this.chapters) {
			this.byChapter.set(c.id, c);
			this.quotesIn.set(c.id, []);
		}
		for (const t of themes) for (const c of t.chapters) this.themeOf.set(c, t);
		for (const q of book.quotes) {
			this.byQuote.set(q.id, q);
			this.quotesIn.get(q.chapter)?.push(q);
			let p = this.byPerson.get(q.person);
			if (!p) this.byPerson.set(q.person, (p = { id: q.person, quotes: [], chapters: [] }));
			p.quotes.push(q);
			if (!p.chapters.includes(q.chapter)) p.chapters.push(q.chapter);
		}
		this.people = [...this.byPerson.values()].sort(
			(a, b) => b.chapters.length - a.chapters.length || b.quotes.length - a.quotes.length || Number(a.id) - Number(b.id)
		);
		const raw = book.links.map((l) => l.people.length / 6 + l.words + l.mentions * 0.15);
		const most = Math.max(1e-6, ...raw);
		this.links = book.links.map((l, i) => ({ ...l, strength: raw[i] / most }));
	}

	chapter(id: ChapterId) {
		return this.byChapter.get(id);
	}
	quote(id: string) {
		return this.byQuote.get(id);
	}
	person(id: PersonId) {
		return this.byPerson.get(id);
	}
	theme(id: ChapterId) {
		return this.themeOf.get(id);
	}
	/** Its title, without the 'Introduction:' that `label` already says. */
	title(id: ChapterId) {
		return (this.byChapter.get(id)?.title ?? id).replace(/^(Introduction|Epilogue): /, '');
	}
	/** 'Chapter 3', 'Introduction', 'Epilogue' */
	label(id: ChapterId) {
		return id === 'intro' ? 'Introduction' : id === 'epilogue' ? 'Epilogue' : `Chapter ${id}`;
	}
	notesOn(id: ChapterId) {
		return this.notes.get(id);
	}

	/** A chapter's quotes, the best first. */
	quotesOf(id: ChapterId): Quote[] {
		const all = this.quotesIn.get(id) ?? [];
		const best = new Map((this.notes.get(id)?.highlights ?? []).map((h, i) => [h.quote, i]));
		return [...all].sort((a, b) => (best.get(a.id) ?? 99) - (best.get(b.id) ?? 99));
	}

	/** The few words that carry a quote: the chosen extract, or its first sentences up to `most` words. */
	short(quote: Quote, most = 26): string {
		const chosen = this.notes.get(quote.chapter)?.highlights.find((h) => h.quote === quote.id);
		if (chosen) return chosen.text;
		const text = quote.text.replace(/^(\[…\]|…)\s*/, '').replace(/\s*\[…\]$/, '').replace(/\s*\n+\s*/g, ' ');
		const words = text.split(/\s+/);
		if (words.length <= most) return text;
		let out = '';
		for (const sentence of text.match(/[^.!?]+(?:[.!?]+[”"’)]*|$)\s*/g) ?? []) {
			if ((out + sentence).trim().split(/\s+/).length > most) break;
			out += sentence;
		}
		return out.trim() || `${words.slice(0, most).join(' ').replace(/[,;:–—-]+$/, '')} …`;
	}

	/** Its nearest chapters: those a reader named first, then by shared voices and vocabulary. */
	related(id: ChapterId, most = 5): Relation[] {
		const named = new Map((this.notes.get(id)?.related ?? []).map((r) => [r.chapter, r.why]));
		return this.links
			.filter((l) => l.a === id || l.b === id)
			.map((l) => {
				const other = l.a === id ? l.b : l.a;
				return { chapter: this.byChapter.get(other)!, strength: l.strength, people: l.people, why: named.get(other) };
			})
			.sort((a, b) => Number(!!b.why) - Number(!!a.why) || b.strength - a.strength)
			.slice(0, most);
	}

	/** The full text. Fetched once, when first asked for. */
	text(id: ChapterId): Promise<ChapterText> {
		let t = this.texts.get(id);
		if (!t) this.texts.set(id, (t = this.loadText(id)));
		return t;
	}
}
