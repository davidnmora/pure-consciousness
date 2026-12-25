// What each chapter looks like here. All of the lake's own ideas about the book are in this file:
// the data knows nothing of islands, trees or colours. A chapter with no entry gets a plain one.
import type { ChapterId } from '../../model/types';
import type { RGB } from '../../util/vec';

export type Feature =
	| 'pine' | 'tree' | 'blossom' | 'birch' | 'willow' | 'bare' | 'reeds' | 'grass' | 'flowers' | 'stones'
	| 'monolith' | 'cairn' | 'henge' | 'spiral' | 'arch' | 'ring' | 'gate' | 'lantern' | 'hut' | 'tower' | 'jetty'
	| 'boat' | 'bench' | 'steps' | 'crystal' | 'twin' | 'elephant' | 'crumble' | 'floating' | 'posts' | 'bell' | 'bridge';

export interface IslandStyle {
	radius: number;
	height: number;
	ground: keyof typeof GROUNDS;
	features: [Feature, number][];
	/** Hollow in the middle, with the lake inside it. */
	atoll?: boolean;
	/** No pigment at all: only the pencil. */
	blank?: boolean;
}

const c = (light: RGB, dark: RGB) => ({ light, dark });
export const GROUNDS = {
	moss: c([0.74, 0.8, 0.58], [0.4, 0.52, 0.4]),
	meadow: c([0.84, 0.84, 0.58], [0.52, 0.6, 0.38]),
	sand: c([0.95, 0.89, 0.76], [0.74, 0.65, 0.54]),
	rock: c([0.82, 0.8, 0.78], [0.47, 0.48, 0.54]),
	heath: c([0.84, 0.74, 0.78], [0.52, 0.45, 0.56]),
	dusk: c([0.56, 0.62, 0.7], [0.27, 0.33, 0.48]),
	snow: c([0.97, 0.97, 0.98], [0.74, 0.79, 0.87])
};

const i = (radius: number, height: number, ground: IslandStyle['ground'], features: [Feature, number][], more: Partial<IslandStyle> = {}): IslandStyle => ({
	radius,
	height,
	ground,
	features,
	...more
});

