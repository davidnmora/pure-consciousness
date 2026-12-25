// The book as data. Nothing here knows how it will be shown: no positions, colours or islands.
// `data/book.json` and `data/chapters/*.json` come from scripts/extract.py; `data/notes/*.json`
// are written by hand (or by an agent) after reading a chapter. src/model/book.ts joins them.

/** Text with light inline markup. Only these tags ever appear: <em>, <strong>, <sup data-note="3">. */
export type InlineHtml = string;

/** 'intro', '1' .. '34', 'epilogue' */
export type ChapterId = string;

/** The number the study gave a meditator, e.g. '3218'. */
export type PersonId = string;

export interface Quote {
	/** `${person}-${chapter}`, with '-2', '-3' added for later ones in the same chapter. Stable: used as an address. */
	id: string;
	person: PersonId;
	chapter: ChapterId;
	/** Which section of the chapter it is in (index into Chapter.sections; 0 = the opening). */
	section: number;
	/** report = an indented report; epigraph = set above a chapter or section; inline = quoted within a sentence. */
	kind: 'report' | 'epigraph' | 'inline';
	/** Plain text, whole. */
	text: string;
	/** Printed page number, as in the book ('xiii', '1'). */
	page: string;
}

export interface Section {
	title: string;
	/** Index into ChapterText.blocks where it starts. */
	block: number;
}

export interface Chapter {
	id: ChapterId;
	/** 0 for the introduction, 35 for the epilogue: the reading order. */
	order: number;
	title: string;
	sections: Section[];
	page: string;
	pdfPage: number;
	words: number;
}

export interface GlossaryEntry {
	term: string;
	html: InlineHtml;
	/** Chapters whose text uses the term. */
	chapters: ChapterId[];
}

/** data/book.json */
export interface BookFile {
	title: string;
	subtitle: string;
	author: string;
	publisher: string;
	year: number;
	source: string;
	chapters: Chapter[];
	quotes: Quote[];
	glossary: GlossaryEntry[];
	/** Every pair of chapters, a < b by order. */
	links: ChapterLink[];
}

export interface ChapterLink {
	a: ChapterId;
	b: ChapterId;
	/** Meditators quoted or cited in both. */
	people: PersonId[];
	/** Cosine similarity of the chapters' vocabularies (tf-idf), 0..1. */
	words: number;
	/** Times either chapter's text says "chapter N" about the other. */
	mentions: number;
}

export type Block =
	| { type: 'heading'; html: InlineHtml }
	| { type: 'para'; html: InlineHtml }
	/** An indented report, or an epigraph with a person. `quote` is a Quote.id. */
	| { type: 'quote'; html: InlineHtml; quote: string; person: PersonId; epigraph?: boolean }
	/** An epigraph or indented passage from anyone who is not one of the study's meditators. */
	| { type: 'citation'; html: InlineHtml; source?: InlineHtml }
	| { type: 'list'; items: InlineHtml[] }
	/** `image` is a file name in public/figures/ */
	| { type: 'figure'; image: string; caption: InlineHtml };

/** data/chapters/<id>.json */
export interface ChapterText {
	id: ChapterId;
	blocks: Block[];
	notes: { n: number; html: InlineHtml }[];
}

/** data/notes/<id>.json: what a reader of the chapter wrote down. */
export interface ChapterNotes {
	id: ChapterId;
	/** One plain sentence, at most 18 words. */
	essence: string;
	/** Two to four paragraphs. */
	summary: string[];
	/** The chapter's best quotes, best first. `text` is an exact, short extract (at most 20 words) of that quote. */
	highlights: { quote: string; text: string }[];
	/** The argument's own key ideas. */
	ideas: { term: string; gloss: string }[];
	/** The chapters it speaks to most, and how. */
	related: { chapter: ChapterId; why: string }[];
}

/** data/themes.json: chapters gathered by what they are about. Every chapter is in exactly one. */
export interface Theme {
	id: string;
	name: string;
	/** One sentence. */
	about: string;
	chapters: ChapterId[];
}
