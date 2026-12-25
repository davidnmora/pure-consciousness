// Paints one island from its style: a low mound, and whatever stands on it. Pure functions of
// (style, seed): plain data out, no Three.js.
import { noise2, createRandom, type Random } from '../../util/random';
import { add, normalize, scale, type RGB, type Vec3 } from '../../util/vec';
import { PaintBuilder, type PaintData, type Pigment } from './paint/data';
import { GROUNDS, type Feature, type IslandStyle } from './style';

const p = (light: RGB, dark: RGB): Pigment => ({ light, dark });
const BARK = p([0.7, 0.58, 0.5], [0.38, 0.31, 0.32]);
const PALE_BARK = p([0.96, 0.94, 0.9], [0.68, 0.67, 0.7]);
const PINE = p([0.5, 0.66, 0.54], [0.2, 0.36, 0.36]);
const LEAF = p([0.7, 0.8, 0.5], [0.34, 0.5, 0.36]);
const WILLOW = p([0.76, 0.84, 0.56], [0.44, 0.58, 0.42]);
const GOLD = p([0.95, 0.84, 0.52], [0.76, 0.6, 0.36]);
const PINK = p([0.98, 0.8, 0.82], [0.84, 0.52, 0.62]);
const STONE = p([0.86, 0.85, 0.83], [0.48, 0.5, 0.56]);
const WOOD = p([0.8, 0.68, 0.55], [0.46, 0.36, 0.34]);
const ROOF = p([0.74, 0.5, 0.42], [0.44, 0.3, 0.32]);
const ICE = p([0.9, 0.97, 0.98], [0.62, 0.78, 0.87]);
const LAMP = p([1, 0.9, 0.6], [0.97, 0.76, 0.42]);
const REED = p([0.8, 0.76, 0.5], [0.48, 0.52, 0.36]);
const HIDE = p([0.8, 0.78, 0.8], [0.46, 0.45, 0.54]);
const PETALS: Pigment[] = [PINK, GOLD, p([0.8, 0.78, 0.95], [0.56, 0.52, 0.8]), p([1, 0.98, 0.94], [0.9, 0.84, 0.8]), p([0.95, 0.62, 0.5], [0.82, 0.42, 0.38])];
const BLANK = p([1, 1, 1], [1, 1, 1]);

export interface PaintedIsland {
	data: PaintData;
	/** Where something shines, in the island's own space. */
	lamps: Vec3[];
	/** Height of the ground at a point of it. */
	height(x: number, z: number): number;
}