const ISLANDS: Record<ChapterId, IslandStyle> = {
	intro: i(13, 1.6, 'sand', [['jetty', 1], ['boat', 1], ['grass', 90], ['reeds', 40], ['birch', 2]]),
	1: i(13, 2.2, 'moss', [['willow', 2], ['grass', 80], ['stones', 3]]),
	2: i(15, 4.5, 'meadow', [['tree', 1], ['grass', 130], ['flowers', 20]]),
	3: i(13, 0.9, 'moss', [['reeds', 260], ['bell', 1]]),
	4: i(13, 2.4, 'meadow', [['birch', 9], ['grass', 70], ['flowers', 24]]),
	5: i(15, 1.8, 'sand', [['stones', 7], ['grass', 40]], { atoll: true }),
	6: i(12, 1.6, 'rock', [['monolith', 1], ['stones', 5], ['grass', 24]]),
	7: i(12, 1.7, 'sand', [['cairn', 3], ['stones', 5], ['grass', 30]]),
	8: i(12, 1.5, 'moss', [['boat', 1], ['reeds', 70], ['bare', 1], ['grass', 40]]),
	9: i(10, 1.1, 'sand', [['stones', 1], ['grass', 26]]),
	10: i(12, 2.2, 'meadow', [['posts', 1], ['grass', 110], ['stones', 4]]),
	11: i(15, 2.2, 'moss', [['bridge', 1], ['tree', 4], ['grass', 70]]),
	12: i(15, 2.6, 'meadow', [['flowers', 150], ['grass', 190], ['tree', 1]]),
	13: i(13, 2.6, 'moss', [['hut', 1], ['pine', 4], ['jetty', 1], ['grass', 60], ['lantern', 1]]),
	14: i(13, 2.4, 'meadow', [['bench', 1], ['tree', 1], ['grass', 80], ['boat', 1]]),
	15: i(15, 3.4, 'meadow', [['blossom', 7], ['flowers', 60], ['grass', 60]]),
	16: i(11, 0.7, 'sand', [['stones', 1]]),
	17: i(15, 2.0, 'heath', [['ring', 1], ['grass', 50]], { atoll: true }),
	18: i(13, 2.4, 'sand', [['lantern', 9], ['steps', 1], ['grass', 40]]),
	19: i(12, 4.0, 'rock', [['tower', 1], ['stones', 7], ['grass', 40]]),
	20: i(15, 3.6, 'dusk', [['pine', 11], ['stones', 4]]),
	21: i(13, 2.2, 'dusk', [['floating', 11], ['bare', 2], ['lantern', 2]]),
	22: i(15, 1.6, 'meadow', [['henge', 12], ['grass', 90]]),
	23: i(17, 0.8, 'sand', [['posts', 9], ['grass', 24]], { atoll: true }),
	24: i(13, 1.8, 'heath', [['arch', 1], ['bare', 1], ['grass', 40]]),
	25: i(12, 2.6, 'rock', [['crumble', 34], ['bare', 1], ['grass', 30]]),
	26: i(15, 3.8, 'moss', [['tree', 2], ['stones', 2], ['grass', 100]]),
	27: i(12, 2.0, 'sand', [['gate', 1], ['steps', 1], ['grass', 50]]),
	28: i(13, 1.8, 'snow', [['crystal', 13], ['stones', 4]]),
	29: i(16, 17, 'rock', [['pine', 7], ['stones', 6]]),
	30: i(13, 2.0, 'moss', [['twin', 1], ['grass', 70], ['stones', 3]]),
	31: i(13, 2.4, 'snow', [['tree', 2], ['stones', 4], ['gate', 1]], { blank: true }),
	32: i(14, 3.0, 'moss', [['steps', 1], ['hut', 1], ['stones', 6], ['pine', 3], ['grass', 60]]),
	33: i(15, 1.6, 'moss', [['spiral', 34], ['grass', 80]]),
	34: i(19, 1.8, 'meadow', [['elephant', 1], ['tree', 2], ['grass', 130], ['reeds', 50]]),
	epilogue: i(15, 2.6, 'meadow', [['blossom', 3], ['lantern', 4], ['flowers', 90], ['birch', 4], ['bench', 1], ['grass', 90]])
};

export const islandStyle = (id: ChapterId): IslandStyle => ISLANDS[id] ?? i(12, 2, 'moss', [['grass', 60], ['stones', 3]]);

export interface Place {
	x: number;
	z: number;
	/** Tint of the paper while you are there. */
	air: RGB;
	/** Pigment of its sky and water. */
	sky: RGB;
}

/** Where each theme lies on the lake (x east, z south), and the weather there. */
export const PLACES: Record<string, Place> = {
	arriving: { x: 0, z: 345, air: [1, 0.985, 0.955], sky: [0.6, 0.75, 0.8] },
	rest: { x: -185, z: 235, air: [0.985, 1, 0.98], sky: [0.55, 0.75, 0.71] },
	clarity: { x: 165, z: 215, air: [1, 1, 1], sky: [0.5, 0.73, 0.88] },
	fullness: { x: 345, z: 55, air: [1, 0.972, 0.95], sky: [0.87, 0.67, 0.68] },
	time: { x: 45, z: 45, air: [0.995, 0.98, 0.94], sky: [0.74, 0.7, 0.56] },
	'body-space': { x: -210, z: 10, air: [0.99, 0.985, 0.955], sky: [0.6, 0.71, 0.6] },
	night: { x: -350, z: -165, air: [0.66, 0.71, 0.86], sky: [0.34, 0.4, 0.62] },
	self: { x: 205, z: -105, air: [0.97, 0.96, 0.995], sky: [0.6, 0.59, 0.8] },
	nondual: { x: -75, z: -165, air: [1, 0.98, 0.935], sky: [0.84, 0.7, 0.5] },
	knowing: { x: 60, z: -325, air: [1, 1, 0.995], sky: [0.68, 0.76, 0.84] },
	returning: { x: 330, z: -300, air: [0.985, 1, 0.955], sky: [0.61, 0.76, 0.56] }
};
export const ELSEWHERE: Place = { x: 0, z: 0, air: [1, 0.99, 0.97], sky: [0.58, 0.72, 0.78] };
