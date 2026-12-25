// Paints one frame of the lake. The passes, in order:
//   wash       every mesh into "pigment" and "aux" (id, fog, is-a-reflection), upright then mirrored
//   strokes    brush strokes, likewise twice, each hidden as a whole if its anchor is
//   lights     soft dabs: voices and threads
//   blur       soft copies of pigment and strokes (the bleed of wet paint)
//   composite  paper x sky and water x pigment, the pencil, the lights
import * as THREE from 'three';
import { rgb } from '../../../params/schema';
import type { RGB } from '../../../util/vec';
import type { PaintData } from './data';
import type { Look } from './look';
import * as shaders from './shaders';

/** One painted thing: its wash and its strokes, moved and hidden together. */
export interface Painted {
	setPosition(x: number, y: number, z: number): void;
	setScale(s: number): void;
	visible: boolean;
}

/** The lights: `data` holds 11 numbers each (x y z size, r g b strength, voice, along, seed). */
export interface Lights {
	mesh: THREE.Mesh;
	set(data: Float32Array): void;
}

/** Everything about the moment that is not the look: where we are and what the air is like. */
export interface Weather {
	air: RGB;
	sky: RGB;
	/** 0 above the water .. 1 fully below. */
	below: number;
	/** 0 .. 1 nothing left but the paper. */
	void: number;
	/** 0 .. 1 the picture quietened, for reading. */
	veil: number;
	/** Fog multiplier: less of it from high up. */
	haze: number;
	/** The voice whose lights stand out, -1 none. */
	voice: number;
	mirror: boolean;
	shore: [number, number, number];
	islands: Float32Array;
	tints: Float32Array;
	ripples: Float32Array;
}

const CORNERS = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);
export const LIGHT_STRIDE = 11;

type Targets = Record<'scene' | 'paper' | 'strokes' | 'lights' | 'pigmentPing' | 'pigmentBlur' | 'strokesPing' | 'strokesBlur', THREE.WebGLRenderTarget>;

export class Painter {
	readonly renderer: THREE.WebGLRenderer;
	readonly washes = new THREE.Scene();
	readonly strokes = new THREE.Scene();
	readonly lights = new THREE.Scene();
	private targets: Targets | null = null;
	private dpr = 1;
	private width = 0;
	private height = 0;
	private paperDpr = 0;
	private shared = {
		uSun: { value: new THREE.Vector3(0.5, 0.6, 0.5) },
		uTime: { value: 0 },
		uWind: { value: 0 },
		uFog: { value: new THREE.Vector4() },
		uMirror: { value: 1 },
		uSide: { value: 1 },
		uViewport: { value: new THREE.Vector2(1, 1) },
		uNearFar: { value: new THREE.Vector2(0.1, 100) },
		uDepth: { value: null as THREE.Texture | null },
		uVoice: { value: -1 },
		uShow: { value: 1 }
	};
	private washMaterial: THREE.RawShaderMaterial;
	private strokeMaterial: THREE.RawShaderMaterial;
	private lightMaterial: THREE.RawShaderMaterial;
	private paperMaterial: THREE.RawShaderMaterial;
	private blurMaterial: THREE.RawShaderMaterial;
	private compositeMaterial: THREE.RawShaderMaterial;
	private quad: THREE.Mesh;
	private flatCamera = new THREE.Camera();