export function paintIsland(style: IslandStyle, seed: number): PaintedIsland {
	const random = createRandom(seed);
	const b = new PaintBuilder(createRandom(seed + 991));
	const ink = (pigment: Pigment) => (style.blank ? BLANK : pigment);
	const ground = ink(GROUNDS[style.ground]);
	const lamps: Vec3[] = [];
	let nextId = 0;
	/** Neighbouring things differ by enough for the pencil to find the line between them. */
	const id = () => 0.12 + ((nextId++ * 0.377) % 0.85);

	const edge = (angle: number) => style.radius * (0.86 + 0.32 * noise2(Math.cos(angle) * 1.7 + 5, Math.sin(angle) * 1.7 + 5, seed));
	const height = (x: number, z: number) => {
		const r = Math.hypot(x, z) / edge(Math.atan2(z, x));
		const bumps = (noise2(x * 0.16, z * 0.16, seed + 3) - 0.5) * Math.min(1.6, style.height * 0.4);
		if (r > 1) return -0.35 - (r - 1) * 13;
		let h = style.height > 9 ? style.height * Math.pow(1 - r, 1.7) + 0.5 * (1 - r * r) : style.height * Math.pow(1 - r * r, 0.8);
		if (style.atoll) h = style.height * Math.max(-1.2, 1 - Math.pow((r - 0.74) / 0.24, 2));
		return h + bumps * (1 - r) - 0.35 * r * r;
	};

	// the mound
	const SIDES = 34;
	const RINGS = [0, 0.16, 0.32, 0.46, 0.6, 0.72, 0.84, 0.94, 1.02, 1.2, 1.55];
	const at = (ring: number, side: number): Vec3 => {
		const a = (side / SIDES) * Math.PI * 2;
		const r = RINGS[ring] * edge(a);
		return [Math.cos(a) * r, height(Math.cos(a) * r, Math.sin(a) * r), Math.sin(a) * r];
	};
	const mound = 0.05;
	for (let r = 0; r < RINGS.length - 1; r++) {
		for (let s = 0; s < SIDES; s++) {
			const [q, w, e, t] = [at(r, s), at(r, s + 1), at(r + 1, s), at(r + 1, s + 1)];
			b.triangle(q, w, e, ground, mound, [0, 1, 0]);
			b.triangle(w, t, e, ground, mound, [0, 1, 0]);
		}
	}
	const spot = (from = 0, to = 0.9): Vec3 => {
		for (let tries = 0; ; tries++) {
			const a = random() * Math.PI * 2;
			const r = Math.sqrt(from * from + (to * to - from * from) * random()) * edge(a);
			const x = Math.cos(a) * r;
			const z = Math.sin(a) * r;
			const y = height(x, z);
			if (y > 0.12 || tries > 30) return [x, y, z];
		}
	};
	for (let k = 0; k < style.radius * 24; k++) {
		const [x, y, z] = spot(0, 1);
		const n = normalize([height(x - 0.5, z) - height(x + 0.5, z), 1, height(x, z - 0.5) - height(x, z + 0.5)]);
		const round = normalize([-z + random.range(-3, 3), 0, x + random.range(-3, 3)]);
		b.stroke([x, y, z], round, n, random.range(1.2, 3.8), random.range(0.3, 0.9), ground, 0.7, 0.7);
	}

	/** Things that need room keep out of each other's way. */
	const taken: [number, number, number][] = [];
	const room = (size: number, from = 0, to = 0.78): Vec3 => {
		let best: Vec3 = spot(from, to);
		for (let tries = 0; tries < 40; tries++) {
			const s = spot(from, to);
			if (taken.every(([x, z, r]) => Math.hypot(s[0] - x, s[2] - z) > r + size)) {
				best = s;
				break;
			}
		}
		taken.push([best[0], best[2], size]);
		return best;
	};
	const middle = (size: number): Vec3 => {
		taken.push([0, 0, size]);
		return [0, style.atoll ? 0 : height(0, 0), 0];
	};

	const make: Record<Feature, (count: number) => void> = {
		grass(count) {
			const dark = (c: RGB): RGB => [c[0] * 0.72, c[1] * 0.82, c[2] * 0.72];
			const blade = ink(p(dark(ground.light), dark(ground.dark)));
			for (let k = 0; k < count; k++) {
				const at = spot(0, 0.98);
				for (let j = 0; j < 4; j++) {
					const lean: Vec3 = [random.range(-0.4, 0.4), 1, random.range(-0.4, 0.4)];
					const long = random.range(0.6, 1.5);
					b.stroke(add(at, [random.range(-0.5, 0.5), long * 0.35, random.range(-0.5, 0.5)]), lean, [random() - 0.5, 0.6, random() - 0.5], long, long * 0.13, ink(random() < 0.25 ? REED : blade), 0.85, 0.2);
				}
			}
		},
		flowers(count) {
			for (let k = 0; k < count; k++) {
				const at = add(spot(0, 0.92), [0, random.range(0.4, 0.9), 0]);
				const petal = ink(random.pick(PETALS));
				for (let j = 0; j < 3; j++) b.stroke(add(at, [random.range(-0.12, 0.12), random.range(-0.08, 0.08), random.range(-0.12, 0.12)]), [random() - 0.5, 0.3, random() - 0.5], [0, 1, 0], 0.38, 0.17, petal, 1, 0.1);
			}
		},
		reeds(count) {
			// in clumps, at the water's edge
			const clumps = Array.from({ length: Math.ceil(count / 24) }, () => random() * Math.PI * 2);
			for (let k = 0; k < count; k++) {
				const a = random.pick(clumps) + random.range(-0.3, 0.3);
				const r = edge(a) * random.range(0.86, 1.12);
				const at: Vec3 = [Math.cos(a) * r, Math.max(0, height(Math.cos(a) * r, Math.sin(a) * r)), Math.sin(a) * r];
				const long = random.range(2, 4.6);
				const lean: Vec3 = [random.range(-0.14, 0.14), 1, random.range(-0.14, 0.14)];
				b.stroke(add(at, scale(lean, long * 0.48)), lean, [Math.cos(a), 0.2, Math.sin(a)], long, 0.13, ink(REED), 0.95, 0.12);
				if (random() < 0.22) b.stroke(add(at, scale(lean, long * 0.96)), lean, [Math.cos(a), 0.2, Math.sin(a)], 0.7, 0.2, ink(BARK), 1, 0.05);
			}
		},
		stones(count) {
			for (let k = 0; k < count; k++) {
				const size = random.range(0.5, 1.5);
				const at = room(size, 0.2, 0.96);
				b.blob(add(at, [0, size * 0.25, 0]), [size, size * random.range(0.5, 0.8), size * random.range(0.7, 1.1)], ink(STONE), id(), 0.16, 8, random() * 6, 7);
			}
		},
		monolith() {
			const at = middle(4.5);
			b.blob(add(at, [0, 4.4, 0]), [4.6, 6.4, 3.7], ink(STONE), id(), 0.13, 14, 0.5, 70, 0.6);
		},
		cairn(count) {
			for (let k = 0; k < count; k++) {
				const size = k ? random.range(0.8, 1.2) : 1.9;
				let [x, y, z] = k ? room(size * 1.4, 0.3, 0.8) : middle(size * 1.4);
				for (let j = 0; j < 6; j++) {
					const s = size * Math.pow(0.8, j);
					y += s * 0.42;
					b.blob([x, y, z], [s, s * 0.46, s * 0.86], ink(STONE), id(), 0.1, 9, random() * 6, 7);
					y += s * 0.4;
					x += random.range(-0.12, 0.12) * s;
					z += random.range(-0.12, 0.12) * s;
				}
			}
		},
		henge(count) {
			const r = style.radius * 0.62;
			for (let k = 0; k < count; k++) {
				const a = (k / count) * Math.PI * 2;
				const at: Vec3 = [Math.cos(a) * r, height(Math.cos(a) * r, Math.sin(a) * r), Math.sin(a) * r];
				taken.push([at[0], at[2], 1]);
				const tall = random.range(1.9, 2.8);
				b.blob(add(at, [0, tall * 0.85, 0]), [0.95, tall, 0.5], ink(STONE), id(), 0.09, 8, a + Math.PI / 2, 12);
			}
		},
		spiral(count) {
			for (let k = 0; k < count; k++) {
				const a = k * 0.42;
				const r = style.radius * (0.06 + (0.8 * k) / count);
				const size = 0.4 + 0.5 * (k / count);
				b.blob([Math.cos(a) * r, height(Math.cos(a) * r, Math.sin(a) * r) + size * 0.3, Math.sin(a) * r], [size, size * 0.7, size], ink(k % 5 ? STONE : ICE), id(), 0.12, 7, random() * 6, 4);
			}
		},
		posts(count) {
			for (let k = 0; k < count; k++) {
				const a = (k / count) * Math.PI * 2 + 0.4;
				const r = count === 1 ? 0 : style.radius * random.range(0.8, 1.35);
				const x = Math.cos(a) * r;
				const z = Math.sin(a) * r;
				const y = count === 1 ? height(0, 0) : -1;
				const tall = count === 1 ? 7 : random.range(3, 6.5);
				b.tube([[x, y, z], [x + 0.05, y + tall * 0.5, z], [x, y + tall, z + 0.08]], [0.24, 0.2, 0.14], ink(WOOD), id(), 5);
			}
		},
		bell() {
			const [x, y, z] = middle(3);
			const top = y + 5.6;
			const wood = id();
			for (const s of [-1, 1]) b.tube([[x + s * 2, y - 0.4, z], [x + s * 1.8, top, z]], [0.22, 0.18], ink(WOOD), wood, 5);
			b.tube([[x - 2.8, top, z], [x, top + 0.18, z], [x + 2.8, top, z]], [0.2, 0.24, 0.2], ink(WOOD), id(), 5);
			b.tube([[x, top, z], [x, top - 0.9, z], [x, top - 1.2, z], [x, top - 2.6, z], [x, top - 2.9, z]], [0.06, 0.07, 0.62, 0.86, 1.04], ink(p([0.74, 0.78, 0.68], [0.36, 0.45, 0.44])), id(), 12);
		},
		arch() {
			const [x, y, z] = middle(5);
			const points: Vec3[] = [];
			const radii: number[] = [];
			for (let k = 0; k <= 12; k++) {
				const a = (k / 12) * Math.PI;
				points.push([x - Math.cos(a) * 5, y - 0.8 + Math.sin(a) * 8.4 + random.range(-0.2, 0.2), z + Math.sin(a * 2) * 0.7]);
				radii.push(1.7 - Math.sin(a) * 0.75 + random.range(-0.15, 0.15));
			}
			b.tube(points, radii, ink(STONE), id(), 8);
			for (let k = 0; k < 60; k++) {
				const j = 1 + Math.floor(random() * 11);
				b.stroke(add(points[j], scale(normalize([random() - 0.5, random() - 0.2, random() - 0.5]), radii[j])), [random() - 0.5, 1, random() - 0.5], normalize([random() - 0.5, random(), random() - 0.5]), 1.8, 0.4, ink(STONE), 0.6, 0.6);
			}
		},
		ring() {
			const points: Vec3[] = [];
			const radii: number[] = [];
			// an unfinished circle, the brush lifting off
			for (let k = 0; k <= 34; k++) {
				const a = (k / 34) * Math.PI * 1.86 - 1.1;
				points.push([Math.cos(a) * 5.4, 5.7 + Math.sin(a) * 5.4, 0.2 * Math.sin(a * 3)]);
				radii.push(0.72 - 0.56 * (k / 34));
			}
			b.tube(points, radii, ink(p([0.5, 0.42, 0.48], [0.28, 0.22, 0.32])), id(), 7);
		},
		gate() {
			const [x, y, z] = style.blank ? room(3) : middle(3.4);
			const wood = ink(p([0.86, 0.55, 0.42], [0.58, 0.3, 0.3]));
			const one = id();
			for (const s of [-1, 1]) b.tube([[x + s * 2.3, y - 0.5, z], [x + s * 2.1, y + 6.4, z]], [0.36, 0.28], wood, one, 7);
			b.tube([[x - 3.5, y + 6.75, z], [x, y + 6.45, z], [x + 3.5, y + 6.75, z]], [0.3, 0.34, 0.3], wood, id(), 6);
			b.tube([[x - 2.6, y + 5.2, z], [x + 2.6, y + 5.2, z]], [0.2, 0.2], wood, id(), 5);
		},
		lantern(count) {
			for (let k = 0; k < count; k++) {
				const [x, y, z] = room(1.2, 0.1, 0.86);
				const tall = random.range(1.6, 3.6);
				b.tube([[x, y - 0.2, z], [x, y + tall, z]], [0.11, 0.09], ink(WOOD), id(), 5);
				b.blob([x, y + tall + 0.45, z], [0.42, 0.55, 0.42], ink(LAMP), id(), 0.03, 8, 0, 3);
				lamps.push([x, y + tall + 0.45, z]);
			}
		},
		hut() {
			const [x, y, z] = room(3.2, 0, 0.35);
			box(b, [x, y + 1.3, z], [2, 1.6, 1.6], ink(WOOD), id());
			const roof = ink(ROOF);
			const one = id();
			const eave = 2.75;
			const [l, r, f, k] = [x - 2.6, x + 2.6, z - 2.3, z + 2.3];
			const ridge: [Vec3, Vec3] = [[x - 2.3, y + 5, z], [x + 2.3, y + 5, z]];
			for (const edge of [f, k]) {
				const out: Vec3 = [0, 1, edge - z];
				b.triangle([l, y + eave, edge], [r, y + eave, edge], ridge[0], roof, one, out);
				b.triangle([r, y + eave, edge], ridge[1], ridge[0], roof, one, out);
				for (let j = 0; j < 16; j++) b.stroke([random.range(l, r), y + random.range(eave, 4.7), z], [0, 1, (z - edge) * 0.9], normalize(out), 1.6, 0.35, roof, 0.6, 0.4);
			}
			b.triangle([l, y + eave, f], [l, y + eave, k], ridge[0], ink(WOOD), id(), [-1, 0, 0]);
			b.triangle([r, y + eave, f], [r, y + eave, k], ridge[1], ink(WOOD), id(), [1, 0, 0]);
			const lit = id();
			for (const s of [-1, 1]) box(b, [x + 0.6, y + 1.6, z + s * 1.6], [0.42, 0.5, 0.06], ink(LAMP), lit);
			lamps.push([x + 0.6, y + 1.6, z + 1.8], [x + 0.6, y + 1.6, z - 1.8]);
		},
		tower() {
			const [x, y, z] = middle(2.6);
			b.tube([[x, y - 1, z], [x, y + 5, z], [x, y + 11, z]], [2, 1.55, 1.2], ink(PALE_BARK), id(), 12);
			b.tube([[x, y + 11, z], [x, y + 11.35, z]], [1.7, 1.7], ink(STONE), id(), 12);
			b.tube([[x, y + 11.35, z], [x, y + 12.8, z]], [0.85, 0.85], ink(LAMP), id(), 10);
			b.tube([[x, y + 12.8, z], [x, y + 14.2, z]], [1.35, 0.05], ink(ROOF), id(), 12);
			lamps.push([x, y + 12.1, z]);
			for (let k = 0; k < 40; k++) {
				const a = random() * 6.28;
				const h = random.range(0, 10.5);
				const r = 1.95 - h * 0.07;
				b.stroke([x + Math.cos(a) * r, y + h, z + Math.sin(a) * r], [-Math.sin(a), 0.2, Math.cos(a)], [Math.cos(a), 0, Math.sin(a)], 1.1, 0.3, ink(PALE_BARK), 0.55, 0.5);
			}
		},
		jetty() {
			const a = 1.35;
			const from = edge(a) * 0.82;
			const dir: Vec3 = [Math.cos(a), 0, Math.sin(a)];
			const side: Vec3 = [-dir[2], 0, dir[0]];
			for (let k = 0; k < 13; k++) {
				const c = scale(dir, from + k * 0.85);
				b.tube([add(add(c, scale(side, -1.1)), [0, 0.75, 0]), add(add(c, scale(side, 1.1)), [0, 0.75 + random.range(-0.05, 0.05), 0])], [0.3, 0.3], ink(WOOD), id(), 4);
				if (k % 4 === 0) for (const s of [-1, 1]) b.tube([add(add(c, scale(side, s)), [0, -1.6, 0]), add(add(c, scale(side, s)), [0, 1.3, 0])], [0.15, 0.13], ink(WOOD), id(), 5);
			}
		},
		boat() {
			const a = 2.1 + random() * 0.6;
			const r = edge(a) + 3.4;
			boat(b, [Math.cos(a) * r, 0.05, Math.sin(a) * r], a + 1.2, ink(p([0.72, 0.6, 0.52], [0.4, 0.32, 0.36])), id());
		},
		bench() {
			const [x, y, z] = room(1.8, 0.2, 0.6);
			box(b, [x, y + 0.85, z], [1.5, 0.09, 0.42], ink(WOOD), id());
			for (const s of [-1, 1]) box(b, [x + s * 1.1, y + 0.35, z], [0.1, 0.5, 0.36], ink(WOOD), id());
		},
		steps() {
			const a = 1.35;
			for (let k = 0; k < 9; k++) {
				const r = edge(a) * (0.35 + k * 0.125);
				const x = Math.cos(a + Math.sin(k) * 0.05) * r;
				const z = Math.sin(a + Math.sin(k) * 0.05) * r;
				b.blob([x, Math.max(0.12, height(x, z) + 0.08), z], [1.15, 0.28, 0.85], ink(STONE), id(), 0.08, 9, random() * 3, 5);
			}
		},
		crystal(count) {
			for (let k = 0; k < count; k++) {
				const [x, y, z] = room(1.1, 0, 0.85);
				const tall = random.range(2.4, 8) * (1 - 0.5 * (Math.hypot(x, z) / style.radius));
				const lean = random.range(-0.14, 0.14) * tall;
				b.tube([[x, y - 0.5, z], [x + lean * 0.7, y + tall * 0.8, z], [x + lean, y + tall, z]], [tall * 0.12, tall * 0.14, 0.03], ink(ICE), id(), 5);
			}
		},
		crumble(count) {
			for (let k = 0; k < count; k++) {
				const t = k / count;
				const a = 0.4 + random.range(-0.45, 0.45) * (1 - t * 0.3);
				const r = edge(a) * 0.8 + t * 26;
				const size = (1.9 - 1.6 * t) * random.range(0.6, 1.1);
				b.blob([Math.cos(a) * r, 0.1 + t * t * random.range(0, 11), Math.sin(a) * r], [size, size * 0.8, size], ink(STONE), id(), 0.2, 7, random() * 6, 5, 0.8);
			}
		},
		floating(count) {
			for (let k = 0; k < count; k++) {
				const a = k * 2.4;
				const r = style.radius * (0.15 + 0.85 * (k / count));
				const size = random.range(0.7, 2.1);
				const at: Vec3 = [Math.cos(a) * r, 5 + random.range(0, 9), Math.sin(a) * r];
				b.blob(at, [size, size * 0.55, size], ink(STONE), id(), 0.16, 9, random() * 6, 8);
				if (size > 1.4) {
					b.tube([add(at, [0, size * 0.5, 0]), add(at, [0.1, size * 0.5 + 1.5, 0])], [0.1, 0.06], ink(BARK), id(), 5);
					b.blob(add(at, [0.1, size * 0.5 + 2, 0]), [0.8, 0.7, 0.8], ink(PINE), id(), 0.2, 7, 0, 8);
				}
			}
		},
		bridge() {
			const r = edge(0) + 7.5;
			b.blob([r + 3, -0.3, 0], [5, 1.5, 4], ground, id(), 0.14, 14, 0, 34, 0.7);
			roundTree(b, random, [r + 3.6, 0.9, 0.6], 3.4, ink(LEAF), ink(BARK), id);
			for (let k = 0; k < 15; k++) {
				const t = k / 14;
				const x = edge(0) * 0.72 + t * (r - edge(0) * 0.72);
				const y = 0.7 + Math.sin(t * Math.PI) * 2.3;
				b.tube([[x, y, -0.9], [x, y, 0.9]], [0.3, 0.3], ink(ROOF), id(), 4);
				if (k % 2 === 0) for (const s of [-1, 1]) b.tube([[x, y, s * 0.9], [x, y + 1, s * 0.9]], [0.07, 0.07], ink(ROOF), id(), 4);
			}
		},
		tree(count) {
			for (let k = 0; k < count; k++) {
				const alone = k === 0 && !style.features.some(([f]) => f === 'elephant' || f === 'bench' || f === 'bridge');
				roundTree(b, random, alone ? middle(3) : room(2.6, 0.35, 0.8), alone ? 6.2 : random.range(3.2, 4.8), ink(LEAF), ink(BARK), id);
			}
		},
		blossom(count) {
			for (let k = 0; k < count; k++) {
				const at = room(2.6, 0, 0.82);
				roundTree(b, random, at, random.range(3.2, 5), ink(PINK), ink(BARK), id);
				for (let j = 0; j < 34; j++) {
					const [x, , z] = add(at, [random.range(-4.5, 4.5), 0, random.range(-4.5, 4.5)]);
					b.stroke([x, Math.max(0.03, height(x, z) + 0.05), z], [random() - 0.5, 0, random() - 0.5], [0, 1, 0], 0.3, 0.16, ink(PINK), 0.9, 0.2);
				}
			}
		},
		willow(count) {
			for (let k = 0; k < count; k++) {
				const at = k ? room(3, 0.4, 0.8) : middle(3);
				const tall = random.range(5, 6.5);
				const top = add(at, [0.6, tall, 0.2]);
				b.tube([add(at, [0, -0.3, 0]), add(at, [0.3, tall * 0.5, 0]), top], [0.55, 0.36, 0.2], ink(BARK), id(), 7);
				b.blob(add(top, [0, 0.4, 0]), [3.3, 1.7, 3.3], ink(WILLOW), id(), 0.16, 12, 0, 50, 0.6);
				for (let j = 0; j < 190; j++) {
					const a = random() * 6.28;
					const r = random.range(1.4, 4);
					const long = random.range(1.6, 4.2);
					b.stroke(add(top, [Math.cos(a) * r, 0.5 - (r * r) / 9 - long * 0.42, Math.sin(a) * r]), [Math.cos(a) * 0.12, -1, Math.sin(a) * 0.12], [Math.cos(a), 0.3, Math.sin(a)], long, 0.2, ink(WILLOW), 0.85, 0.3);
				}
			}
		},
		birch(count) {
			for (let k = 0; k < count; k++) {
				const at = room(1.5, 0, 0.85);
				const tall = random.range(6, 9.5);
				const lean = random.range(-0.6, 0.6);
				b.tube([add(at, [0, -0.3, 0]), add(at, [lean * 0.4, tall * 0.5, 0]), add(at, [lean, tall, 0])], [0.24, 0.17, 0.06], ink(PALE_BARK), id(), 6);
				for (let j = 0; j < 6; j++) b.stroke(add(at, [lean * 0.3, random.range(0.6, tall * 0.7), 0]), [1, 0.1, 0], [0, 0, 1], 0.3, 0.09, ink(BARK), 0.9, 0.1);
				for (let j = 0; j < 4; j++) {
					const h = tall * random.range(0.55, 1);
					b.blob(add(at, [lean * (h / tall) + random.range(-0.9, 0.9), h, random.range(-0.9, 0.9)]), [random.range(0.7, 1.2), random.range(0.6, 1), random.range(0.7, 1.2)], ink(GOLD), id(), 0.25, 7, 0, 13, 0.7);
				}
			}
		},
		bare(count) {
			for (let k = 0; k < count; k++) {
				const bough = (from: Vec3, dir: Vec3, long: number, thick: number, depth: number, one: number) => {
					const to = add(from, scale(normalize(dir), long));
					b.tube([from, add(scale(add(from, to), 0.5), [random.range(-0.1, 0.1) * long, 0, random.range(-0.1, 0.1) * long]), to], [thick, thick * 0.8, thick * 0.6], ink(BARK), one, 5);
					if (depth) for (let j = 0; j < 3; j++) bough(to, add(normalize(dir), [random.range(-0.9, 0.9), random.range(-0.1, 0.6), random.range(-0.9, 0.9)]), long * random.range(0.6, 0.8), thick * 0.58, depth - 1, one);
				};
				bough(add(room(2, 0.15, 0.7), [0, -0.3, 0]), [random.range(-0.2, 0.2), 1, random.range(-0.2, 0.2)], 2.7, 0.4, 3, id());
			}
		},
		pine(count) {
			for (let k = 0; k < count; k++) pine(b, random, room(1.7, style.height > 9 ? 0.45 : 0, 0.86), random.range(5.5, 10), ink(PINE), ink(BARK), id, 1);
		},
		twin() {
			// one tree, and the same tree the other way up: the only thing that is as much below as above
			const at = middle(3);
			pine(b, createRandom(seed + 5), at, 12, ink(PINE), ink(BARK), id, 1);
			pine(b, createRandom(seed + 5), [at[0], -8, at[2] + style.radius * 1.35], 12, ink(PINE), ink(BARK), id, -1);
		},
		elephant() {
			middle(9);
			elephant(b, random, ink(HIDE), id, height(0, 0));
		}
	};
	for (const [feature, count] of style.features) make[feature](count);
	return { data: b.build(), lamps, height };
}

