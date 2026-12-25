// All GLSL for the lake. The technique is after Wild's watercolor tree
// (https://tree.by.wild.builders/), by way of the `redwoods` painter: a plain 3D render is treated
// as data, and the picture is rebuilt from it as pigment on paper. What is new here is the water:
// the same scene is painted twice, once upright and once mirrored in the surface, and below the
// surface the picture turns over into light pigment on dark paper.

const HEADER = /* glsl */ `precision highp float;
`;

const NOISE = /* glsl */ `
float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
		mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
		f.y
	);
}
float fbm(vec2 p) {
	float amplitude = 0.5, sum = 0.0;
	for (int i = 0; i < 4; i++) {
		sum += amplitude * vnoise(p);
		p = p * 2.03 + 17.1;
		amplitude *= 0.5;
	}
	return sum / 0.9375;
}
`;

// 0 clear .. 1 lost, for a point seen from an eye: distance, low mist on the water, and things so
// near that they would block the way.
const FOG = /* glsl */ `
uniform float uTime;
uniform vec4 uFog;        // haze per unit, mist amount, mist height, below the water (0/1)
float fogFrom(vec3 world, vec3 eye) {
	float d = distance(world, eye);
	float haze = 1.0 - exp(-pow(d * uFog.x, 1.25));
	float lumpy = smoothstep(0.25, 0.8, fbm(world.xz * 0.016 + vec2(uTime * 0.012, uTime * 0.005)));
	float low = smoothstep(uFog.z * (0.5 + lumpy), 0.0, abs(world.y));
	float mist = uFog.y * low * lumpy * smoothstep(12.0, 90.0, d) * (1.0 - uFog.w);
	float near = 1.0 - smoothstep(1.2, 4.5, d);
	return clamp(max(1.0 - (1.0 - haze) * (1.0 - mist), near), 0.0, 1.0);
}
`;

const WORLD = /* glsl */ `${FOG}
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
uniform vec3 uSun;
uniform float uWind;
uniform float uMirror;    // 1 as it stands, -1 mirrored in the water
uniform float uSide;      // 1 paint what is above the water, -1 what is below

float toneAt(vec3 n) {
	return smoothstep(0.0, 1.0, 0.5 + 0.5 * clamp(dot(n, uSun) * 0.8 + n.y * 0.25, -1.0, 1.0));
}
// Above the water, the wind; below it, a slow current.
vec3 sway(vec3 p) {
	float phase = modelMatrix[3].x * 0.13 + modelMatrix[3].z * 0.07 + p.x * 0.05;
	vec2 push = vec2(sin(uTime * 0.6 + phase), cos(uTime * 0.43 + phase * 1.7));
	p.xz += push * uWind * 0.0022 * p.y * max(p.y, 0.0);
	return p;
}
`;

