// The words on the water: extracts hanging in the air about each island, and names over the map.
// They surface, stay a while and go again, like thoughts; there are always more waiting than are
// showing. Real DOM, so they can be read aloud, selected and tabbed to. Per frame only transforms
// and opacities are written.
import * as THREE from 'three';
import type { Library } from '../../model/library';
import type { Quote } from '../../model/types';
import type { Session } from '../../session';
import { createRandom } from '../../util/random';
import { smoothstep, type Vec3 } from '../../util/vec';
import type { Drift } from './drift';
import type { Island, Layout } from './layout';

interface Word {
	kind: 'quote' | 'name' | 'region';
	at: Vec3;
	island?: Island;
	quote?: Quote;
	/** Lower comes first. */
	rank: number;
	el: HTMLElement | null;
	width: number;
	height: number;
	shown: boolean;
	/** When it last came or went, in seconds. */
	since: number;
	held: boolean;
	/** How far a name has moved up or down to make room for its neighbours. */
	nudge: number;
	/** Where a quote on the map has found open water, from its island. */
	aside: [number, number];
	// this frame
	sx: number;
	sy: number;
	scale: number;
	fade: number;
}

/** Seconds a quote stays, and stays away. */
const STAY = 26;
const AWAY = 14;

export class Words {
	private all: Word[] = [];
	private clock = 0;
	private lastPick = -1;
	private v = new THREE.Vector3();
	private reading = false;
	private voiced = false;
	private mapped = false;

	constructor(private host: HTMLElement, private library: Library, private session: Session, layout: Layout, private onHover: (quote: Quote | null) => void) {
		const random = createRandom(5);
		const word = (w: Pick<Word, 'kind' | 'at' | 'island' | 'quote' | 'rank'>): Word => ({
			...w, el: null, width: 0, height: 0, shown: false, since: -99, held: false, nudge: 0, aside: [0, 0], sx: 0, sy: 0, scale: 1, fade: 0
		});
		for (const island of layout.islands) {
			this.all.push(word({ kind: 'name', at: [island.x, 0, island.z], island, rank: island.chapter.order }));
			// The two chapters nobody is quoted in gather the best line of every other: the parts of the elephant.
			const own = library.quotesOf(island.chapter.id);
			const quotes = own.length ? own : library.chapters.flatMap((c) => library.quotesOf(c.id).slice(island.chapter.order === 34 ? 0 : 1, island.chapter.order === 34 ? 1 : 2));
			quotes.forEach((quote, k) => {
				const a = k * 2.39996 + island.x;
				const r = island.radius * random.range(0.55, 1.25);
				this.all.push(word({ kind: 'quote', at: [island.x + Math.cos(a) * r, random.range(2.4, 11), island.z + Math.sin(a) * r], island, quote, rank: k }));
			});
		}
		for (const theme of library.themes) {
			const mine = layout.islands.filter((i) => i.theme === theme);
			if (mine.length < 2) continue;
			const el = document.createElement('div');
			el.className = 'word region';
			el.textContent = theme.name;
			const w = word({ kind: 'region', at: [mine.reduce((s, i) => s + i.x, 0) / mine.length, 0, Math.min(...mine.map((i) => i.z)) - 46], rank: 0 });
			w.el = el;
			host.append(el);
			this.all.push(w);
		}
	}