function box(b: PaintBuilder, c: Vec3, h: Vec3, pigment: Pigment, id: number) {
	for (let axis = 0; axis < 3; axis++) {
		for (const s of [-1, 1]) {
			const corner = (u: number, v: number): Vec3 => {
				const q: Vec3 = [...c];
				q[axis] += s * h[axis];
				q[(axis + 1) % 3] += u * h[(axis + 1) % 3];
				q[(axis + 2) % 3] += v * h[(axis + 2) % 3];
				return q;
			};
			const out: Vec3 = [0, 0, 0];
			out[axis] = s;
			b.triangle(corner(-1, -1), corner(1, -1), corner(-1, 1), pigment, id, out);
			b.triangle(corner(1, -1), corner(1, 1), corner(-1, 1), pigment, id, out);
		}
	}
}

function boat(b: PaintBuilder, at: Vec3, yaw: number, pigment: Pigment, id: number) {
	const N = 10;
	const rib = (k: number, across: number, y: number): Vec3 => {
		const t = (k / N) * 2 - 1;
		const wide = Math.pow(1 - t * t, 0.6) * 1.05;
		const x = t * 3.1;
		const z = across * wide;
		return [at[0] + x * Math.cos(yaw) - z * Math.sin(yaw), at[1] + y + 0.4 * t * t, at[2] + x * Math.sin(yaw) + z * Math.cos(yaw)];
	};
	for (let k = 0; k < N; k++) {
		for (const s of [-1, 1]) {
			const out: Vec3 = [-Math.sin(yaw) * s, 0, Math.cos(yaw) * s];
			const [a, c, d, e] = [rib(k, s, 0.75), rib(k + 1, s, 0.75), rib(k, s * 0.6, -0.15), rib(k + 1, s * 0.6, -0.15)];
			b.triangle(a, c, d, pigment, id, out);
			b.triangle(c, e, d, pigment, id, out);
			b.triangle(rib(k, 0, 0.1), rib(k + 1, 0, 0.1), rib(k, s, 0.62), pigment, id + 0.1, [0, 1, 0]);
			b.triangle(rib(k + 1, 0, 0.1), rib(k + 1, s, 0.62), rib(k, s, 0.62), pigment, id + 0.1, [0, 1, 0]);
		}
	}
}

