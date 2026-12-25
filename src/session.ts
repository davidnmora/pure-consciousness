// What the visitor is attending to, whatever view they are in. Views and panels change it through
// `go` and listen for changes; none of them talk to each other. It lives in the address bar, so
// any moment can be linked to:
//
//   #/3            at chapter 3            #/3/read       with its text open
//   #/quote/2417-1 holding one quote       #/voice/3218   following one meditator
import type { Library } from './model/library';
import type { ChapterId, PersonId } from './model/types';

export interface Attention {
	/** Where we are. */
	chapter: ChapterId | null;
	/** Is that chapter's text open? */
	reading: boolean;
	/** The quote being held. */
	quote: string | null;
	/** The meditator being followed. */
	voice: PersonId | null;
}

type Listener = (now: Attention, before: Attention, travel: boolean) => void;

export class Session {
	now: Attention = { chapter: null, reading: false, quote: null, voice: null };
	private listeners = new Set<Listener>();

	constructor(private library: Library) {
		this.now = this.parse(location.hash);
		addEventListener('hashchange', () => {
			if (location.hash !== this.address(this.now)) this.set(this.parse(location.hash), true, false);
		});
	}

	on(fn: Listener) {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}

	/** Change some of it. `travel` asks the view to take us there (false: we just drifted there). */
	go(change: Partial<Attention>, travel = true) {
		const next = { ...this.now, ...change };
		if (change.quote) next.chapter = this.library.quote(change.quote)?.chapter ?? next.chapter;
		if (change.chapter !== undefined && change.quote === undefined && change.chapter !== this.now.chapter) next.quote = null;
		if (next.chapter !== this.now.chapter && change.reading === undefined) next.reading = false;
		this.set(next, travel, true);
	}

	private set(next: Attention, travel: boolean, write: boolean) {
		const before = this.now;
		const same = (Object.keys(next) as (keyof Attention)[]).every((k) => next[k] === before[k]);
		if (same && !travel) return;
		this.now = next;
		if (write) {
			const address = this.address(next);
			// Drifting about should not fill the back button with places.
			if (address !== location.hash) history[travel ? 'pushState' : 'replaceState'](null, '', address || location.pathname + location.search);
		}
		for (const fn of this.listeners) fn(next, before, travel);
	}

	private address(a: Attention) {
		if (a.reading && a.chapter) return `#/${a.chapter}/read`;
		if (a.quote) return `#/quote/${a.quote}`;
		if (a.voice) return `#/voice/${a.voice}`;
		return a.chapter ? `#/${a.chapter}` : '';
	}

	private parse(hash: string): Attention {
		const [a, b] = hash.replace(/^#\/?/, '').split('/');
		const none: Attention = { chapter: null, reading: false, quote: null, voice: null };
		if (a === 'quote' && this.library.quote(b)) return { ...none, quote: b, chapter: this.library.quote(b)!.chapter };
		if (a === 'voice' && this.library.person(b)) return { ...none, voice: b, chapter: this.library.person(b)!.chapters[0] };
		if (this.library.chapter(a)) return { ...none, chapter: a, reading: b === 'read' };
		return none;
	}
}
