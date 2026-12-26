import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, DepthOfFieldEffect, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, Effect } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { isLowEnd, initialQuality, getPreset } from './device.js';

class GradeEffect extends Effect {
  constructor() {
    super('Grade', /* glsl */`
      uniform float uSat, uCon, uVig, uGrain, uWarm, uDream, uFlash; uniform vec3 uFlashCol;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + time*3.1)*43758.5453); }
      void mainImage(const in vec4 c, const in vec2 uv, out vec4 o){
        vec3 k = c.rgb; float l = dot(k, vec3(.2126,.7152,.0722));
        k = mix(vec3(l), k, uSat); k = mix(vec3(.42), k, uCon);
        k *= mix(vec3(1.), vec3(1.035,1.005,.955), uWarm);                     // warm highlights
        k += (1.-smoothstep(0.,.35,l))*vec3(-.004,.002,.010)*uWarm;            // cool shadows
        k = mix(k, mix(vec3(l)*vec3(.80,.90,1.18), vec3(1.05,.95,.78), smoothstep(.3,.9,l))*1.06, uDream*.62);
        vec2 d = uv-.5; d.x *= mix(1., resolution.x/resolution.y, .35);
        k *= 1. - uVig*smoothstep(.28,.86,length(d));
        k += (h(uv*resolution)-.5)*uGrain;
        k = mix(k, uFlashCol, uFlash);
        o = vec4(clamp(k,0.,1.), c.a);
      }`, { uniforms: new Map([['uSat', 1.04], ['uCon', 1.06], ['uVig', .34], ['uGrain', .008], ['uWarm', 1], ['uDream', 0], ['uFlash', 0]].map(([k, v]) => [k, new THREE.Uniform(v)]).concat([['uFlashCol', new THREE.Uniform(new THREE.Color(1, .98, .94))]])) });
  }
  set(k, v) { this.uniforms.get(k).value = v; } get(k) { return this.uniforms.get(k).value; }
}