function roundTree(b: PaintBuilder, random: Random, at: Vec3, size: number, leaf: Pigment, bark: Pigment, id: () => number) {
	const lean = random.range(-0.12, 0.12) * size;
	const top = add(at, [lean, size, 0]);
	b.tube([add(at, [0, -0.3, 0]), add(at, [lean * 0.3, size * 0.5, 0]), top], [size * 0.085, size * 0.06, size * 0.035], bark, id(), 7);
	for (let k = 0; k < 5; k++) {
		const a = k * 2.4 + random();
		const r = k ? size * 0.42 : 0;
		const s = size * random.range(0.36, 0.5);
		const c = add(top, [Math.cos(a) * r, random.range(-0.15, 0.3) * size + (k ? 0 : size * 0.22), Math.sin(a) * r]);
		b.tube([add(at, [lean * 0.4, size * 0.55, 0]), c], [size * 0.035, size * 0.015], bark, id(), 4);
		b.blob(c, [s, s * 0.76, s], leaf, id(), 0.2, 10, 0, 34, 0.75);
	}
}

function pine(b: PaintBuilder, random: Random, at: Vec3, tall: number, leaf: Pigment, bark: Pigment, id: () => number, up: 1 | -1) {
	const y = (h: number) => at[1] + up * h;
	b.tube([[at[0], y(-0.3), at[2]], [at[0], y(tall * 0.95), at[2]]], [tall * 0.028, 0.03], bark, id(), 6);
	const tiers = Math.round(4 + tall * 0.35);
	for (let k = 0; k < tiers; k++) {
		const t = k / tiers;
		const base = tall * (0.2 + 0.74 * t);
		const r = tall * 0.21 * (1 - t * 0.86) * random.range(0.85, 1.15);
		const one = id();
		const sides = 9;
		const rim = Array.from({ length: sides }, (_, j): Vec3 => {
			const a = (j / sides) * Math.PI * 2 + k;
			const q = r * (j % 2 ? 0.72 : 1.05);
			return [at[0] + Math.cos(a) * q, y(base - r * 0.3 + random.range(-0.1, 0.1)), at[2] + Math.sin(a) * q];
		});
		const tip: Vec3 = [at[0], y(base + tall * 0.17), at[2]];
		rim.forEach((a, j) => {
			const c = rim[(j + 1) % sides];
			b.triangle(a, c, tip, leaf, one, [a[0] + c[0] - 2 * at[0], up, a[2] + c[2] - 2 * at[2]]);
		});
		for (let j = 0; j < 11; j++) {
			const a = random() * 6.28;
			const q = r * random.range(0.35, 1.05);
			b.stroke([at[0] + Math.cos(a) * q, y(base + tall * 0.15 * (1 - q / r) - 0.1), at[2] + Math.sin(a) * q], [Math.cos(a), -0.55 * up, Math.sin(a)], normalize([Math.cos(a), 0.8 * up, Math.sin(a)]), r * 0.75, r * 0.2, leaf, 0.8, 0.5);
		}
	}
}