	update(dt: number, drift: Drift) {
		this.clock += dt;
		const { camera } = drift;
		const [W, H] = [this.host.clientWidth, this.host.clientHeight];
		const small = W < 700;
		const high = drift.height;
		const below = smoothstep(0, -0.05, drift.level);
		const { now } = this.session;
		this.reading = now.reading || !!now.quote;
		this.voiced = !!now.voice;
		const here = this.all.find((w) => w.kind === 'name' && w.island!.chapter.id === now.chapter)?.island;
		const quiet = (1 - below) * (this.reading ? 0 : 1);
		for (const w of this.all) {
			const v = this.v.set(...w.at);
			// The voice we follow speaks from the middle of the island, where we will look for it.
			if (w.kind === 'quote' && now.voice && high < 0.5 && w.quote!.person === now.voice) v.set(w.island!.x, 9 + w.island!.style.height * 0.5, w.island!.z);
			const d = v.distanceTo(camera.position);
			if (w.kind === 'name' && high < 0.5) v.y = 5 + w.island!.style.height + Math.min(12, d * 0.05);
			v.project(camera);
			w.sx = (v.x * 0.5 + 0.5) * W;
			w.sy = (0.5 - v.y * 0.5) * H;
			const ahead = v.z < 1 && Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.2;
			if (!ahead || quiet < 0.01) w.fade = 0;
			else if (w.kind === 'region') w.fade = smoothstep(0.62, 0.9, drift.level) * 0.8;
			else if (w.kind === 'name') {
				w.scale = 1;
				const near = smoothstep(16, 48, d) * smoothstep(210, 110, d);
				// Say nothing over the island we are at, nor of what is hidden behind it.
				const hidden = here && (w.island === here || this.behind(w.island!, here, camera.position));
				w.fade = Math.max(hidden ? 0 : near * (1 - high) * 0.9, smoothstep(0.35, 0.6, drift.level));
				w.sy += high * 12 + w.nudge * smoothstep(0.35, 0.6, drift.level);
			} else {
				w.scale = high > 0.5 ? 1 : Math.min(1.12, Math.max(0.66, 27 / d));
				const mine = !now.voice || w.quote!.person === now.voice;
				// (a borrowed quote shows on the map only where it belongs)
				const map = smoothstep(0.5, 0.7, drift.level) * ((w.rank < 3 || now.voice) && w.quote!.chapter === w.island!.chapter.id ? 1 : 0);
				w.fade = Math.max(smoothstep(62, 38, d) * (1 - high), map) * (mine ? 1 : 0);
				if (map > 0) {
					w.sx += w.aside[0];
					w.sy += w.aside[1];
				}
			}
			w.fade *= quiet;
		}
		if (this.clock - this.lastPick > 0.35) {
			this.lastPick = this.clock;
			this.mapped = high > 0.5;
			this.pick(W, H, small, high);
		}
		for (const w of this.all) {
			if (!w.el) continue;
			const on = w.kind === 'region' ? w.fade > 0.01 : w.shown;
			if (w.kind !== 'region' && !on && this.clock - w.since > 2.4) {
				w.el.remove();
				w.el = null;
				continue;
			}
			w.el.style.opacity = w.fade.toFixed(3);
			w.el.style.visibility = w.fade < 0.02 ? 'hidden' : 'visible';
			w.el.style.transform = `translate(${w.sx.toFixed(1)}px, ${w.sy.toFixed(1)}px) translate(-50%, ${w.kind === 'quote' ? '-50%' : '0'}) scale(${w.scale.toFixed(3)})`;
		}
	}

	private behind(far: Island, near: Island, eye: THREE.Vector3) {
		const [fx, fz, nx, nz] = [far.x - eye.x, far.z - eye.z, near.x - eye.x, near.z - eye.z];
		const [f, n] = [Math.hypot(fx, fz), Math.hypot(nx, nz)];
		return f > n && (fx * nx + fz * nz) / (f * n) > Math.cos(Math.atan(near.radius / n) * 0.9);
	}

