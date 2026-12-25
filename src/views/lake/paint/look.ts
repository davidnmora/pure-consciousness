// The look of the lake as a whole. Every value here gets a slider on `/?tune`.
import { bool, color, defineParams, folder, num, type Values } from '../../../params/schema';

export const lookParams = defineParams('lake', 'Lake', {
	...folder('Paper', {
		paper: color('#f4f1ea'),
		grain: num(1, 0, 2, { hint: 'How much the tooth of the paper shows through the pigment' })
	}),
	...folder('Wash', {
		flat: num(0.35, 0, 1, { hint: '0 = every facet its own tone, 1 = one soft even wash' }),
		bleed: num(0.6, 0, 1, { hint: 'Blurred strokes soaking into the wash' }),
		strokes: num(0.8, 0, 1, { hint: 'Crisp brush strokes over the wash' }),
		stray: num(0.45, 0, 1, { hint: 'How far strokes may wander past the edge of a shape' }),
		pooling: num(0.2, 0, 0.6, { hint: 'Pigment gathering at the edge of a wash' }),
		wobble: num(1, 0, 3, { hint: 'Unsteadiness of the hand' }),
		outline: num(0.75, 0, 1, { hint: 'Pencil round the edges' }),
		pencil: color('#5b5f68')
	}),
	...folder('Air', {
		sunAngle: num(215, 0, 360, { step: 1 }),
		sunHeight: num(0.3, 0.05, 1),
		haze: num(0.0075, 0, 0.03, { step: 0.0005, hint: 'Things fade to bare paper with distance' }),
		mist: num(0.75, 0, 1, { hint: 'Low mist lying on the water' }),
		mistHeight: num(9, 0, 40),
		clouds: num(0.5, 0, 1, { hint: 'Strength of the wash in the sky' }),
		wind: num(0.25, 0, 2)
	}),
	...folder('Water', {
		water: num(0.62, 0, 1, { hint: 'Strength of the wash on the water' }),
		reflection: num(0.5, 0, 1),
		ripple: num(16, 0, 60, { hint: 'How far a reflection is pulled about, in pixels' }),
		streaks: num(0.5, 0, 1)
	}),
	...folder('Below', {
		ink: color('#17324a', { hint: 'The colour of the deep' }),
		glow: num(1, 0, 3, { hint: 'Strength of the lights' }),
		murk: num(0.0095, 0, 0.04, { step: 0.0005, hint: 'How quickly things are lost in the water' }),
		voidColor: color('#f7f3ea', { hint: 'What is left at the very bottom' })
	}),
	...folder('Quality', {
		resolution: num(1.5, 0.5, 2, { step: 0.25, hint: 'Cap on device pixel ratio' }),
		animate: bool(true)
	})
});

export type Look = Values<typeof lookParams.schema>;