/** Lying down, half asleep, trunk trailing in the water. Close to, it is only a hill. */
function elephant(b: PaintBuilder, random: Random, hide: Pigment, id: () => number, y: number) {
	const body = id();
	b.blob([-2.2, y + 3.1, 0], [8, 5.2, 5.2], hide, body, 0.05, 20, 0, 170, 0.6);
	b.blob([-7.2, y + 1.6, 1.2], [4, 3.4, 4.6], hide, body, 0.06, 14, 0, 50, 0.6);
	const head = id();
	b.blob([6.6, y + 3.9, 0.6], [3.5, 3.7, 3.1], hide, head, 0.05, 14, 0, 60, 0.5);
	b.tube(
		[[8.6, y + 3.8, 0.8], [10.8, y + 2.6, 1.2], [12.4, y + 0.9, 1.9], [14, 0.35, 3.2], [16, 0.15, 4.9], [18.4, 0.35, 5.6], [20, 1.1, 5.2]],
		[1.75, 1.35, 1.1, 0.9, 0.72, 0.55, 0.36],
		hide,
		head,
		9
	);
	for (const s of [-1, 1]) {
		b.blob([4.4, y + 3.6, 0.6 + s * 3.1], [2.5, 3.1, 0.5], p([0.86, 0.79, 0.8], [0.52, 0.46, 0.56]), id(), 0.1, 12, s * 0.35, 34, 0.5);
		b.tube([[8.2, y + 2.4, 0.6 + s * 1.5], [10.2, y + 1.5, 0.9 + s * 2.1], [11.8, y + 1.9, 0.9 + s * 2.3]], [0.36, 0.28, 0.06], p([1, 0.98, 0.92], [0.82, 0.78, 0.74]), id(), 6);
		b.stroke([9.2, y + 4.5, 0.6 + s * 2.1], [1, -0.15, 0], [0.4, 0, s], 0.8, 0.13, p([0.2, 0.18, 0.24], [0.2, 0.18, 0.24]), 1, 0.05);
		b.blob([3.2, y + 0.7, 0.4 + s * 4.6], [3.2, 1.2, 1.3], hide, id(), 0.08, 10, s * 0.2, 20, 0.5);
	}
	for (let k = 0; k < 40; k++) b.stroke([random.range(9, 14), y + random.range(1, 3), 1.6], [0.2, 1, 0], [0, 0.3, 1], 0.8, 0.12, hide, 0.6, 0.4);
}
