import * as THREE from 'three'; import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'; import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'; import { Character } from './character.js'; import { modelPath } from '../core/device.js';
export const NAMES = { arjun: 'Arjun Magar', kabir: 'Kabir Gurung', zoya: 'Zoya Shrestha', ishaan: 'Ishaan Tamang', rhea: 'Rhea Thapa', ananya: 'Ananya Rai', dev: 'Dev Adhikari', meher: 'Meher Karki', vihaan: 'Vihaan Lama', tara: 'Tara Gurung', harman: 'Harman Thapa', rohan: 'Rohan Basnet', aarav: 'Aarav Poudel', naina: 'Naina Shakya', ishita: 'Ishita KC', pihu: 'Pihu Bista', teacher: 'Ms. Shrestha', papa: 'Mr. Thapa' };
export const FEMALE = new Set(['zoya', 'rhea', 'ananya', 'meher', 'tara', 'naina', 'ishita', 'pihu', 'teacher']);

const wait = ms => new Promise(r => setTimeout(r, ms));
async function retry(fn, tries = 3) {
  let err;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { err = e; if (i < tries - 1) await wait(400 * (i + 1)); }
  }
  throw err;
}

export class Cast {
  constructor(engine) { this.e = engine; this.all = {}; this.group = new THREE.Group(); engine.scene.add(this.group); this.fr = new THREE.Frustum(); this.m4 = new THREE.Matrix4(); this.sp = new THREE.Sphere(new THREE.Vector3(), 1.5); this.n = 0; this.onRestProgress = null; this.restProgress = 0; engine.onUpdate((dt, r) => this._tick(dt, r)); }
  /** Off-screen people are neither posed nor drawn; distant ones are posed less often depending on quality preset. */
  _tick(dt, r) {
    const cam = this.e.camera, everyFar = this.e.preset?.poseEveryFar ?? 3;
    this.n++; this.fr.setFromProjectionMatrix(this.m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); let i = 0;
    for (const c of this.list) {
      i++; if (!c.root.visible) continue;
      const p = c.root.position; this.sp.center.set(p.x, p.y + .95, p.z);
      const on = this.fr.intersectsSphere(this.sp) || c.id === 'player' || c.path || c.once;
      const far = p.distanceToSquared(cam.position) > 16 && !c.path && c.id !== 'player' && !c.track;
      c.owed = (c.owed || 0) + dt;
      if (!!c.off !== !on) { c.off = !on; c.group3.visible = on; }
      if (!on || (far && everyFar > 1 && (this.n + i) % everyFar)) continue;
      c.update(c.owed, r); c.owed = 0;
    }
    this._light();
  }
  /** People keep more of the room's bounce light than the set does when the lights go down, as a film crew would light them. Skipped on ultralow. */
  _light() {
    if (!this.e.preset?.envMap) return;
    const s = this.e.scene, env = s.environment, i = s.environmentIntensity; this.day = Math.max(this.day ?? 0, i); const k = Math.max(i, this.day * .95);
    if (env === this._env && Math.abs(k - (this._k ?? 0)) < .004) return;
    this._env = env; this._k = k;
    for (const c of this.list) for (const m of c.mats) { m.envMap = env; m.envMapIntensity = (m.userData.env ?? .85) * k; }
  }
  get list() { return Object.values(this.all); }
  /** Dispose one character from memory (used on ultralow to keep RAM low). */
  dispose(id) {
    if (!id || id === 'player') return;
    const c = this.all[id];
    if (!c) return;
    delete this.all[id];
    if (this._extra) delete this._extra[id];
    c.dispose();
  }
  /** Keep only the listed character ids loaded on ultralow; dispose the rest. */
  keepOnly(ids) {
    if (this.e.quality !== 'ultralow') return;
    const keep = new Set(['player', ...ids]);
    for (const id of Object.keys(this.all)) if (!keep.has(id)) this.dispose(id);
  }
  /** First the people the title needs, the rest of the class while the player is still choosing a hairstyle (skipped on ultralow for RAM). */
  async load(first, rest, onProgress = () => {}) {
    const L = this.L = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const total = first.length + 1;
    const part = new Map();
    const report = (k, v) => { part.set(k, Math.min(1, Math.max(0, v))); let s = 0; for (const x of part.values()) s += x; onProgress(Math.min(1, s / total)); };
    const [an, meta] = await Promise.all([
      retry(() => L.loadAsync('/models/anims.glb', e => report('anims', e.total ? e.loaded / e.total : .5))),
      retry(() => fetch('/models/anims.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })).catch(() => ({})),
    ]);
    report('anims', 1);
    const clips = new Map(an.animations.map(a => [a.name, a])); clips.scene = an.scene; this.clips = clips; this.meta = meta.clips ?? meta;
    const q = [...first], maxW = this.e.quality === 'ultralow' ? 1 : 2;
    const workers = Array.from({ length: Math.min(maxW, q.length) }, async () => {
      while (q.length) {
        const id = q.shift();
        await this._one(id, false, p => report(id, p));
        report(id, 1);
        await wait(24);
      }
    });
    await Promise.all(workers);
    this.prefit(); this.complete = false; this._rest = rest; return this;
  }
  /** The rest of the class. On ultralow, loads one-by-one gently. */
  get ready() {
    return this._ready ??= (async () => {
      const list = [...(this._rest ?? [])].filter(id => !this.all[id]), q = [...list], total = Math.max(1, list.length);
      const part = new Map();
      const report = (k, v) => { part.set(k, Math.min(1, Math.max(0, v))); let s = 0; for (const x of part.values()) s += x; this.restProgress = Math.min(1, s / total); this.onRestProgress?.(this.restProgress); };
      const maxW = this.e.quality === 'ultralow' ? 1 : 2;
      const workers = Array.from({ length: Math.min(maxW, q.length) }, async () => {
        while (q.length) {
          const id = q.shift();
          await this._one(id, true, p => report(id, p));
          report(id, 1);
          await wait(28);
        }
      });
      await Promise.all(workers);
      this.complete = true; this.restProgress = 1; this.onRestProgress?.(1); this.prefit();
    })();
  }
  /** One person who appears late in the story. */
  extra(id) { return (this._extra ??= {})[id] ??= this.all[id] ? Promise.resolve() : this._one(id, true).then(() => this.prefit()); }
  async _one(id, late, onProg) {
    if (this.all[id]) return this.all[id];
    try {
      const url = modelPath(this.e.quality, `characters/${id}.glb`);
      const g = await retry(() => this.L.loadAsync(url, e => onProg?.(e.total ? e.loaded / e.total : .5)));
      const c = new Character(id, g, this.clips, this.meta);
      c.female = FEMALE.has(id); c.root.visible = false;
      this.all[id] = c; this.group.add(c.root);
      if (id !== 'player') { const h = c.parts('hair_').find(k => k !== 'hair_beard'); c.style({ hairColor: 'black' }); void h; }
      if (late && this.warm) await this.warm(c);
      return c;
    } catch (e) {
      console.warn('character failed to load', id, e?.message || e);
      return null;
    }
  }
  /** Fit only the immediate essential clips in tiny chunks so startup stays buttery smooth on weak CPUs; remaining clips fit lazily on first play. */
  prefit() {
    const base = c => c.female ? ['idle_stand_f', 'sit_idle_f', 'talk_f'] : ['idle_stand', 'sit_idle', 'talk', ...(c.id === 'player' ? ['walk_cool', 'adjust_glasses', 'sit_desk', 'pen_flick'] : [])];
    const q = this.list.flatMap(c => base(c).filter(n => this.clips.has(n) && !c._fit?.has(n)).map(n => [c, n])).sort((a, b) => (b[0].id === 'player') - (a[0].id === 'player'));
    const budget = this.e.quality === 'ultralow' ? 1.5 : 2.5;
    const sched = f => setTimeout(f, 48);
    const run = () => { const t = performance.now(); while (q.length && performance.now() - t < budget) { const [c, n] = q.shift(); c.fitted(n); } if (q.length) sched(run); };
    if (q.length) sched(run);
  }
  get(id) { return this.all[id]; }
  idle(c) { return c.female ? 'idle_stand_f' : Math.random() < .5 ? 'idle_stand' : 'idle_stand_b'; }
  sit(c) { return c.female ? 'sit_idle_f' : Math.random() < .5 ? 'sit_idle' : 'sit_idle_b'; }
  desk(c) { return c.female ? 'sit_desk_f' : 'sit_desk'; }
}