	constructor(readonly canvas: HTMLCanvasElement) {
		this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
		this.renderer.autoClear = false;
		this.renderer.setPixelRatio(1);
		const raw = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) =>
			new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
		const layered = (blendDst: THREE.BlendingDstFactor): THREE.ShaderMaterialParameters => ({
			transparent: true,
			side: THREE.DoubleSide,
			blending: THREE.CustomBlending,
			blendEquation: THREE.AddEquation,
			blendSrc: THREE.OneFactor,
			blendDst,
			blendSrcAlpha: THREE.OneFactor,
			blendDstAlpha: THREE.OneMinusSrcAlphaFactor
		});
		this.washMaterial = raw(shaders.washVS, shaders.washFS, this.shared, { depthTest: true, depthWrite: true, side: THREE.DoubleSide });
		this.strokeMaterial = raw(shaders.strokeVS, shaders.strokeFS, this.shared, layered(THREE.OneMinusSrcAlphaFactor));
		this.lightMaterial = raw(shaders.lightVS, shaders.lightFS, this.shared, layered(THREE.OneFactor));
		this.paperMaterial = raw(shaders.fullscreenVS, shaders.paperFS, { uDpr: { value: 1 } });
		this.blurMaterial = raw(shaders.fullscreenVS, shaders.blurFS, { uSource: { value: null }, uStep: { value: new THREE.Vector2() } });
		const v3 = () => ({ value: new THREE.Vector3() });
		const v4 = () => ({ value: new THREE.Vector4() });
		const f = () => ({ value: 0 });
		this.compositeMaterial = raw(shaders.fullscreenVS, shaders.compositeFS, {
			uTime: this.shared.uTime,
			uFog: this.shared.uFog,
			uSun: this.shared.uSun,
			uPaperTex: { value: null },
			uPigment: { value: null },
			uPigmentBlur: { value: null },
			uAux: { value: null },
			uStrokes: { value: null },
			uStrokesBlur: { value: null },
			uLights: { value: null },
			uResolution: { value: new THREE.Vector2() },
			uDpr: f(),
			uInvViewProj: { value: new THREE.Matrix4() },
			uEye: v3(),
			uPixelAngle: f(),
			uPaper: v3(),
			uGrain: f(),
			uFlat: f(),
			uBleed: f(),
			uStrokeAmount: f(),
			uStray: f(),
			uPooling: f(),
			uWobble: f(),
			uOutline: f(),
			uPencil: v3(),
			uAir: v3(),
			uSky: v3(),
			uWater: v4(),
			uClouds: f(),
			uInk: v3(),
			uVoidColor: v3(),
			uDepths: v4(),
			uShore: v3(),
			uIslands: { value: new Float32Array(shaders.ISLANDS * 3) },
			uTints: { value: new Float32Array(shaders.ISLANDS * 3) },
			uRipples: { value: new Float32Array(shaders.RIPPLES * 3) }
		});
		const triangle = new THREE.BufferGeometry();
		triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
		this.quad = new THREE.Mesh(triangle, this.paperMaterial);
		this.quad.frustumCulled = false;
	}

	add(data: PaintData): Painted {
		const mesh = new THREE.BufferGeometry();
		const m = data.mesh;
		for (const [name, size] of [['position', 3], ['normal', 3], ['light', 3], ['dark', 3], ['id', 1]] as const) {
			mesh.setAttribute(name, new THREE.BufferAttribute(m[name], size));
		}
		const wash = new THREE.Mesh(mesh, this.washMaterial);
		const s = data.strokes;
		const quads = this.quads();
		const each = { iPosition: s.position, iTangent: s.tangent, iNormal: s.normal, iSize: s.size, iRandom: s.random, iLight: s.light, iDark: s.dark, iStyle: s.style };
		for (const [name, array] of Object.entries(each)) quads.setAttribute(name, new THREE.InstancedBufferAttribute(array, array.length / Math.max(1, s.count)));
		quads.instanceCount = s.count;
		const strokes = new THREE.Mesh(quads, this.strokeMaterial);
		wash.frustumCulled = strokes.frustumCulled = false;
		this.washes.add(wash);
		if (s.count) this.strokes.add(strokes);
		return {
			setPosition(x, y, z) {
				wash.position.set(x, y, z);
				strokes.position.set(x, y, z);
			},
			setScale(s) {
				wash.scale.setScalar(s);
				strokes.scale.setScalar(s);
			},
			get visible() {
				return wash.visible;
			},
			set visible(on) {
				wash.visible = strokes.visible = on;
			}
		};
	}

	addLights(most: number): Lights {
		const quads = this.quads();
		const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(most * LIGHT_STRIDE), LIGHT_STRIDE);
		quads.setAttribute('iAt', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
		quads.setAttribute('iTint', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
		quads.setAttribute('iKind', new THREE.InterleavedBufferAttribute(buffer, 3, 8));
		quads.instanceCount = 0;
		const mesh = new THREE.Mesh(quads, this.lightMaterial);
		mesh.frustumCulled = false;
		this.lights.add(mesh);
		return {
			mesh,
			set(data) {
				const n = Math.min(most * LIGHT_STRIDE, data.length);
				(buffer.array as Float32Array).set(data.subarray(0, n));
				buffer.needsUpdate = true;
				quads.instanceCount = n / LIGHT_STRIDE;
			}
		};
	}

	render(camera: THREE.PerspectiveCamera, look: Look, time: number, w: Weather) {
		const { renderer, shared } = this;
		this.dpr = Math.min(window.devicePixelRatio || 1, look.resolution);
		const width = Math.max(1, Math.round(this.canvas.clientWidth * this.dpr));
		const height = Math.max(1, Math.round(this.canvas.clientHeight * this.dpr));
		if (this.canvas.width !== width || this.canvas.height !== height) renderer.setSize(width, height, false);
		const t = this.fit(width, height);
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();

		const under = camera.position.y < 0;
		const angle = (look.sunAngle * Math.PI) / 180;
		const flat = Math.sqrt(1 - look.sunHeight * look.sunHeight);
		shared.uSun.value.set(Math.cos(angle) * flat, look.sunHeight, Math.sin(angle) * flat);
		shared.uTime.value = time;
		shared.uWind.value = look.wind;
		shared.uFog.value.set((under ? look.murk : look.haze) * w.haze, look.mist * Math.min(1, w.haze), look.mistHeight, under ? 1 : 0);
		shared.uSide.value = under ? -1 : 1;
		shared.uViewport.value.set(width, height);
		shared.uNearFar.value.set(camera.near, camera.far);
		shared.uVoice.value = w.voice;
		shared.uShow.value = 1 - w.void;
		const turns = w.mirror ? [1, -1] : [1];

		renderer.setClearColor(0x000000, 0);
		shared.uDepth.value = null;
		renderer.setRenderTarget(t.scene);
		renderer.clear(true, true, false);
		for (const turn of turns) {
			shared.uMirror.value = turn;
			renderer.render(this.washes, camera);
		}
		shared.uDepth.value = t.scene.depthTexture;
		renderer.setRenderTarget(t.strokes);
		renderer.clear(true, false, false);
		for (const turn of turns) {
			shared.uMirror.value = turn;
			renderer.render(this.strokes, camera);
		}
		shared.uMirror.value = 1;
		renderer.setRenderTarget(t.lights);
		renderer.clear(true, false, false);
		renderer.render(this.lights, camera);

		this.blur(t.scene.textures[0], t.pigmentPing, t.pigmentBlur, 1.1 * this.dpr);
		this.blur(t.strokes.texture, t.strokesPing, t.strokesBlur, 1.1 * this.dpr);

		const c = this.compositeMaterial.uniforms;
		c.uPaperTex.value = t.paper.texture;
		c.uPigment.value = t.scene.textures[0];
		c.uAux.value = t.scene.textures[1];
		c.uPigmentBlur.value = t.pigmentBlur.texture;
		c.uStrokes.value = t.strokes.texture;
		c.uStrokesBlur.value = t.strokesBlur.texture;
		c.uLights.value = t.lights.texture;
		c.uResolution.value.set(width, height);
		c.uDpr.value = this.dpr;
		c.uInvViewProj.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
		c.uEye.value.copy(camera.position);
		c.uPixelAngle.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
		c.uPaper.value.set(...rgb(look.paper));
		c.uGrain.value = look.grain;
		c.uFlat.value = look.flat;
		c.uBleed.value = look.bleed;
		c.uStrokeAmount.value = look.strokes;
		c.uStray.value = look.stray;
		c.uPooling.value = look.pooling;
		c.uWobble.value = look.wobble;
		c.uOutline.value = look.outline;
		c.uPencil.value.set(...rgb(look.pencil));
		c.uAir.value.set(...w.air);
		c.uSky.value.set(...w.sky);
		c.uWater.value.set(look.water, look.reflection, look.ripple, look.streaks);
		c.uClouds.value = look.clouds;
		c.uInk.value.set(...rgb(look.ink));
		c.uVoidColor.value.set(...rgb(look.voidColor));
		c.uDepths.value.set(w.below, w.void, w.veil, look.glow);
		c.uShore.value.set(...w.shore);
		c.uIslands.value = w.islands;
		c.uTints.value = w.tints;
		c.uRipples.value = w.ripples;
		renderer.setRenderTarget(null);
		renderer.setViewport(0, 0, width, height);
		this.pass(this.compositeMaterial);
	}

	dispose() {
		this.drop();
		for (const scene of [this.washes, this.strokes, this.lights]) for (const o of scene.children) (o as THREE.Mesh).geometry.dispose();
		for (const m of [this.washMaterial, this.strokeMaterial, this.lightMaterial, this.paperMaterial, this.blurMaterial, this.compositeMaterial]) m.dispose();
		this.quad.geometry.dispose();
		this.renderer.dispose();
	}

	private quads() {
		const g = new THREE.InstancedBufferGeometry();
		g.setAttribute('position', new THREE.BufferAttribute(CORNERS, 3));
		g.setIndex([0, 1, 2, 2, 1, 3]);
		return g;
	}

	private pass(material: THREE.RawShaderMaterial) {
		this.quad.material = material;
		this.renderer.render(this.quad, this.flatCamera);
	}

	private blur(source: THREE.Texture, ping: THREE.WebGLRenderTarget, out: THREE.WebGLRenderTarget, spread: number) {
		const u = this.blurMaterial.uniforms;
		u.uSource.value = source;
		u.uStep.value.set(spread / ping.width, 0);
		this.renderer.setRenderTarget(ping);
		this.pass(this.blurMaterial);
		u.uSource.value = ping.texture;
		u.uStep.value.set(0, spread / out.height);
		this.renderer.setRenderTarget(out);
		this.pass(this.blurMaterial);
	}

	private fit(width: number, height: number): Targets {
		if (!this.targets || this.width !== width || this.height !== height) {
			this.drop();
			this.width = width;
			this.height = height;
			const options: THREE.RenderTargetOptions = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false };
			const target = (by: number) => new THREE.WebGLRenderTarget(Math.max(1, Math.round(width / by)), Math.max(1, Math.round(height / by)), options);
			const depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
			depthTexture.minFilter = depthTexture.magFilter = THREE.NearestFilter;
			this.targets = {
				scene: new THREE.WebGLRenderTarget(width, height, { ...options, count: 2, depthBuffer: true, depthTexture }),
				paper: target(1),
				strokes: target(1),
				lights: target(2),
				pigmentPing: target(2),
				pigmentBlur: target(2),
				strokesPing: target(4),
				strokesBlur: target(4)
			};
			this.paperDpr = 0;
		}
		if (this.paperDpr !== this.dpr) {
			this.paperDpr = this.dpr;
			this.paperMaterial.uniforms.uDpr.value = this.dpr;
			this.renderer.setRenderTarget(this.targets.paper);
			this.pass(this.paperMaterial);
		}
		return this.targets;
	}

	private drop() {
		if (!this.targets) return;
		this.targets.scene.depthTexture?.dispose();
		for (const t of Object.values(this.targets)) t.dispose();
		this.targets = null;
	}
}
