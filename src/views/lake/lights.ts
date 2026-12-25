// Below the water every meditator in the book is a light, hanging among the chapters they speak
// in, and threads run between chapters that share voices and ideas. No words down there.
import type { Library, Person } from '../../model/library';
import { createRandom } from '../../util/random';
import type { RGB, Vec3 } from '../../util/vec';
import type { Island, Layout } from './layout';
import { LIGHT_STRIDE } from './paint/painter';
import type { Ridge } from './ground';

const GOLD: RGB = [1, 0.84, 0.5];
const PALE: RGB = [0.72, 0.9, 0.95];
const ROSE: RGB = [1, 0.68, 0.62];

export interface Voice {
	person: Person;
	at: Vec3;
}

export function hangVoices(library: Library, layout: Layout, ground: (x: number, z: number) => number): Voice[] {
	const random = createRandom(77);
	const by = new Map(layout.islands.map((i) => [i.chapter.id, i]));
	return library.people.map((person) => {
		const homes = person.chapters.map((c) => by.get(c)).filter((i): i is Island => !!i);
		// Mostly beside one of their chapters, drawn towards the others.
		const home = homes[Math.floor(random() * homes.length)] ?? layout.islands[0];
		const middle = homes.reduce((m, i) => [m[0] + i.x / homes.length, m[1] + i.z / homes.length], [0, 0]);
		const pull = homes.length > 1 ? random.range(0.05, 0.4) : 0;
		const a = random() * Math.PI * 2;
		const r = home.radius + random.range(7, 34);
		const x = home.x + (middle[0] - home.x) * pull + Math.cos(a) * r;
		const z = home.z + (middle[1] - home.z) * pull + Math.sin(a) * r;
		const y = Math.min(-3.5, Math.max(ground(x, z) + 4, -6 - 52 * random() ** 1.5));
		return { person, at: [x, y, z] };
	});
}

export function voiceLights(voices: Voice[]): Float32Array {
	const out = new Float32Array(voices.length * LIGHT_STRIDE);
	voices.forEach(({ person, at }, i) => {
		const many = person.chapters.length;
		const tint = many > 2 ? GOLD : many > 1 ? ROSE : PALE;
		out.set([...at, 0.75 + 0.32 * many, ...tint, 0.75, i, -1, (i * 0.61803) % 1], i * LIGHT_STRIDE);
	});
	return out;
}

/** Beads along a curve between two points, sagging or rising by `bow`. */
function thread(out: number[], a: Vec3, b: Vec3, bow: number, size: number, tint: RGB, strength: number, voice: number, seed: number, gap: number, start = 0) {
	const far = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
	const n = Math.max(6, Math.round(far / gap));
	const side = Math.sin(seed * 12.9) * far * 0.09;
	for (let k = 0; k <= n; k++) {
		const t = k / n;
		const arc = Math.sin(t * Math.PI);
		out.push(
			a[0] + (b[0] - a[0]) * t + ((b[2] - a[2]) / far) * side * arc,
			a[1] + (b[1] - a[1]) * t + bow * arc,
			a[2] + (b[2] - a[2]) * t - ((b[0] - a[0]) / far) * side * arc,
			size, ...tint, strength * (0.35 + 0.65 * arc), voice, start + (far * t) / 60, seed
		);
	}
}

export function ridgeThreads(ridges: Ridge[]): Float32Array {
	const out: number[] = [];
	ridges.forEach((r, i) => {
		thread(out, [r.ax, -11, r.az], [r.bx, -11, r.bz], -16 - 14 * (1 - r.strength), 0.42, PALE, 0.25 + 0.35 * r.strength, -1, (i * 0.377) % 1, 2.6);
	});
	return new Float32Array(out);
}

/** One meditator's way through the book, chapter to chapter in reading order. */
export function voicePath(person: Person, layout: Layout, index: number, high: number, below: boolean, light?: Vec3): Float32Array {
	const out: number[] = [];
	const by = new Map(layout.islands.map((i) => [i.chapter.id, i]));
	const homes = person.chapters.map((c) => by.get(c)).filter((i): i is Island => !!i);
	const tint: RGB = [1, 0.76, 0.36];
	const size = 0.42 + high * 5;
	const y = below ? -9 : 1.5;
	let along = 0;
	for (let k = 0; k < homes.length - 1; k++) {
		const [a, b] = [homes[k], homes[k + 1]];
		const far = Math.hypot(a.x - b.x, a.z - b.z);
		thread(out, [a.x, y, a.z], [b.x, y, b.z], below ? -14 : 3 + far * 0.05, size, tint, 1, index, 0.2 + k * 0.01, 1.6 + high * 5, along);
		along += far / 60;
	}
	for (const i of homes) out.push(i.x, below ? -6 : 3 + i.style.height, i.z, (below ? 1.4 : 0.8) + high * 9, ...tint, below ? 0.9 : 0.6, index, -1, 0.3);
	if (below && light) for (const i of homes) thread(out, light, [i.x, y, i.z], -5, size, tint, 0.8, index, 0.5, 1.8);
	return new Float32Array(out);
}

export function lampLights(at: Vec3[]): Float32Array {
	return new Float32Array(at.flatMap((l, i) => [...l, 2.2, 1, 0.8, 0.45, 0.55, -1, -1, (i * 0.618) % 1]));
}
