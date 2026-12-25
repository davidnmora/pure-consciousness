// The lake: a view of the book as an archipelago painted in watercolor. Each chapter is an island,
// each theme a part of the water. See style.ts for how it looks and layout.ts for where things are.
import { createPanel } from '../../params/panel';
import { lookParams, type Look } from './paint/look';
import type { LooseValues } from '../../params/schema';
import { clamp, smoothstep, type RGB, type Vec3 } from '../../util/vec';
import type { CreateView } from '../view';
import { createCompass } from './compass';
import { Drift } from './drift';
import { createGround, type Ridge } from './ground';
import { paintIsland } from './islands';
import { layOut, type Island } from './layout';
import { hangVoices, lampLights, ridgeThreads, voiceLights, voicePath } from './lights';
import { Painter, type Painted, type Weather } from './paint/painter';
import { ISLANDS, RIPPLES } from './paint/shaders';
import { ELSEWHERE } from './style';
import { Words } from './words';
import './lake.css';

/** How near an island you are "at" it. */
const NEAR = 32;

export const createLake: CreateView = (host, library, session) => {
	host.classList.add('lake');
	const canvas = document.createElement('canvas');
	const words = document.createElement('div');
	words.className = 'words';
	host.append(canvas, words);

	const look: Look = { ...lookParams.defaults };
	const layout = layOut(library);
	const byChapter = new Map(layout.islands.map((i) => [i.chapter.id, i]));
	const painter = new Painter(canvas);

	// the strongest links become ridges and threads: each chapter's best three
	const kept = new Set<string>();
	for (const c of library.chapters) for (const r of library.related(c.id, 3)) kept.add([c.id, r.chapter.id].sort().join('|'));
	const ridges: Ridge[] = library.links
		.filter((l) => kept.has([l.a, l.b].sort().join('|')))
		.map((l) => {
			const [a, b] = [byChapter.get(l.a)!, byChapter.get(l.b)!];
			return { ax: a.x, az: a.z, bx: b.x, bz: b.z, strength: clamp(l.strength) };
		});
	const ground = createGround(layout, ridges);
	const drift = new Drift(canvas, layout, ground.height);

	const painted: { island: Island; parts: Painted }[] = [];
	const lamps: Vec3[] = [];
	for (const island of layout.islands) {
		const made = paintIsland(island.style, 100 + island.chapter.order * 17);
		const parts = painter.add(made.data);
		parts.setPosition(island.x, 0, island.z);
		painted.push({ island, parts });
		for (const l of made.lamps) lamps.push([l[0] + island.x, l[1], l[2] + island.z]);
	}
	// The land below is heavy and unseen from above: painted a moment later.
	let land: Painted | null = null;
	const later = setTimeout(() => {
		land = painter.add(ground.paint());
	}, 700);

	const voices = hangVoices(library, layout, ground.height);
	const indexOf = new Map(voices.map((v, i) => [v.person.id, i]));
	const voiceDabs = painter.addLights(voices.length);
	voiceDabs.set(voiceLights(voices));
	const beads = ridgeThreads(ridges);
	const threads = painter.addLights(beads.length / 11);
	threads.set(beads);
	const path = painter.addLights(9000);
	const lampDabs = painter.addLights(Math.max(1, lamps.length));
	lampDabs.set(lampLights(lamps));

	const islandUniform = new Float32Array(ISLANDS * 3).fill(1e6);
	const tintUniform = new Float32Array(ISLANDS * 3);
	layout.islands.slice(0, ISLANDS).forEach((i, k) => {
		islandUniform.set([i.x, i.z, i.radius * 0.96], k * 3);
		tintUniform.set(i.place.sky, k * 3);
	});
	const ripples = new Float32Array(RIPPLES * 3).fill(-1);
	let nextRipple = 0;
	const ripple = (x: number, z: number) => {
		ripples.set([x, z, 0], nextRipple * 3);
		nextRipple = (nextRipple + 1) % RIPPLES;
	};

	// --- voices: pointed at, or followed
	let pointed = -1;
	let pathKey = '';
	const wordsOver = new Words(words, library, session, layout, (quote) => (pointed = quote ? (indexOf.get(quote.person) ?? -1) : -1));
	const pick = (x: number, y: number) => {
		let best = -1;
		let near = 26;
		const { camera } = drift;
		voices.forEach((v, i) => {
			p.set(...v.at).project(camera);
			if (p.z > 1) return;
			const d = Math.hypot((p.x * 0.5 + 0.5) * canvas.clientWidth - x, (0.5 - p.y * 0.5) * canvas.clientHeight - y);
			if (d < near && camera.position.distanceTo(q.set(...v.at)) < 170) {
				near = d;
				best = i;
			}
		});
		return best;
	};
	const p = drift.camera.position.clone();
	const q = p.clone();
	const isBelow = () => drift.camera.position.y < 0;
	const hover = (e: PointerEvent) => {
		if (!isBelow() || e.pointerType === 'touch') return;
		pointed = pick(e.clientX, e.clientY);
		canvas.style.cursor = pointed >= 0 ? 'pointer' : '';
	};
	canvas.addEventListener('pointermove', hover);

	// --- going places
	const standBy = (island: Island, fromX: number, fromZ: number): [number, number] => {
		// Stop short of it, on the side we come from, but never with another island in the way.
		const from = Math.atan2(fromZ - island.z, fromX - island.x);
		const off = island.radius + 17;
		let best = from;
		for (let k = 0; k < 16; k++) {
			const a = from + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.35;
			const [x, z] = [island.x + Math.cos(a) * off, island.z + Math.sin(a) * off];
			if (layout.islands.every((i) => i === island || Math.hypot(i.x - x, i.z - z) > i.radius + 11)) {
				best = a;
				break;
			}
		}
		return [island.x + Math.cos(best) * off, island.z + Math.sin(best) * off];
	};
	const goTo = (island: Island, level = 0) => {
		const [x, z] = standBy(island, drift.x, drift.z);
		drift.travel(x, z, island.x, island.z, level);
	};
	drift.onTap = (x, y) => {
		if (isBelow()) {
			const i = pick(x, y);
			// A light carries you up to its words.
			if (i >= 0) session.go({ voice: voices[i].person.id, chapter: voices[i].person.chapters[0], quote: null, reading: false });
			return;
		}
		if (session.now.quote || session.now.reading) return session.go({ quote: null, reading: false }, false);
		const { camera } = drift;
		p.set((x / canvas.clientWidth) * 2 - 1, 1 - (y / canvas.clientHeight) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
		const eye = camera.position;
		const t = p.y < -1e-3 ? -eye.y / p.y : 1e9;
		const [gx, gz] = [eye.x + p.x * t, eye.z + p.z * t];
		// An island under the pointer: as a disc from above, as a standing shape from the water.
		let hit: Island | null = null;
		let nearest = 260;
		for (const i of layout.islands) {
			const along = (i.x - eye.x) * p.x + (i.z - eye.z) * p.z;
			const aside = Math.abs((i.x - eye.x) * p.z - (i.z - eye.z) * p.x) / Math.hypot(p.x, p.z);
			const rise = eye.y + (p.y / Math.hypot(p.x, p.z)) * along;
			const over = Math.hypot(i.x - gx, i.z - gz) < i.radius + 5 + drift.height * 12;
			const facing = drift.height < 0.3 && along > 0 && along < nearest && aside < i.radius && rise > -1 && rise < i.style.height + 12;
			if (over || facing) {
				hit = i;
				nearest = Math.min(nearest, along);
			}
		}
		if (hit) return session.go({ chapter: hit.chapter.id });
		if (t > 1e8) return;
		ripple(gx, gz);
		const far = Math.hypot(gx - drift.x, gz - drift.z);
		const reach = drift.height > 0.3 ? 1 : Math.min(1, 70 / far);
		const [nx, nz] = [drift.x + (gx - drift.x) * reach, drift.z + (gz - drift.z) * reach];
		drift.travel(nx, nz, nx + (nx - drift.x), nz + (nz - drift.z), 0);
	};
	const off = session.on((now, before, travel) => {
		if (!travel) return;
		const island = now.chapter && byChapter.get(now.chapter);
		if (island && (now.chapter !== before.chapter || Math.abs(drift.level) > 0.02 || now.quote !== before.quote || now.voice !== before.voice)) {
			const here = Math.hypot(drift.x - island.x, drift.z - island.z) < island.radius + 24 && Math.abs(drift.level) < 0.02;
			if (!here) goTo(island);
		}
	});

	const compass = createCompass(host, drift);

	// --- where we begin
	const first = (session.now.chapter && byChapter.get(session.now.chapter)) || layout.islands[0];
	const [startX, startZ] = standBy(first, first.x + (first.x - layout.x), first.z + (first.z - layout.z));
	drift.place(startX, startZ, Math.atan2(startX - first.x, startZ - first.z));

	// --- the air of wherever we are
	const air: RGB = [...first.place.air];
	const sky: RGB = [...first.place.sky];
	const blend = (dt: number) => {
		const total = [0, 0, 0, 0, 0, 0];
		let sum = 0;
		const add = (a: RGB, s: RGB, w: number) => {
			for (let k = 0; k < 3; k++) {
				total[k] += a[k] * w;
				total[k + 3] += s[k] * w;
			}
			sum += w;
		};
		add(ELSEWHERE.air, ELSEWHERE.sky, 0.08 + drift.height * 6);
		for (const i of layout.islands) add(i.place.air, i.place.sky, Math.exp(-((drift.x - i.x) ** 2 + (drift.z - i.z) ** 2) / 6500));
		const k = 1 - Math.exp(-dt * 1.4);
		for (let c = 0; c < 3; c++) {
			air[c] += (total[c] / sum - air[c]) * k;
			sky[c] += (total[c + 3] / sum - sky[c]) * k;
		}
	};

	const params = new URLSearchParams(location.search);
	let panel: { dispose(): void } | null = null;
	if (params.has('tune')) {
		const box = document.createElement('div');
		box.className = 'tune';
		host.append(box);
		panel = createPanel(box, lookParams, look as LooseValues, { onChange() {} });
	}

	let veil = 0;
	let dawn = params.has('shot') || session.now.chapter ? 0.2 : 1;
	let time = Math.random() * 100 + 20;
	let last = performance.now();
	let raf = 0;
	let drip = 6;
	const frame = (now: number) => {
		raf = requestAnimationFrame(frame);
		const dt = Math.min(0.05, (now - last) / 1000);
		last = now;
		if (look.animate) time += drift.calm ? dt * 0.25 : dt;
		drift.update(dt);
		blend(dt);
		const { camera, level } = drift;
		const y = camera.position.y;
		const below = y < 0;
		const high = drift.height;

		// Where we have drifted to is where we are.
		if (!drift.travelling && Math.abs(level) < 0.2) {
			// We stay where we are until we have left it, however near its neighbour.
			const still = session.now.chapter ? byChapter.get(session.now.chapter) : undefined;
			let at: Island | null = still && Math.hypot(still.x - drift.x, still.z - drift.z) < still.radius + 24 ? still : null;
			if (!at) for (const i of layout.islands) if (Math.hypot(i.x - drift.x, i.z - drift.z) < i.radius + NEAR && (!at || Math.hypot(i.x - drift.x, i.z - drift.z) < Math.hypot(at.x - drift.x, at.z - drift.z))) at = i;
			const id = at?.chapter.id ?? null;
			const s = session.now;
			if (id !== s.chapter && !s.reading && !s.quote) session.go({ chapter: id }, false);
		}

		const grown = 1 + 0.75 * high;
		for (const { island, parts } of painted) parts.setScale(grown), (parts.visible = high > 0.15 || Math.hypot(island.x - camera.position.x, island.z - camera.position.z) < 380);
		if (land) land.visible = below;
		voiceDabs.mesh.visible = threads.mesh.visible = below;
		lampDabs.mesh.visible = !below;

		// A followed or pointed-at voice draws its way across the lake.
		const following = session.now.voice ? (indexOf.get(session.now.voice) ?? -1) : -1;
		const voice = pointed >= 0 ? pointed : following;
		const key = `${voice}/${below}/${Math.round(high * 12)}`;
		if (key !== pathKey) {
			pathKey = key;
			path.set(voice < 0 ? new Float32Array(0) : voicePath(voices[voice].person, layout, voice, high, below, pointed >= 0 ? voices[voice].at : undefined));
		}

		for (let i = 0; i < RIPPLES; i++) if (ripples[i * 3 + 2] >= 0 && (ripples[i * 3 + 2] += dt) > 7) ripples[i * 3 + 2] = -1;
		drip -= dt;
		if (drip < 0 && !below && high < 0.2 && !drift.calm) {
			drip = 5 + Math.random() * 9;
			const a = drift.yaw + (Math.random() - 0.5) * 1.2;
			const r = 9 + Math.random() * 26;
			ripple(drift.x - Math.sin(a) * r, drift.z - Math.cos(a) * r);
		}

		const s = session.now;
		const wantVeil = s.reading ? 0.72 : s.quote ? 0.62 : 0;
		veil += (wantVeil - veil) * (1 - Math.exp(-dt * 2));
		dawn = Math.max(0, dawn - dt / (dawn > 0.2 || !session.now.chapter ? 5 : 1.2));
		// Near the bottom everything lets go of its shape.
		const bottom = smoothstep(-60, -104, y);
		// Breaking the surface: a moment of nothing but wet paper.
		const crossing = Math.exp(-((y / 0.9) ** 2)) * 0.55;
		const weather: Weather = {
			air,
			sky,
			below: smoothstep(0.4, -5, y),
			void: Math.max(bottom, dawn, crossing),
			veil,
			haze: below ? 1 : Math.pow(1 - high, 2) * 0.97 + 0.03,
			voice,
			mirror: high < 0.6,
			shore: [layout.x, layout.z, layout.reach + 75],
			islands: islandUniform,
			tints: tintUniform,
			ripples
		};
		document.body.classList.toggle('below', y < 0.5);
		document.body.classList.toggle('nothing', bottom > 0.6);
		document.body.classList.toggle('above', level > 0.35);
		document.body.classList.toggle('still', drift.idle > 40);
		document.body.classList.toggle('dusk', air[2] - air[0] > 0.1 && high < 0.5);
		wordsOver.update(dt, drift);
		compass.update(level);
		painter.render(camera, look, time, weather);
		(window as unknown as Record<string, unknown>).__ready = true;
	};
	raf = requestAnimationFrame(frame);
	Object.assign(window, { __lake: { drift, layout, look, voices, goTo: (id: string, level = 0) => goTo(byChapter.get(id)!, level) } });

	return {
		dispose() {
			cancelAnimationFrame(raf);
			clearTimeout(later);
			off();
			panel?.dispose();
			drift.dispose();
			compass.dispose();
			painter.dispose();
			host.replaceChildren();
			host.classList.remove('lake');
		}
	};
};
