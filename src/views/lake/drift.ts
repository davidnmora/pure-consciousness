// Moving about: no body, only a point of view. You drift over the lake, and one vertical axis
// ("level") runs through everything:
//
//    1   high above: the whole lake, as a map
//    0   resting on the water
//   -1   as deep as it goes, where there is nothing left to see
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../util/vec';
import type { Layout } from './layout';

const EYE = 2.7;
const TILT = (68 * Math.PI) / 180;
const DEEPEST = 112;

interface Journey {
	x0: number;
	z0: number;
	x1: number;
	z1: number;
	yaw0: number;
	yaw1: number;
	level0: number;
	level1: number;
	pitch0: number;
	rise: number;
	t: number;
	seconds: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Drift {
	readonly camera = new THREE.PerspectiveCamera(52, 1, 0.3, 4000);
	x: number;
	z: number;
	yaw = 0;
	pitch = 0;
	level = 0;
	/** Seconds since the visitor last did anything. */
	idle = 0;
	/** Called when the visitor takes over from a journey, or clicks on nothing in particular. */
	onTap: (x: number, y: number) => void = () => {};
	onInput: () => void = () => {};

	private wantLevel = 0;
	private press = 0;
	private wantYaw = 0;
	private wantPitch = 0;
	private vx = 0;
	private vz = 0;
	private keys = new Set<string>();
	private journey: Journey | null = null;
	private pointers = new Map<number, { x: number; y: number }>();
	private moved = 0;
	private spread = 0;
	private abort = new AbortController();
	readonly calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

	constructor(private host: HTMLElement, private layout: Layout, private ground: (x: number, z: number) => number) {
		this.x = layout.x;
		this.z = layout.z;
		this.listen();
	}

	dispose() {
		this.abort.abort();
	}

	get travelling() {
		return !!this.journey;
	}

	/** 0 at the water .. 1 looking down on it all. */
	get height() {
		return smoothstep(0.08, 0.72, this.level);
	}

	place(x: number, z: number, yaw: number, level = 0) {
		this.journey = null;
		Object.assign(this, { x, z, yaw, wantYaw: yaw, level, wantLevel: level, pitch: 0, wantPitch: 0, vx: 0, vz: 0 });
	}

	/** Drift to a spot, ending with something straight ahead. */
	travel(x: number, z: number, faceX: number, faceZ: number, level = 0) {
		const yaw1 = Math.atan2(-(faceX - x), -(faceZ - z));
		if (this.calm) return this.place(x, z, yaw1, level);
		const far = Math.hypot(x - this.x, z - this.z);
		this.vx = this.vz = 0;
		this.journey = {
			x0: this.x,
			z0: this.z,
			x1: x,
			z1: z,
			yaw0: this.yaw,
			yaw1: this.yaw + wrap(yaw1 - this.yaw),
			level0: this.level,
			level1: level,
			pitch0: this.pitch,
			rise: this.level > 0.3 || level !== 0 ? 0 : clamp((far - 60) / 500, 0, 0.32),
			t: 0,
			seconds: clamp(2.4 + far / 85 + Math.abs(this.level - level) * 2, 2.4, 8)
		};
	}

	/** Rise or sink, staying over the same spot. */
	toLevel(level: number) {
		this.settle();
		this.press = 0;
		this.wantLevel = level;
		if (this.calm) this.level = level;
	}

	update(dt: number) {
		this.idle += dt;
		const j = this.journey;
		if (j) {
			j.t = Math.min(1, j.t + dt / j.seconds);
			const e = j.t * j.t * j.t * (j.t * (j.t * 6 - 15) + 10);
			this.x = lerp(j.x0, j.x1, e);
			this.z = lerp(j.z0, j.z1, e);
			this.yaw = this.wantYaw = lerp(j.yaw0, j.yaw1, e);
			this.pitch = this.wantPitch = lerp(j.pitch0, 0, e);
			this.level = this.wantLevel = lerp(j.level0, j.level1, e) + j.rise * Math.sin(Math.PI * e) ** 2;
			if (j.t >= 1) this.journey = null;
		} else this.steer(dt);
		this.aim();
	}

	private steer(dt: number) {
		const on = (...names: string[]) => names.some((n) => this.keys.has(n));
		const turn = Number(on('arrowleft')) - Number(on('arrowright'));
		const ahead = Number(on('arrowup', 'w')) - Number(on('arrowdown', 's'));
		const aside = Number(on('d')) - Number(on('a'));
		const up = Number(on('r', 'pageup')) - Number(on('f', 'pagedown'));
		if (turn || ahead || aside || up) this.idle = 0;
		const high = this.height;
		if (up) this.climb(up * dt * 0.3);
		this.wantYaw += turn * dt * 1.1 * (1 - high);
		const yaw = this.yaw * (1 - high);
		const speed = 17 + 330 * high;
		const along = aside - turn * high;
		const ax = (-Math.sin(yaw) * ahead + Math.cos(yaw) * along) * speed;
		const az = (-Math.cos(yaw) * ahead - Math.sin(yaw) * along) * speed;
		// Water: slow to gather way, slow to lose it.
		const k = 1 - Math.exp(-dt * (ax || az ? 1.5 : 1.1));
		this.vx += (ax - this.vx) * k;
		this.vz += (az - this.vz) * k;
		this.x += this.vx * dt;
		this.z += this.vz * dt;
		const s = 1 - Math.exp(-dt * 5);
		this.yaw += (this.wantYaw - this.yaw) * s;
		this.pitch += (this.wantPitch - this.pitch) * s;
		this.level += (this.wantLevel - this.level) * (1 - Math.exp(-dt * 2.4));

		// Stay on the lake; do not run aground; sink beside the land, not into it.
		const { layout } = this;
		const out = Math.hypot(this.x - layout.x, this.z - layout.z);
		const reach = layout.reach + 45;
		if (out > reach) {
			const pull = (1 - reach / out) * Math.min(1, dt * 3);
			this.x -= (this.x - layout.x) * pull;
			this.z -= (this.z - layout.z) * pull;
		}
		if (this.level < 0.25) {
			for (const i of layout.islands) {
				const dx = this.x - i.x;
				const dz = this.z - i.z;
				const d = Math.hypot(dx, dz) || 1;
				// Sinking, drift out until the whole flank of it is in view.
				const keep = i.radius + 7 + 58 * smoothstep(-0.05, -0.3, this.level);
				if (d < keep) {
					const push = ((keep - d) / d) * Math.min(1, dt * (this.level < -0.05 ? 0.9 : 4));
					this.x += dx * push;
					this.z += dz * push;
				}
			}
		}
		const y = this.eyeHeight();
		if (y < -4) {
			const over = this.ground(this.x, this.z) + 9 - y;
			if (over > 0) {
				const gx = this.ground(this.x + 4, this.z) - this.ground(this.x - 4, this.z);
				const gz = this.ground(this.x, this.z + 4) - this.ground(this.x, this.z - 4);
				const g = Math.hypot(gx, gz) || 1;
				const push = Math.min(over, 22) * dt * 1.6;
				this.x -= (gx / g) * push;
				this.z -= (gz / g) * push;
			}
		}
	}

	private eyeHeight() {
		const l = this.level;
		if (l >= 0) {
			const aspect = this.host.clientWidth / Math.max(1, this.host.clientHeight);
			const top = this.layout.reach * 2.28 * Math.max(1, Math.min(1.35, 1.45 / aspect));
			return EYE * Math.pow(top / EYE, l);
		}
		// Through the surface quickly, then down and down.
		const t = -l;
		return EYE - (EYE + 4) * smoothstep(0, 0.1, t) - DEEPEST * Math.pow(Math.max(0, t - 0.06) / 0.94, 1.15);
	}

	private aim() {
		const { camera } = this;
		const high = this.height;
		const y = this.eyeHeight();
		// On a narrow screen the whole lake will not fit: stay free to move about over it.
		const centred = smoothstep(0.55, 1, this.level);
		const x = lerp(this.x, this.layout.x, centred * smoothstep(0.6, 1.2, camera.aspect));
		const z = lerp(this.z, this.layout.z + 24, centred);
		const yaw = wrap(this.yaw) * (1 - high);
		const tilt = TILT * high;
		const back = high > 0.001 ? (y / Math.tan(Math.max(tilt, 0.35))) * high : 0;
		camera.position.set(x + Math.sin(yaw) * back, y, z + Math.cos(yaw) * back);
		camera.rotation.set(-tilt + this.pitch * (1 - high) + 0.045 * (1 - high), yaw, 0, 'YXZ');
		camera.near = y > 60 ? 5 : 0.3;
		camera.updateMatrixWorld();
	}

	/** Change level by hand. The surface holds you a little: it takes a push to break through. */
	private climb(by: number) {
		const next = this.wantLevel + by;
		if (this.wantLevel === 0 || next * this.wantLevel < 0) {
			this.wantLevel = 0;
			this.press = Math.sign(by) === Math.sign(this.press) ? this.press + by : by;
			if (Math.abs(this.press) > (by < 0 ? 0.09 : 0.03)) {
				this.wantLevel = Math.sign(this.press) * 0.03;
				this.press = 0;
			}
			return;
		}
		this.wantLevel = clamp(next, -1, 1);
	}

	/** The visitor takes over from any journey. */
	private settle() {
		this.idle = 0;
		if (!this.journey) return;
		this.journey = null;
		this.wantLevel = Math.abs(this.level) < 0.05 ? 0 : this.level;
	}

	private listen() {
		const { host } = this;
		const signal = this.abort.signal;
		const touched = () => {
			this.idle = 0;
			this.onInput();
		};
		addEventListener(
			'keydown',
			(e) => {
				if (e.metaKey || e.ctrlKey || e.altKey || (e.target as Element | null)?.closest?.('input, textarea, [data-panel]')) return;
				const key = e.key.toLowerCase();
				touched();
				if (!/^(arrow(up|down|left|right)|page(up|down)|[wasdrf])$/.test(key)) return;
				e.preventDefault();
				this.settle();
				this.keys.add(key);
			},
			{ signal }
		);
		addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()), { signal });
		addEventListener('blur', () => this.keys.clear(), { signal });
		addEventListener('pointermove', () => (this.idle = 0), { signal });
		// (on the whole view: the words lie over the canvas, and must not catch the wheel)
		(host.parentElement ?? host).addEventListener(
			'wheel',
			(e) => {
				e.preventDefault();
				touched();
				this.settle();
				const px = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
				// Scrolling moves you up and down; pinching zooms, as on any map.
				this.climb(e.ctrlKey ? clamp(px, -30, 30) * 0.006 : -clamp(px, -120, 120) * 0.0007);
			},
			{ signal, passive: false }
		);
		host.addEventListener(
			'pointerdown',
			(e) => {
				touched();
				if (e.button) return;
				host.setPointerCapture(e.pointerId);
				this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
				if (this.pointers.size === 1) this.moved = 0;
				this.spread = 0;
			},
			{ signal }
		);
		host.addEventListener(
			'pointermove',
			(e) => {
				const p = this.pointers.get(e.pointerId);
				if (!p) return;
				const dx = e.clientX - p.x;
				const dy = e.clientY - p.y;
				p.x = e.clientX;
				p.y = e.clientY;
				this.moved += Math.hypot(dx, dy);
				if (this.moved < 5) return;
				this.settle();
				if (this.pointers.size === 2) {
					const [a, b] = [...this.pointers.values()];
					const spread = Math.hypot(a.x - b.x, a.y - b.y);
					if (this.spread) this.climb(-(spread - this.spread) * 0.0028);
					this.spread = spread;
					return;
				}
				const high = this.height;
				const per = (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / host.clientHeight;
				this.wantYaw += dx * per * (this.camera.aspect > 1 ? 1.1 : 1.7) * (1 - high);
				this.wantPitch = clamp(this.wantPitch + dy * per * (1 - high), -1.2, 1.2);
				if (high > 0.02) {
					const reach = this.camera.position.y * per * high;
					this.x -= dx * reach;
					this.z -= dy * reach * 1.1;
				}
			},
			{ signal }
		);
		const lift = (e: PointerEvent) => {
			if (!this.pointers.delete(e.pointerId)) return;
			if (e.type === 'pointerup' && this.moved < 5 && this.pointers.size === 0) this.onTap(e.clientX, e.clientY);
		};
		host.addEventListener('pointerup', lift, { signal });
		host.addEventListener('pointercancel', lift, { signal });
	}
}