	/** Choose what shows: the best few that do not lie over one another. */
	private pick(W: number, H: number, small: boolean, high: number) {
		const map = high > 0.5;
		const room = small ? (map ? 2 : 3) : 7;
		const taken: [number, number, number, number][] = [
			[0, 0, small ? W : 130, small ? 48 : 62],
			[W - (small ? 34 : 56), H / 2 - 105, W, H / 2 + 105]
		];
		// Leave room for what is laid over the view: the name of the place, the voice being followed.
		if (!map) taken.push([W / 2 - (small ? W / 2 : 250), H - (small ? 190 : 235), W / 2 + (small ? W / 2 : 250), H]);
		if (this.voiced) taken.push(small ? [0, 0, W, H * 0.24] : [0, 0, 285, H * 0.72]);
		const free = (w: Word, width: number, height: number, top: number) => {
			const pad = w.kind === 'name' ? 1 : small ? 6 : 14;
			const box: [number, number, number, number] = [w.sx - width / 2 - pad, top - pad / 2, w.sx + width / 2 + pad, top + height + pad / 2];
			if (w.kind === 'quote' && (box[0] < 0 || box[2] > W || box[3] > H - 20)) return false;
			if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) return false;
			taken.push(box);
			return true;
		};
		const names = this.all.filter((w) => w.kind === 'name' && w.fade > 0.05).sort((a, b) => b.fade - a.fade || a.rank - b.rank);
		for (const w of this.all) {
			if (w.kind !== 'region' || w.fade < 0.05) continue;
			w.width ||= w.el!.offsetWidth;
			taken.push([w.sx - w.width / 2, w.sy, w.sx + w.width / 2, w.sy + 24]);
		}
		for (const w of names) {
			if (!w.width) this.measure(w);
			const [width, height] = [w.width || (small ? 60 : 90), w.height || 18];
			// On the map a name may sit a little above or below its place; where it already is comes first.
			const base = w.sy - (high > 0.5 ? w.nudge : 0);
			const places = high > 0.5 ? [w.nudge, 0, -30 - height * 0.5, 16, -48 - height * 0.5, 32] : [0];
			const found = places.find((n) => free(w, width, height, base + n));
			if (found !== undefined && high > 0.5) w.nudge = found;
			this.show(w, found !== undefined);
		}
		let count = 0;
		const age = (w: Word) => this.clock - w.since;
		const score = (w: Word) => {
			const centre = Math.hypot((w.sx - W / 2) / W, (w.sy - H * 0.45) / H);
			// What is showing stays until its time is up, then makes way.
			const turn = w.shown ? (age(w) < STAY || w.held ? -40 : 30) : age(w) < AWAY ? 25 : 0;
			return turn + w.rank * 0.35 + centre * 14 - w.fade * 8;
		};
		const quotes = this.all.filter((w) => w.kind === 'quote' && (w.fade > 0.12 || w.shown));
		const scored = quotes.map((w) => ({ w, s: score(w) })).sort((a, b) => a.s - b.s);
		for (const { w } of scored) {
			const width = (w.width || (small ? 200 : 250)) * w.scale;
			const height = (w.height || 90) * w.scale;
			const stays = w.fade > 0.12 && count < room && (w.held || !w.shown || age(w) < STAY + 6 || quotes.length <= room);
			const may = stays && (map ? this.settle(w, width, height, W, H, free) : free(w, width, height, w.sy - height / 2));
			if (may) count++;
			this.show(w, may);
		}
	}

	/** On the map: find a quote some open water near its island, on the outer side if there is any. */
	private settle(w: Word, width: number, height: number, W: number, H: number, free: (w: Word, width: number, height: number, top: number) => boolean) {
		const [x, y] = [w.sx - w.aside[0], w.sy - w.aside[1]];
		const [ax, ay] = w.aside;
		const out = Math.atan2(y - H / 2, x - W / 2);
		const spots: [number, number][] = w.shown ? [[ax, ay]] : [];
		if (!w.shown) for (const r of [0.75, 1.1, 1.5]) for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) spots.push([Math.cos(out + turn) * (width * 0.6 + 20) * r, Math.sin(out + turn) * (height * 0.7 + 30) * r]);
		for (const [dx, dy] of spots) {
			w.sx = x + dx;
			w.sy = y + dy;
			if (free(w, width, height, w.sy - height / 2)) {
				w.aside = [dx, dy];
				return true;
			}
		}
		w.sx = x + ax;
		w.sy = y + ay;
		return false;
	}

	private show(w: Word, on: boolean) {
		if (w.shown === on) return;
		if (!on && w.held) return;
		// Let one finish leaving before it comes back.
		if (on && w.el && w.kind === 'quote') return;
		w.shown = on;
		w.since = this.clock;
		if (on && !w.el) {
			this.measure(w);
		}
		w.el?.classList.toggle('in', on);
	}

	private measure(w: Word) {
		w.el = this.make(w);
		w.el.style.visibility = 'hidden';
		this.host.append(w.el);
		w.width = w.el.offsetWidth;
		w.height = w.el.offsetHeight;
	}

	private make(w: Word): HTMLElement {
		const el = document.createElement('button');
		el.type = 'button';
		if (w.kind === 'name') {
			const { chapter } = w.island!;
			el.className = 'word name';
			// 'Nondual Being: Unity' is 'Nondual Being' from afar.
			el.textContent = this.library.title(chapter.id).split(':')[0];
			el.addEventListener('click', () => this.session.go({ chapter: chapter.id, reading: false, quote: null }));
			return el;
		}
		const quote = w.quote!;
		el.className = 'word quote';
		el.dataset.quote = quote.id;
		const text = document.createElement('span');
		this.library.short(quote, this.mapped ? 14 : 26).split(/\s+/).forEach((part, i) => {
			const s = document.createElement('i');
			s.textContent = part;
			s.style.transitionDelay = `${(i * 0.055).toFixed(2)}s`;
			text.append(s, ' ');
		});
		const who = document.createElement('small');
		who.textContent = quote.person;
		const where = document.createElement('em');
		where.textContent = ` ${this.library.chapter(quote.chapter)!.title.split(':')[0]}`;
		who.append(where);
		el.append(text, who);
		const hold = (on: boolean) => {
			w.held = on;
			this.onHover(on ? quote : null);
		};
		el.addEventListener('pointerenter', () => hold(true));
		el.addEventListener('pointerleave', () => hold(false));
		el.addEventListener('focus', () => hold(true));
		el.addEventListener('blur', () => hold(false));
		el.addEventListener('click', () => {
			hold(false);
			this.session.go({ quote: quote.id }, false);
		});
		return el;
	}
}