export const fullscreenVS = /* glsl */ `${HEADER}
in vec3 position;
out vec2 vUV;
void main() {
	vUV = position.xy * 0.5 + 0.5;
	gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// --- paper: cold-pressed grain, drawn once per size. a = grain height
export const paperFS = /* glsl */ `${HEADER}${NOISE}
uniform float uDpr;
out vec4 outColor;
float height(vec2 p) {
	return 0.5 * vnoise(p * 0.46) + 0.3 * vnoise(p * 0.97 + 31.0) + 0.2 * fbm(p * 0.13 + 7.0);
}
void main() {
	vec2 p = gl_FragCoord.xy / uDpr;
	float h = height(p);
	float slope = (h - height(p + vec2(1.1, 0.0))) + (height(p + vec2(0.0, 1.1)) - h);
	float blotch = fbm(p * 0.0035 + 2.0) - 0.5;
	outColor = vec4(vec3(0.5 + slope * 0.12 + blotch * 0.03), h);
}
`;

// --- wash: the meshes, into two targets at once
// pigment: rgb colour, a = painted. aux: r thing id, g fog, b 1 = a reflection, a = 1
export const washVS = /* glsl */ `${HEADER}${NOISE}${WORLD}
in vec3 position;
in vec3 normal;
in vec3 light;
in vec3 dark;
in float id;
out vec3 vWorld;
out float vHeight;
flat out vec3 vColor;
flat out float vId;
void main() {
	vec4 world = modelMatrix * vec4(sway(position), 1.0);
	vHeight = world.y;
	world.y *= uMirror;
	vWorld = world.xyz;
	vColor = mix(dark, light, toneAt(normalize(mat3(modelMatrix) * normal)));
	vId = id;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;
export const washFS = /* glsl */ `${HEADER}${NOISE}${WORLD}
in vec3 vWorld;
in float vHeight;
flat in vec3 vColor;
flat in float vId;
layout(location = 0) out vec4 outPigment;
layout(location = 1) out vec4 outAux;
void main() {
	if (vHeight * uSide < 0.0) discard;
	outPigment = vec4(vColor, 1.0);
	outAux = vec4(vId, fogFrom(vWorld, cameraPosition), uMirror < 0.0 ? 1.0 : 0.0, 1.0);
}
`;

// --- strokes: one quad per anchor point, aimed along its tangent on screen. An anchor hidden
// behind something collapses to nothing, so strokes are never cut in half.
export const strokeVS = /* glsl */ `${HEADER}${NOISE}${WORLD}
in vec3 position;
in vec3 iPosition;
in vec3 iTangent;
in vec3 iNormal;
in vec2 iSize;
in vec2 iRandom;
in vec3 iLight;
in vec3 iDark;
in vec2 iStyle;
uniform vec2 uViewport;
uniform vec2 uNearFar;
uniform sampler2D uDepth;
out vec2 vUV;
out float vAspect;
out float vSeed;
out vec4 vColor;
out float vBend;
out float vLoose;
float linearDepth(float d) {
	float z = d * 2.0 - 1.0;
	return 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x));
}
void main() {
	mat4 viewProj = projectionMatrix * viewMatrix;
	vec3 flip = vec3(1.0, uMirror, 1.0);
	vec3 n = normalize(mat3(modelMatrix) * iNormal);
	vec3 t = normalize(mat3(modelMatrix) * iTangent) * flip;
	vec3 anchor = (modelMatrix * vec4(sway(iPosition), 1.0)).xyz;
	float side = step(0.0, anchor.y * uSide);
	anchor *= flip;
	vec3 lifted = anchor + n * flip * 0.03 * iSize.x;
	vec4 centre = viewProj * vec4(lifted, 1.0);
	vec3 ndc = centre.xyz / centre.w;
	float scene = linearDepth(texture(uDepth, ndc.xy * 0.5 + 0.5).r);
	float self = linearDepth(ndc.z * 0.5 + 0.5);
	float visible = side * step(0.0, centre.w) * step(self, scene + 0.2 + 0.006 * self) * step(-1.0, ndc.z) * step(ndc.z, 1.0);

	float tone = toneAt(n) + (iRandom.y - 0.5) * 0.35;
	vec3 color = mix(iDark, iLight, clamp(tone, 0.0, 1.0));
	float alpha = iStyle.x * mix(1.0, 0.7, smoothstep(0.45, 1.0, tone)) * (1.0 - fogFrom(anchor, cameraPosition));

	vec2 pixel = uViewport * 0.5;
	vec4 ahead = viewProj * vec4(lifted + t * iSize.x * 0.5, 1.0);
	vec2 along = (ahead.xy / ahead.w - ndc.xy) * pixel;
	float perPixel = iSize.x * 0.5 * pixel.y * projectionMatrix[1][1] / centre.w;
	float halfLength = clamp(length(along), perPixel * 0.35, perPixel * 1.2);
	float halfWidth = iSize.y / iSize.x * perPixel;
	visible *= step(0.35, halfLength);
	vec2 direction = length(along) > 1e-3 ? normalize(along) : vec2(1.0, 0.0);
	vec2 offset = direction * position.x * halfLength + vec2(-direction.y, direction.x) * position.y * halfWidth;

	vUV = position.xy;
	vAspect = halfLength / max(halfWidth, 1e-3);
	vSeed = iRandom.x;
	vLoose = iStyle.y;
	vBend = (fract(iRandom.x * 7.13) - 0.5) * mix(0.4, 1.5, iStyle.y);
	vColor = vec4(color, alpha);
	gl_Position = vec4(ndc.xy + offset / pixel, 0.0, 1.0) * visible + vec4(2.0, 2.0, 2.0, 1.0) * (1.0 - visible);
}
`;
export const strokeFS = /* glsl */ `${HEADER}${NOISE}
in vec2 vUV;
in float vAspect;
in float vSeed;
in vec4 vColor;
in float vBend;
in float vLoose;
out vec4 outColor;
void main() {
	float x = vUV.x;
	float y = vUV.y * 1.3 + vBend * (x * x - 0.35);
	// The brush lands full and lifts off thin, with an unsteady, lumpy edge.
	float halfWidth = 0.9 - mix(0.12, 0.6, fract(vSeed * 13.7)) * smoothstep(-0.3, 1.0, x);
	halfWidth += (vnoise(vec2(x * 2.6 + vSeed * 37.0, vSeed * 11.0)) - 0.5) * 0.3;
	halfWidth += (vnoise(vec2(x * 1.1 + vSeed * 91.0, vSeed * 5.0)) - 0.5) * 0.5 * vLoose;
	float cap = max(abs(x) * vAspect - (vAspect - 1.0), 0.0);
	halfWidth *= sqrt(max(1.0 - cap * cap, 0.0));
	float d = abs(y) - halfWidth;
	float alpha = 1.0 - smoothstep(-fwidth(d) * 1.5, 0.0, d);
	alpha *= 1.0 - vLoose * 0.5 * smoothstep(0.35, 0.75, vnoise(vec2(x * 1.6 + vSeed * 17.0, vSeed * 3.0)));
	float bristle = vnoise(vec2(y * 7.0 + vSeed * 53.0, x * 1.2));
	alpha *= 1.0 - smoothstep(0.3, 1.0, x) * step(0.62, bristle) * 0.85;
	vec3 color = vColor.rgb * (1.0 - 0.09 * smoothstep(-0.35, 0.0, d));
	alpha *= vColor.a;
	outColor = vec4(color * alpha, alpha);
}
`;

// --- lights: soft dabs, one per meditator, and the beads along a thread
export const lightVS = /* glsl */ `${HEADER}${NOISE}${WORLD}
in vec3 position;
in vec4 iAt;             // x, y, z, size
in vec4 iTint;           // rgb, strength
in vec3 iKind;           // which voice (-1 none), how far along a thread (-1 not on one), seed
uniform vec2 uViewport;
uniform vec2 uNearFar;
uniform sampler2D uDepth;
uniform float uVoice;    // the voice being pointed at or followed, -1 none
uniform float uShow;
out vec2 vUV;
out vec4 vColor;
float linearDepth(float d) {
	float z = d * 2.0 - 1.0;
	return 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x));
}
void main() {
	float seed = iKind.z;
	vec3 at = iAt.xyz;
	float thread = step(0.0, iKind.y);
	at += (1.0 - thread) * vec3(sin(uTime * 0.13 + seed * 40.0), sin(uTime * 0.17 + seed * 70.0) * 0.7, cos(uTime * 0.11 + seed * 90.0)) * 1.2;
	vec4 clip = projectionMatrix * viewMatrix * vec4(at, 1.0);
	vec3 ndc = clip.xyz / clip.w;
	float scene = linearDepth(texture(uDepth, ndc.xy * 0.5 + 0.5).r);
	float visible = step(0.1, clip.w) * step(clip.w, scene + 0.5);
	float d = distance(at, cameraPosition);
	// Lights come and go, each in its own time.
	float breath = 0.3 + 0.7 * smoothstep(-0.5, 0.7, sin(uTime * 0.22 + seed * 6.2832));
	float bead = 0.25 + 0.75 * pow(0.5 + 0.5 * sin(iKind.y * 9.0 - uTime * 0.55 + seed * 6.2832), 3.0);
	float mine = 1.0 - step(0.5, abs(iKind.x - uVoice));
	float chosen = step(-0.5, uVoice);
	float alpha = iTint.a * mix(breath, bead, thread);
	alpha = mix(alpha, mix(alpha * 0.18, iTint.a * 1.5, mine), chosen * step(-0.5, iKind.x));
	alpha *= exp(-pow(d * uFog.x * 0.65, 1.3)) * smoothstep(1.5, 6.0, d) * uShow;
	float pixels = max(iAt.w * (1.0 + mine * chosen * 0.8) * uViewport.y * 0.5 * projectionMatrix[1][1] / clip.w, 1.6);
	vUV = position.xy;
	vColor = vec4(iTint.rgb, alpha);
	gl_Position = vec4(ndc.xy + position.xy * pixels / (uViewport * 0.5), 0.0, 1.0) * visible + vec4(2.0, 2.0, 2.0, 1.0) * (1.0 - visible);
}
`;
export const lightFS = /* glsl */ `${HEADER}
in vec2 vUV;
in vec4 vColor;
out vec4 outColor;
void main() {
	float d = length(vUV);
	float a = (exp(-d * d * 5.0) * 0.55 + smoothstep(0.3, 0.12, d) * 0.7) * smoothstep(1.0, 0.7, d) * vColor.a;
	outColor = vec4(vColor.rgb * a, a);
}
`;

export const blurFS = /* glsl */ `${HEADER}
in vec2 vUV;
uniform sampler2D uSource;
uniform vec2 uStep;
out vec4 outColor;
void main() {
	vec4 sum = texture(uSource, vUV) * 0.2270270;
	sum += (texture(uSource, vUV + uStep * 1.3846154) + texture(uSource, vUV - uStep * 1.3846154)) * 0.3162162;
	sum += (texture(uSource, vUV + uStep * 3.2307692) + texture(uSource, vUV - uStep * 3.2307692)) * 0.0702703;
	outColor = sum;
}
`;

export const ISLANDS = 40;
export const RIPPLES = 8;

// --- composite: everything onto the sheet
export const compositeFS = /* glsl */ `${HEADER}${NOISE}${FOG}
in vec2 vUV;
uniform sampler2D uPaperTex;
uniform sampler2D uPigment;
uniform sampler2D uPigmentBlur;
uniform sampler2D uAux;
uniform sampler2D uStrokes;
uniform sampler2D uStrokesBlur;
uniform sampler2D uLights;
uniform vec2 uResolution;
uniform float uDpr;
uniform mat4 uInvViewProj;
uniform vec3 uEye;
uniform float uPixelAngle;
uniform vec3 uSun;
uniform vec3 uPaper;
uniform float uGrain;
uniform float uFlat;
uniform float uBleed;
uniform float uStrokeAmount;
uniform float uStray;
uniform float uPooling;
uniform float uWobble;
uniform float uOutline;
uniform vec3 uPencil;
uniform vec3 uAir;                 // tint of the whole sheet here
uniform vec3 uSky;                 // pigment of sky and water here
uniform vec4 uWater;               // wash, reflection, ripple px, streaks
uniform float uClouds;
uniform vec3 uInk;
uniform vec3 uVoidColor;
uniform vec4 uDepths;              // below (0..1), void (0..1), veil (0..1), glow
uniform vec3 uShore;               // the lake's own middle x, z and radius
uniform vec3 uIslands[${ISLANDS}]; // x, z, radius
uniform vec3 uTints[${ISLANDS}];   // the pigment of the water round each
uniform vec3 uRipples[${RIPPLES}]; // x, z, age in seconds (negative: none)
out vec4 outColor;

float direct(vec4 aux) { return aux.a * (1.0 - aux.b); }

// The wash on the water at a point: how much pigment lies there, 0..1.
float waterAt(vec2 g, float footprint, float away, float down, out vec3 tint) {
	float t = uTime;
	float broad = fbm(g * 0.011 + vec2(t * 0.004, 0.0));
	float fine = 1.0 - smoothstep(0.15, 1.4, footprint);
	float middling = 1.0 - smoothstep(1.0, 9.0, footprint);
	float amount = 0.34 + 0.55 * (broad - 0.35);
	// brush marks lying along the water, drifting
	vec2 q = g * vec2(0.10, 0.16) + vec2(t * 0.02, t * 0.013);
	float marks = smoothstep(0.50, 0.66, fbm(q + 0.8 * vnoise(g * 0.05)));
	amount += marks * 0.34 * uWater.w * middling;
	float small = smoothstep(0.55, 0.7, fbm(g * vec2(0.42, 0.62) + vec2(-t * 0.05, t * 0.03)));
	amount += small * 0.22 * uWater.w * fine;
	// looking straight down, we see into it
	amount += 0.22 * down;
	// islands: a pale shallow, then two or three slow rings drawn round the shore
	float shore = 1e4;
	vec4 mixed = vec4(uSky, 1.0) * 0.02;
	for (int i = 0; i < ${ISLANDS}; i++) {
		float r = distance(g, uIslands[i].xy);
		shore = min(shore, r - uIslands[i].z);
		mixed += vec4(uTints[i], 1.0) * exp(-r * r / 4200.0);
	}
	tint = mixed.rgb / mixed.a;
	shore += (fbm(g * 0.12) - 0.5) * 5.0;
	amount *= mix(0.35, 1.0, smoothstep(-1.0, 9.0, shore));
	float gaps = smoothstep(0.35, 0.6, fbm(g * 0.09 + 5.0));
	float ring = 0.0;
	for (int k = 0; k < 3; k++) {
		float at = 2.0 + float(k) * 3.2 + sin(t * 0.25 + float(k)) * 0.5;
		float width = max(0.22, footprint * 0.8);
		ring += (1.0 - smoothstep(0.0, width, abs(shore - at))) * (0.5 - 0.13 * float(k));
	}
	amount += ring * gaps * middling * 0.8;
	for (int i = 0; i < ${RIPPLES}; i++) {
		float age = uRipples[i].z;
		if (age < 0.0) continue;
		float r = distance(g, uRipples[i].xy) + (vnoise(g * 0.8) - 0.5) * 0.5;
		float fade = exp(-age * 0.75);
		for (int k = 0; k < 3; k++) {
			float at = age * 3.2 - float(k) * 1.5;
			if (at > 0.0) amount += (1.0 - smoothstep(0.0, max(0.25, footprint), abs(r - at))) * fade * (0.7 - 0.2 * float(k));
		}
	}
	return amount;
}

vec3 skyWash(vec3 dir) {
	vec2 q = dir.xz / (abs(dir.y) + 0.22);
	float cloud = fbm(q * 1.1 + vec2(uTime * 0.006, 0.0));
	float open = smoothstep(0.42, 0.7, cloud) * smoothstep(0.02, 0.45, abs(dir.y));
	vec3 tint = mix(vec3(1.0), uSky, open * uClouds);
	float sun = dot(dir, normalize(vec3(uSun.x, uSun.y * 0.72, uSun.z)));
	tint *= mix(vec3(1.0), vec3(1.0, 0.93, 0.80), 0.55 * smoothstep(0.86, 1.0, sun));
	float disc = smoothstep(0.9975, 0.9982, sun + (cloud - 0.5) * 0.0006);
	float rim = disc * smoothstep(0.9990, 0.9980, sun);
	tint = mix(tint, vec3(1.0, 0.95, 0.84), disc * 0.9);
	return tint * (1.0 - vec3(0.05, 0.12, 0.2) * rim);
}

void main() {
	vec2 css = gl_FragCoord.xy / uDpr;
	vec2 px = uDpr / uResolution;
	vec4 sheet = texture(uPaperTex, vUV);
	float grain = mix(0.5, sheet.a, uGrain);
	vec3 tooth = vec3(sheet.r * 2.0);
	float below = uDepths.x;
	float under = uFog.w;

	vec4 far = uInvViewProj * vec4(vUV * 2.0 - 1.0, 1.0, 1.0);
	vec3 dir = normalize(far.xyz / far.w - uEye);

	// A hand is never steady: every lookup into the picture is nudged by slow noise.
	vec2 wobble = vec2(fbm(css * 0.011 + 3.1), fbm(css * 0.011 + 9.7)) - 0.5;
	wobble = wobble * 9.0 + (vec2(fbm(css * 0.07 + 1.3), fbm(css * 0.07 + 5.9)) - 0.5) * 2.4;
	wobble *= uWobble;
	vec2 uv = vUV + wobble * px;

	// The surface of the water: does this pixel look at it, and where?
	float meets = step(1e-4, -dir.y * sign(uEye.y));
	float away = meets > 0.5 ? abs(uEye.y / dir.y) : 1e5;
	vec2 g = uEye.xz + dir.xz * away;
	float footprint = away * uPixelAngle / sqrt(max(abs(dir.y), 0.02));

	// A reflection is pulled about sideways by the ripples; what stands above is not.
	if (meets > 0.5 && direct(texture(uAux, uv)) < 0.5) {
		float pull = fbm(vec2(css.x * 0.010, css.y * 0.13) + vec2(uTime * 0.10, uTime * 0.16)) - 0.5;
		vec2 pulled = uv + vec2(pull * uWater.z * 2.0, pull * 4.0) * px;
		if (direct(texture(uAux, pulled)) < 0.5) uv = pulled;
	}

	vec4 data = texture(uPigment, uv);
	vec4 soft = texture(uPigmentBlur, uv);
	vec4 aux = texture(uAux, uv);
	vec4 strokes = texture(uStrokes, uv);
	vec4 bleed = texture(uStrokesBlur, uv);
	vec3 bleedColor = bleed.rgb / max(bleed.a, 1e-3);
	vec3 strokeColor = strokes.rgb / max(strokes.a, 1e-3);
	vec3 beneath = mix(bleedColor, strokeColor, step(0.02, strokes.a));
	vec3 base = mix(beneath, data.rgb / max(data.a, 1e-3), clamp(data.a * 4.0, 0.0, 1.0));
	vec3 softColor = mix(beneath, soft.rgb / max(soft.a, 1e-3), clamp(soft.a * 4.0, 0.0, 1.0));
	float mirrored = aux.a > 0.5 ? aux.b : (meets > 0.5 && under < 0.5 ? 0.6 : 0.0);

	float mask = smoothstep(0.3, 0.66, mix(data.a, soft.a, 0.42));
	vec3 wet = mix(base, bleedColor, uBleed * bleed.a);
	wet *= 1.0 - 0.24 * (fbm(css * 0.045 + 11.0) - 0.5);
	vec3 pigment = mix(wet, mix(softColor, bleedColor, 0.4 * bleed.a), uFlat);
	float over = strokes.a * uStrokeAmount;
	pigment = mix(pigment, strokeColor, over * 0.85);
	float density = max(mask, over * mix(smoothstep(0.25, 0.5, soft.a), 1.0, uStray));
	pigment *= 1.0 - uPooling * smoothstep(0.98, 0.55, soft.a) * mask;
	float mottle = fbm(css * 0.022 + 40.0) - 0.5;
	pigment *= 1.0 - 0.12 * mottle;
	density *= 0.86 + 0.24 * grain + 0.1 * mottle;
	density *= 1.0 - aux.g * aux.a;
	density *= mix(1.0, uWater.y * (0.75 + 0.5 * vnoise(vec2(css.x * 0.02, css.y * 0.22 + uTime * 0.3))), mirrored);

	// --- above: pigment on pale paper
	vec3 day = uPaper * tooth * uAir;
	if (under < 0.5) {
		if (meets > 0.5) {
			float down = -dir.y;
			float lost = 1.0 - exp(-pow(away * uFog.x * 1.1, 1.25));
			vec3 waterTint;
			float amount = waterAt(g, footprint, away, down, waterTint);
			// The lake is one wet wash on the sheet: it has an edge, where the pigment dried darker.
			float edge = uShore.z - distance(g, uShore.xy) + (fbm(g * 0.008) - 0.5) * 260.0 + (fbm(g * 0.05) - 0.5) * 36.0;
			float wetness = smoothstep(-3.0, 3.0, edge);
			amount = (amount + 0.35 * smoothstep(16.0, 0.0, edge)) * wetness;
			amount *= (0.8 + 0.4 * grain) * (1.0 - lost) * uWater.x;
			vec3 mirror = mix(vec3(1.0), skyWash(vec3(dir.x, -dir.y, dir.z)), 0.7 * (1.0 - lost));
			day *= mirror * mix(vec3(1.0), waterTint, clamp(amount, 0.0, 1.0));
		} else {
			day *= skyWash(dir);
		}
	}
	float veil = uDepths.z;
	vec3 color = day * mix(vec3(1.0), pigment, clamp(density * (1.0 - veil), 0.0, 1.0));

	// --- below: light pigment on inked paper
	if (below > 0.001) {
		float up = dir.y;
		vec3 ink = mix(uInk, uInk * vec3(0.62, 0.66, 0.78), smoothstep(0.1, -0.7, up));
		ink = mix(ink, vec3(0.33, 0.52, 0.58), 0.75 * smoothstep(-0.05, 1.0, up));
		ink *= 0.86 + 0.3 * fbm(css * 0.004 + 60.0) + 0.1 * mottle;
		if (meets > 0.5 && under > 0.5) {
			// the surface, seen from underneath: slow meshes of light
			float lost = exp(-away * uFog.x * 0.8);
			float a = abs(fbm(g * 0.09 + vec2(uTime * 0.05, 0.0)) - 0.5);
			float b = abs(fbm(g * 0.13 + vec2(4.0, uTime * 0.06)) - 0.5);
			float web = smoothstep(0.10, 0.0, a) + smoothstep(0.08, 0.0, b);
			ink += vec3(0.42, 0.50, 0.46) * web * lost * (0.35 + 0.4 * grain) * (1.0 - mask);
		}
		// shafts of light, fanning down
		float fan = fbm(normalize(dir.xz + vec2(1e-4)) * 5.0 + vec2(uTime * 0.02, 40.0));
		ink += vec3(0.16, 0.22, 0.21) * smoothstep(0.5, 0.85, fan) * smoothstep(-0.5, 0.6, up);
		vec3 deep = ink * tooth * (0.93 + 0.14 * grain);
		vec3 gouache = pigment * mix(vec3(0.44, 0.62, 0.70), vec3(1.0, 1.04, 0.98), smoothstep(0.75, 0.05, aux.g)) * mix(0.72, 1.16, smoothstep(0.25, 0.8, dot(pigment, vec3(0.33))));
		deep = mix(deep, gouache * tooth, clamp(density * (1.0 - veil), 0.0, 1.0) * 0.82);
		color = mix(color, deep, below);
	}

	// The pencil: slightly off-register from the paint, pressing harder in places. Chalk, below.
	vec2 drift = vec2(fbm(css * 0.008 + 21.0), fbm(css * 0.008 + 27.0)) - 0.5;
	vec2 lineUV = vUV + (drift * 11.0 * uWobble + vec2(1.5, -1.0)) * px;
	float level = texture(uPigmentBlur, lineUV).a;
	vec2 slope = vec2(
		texture(uPigmentBlur, lineUV + vec2(px.x * 1.5, 0.0)).a - texture(uPigmentBlur, lineUV - vec2(px.x * 1.5, 0.0)).a,
		texture(uPigmentBlur, lineUV + vec2(0.0, px.y * 1.5)).a - texture(uPigmentBlur, lineUV - vec2(0.0, px.y * 1.5)).a
	) / 3.0;
	float steepness = length(slope);
	float line = (1.0 - smoothstep(0.3, 1.5, abs(level - 0.5) / max(steepness, 1e-4))) * smoothstep(0.012, 0.035, steepness);
	vec4 here = texture(uAux, lineUV);
	vec2 e = px * 0.9;
	vec4 east = texture(uAux, lineUV + vec2(e.x, 0.0));
	vec4 west = texture(uAux, lineUV - vec2(e.x, 0.0));
	vec4 north = texture(uAux, lineUV + vec2(0.0, e.y));
	vec4 south = texture(uAux, lineUV - vec2(0.0, e.y));
	float change = max(abs(east.r - west.r), abs(north.r - south.r));
	float inside = min(min(east.a, west.a), min(north.a, south.a));
	line = max(line, smoothstep(0.03, 0.09, change) * inside * 0.55 * (0.5 + 0.5 * fbm(css * 0.05 + 70.0)));
	line *= clamp(0.15 + 1.1 * fbm(css * 0.017 + 50.0), 0.0, 1.0) * (0.45 + 0.75 * grain);
	line *= (1.0 - 0.95 * here.g * here.a) * (1.0 - veil) * (1.0 - 0.9 * max(here.b * here.a, mirrored));
	color = mix(color, mix(uPencil, vec3(0.80, 0.90, 0.90), below), clamp(line, 0.0, 1.0) * uOutline * mix(0.85, 0.5, below));

	// The lights: gold ink above, light itself below.
	vec4 lights = texture(uLights, uv) * uDepths.w * (1.0 - 0.8 * veil);
	vec3 gold = lights.rgb / max(lights.a, 1e-3);
	color = mix(color, color * mix(vec3(1.0), gold * vec3(0.96, 0.84, 0.62), 0.9), clamp(lights.a, 0.0, 1.0) * (1.0 - below));
	color += lights.rgb * below * (0.75 + 0.5 * grain);

	// At the very bottom there is only the sheet.
	color = mix(color, uVoidColor * tooth, smoothstep(0.0, 1.0, uDepths.y + (fbm(css * 0.003 + 90.0) - 0.5) * 0.5 * uDepths.y * (1.0 - uDepths.y) * 4.0));
	outColor = vec4(color, 1.0);
}
`;
