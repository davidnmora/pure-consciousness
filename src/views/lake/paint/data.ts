// What a generator hands to the painter: flat-shaded triangles that become the wash, and brush
// strokes anchored to the surface. Plain typed arrays, no Three.js. (After the `redwoods` painter.)
import { add, cross, dot, length, normalize, scale, sub, type RGB, type Vec3 } from '../../../util/vec';

export interface PaintData {
	mesh: { count: number; position: Float32Array; normal: Float32Array; light: Float32Array; dark: Float32Array; id: Float32Array };
	strokes: {
		count: number;
		position: Float32Array;
		tangent: Float32Array;
		normal: Float32Array;
		size: Float32Array;
		random: Float32Array;
		light: Float32Array;
		dark: Float32Array;
		style: Float32Array;
	};
}

export interface Pigment {
	/** Where the light falls. */
	light: RGB;
	/** In shade: more pigment, not black. */
	dark: RGB;
}

export class PaintBuilder {
	private m = { position: [] as number[], normal: [] as number[], light: [] as number[], dark: [] as number[], id: [] as number[] };
	private s = {
		position: [] as number[],
		tangent: [] as number[],
		normal: [] as number[],
		size: [] as number[],
		random: [] as number[],
		light: [] as number[],
		dark: [] as number[],
		style: [] as number[]
	};

	constructor(readonly random: () => number) {}

	/** One flat triangle of wash. `outward` points away from the inside of the thing. */
	triangle(a: Vec3, b: Vec3, c: Vec3, pigment: Pigment, id: number, outward: Vec3) {
		let n = cross(sub(b, a), sub(c, a));
		if (length(n) < 1e-7) return;
		n = normalize(n);
		if (dot(n, outward) < 0) n = scale(n, -1);
		const m = this.m;
		for (const p of [a, b, c]) {
			m.position.push(...p);
			m.normal.push(...n);
			m.light.push(...pigment.light);
			m.dark.push(...pigment.dark);
			m.id.push(id);
		}
	}

	/** `loose`: 0 a tidy stroke .. 1 unruly. */
	stroke(position: Vec3, tangent: Vec3, normal: Vec3, long: number, wide: number, pigment: Pigment, alpha = 0.9, loose = 0.3) {
		const s = this.s;
		s.position.push(...position);
		s.tangent.push(...normalize(tangent));
		s.normal.push(...normal);
		s.size.push(long, wide);
		s.random.push(this.random(), this.random());
		// No two brushfuls are mixed the same.
		const k = 0.8 + 0.3 * this.random();
		const warm = (this.random() - 0.5) * 0.07;
		const mix = (c: RGB) => [c[0] * k + warm, c[1] * k, c[2] * k - warm].map((v) => Math.min(1, Math.max(0, v)));
		s.light.push(...mix(pigment.light));
		s.dark.push(...mix(pigment.dark));
		s.style.push(alpha, loose);
	}

	/** A tapering tube along points: trunks, limbs, posts, trunks of elephants. */
	tube(points: Vec3[], radii: number[], pigment: Pigment, id: number, sides = 6) {
		const rings = points.map((p, i) => {
			const ahead = normalize(sub(points[Math.min(i + 1, points.length - 1)], points[Math.max(i - 1, 0)]));
			const side = normalize(cross(ahead, Math.abs(ahead[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
			const up = cross(side, ahead);
			return Array.from({ length: sides }, (_, k) => {
				const a = (k / sides) * Math.PI * 2;
				return add(p, add(scale(side, Math.cos(a) * radii[i]), scale(up, Math.sin(a) * radii[i])));
			});
		});
		for (let i = 0; i < rings.length - 1; i++) {
			for (let k = 0; k < sides; k++) {
				const [a, b, c, d] = [rings[i][k], rings[i][(k + 1) % sides], rings[i + 1][k], rings[i + 1][(k + 1) % sides]];
				const out = sub(scale(add(a, d), 0.5), scale(add(points[i], points[i + 1]), 0.5));
				this.triangle(a, b, c, pigment, id, out);
				this.triangle(b, d, c, pigment, id, out);
			}
		}
		const end = points.length - 1;
		for (const [i, away] of [[0, sub(points[0], points[1])], [end, sub(points[end], points[end - 1])]] as [number, Vec3][]) {
			for (let k = 0; k < sides; k++) this.triangle(points[i], rings[i][k], rings[i][(k + 1) % sides], pigment, id, away);
		}
	}

	/** A lumpy ball, squashed by `radii` and turned by `yaw`: stones, crowns, the body of an elephant. */
	blob(centre: Vec3, radii: Vec3, pigment: Pigment, id: number, lump = 0.15, detail = 8, yaw = 0, strokes = 0, loose = 0.4) {
		const seeds = Array.from({ length: 6 }, () => this.random() * 6.28);
		const cos = Math.cos(yaw);
		const sin = Math.sin(yaw);
		const at = (u: number, v: number): Vec3 => {
			const theta = u * Math.PI * 2;
			const phi = v * Math.PI;
			const d: Vec3 = [Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta)];
			const r =
				1 + lump * (Math.sin(d[0] * 3 + seeds[0]) + Math.sin(d[1] * 4 + seeds[1]) + Math.sin(d[2] * 3.4 + seeds[2]) + Math.sin((d[0] + d[2]) * 6 + seeds[3])) * 0.5;
			const x = d[0] * radii[0] * r;
			const z = d[2] * radii[2] * r;
			return [centre[0] + x * cos - z * sin, centre[1] + d[1] * radii[1] * r, centre[2] + x * sin + z * cos];
		};
		const rows = Math.max(4, Math.round(detail * 0.7));
		for (let i = 0; i < detail; i++) {
			for (let j = 0; j < rows; j++) {
				const [a, b, c, d] = [at(i / detail, j / rows), at((i + 1) / detail, j / rows), at(i / detail, (j + 1) / rows), at((i + 1) / detail, (j + 1) / rows)];
				const out = sub(scale(add(a, d), 0.5), centre);
				this.triangle(a, b, c, pigment, id, out);
				this.triangle(b, d, c, pigment, id, out);
			}
		}
		const size = (radii[0] + radii[1] + radii[2]) / 3;
		for (let i = 0; i < strokes; i++) {
			const u = this.random();
			const v = Math.acos(1 - 1.7 * this.random()) / Math.PI;
			const p = at(u, v);
			const n = normalize(sub(p, centre));
			const along = normalize(cross(n, [this.random() - 0.5, 1, this.random() - 0.5]));
			this.stroke(p, along, n, size * (0.5 + this.random() * 0.6), size * (0.1 + this.random() * 0.14), pigment, 0.75, loose);
		}
	}

	build(): PaintData {
		const f = (a: number[]) => new Float32Array(a);
		const { m, s } = this;
		return {
			mesh: { count: m.position.length / 3, position: f(m.position), normal: f(m.normal), light: f(m.light), dark: f(m.dark), id: f(m.id) },
			strokes: {
				count: s.position.length / 3,
				position: f(s.position),
				tangent: f(s.tangent),
				normal: f(s.normal),
				size: f(s.size),
				random: f(s.random),
				light: f(s.light),
				dark: f(s.dark),
				style: f(s.style)
			}
		};
	}
}
