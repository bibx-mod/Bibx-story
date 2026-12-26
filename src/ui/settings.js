import { emit } from './dom.js';
import { defaultQuality, QUALITY_LEVELS } from '../core/device.js';
const KEY = 'penfight.settings.v2', OLD_KEY = 'penfight.settings', store = (() => { try { return window.localStorage; } catch { return null; } })();
const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
/** voice is the spoken language, voiceVol its loudness. subs is the subtitle language. */
export const DEFAULTS = { voice: 'ne', subs: 'ne', master: .8, music: .7, sfx: .9, voiceVol: .9, ambience: .7, crowd: .7, cameraShake: .7, grain: 0, captionSpeed: 'normal', autoAdvance: false, browserVoice: false, quality: defaultQuality, reducedMotion: !!mq?.matches };
const ONE_OF = { voice: ['ne', 'hi', 'en'], subs: ['ne', 'hi', 'en', 'off'], captionSpeed: ['slow', 'normal', 'fast'], quality: QUALITY_LEVELS };
const ok = (k, v) => typeof v === typeof DEFAULTS[k] && (!ONE_OF[k] || ONE_OF[k].includes(v));
let saved = {};
try {
  const cur = store?.getItem(KEY);
  if (cur) saved = JSON.parse(cur) || {};
  else {
    const old = JSON.parse(store?.getItem(OLD_KEY) || '{}') || {};
    for (const k of ['voice', 'subs', 'master', 'music', 'sfx', 'voiceVol', 'ambience', 'crowd', 'cameraShake', 'captionSpeed', 'autoAdvance', 'browserVoice', 'reducedMotion', 'quality']) {
      if (k in old) saved[k] = old[k];
    }
    if (Object.keys(saved).length) store?.setItem(KEY, JSON.stringify(saved));
  }
} catch {}
if (typeof saved.voice === 'number') { saved.voiceVol ??= saved.voice; delete saved.voice; } // older saves used voice for the volume
export const settings = { ...DEFAULTS };
for (const k in DEFAULTS) if (ok(k, saved[k])) settings[k] = saved[k];
/** True once the player has picked a language. */
export const chosen = () => ok('voice', saved.voice);
/** True once the player has explicitly chosen a quality level (never overridden). */
export const qualityChosen = () => ok('quality', saved.quality);
/** Reduced motion follows the system until the player sets it by hand. */
mq?.addEventListener?.('change', e => { if (!('reducedMotion' in saved)) set('reducedMotion', e.matches, false); });
export function set(key, value, persist = true) {
  if (!(key in DEFAULTS) || !ok(key, value)) return;
  if (persist && saved[key] !== value) { saved[key] = value; try { store?.setItem(KEY, JSON.stringify(saved)); } catch {} }
  if (settings[key] === value) return; settings[key] = value;
  emit('ui:settings', { key, value, all: { ...settings } });
}
