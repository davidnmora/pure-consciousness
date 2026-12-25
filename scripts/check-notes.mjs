#!/usr/bin/env node
// Checks data/notes/*.json against the book: `node scripts/check-notes.mjs [id ...]`
import { existsSync, readFileSync } from 'node:fs';
const read = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const book = read('book.json');
const quotes = new Map(book.quotes.map((q) => [q.id, q]));
const ids = book.chapters.map((c) => c.id);
const words = (s) => s.trim().split(/\s+/).length;
const flat = (s) => s.replace(/\s+/g, ' ').trim();
let bad = 0;
for (const id of process.argv.slice(2).length ? process.argv.slice(2) : ids) {
	const say = (m) => (bad++, console.log(`${id}: ${m}`));
	if (!existsSync(new URL(`../data/notes/${id}.json`, import.meta.url))) { say('missing'); continue; }
	const n = read(`notes/${id}.json`);
	if (n.id !== id) say(`id is ${n.id}`);
	if (!n.essence || words(n.essence) > 18) say(`essence: ${words(n.essence ?? '')} words`);
	if (!(n.summary?.length >= 2 && n.summary.length <= 4)) say('summary needs 2 to 4 paragraphs');
	for (const p of n.summary ?? []) if (words(p) < 35 || words(p) > 130) say(`summary paragraph of ${words(p)} words`);
	const has = book.quotes.filter((q) => q.chapter === id).length;
	if ((n.highlights?.length ?? 0) < Math.min(5, has)) say(`only ${n.highlights?.length} highlights of ${has} quotes`);
	for (const h of n.highlights ?? []) {
		const q = quotes.get(h.quote);
		if (!q) say(`no quote ${h.quote}`);
		else if (q.chapter !== id) say(`${h.quote} is in chapter ${q.chapter}`);
		else if (!flat(q.text).includes(flat(h.text))) say(`not verbatim: ${h.quote} "${h.text}"`);
		if (words(h.text) > 20) say(`highlight of ${words(h.text)} words: ${h.quote}`);
	}
	if (!(n.ideas?.length >= 2 && n.ideas.length <= 6)) say('ideas: 2 to 6');
	if (!(n.related?.length >= 2 && n.related.length <= 4)) say('related: 2 to 4');
	for (const r of n.related ?? []) if (!ids.includes(r.chapter) || r.chapter === id) say(`related to ${r.chapter}?`);
}
console.log(bad ? `${bad} problems` : 'all good');
process.exit(bad ? 1 : 0);
