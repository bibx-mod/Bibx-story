// Device capability detection and five-tier quality configuration.
// Target: playable on 2 GB RAM phones and small Chromebooks.
const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
const mem = typeof navigator !== 'undefined' ? (Number(navigator.deviceMemory) || 0) : 0;
const cores = typeof navigator !== 'undefined' ? (Number(navigator.hardwareConcurrency) || 0) : 0;
const minSide = typeof window !== 'undefined' ? Math.min(window.innerWidth || 9999, window.innerHeight || 9999) : 0;
const smallScreen = minSide > 0 && minSide <= 640;
const touch = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window);

export const isMobile = /Android|iPhone|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua) || (touch && smallScreen);
export const isTablet = !isMobile && (/iPad|Tablet/i.test(ua) || (touch && !smallScreen));
export const isLowEnd = mem <= 0 || mem <= 4 || cores <= 0 || cores <= 4;

export const QUALITY_LEVELS = ['ultralow', 'low', 'medium', 'high', 'ultrahigh'];

export const QUALITY_PRESETS = {
  ultralow: {
    id: 'ultralow',
    label: 'Ultra Low',
    maxPixels: 0.35e6,
    maxPR: 0.85,
    charTex: 256,
    worldTex: 512,
    texTier: 'ultralow',
    shadows: false,
    composer: false,
    bloom: false,
    ao: false,
    dof: false,
    smaa: false,
    reflections: false,
    envMap: false,
    pbrMaps: false,
    simpleMaterials: true,
    lipsync: false,
    fpsCap: 30,
    aniso: 1,
    sunShadow: [512, 512],
    shadowEvery: 20,
    spotShadow: 128,
    poseEveryFar: 6,
    scaleFloor: 0.5,
  },
  low: {
    id: 'low',
    label: 'Low',
    maxPixels: 0.72e6,
    maxPR: 1.0,
    charTex: 512,
    worldTex: 1024,
    texTier: 'lite',
    shadows: !(isLowEnd || isMobile),
    composer: false,
    bloom: false,
    ao: false,
    dof: false,
    smaa: false,
    reflections: false,
    envMap: true,
    pbrMaps: true,
    simpleMaterials: false,
    lipsync: true,
    fpsCap: 30,
    aniso: 1,
    sunShadow: [512, 512],
    shadowEvery: 12,
    spotShadow: 256,
    poseEveryFar: 3,
    scaleFloor: 0.5,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    maxPixels: 1.5e6,
    maxPR: 1.25,
    charTex: 512,
    worldTex: 1024,
    texTier: 'lite',
    shadows: true,
    composer: true,
    bloom: true,
    ao: false,
    dof: false,
    smaa: false,
    reflections: false,
    envMap: true,
    pbrMaps: true,
    simpleMaterials: false,
    lipsync: true,
    fpsCap: 60,
    aniso: 2,
    sunShadow: [1536, 1024],
    shadowEvery: 4,
    spotShadow: 512,
    poseEveryFar: 3,
    scaleFloor: 0.6,
  },
  high: {
    id: 'high',
    label: 'High',
    maxPixels: 2.2e6,
    maxPR: 1.5,
    charTex: 1024,
    worldTex: 2048,
    texTier: 'lite',
    shadows: true,
    composer: true,
    bloom: true,
    ao: true,
    dof: true,
    smaa: true,
    reflections: true,
    envMap: true,
    pbrMaps: true,
    simpleMaterials: false,
    lipsync: true,
    fpsCap: 60,
    aniso: 4,
    sunShadow: [2048, 1024],
    shadowEvery: 3,
    spotShadow: 512,
    poseEveryFar: 2,
    scaleFloor: 0.6,
  },
  ultrahigh: {
    id: 'ultrahigh',
    label: 'Ultra High',
    maxPixels: 3.7e6,
    maxPR: 2.0,
    charTex: 'original',
    worldTex: 'original',
    texTier: 'lite',
    shadows: true,
    composer: true,
    bloom: true,
    ao: true,
    dof: true,
    smaa: true,
    reflections: true,
    envMap: true,
    pbrMaps: true,
    simpleMaterials: false,
    lipsync: true,
    fpsCap: 60,
    aniso: 8,
    sunShadow: [4096, 2048],
    shadowEvery: 2,
    spotShadow: 1024,
    poseEveryFar: 1,
    scaleFloor: 0.7,
  },
};

export function getPreset(q) {
  return QUALITY_PRESETS[q] || QUALITY_PRESETS.ultralow;
}

/** Preselect a quality level from device capabilities; default to ultralow when unknown. */
export function detectQuality() {
  if (mem <= 0 || cores <= 0) return 'ultralow';
  if (mem <= 2 || cores <= 2 || (isMobile && mem <= 3)) return 'ultralow';
  if (mem <= 4 || cores <= 4 || isMobile || smallScreen) return 'low';
  if (mem >= 8 && cores >= 8 && minSide >= 800 && !isTablet) return 'high';
  return 'medium';
}

export const defaultQuality = detectQuality();

/** Returns the texture tier folder key for a given quality level. */
export const textureTier = q => getPreset(q).texTier;

/** True if switching between two quality levels requires reloading models/textures. */
export const needsReloadForQuality = (fromQ, toQ) =>
  QUALITY_LEVELS.includes(fromQ) && QUALITY_LEVELS.includes(toQ) && textureTier(fromQ) !== textureTier(toQ);

/** Resolves a model URL for the selected quality tier (rel e.g. 'school.glb' or 'characters/arjun.glb'). */
export function modelPath(quality, rel, base = '/') {
  const b = base.endsWith('/') ? base : base + '/';
  const tier = textureTier(quality);
  if (tier === 'ultralow') return `${b}models/tiers/ultralow/${rel}`;
  return `${b}models/${rel}`;
}

/** Read the initial active quality directly from persisted settings before modules construct renderers. */
export function initialQuality() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('penfight.settings.v2') : null;
    if (raw) {
      const s = JSON.parse(raw);
      if (s && QUALITY_LEVELS.includes(s.quality)) return s.quality;
    }
  } catch {}
  return defaultQuality;
}
