// Where the files are. The only module that knows.
import book from '../../data/book.json';
import themes from '../../data/themes.json';
import { Library } from './library';
import type { BookFile, ChapterNotes, ChapterText } from './types';

const notes = import.meta.glob<ChapterNotes>('/data/notes/*.json', { eager: true, import: 'default' });
const texts = import.meta.glob<ChapterText>('/data/chapters/*.json', { import: 'default' });

export function loadLibrary() {
	return new Library(book as unknown as BookFile, themes, Object.values(notes), (id) => {
		const load = texts[`/data/chapters/${id}.json`];
		return load ? load() : Promise.reject(new Error(`no text for ${id}`));
	});
}
