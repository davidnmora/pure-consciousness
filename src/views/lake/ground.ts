// Beneath the lake: the islands are the tops of one land. Each island's flank falls away steeply,
// and ridges run between the chapters that have most to say to each other.
import { noise2, createRandom } from '../../util/random';
import { normalize, type RGB, type Vec3 } from '../../util/vec';
import type { Layout } from './layout';
import { PaintBuilder, type PaintData, type Pigment } from './paint/data';

export const FLOOR = -150;

export interface Ridge {
	ax: number;
	az: number;
	bx: number;
	bz: number;
	/** 0..1: the stronger, the higher and wider. */
	strength: number;
}

export function createGround(layout: Layout, ridges: Ridge[]) {
	const height = (x: number, z: number) => {
		let h = FLOOR + 16 * noise2(x * 0.012, z * 0.012, 4);
		for (const i of layout.islands) {
			const d = Math.max(0, Math.hypot(x - i.x, z - i.z) - i.radius * 0.95);
			if (d < 170) h = Math.max(h, -5 + (FLOOR + 5) * (1 - Math.exp(-((d / 24) ** 0.75))));
		}
		for (const r of ridges) {
			const dx = r.bx - r.ax;
			const dz = r.bz - r.az;
			const long = dx * dx + dz * dz;
			const t = Math.min(1, Math.max(0, ((x - r.ax) * dx + (z - r.az) * dz) / long));
			const d = Math.hypot(x - r.ax - dx * t, z - r.az - dz * t);
			const wide = 9 + 12 * r.strength;
			if (d > wide * 4) continue;
			const crest = -34 - 62 * Math.sin(t * Math.PI) * (1.15 - r.strength * 0.6);
			h = Math.max(h, crest - (crest - FLOOR) * (1 - Math.exp(-((d / wide) ** 2) * 0.7)));
		}
		return h + ((noise2(x * 0.07, z * 0.07, 9) - 0.5) * 12 + (noise2(x * 0.19, z * 0.19, 10) - 0.5) * 6) * Math.min(1, -h / 40);
	};
	return { height, paint: () => paintGround(layout, height) };
}

const lerp = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function pigmentAt(y: number, lean: number): Pigment {
	const t = Math.min(1, Math.max(0, -y / 110));
	const warm: Pigment = { light: [0.92, 0.88, 0.7], dark: [0.42, 0.56, 0.56] };
	const cold: Pigment = { light: [0.52, 0.6, 0.78], dark: [0.2, 0.27, 0.46] };
	const rose: RGB = [0.78, 0.55, 0.64];
	return { light: lerp(lerp(warm.light, cold.light, t), rose, lean * 0.4), dark: lerp(warm.dark, cold.dark, t) };
}

function paintGround(layout: Layout, height: (x: number, z: number) => number): PaintData {
	const random = createRandom(31);
	const b = new PaintBuilder(createRandom(32));
	const STEP = 6.5;
	const reach = layout.reach + 90;
	const n = Math.ceil((reach * 2) / STEP);
	const grid: Vec3[][] = [];
	for (let i = 0; i <= n; i++) {
		grid.push([]);
		for (let j = 0; j <= n; j++) {
			const x = layout.x - reach + i * STEP + (noise2(i * 0.9, j * 0.9, 1) - 0.5) * STEP * 0.7;
			const z = layout.z - reach + j * STEP + (noise2(i * 0.9, j * 0.9, 2) - 0.5) * STEP * 0.7;
			grid[i].push([x, height(x, z), z]);
		}
	}
	/** The painted surface itself, so that strokes lie on it and not inside it. */
	const surface = (x: number, z: number) => {
		const i = Math.min(n - 1, Math.max(0, Math.floor((x - layout.x + reach) / STEP)));
		const j = Math.min(n - 1, Math.max(0, Math.floor((z - layout.z + reach) / STEP)));
		const [p, q, r] = [grid[i][j], grid[i + 1][j], grid[i][j + 1]];
		let [u, v] = [random(), random()];
		if (u + v > 1) [u, v] = [1 - u, 1 - v];
		const at = p.map((c, k) => c + (q[k] - c) * u + (r[k] - c) * v) as Vec3;
		const nx = -(q[1] - p[1]) / STEP;
		const nz = -(r[1] - p[1]) / STEP;
		return { at, slope: [-nx, -nz] as const, normal: normalize([nx, 1, nz]) };
	};
	const lean = (x: number, z: number) => noise2(x * 0.01, z * 0.01, 12);
	for (let i = 0; i < n; i++) {
		for (let j = 0; j < n; j++) {
			const [p, q, r, s] = [grid[i][j], grid[i + 1][j], grid[i][j + 1], grid[i + 1][j + 1]];
			const pigment = pigmentAt((p[1] + s[1]) / 2, lean(p[0], p[2]));
			b.triangle(p, q, r, pigment, 0.05, [0, 1, 0]);
			b.triangle(q, s, r, pigment, 0.05, [0, 1, 0]);
		}
	}
	// strokes run down the slopes; weed grows near the tops
	for (const i of layout.islands) {
		for (let k = 0; k < 620; k++) {
			const a = random() * Math.PI * 2;
			const r = i.radius * 0.9 + 62 * random() ** 1.6;
			const { at, slope, normal: n } = surface(i.x + Math.cos(a) * r, i.z + Math.sin(a) * r);
			const [x, y, z] = at;
			const [dx, dz] = slope;
			const pigment = pigmentAt(y, lean(x, z));
			if (random() < 0.3 && y > -60) {
				const long = random.range(2, 8);
				b.stroke([x, y + long * 0.45, z], [random.range(-0.25, 0.25), 1, random.range(-0.25, 0.25)], n, long, long * 0.07, { light: [0.72, 0.86, 0.66], dark: [0.3, 0.5, 0.46] }, 0.8, 0.4);
			} else b.stroke([x, y, z], [-dx + 0.01, -(dx * dx + dz * dz) - 0.01, -dz], n, random.range(4, 12), random.range(0.6, 2.2), pigment, 0.75, 0.7);
		}
	}
	return b.build();
}
