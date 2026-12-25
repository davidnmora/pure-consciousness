// Where every island lies. Themes sit where style.ts puts them; the chapters of a theme spread out
// round its middle and are then nudged apart. The same library always gives the same lake.
import type { Library } from '../../model/library';
import type { Chapter, Theme } from '../../model/types';
import { createRandom } from '../../util/random';
import { ELSEWHERE, islandStyle, PLACES, type IslandStyle, type Place } from './style';

export interface Island {
	chapter: Chapter;
	theme: Theme | undefined;
	place: Place;
	style: IslandStyle;
	x: number;
	z: number;
	radius: number;
}

export interface Layout {
	islands: Island[];
	/** The lake's middle and reach. */
	x: number;
	z: number;
	reach: number;
}

export function layOut(library: Library): Layout {
	const random = createRandom(7);
	const islands: Island[] = library.chapters.map((chapter) => {
		const theme = library.theme(chapter.id);
		const place = (theme && PLACES[theme.id]) ?? ELSEWHERE;
		const style = islandStyle(chapter.id);
		const nth = theme?.chapters.indexOf(chapter.id) ?? 0;
		const angle = nth * 2.39996 + place.x * 0.01;
		const out = (theme?.chapters.length ?? 1) > 1 ? 40 * Math.sqrt(nth + 0.6) : 0;
		return { chapter, theme, place, style, radius: style.radius, x: place.x + Math.cos(angle) * out * 1.25 + random.range(-6, 6), z: place.z + Math.sin(angle) * out + random.range(-6, 6) };
	});
	for (let pass = 0; pass < 120; pass++) {
		for (const a of islands) {
			for (const b of islands) {
				if (a === b) continue;
				const dx = b.x - a.x;
				const dz = b.z - a.z;
				const d = Math.hypot(dx, dz) || 1;
				const want = a.radius + b.radius + (a.theme === b.theme ? 34 : 62);
				if (d < want) {
					const push = ((want - d) / d) * 0.25;
					a.x -= dx * push;
					a.z -= dz * push;
					b.x += dx * push;
					b.z += dz * push;
				}
			}
		}
	}
	const xs = islands.map((i) => i.x);
	const zs = islands.map((i) => i.z);
	const x = (Math.min(...xs) + Math.max(...xs)) / 2;
	const z = (Math.min(...zs) + Math.max(...zs)) / 2;
	return { islands, x, z, reach: Math.max(...islands.map((i) => Math.hypot(i.x - x, i.z - z) + i.radius)) };
}