export class Engine {
  constructor(canvas) {
    const startQ = initialQuality(), p = getPreset(startQ);
    this.canvas = canvas; this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(40, 1, .03, 90);
    // Keep depth: true so direct canvas rendering on ultralow/low works properly without EffectComposer FBOs
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, depth: true, powerPreference: startQ === 'ultralow' ? 'low-power' : 'default' });
    r.localClippingEnabled = true; r.shadowMap.enabled = p.shadows; r.shadowMap.type = p.composer ? THREE.PCFShadowMap : THREE.BasicShadowMap;
    r.toneMapping = p.composer ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    this.time = 0; this.timeScale = 1; this.fast = 1; this.paused = false; this.updaters = new Set(); this.timers = []; this.tweens = new Set();
    this.quality = startQ; this.preset = p; this._ft = 1000 / p.fpsCap; this._adapt = 0; this._lastRender = 0;
    this.maxPR = Math.min(devicePixelRatio || 1, p.maxPR);
    this.focus = { dist: 3, range: 1.6, bokeh: 2.2 };
    this.composer = null; this.ao = null; this.dof = null; this.dofPass = null; this.smaaPass = null; this.bloom = null; this.tone = null; this._fxGrade = null;
    this._gradeVals = { uSat: 1.04, uCon: 1.06, uVig: .34, uGrain: 0, uWarm: 1, uDream: 0, uFlash: 0 };
    this._initOverlay(canvas);
    this.grade = {
      set: (k, v) => {
        this._gradeVals[k] = v;
        if (this._fxGrade) this._fxGrade.set(k, v);
        if (k === 'uFlash' || k === 'uDream') this._syncOverlay();
      },
      get: k => this._fxGrade ? this._fxGrade.get(k) : (this._gradeVals[k] ?? 0),
    };
    canvas.addEventListener('webglcontextlost', ev => { ev.preventDefault(); this._lost = true; }, false);
    canvas.addEventListener('webglcontextrestored', () => { this._lost = false; this.resize(); }, false);
    if (p.composer) this._ensureComposer();
    this.setQuality(this.quality); addEventListener('resize', () => this.resize()); this.resize();
  }
  _initOverlay(canvas) {
    if (typeof document === 'undefined') return;
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:1;opacity:0;background:rgb(255,250,240);transition:none;';
    canvas.parentElement?.insertBefore(el, canvas.nextSibling);
    this._flashEl = el;
  }
  _syncOverlay() {
    if (!this._flashEl) return;
    if (this.useComposer) { this._flashEl.style.opacity = '0'; return; }
    const f = this._gradeVals.uFlash || 0;
    const d = this._gradeVals.uDream || 0;
    if (f > .005) {
      this._flashEl.style.background = 'rgb(255,250,240)';
      this._flashEl.style.opacity = String(Math.min(1, f));
    } else if (d > .005) {
      this._flashEl.style.background = 'radial-gradient(circle, rgba(190,210,255,.18), rgba(140,165,230,.32))';
      this._flashEl.style.opacity = String(Math.min(.6, d * .55));
    } else {
      this._flashEl.style.opacity = '0';
    }
  }
  _ensureComposer() {
    if (this.composer) return;
    const { scene, camera } = this;
    const isWebGL2 = !!this.renderer.capabilities.isWebGL2;
    const c = this.composer = new EffectComposer(this.renderer, { frameBufferType: isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType, multisampling: 0 });
    this.renderPass = new RenderPass(scene, camera);
    c.addPass(this.renderPass);
    this.bloom = new BloomEffect({ intensity: .3, luminanceThreshold: .95, luminanceSmoothing: .35, mipmapBlur: true, radius: .6 });
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    this._fxGrade = new GradeEffect();
    for (const [k, v] of Object.entries(this._gradeVals)) this._fxGrade.set(k, v);
    this.mainPass = new EffectPass(camera, this.bloom, this.tone, this._fxGrade);
    c.addPass(this.mainPass);
  }
  _ensureExtraPasses() {
    this._ensureComposer();
    if (this.ao && this.dofPass && this.smaaPass) return;
    const { scene, camera, composer: c } = this;
    const idx = c.passes.indexOf(this.mainPass);
    const insertAt = idx >= 0 ? idx : c.passes.length;
    if (!this.ao) {
      const ao = this.ao = new N8AOPostPass(scene, camera, 1, 1);
      Object.assign(ao.configuration, { aoRadius: .55, distanceFalloff: .6, intensity: 2.1, gammaCorrection: false, halfRes: true, depthAwareUpsampling: true });
      ao.setQualityMode('Medium');
      c.addPass(ao, insertAt);
    }
    if (!this.dofPass) {
      this.dof = new DepthOfFieldEffect(camera, { worldFocusDistance: 3, worldFocusRange: 1.6, bokehScale: 2.2, resolutionScale: .5 });
      this.dofPass = new EffectPass(camera, this.dof);
      c.addPass(this.dofPass, insertAt + 1);
    }
    if (!this.smaaPass) {
      this.smaaPass = new EffectPass(camera, new SMAAEffect({ preset: isLowEnd ? SMAAPreset.LOW : SMAAPreset.MEDIUM }));
      c.addPass(this.smaaPass);
    }
  }
  setQuality(q) {
    const p = getPreset(q);
    this.quality = p.id;
    this.preset = p;
    this.fpsCap = p.fpsCap;
    this._minFrameMs = p.fpsCap < 60 ? 1000 / p.fpsCap - 1.5 : 0;
    this._ft = 1000 / p.fpsCap;
    this.useComposer = p.composer;
    if (this.useComposer) {
      this._ensureComposer();
      if (p.ao || p.dof || p.smaa) this._ensureExtraPasses();
      if (this.bloom) this.bloom.blendMode.opacity.value = p.bloom ? 1 : 0;
      if (this.ao) this.ao.enabled = p.ao;
      if (this.dofPass) this.dofPass.enabled = p.dof;
      if (this.smaaPass) this.smaaPass.enabled = p.smaa;
      this.composer.multisampling = 0;
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
    } else {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.0;
      this.renderer.shadowMap.type = THREE.BasicShadowMap;
    }
    if (this.renderer.shadowMap.enabled !== p.shadows) {
      this.renderer.shadowMap.enabled = p.shadows;
      this.scene.traverse(o => { for (const m of [o.material].flat()) if (m) m.needsUpdate = true; });
    }
    this._syncOverlay();
    this.maxPR = Math.min(devicePixelRatio || 1, p.maxPR);
    this.scale = 1;
    this.resize();
  }
  resize() {
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight); this.scale ??= 1;
    const maxPx = this.preset.maxPixels;
    const cap = Math.sqrt(maxPx / Math.max(1, w * h));
    const pr = Math.min(this.maxPR, cap) * this.scale;
    this.renderer.setPixelRatio(pr);
    if (this.useComposer && this.composer) this.composer.setSize(w, h);
    else this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  // -- time helpers, all in game time so pause, slow motion and fast-forward stay consistent
  wait(s, real = false) { return new Promise(res => this.timers.push({ left: s, res, real })); }
  tween(dur, fn, ease = easeInOut, real = false) { return new Promise(res => { const t = { t: 0, dur: Math.max(dur, 1e-4), fn, ease, res, real }; this.tweens.add(t); }); }
  onUpdate(f) { this.updaters.add(f); return () => this.updaters.delete(f); }
  start() { this._last = performance.now(); this._lastRender = 0; this.renderer.setAnimationLoop(() => this.frame()); }
  frame() {
    if (this._lost) return;
    const now = performance.now();
    // FPS cap (30 FPS on ultralow/low): skip rendering early frames so weak GPUs stay cool
    if (this._minFrameMs > 0 && this._lastRender > 0 && now - this._lastRender < this._minFrameMs) return;
    const raw = (now - this._last) / 1000; this._last = now; this._lastRender = now;
    const t0 = performance.now();
    const rdt = this.paused ? 0 : Math.min(raw, .08) * this.fast, dt = rdt * this.timeScale;
    // fast-forward runs in small steps so physics and animation stay stable
    const n = Math.max(1, Math.ceil(rdt / .05)); for (let i = 0; i < n; i++) this.step(dt / n, rdt / n);
    if (this.useComposer && this.composer) {
      if (this.dof && this.dofPass?.enabled) { this.dof.cocMaterial.worldFocusDistance = this.focus.dist; this.dof.cocMaterial.worldFocusRange = this.focus.range; this.dof.bokehScale = this.focus.bokeh; }
      this.composer.render(raw);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    const workMs = performance.now() - t0;
    this._adaptive(raw, workMs);
  }
  step(dt, rdt) {
    this.time += dt;
    for (const t of [...this.tweens]) { t.t = Math.min(t.t + (t.real ? rdt : dt) / t.dur, 1); t.fn(t.ease(t.t)); if (t.t >= 1) { this.tweens.delete(t); t.res(); } }
    const due = []; this.timers = this.timers.filter(t => (t.left -= t.real ? rdt : dt) > 0 || (due.push(t), false)); due.forEach(t => t.res());
    for (const f of this.updaters) f(dt, rdt);
  }
  _adaptive(raw, workMs = raw * 1000) {
    if (document.hidden || raw > .25) return;
    // Measure actual frame time against the active FPS cap budget so 30 FPS caps do NOT mistakenly downscale.
    const cap30 = this.fpsCap <= 30;
    const sample = cap30 ? Math.max(workMs, raw * 1000) : raw * 1000;
    this._ft += (sample - this._ft) * .08;
    this._adapt += raw;
    if (this._adapt < 2.0) return;
    this._adapt = 0;
    const floor = this.preset.scaleFloor;
    const highMs = cap30 ? 42 : 22;
    const lowMs = cap30 ? 35 : 13;
    const down = cap30 ? this._ft > highMs : this._ft > highMs;
    const up = cap30 ? workMs < 20 && this._ft < lowMs : this._ft < lowMs;
    if (down && this.scale > floor) { this.scale = Math.max(floor, this.scale - .1); this.resize(); }
    else if (up && this.scale < 1) { this.scale = Math.min(1, this.scale + .05); this.resize(); }
  }
}
export const lerp = (a, b, t) => a + (b - a) * t, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const easeInOut = t => t * t * (3 - 2 * t), easeOut = t => 1 - (1 - t) ** 3, easeIn = t => t * t * t, linear = t => t, easeBack = t => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
