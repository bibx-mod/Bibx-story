// Verifies every spoken line in Hindi, English, and Nepali has a manifest entry whose audio file exists.
// Usage: node tools/verify_voices.mjs [--lang=ne|hi|en|all]
import fs from 'node:fs';
import path from 'node:path';
import { L } from '../src/story/script.js';
import { EN } from '../src/story/script_en.js';
import { NE } from '../src/story/script_ne.js';
import { voiceKey } from '../src/audio/key.js';

const AUDIO_ROOT = path.resolve('public/audio');
const manifest = JSON.parse(fs.readFileSync(path.join(AUDIO_ROOT, 'manifest.json'), 'utf-8'));
const voiceMap = manifest.voice || {};

const argLang = (process.argv.find(a => a.startsWith('--lang=')) || '--lang=all').split('=')[1];
const langs = argLang === 'all' ? ['ne', 'hi', 'en'] : [argLang];

const textOf = (lang, id) => {
  if (lang === 'hi') return L[id]?.[2] ?? L[id]?.[1] ?? '';
  const src = lang === 'en' ? EN : NE;
  const x = src[id];
  if (x == null) return null;
  return Array.isArray(x) ? x[1] : x;
};

let totalMissing = 0;
for (const lang of langs) {
  const missing = [];
  for (const [id, [who]] of Object.entries(L)) {
    const raw = textOf(lang, id);
    if (raw == null) { missing.push({ id, who, reason: 'missing_script' }); continue; }
    // Handle {n} by checking both raw and stripped-name variants
    const candidates = [raw];
    if (raw.includes('{n}')) candidates.push(raw.replace(/\{n\}[,।!?\s]*/g, '').replace(/\s+/g, ' ').trim());
    let found = false;
    for (const c of candidates) {
      const k = voiceKey(who, c);
      const entry = voiceMap[k];
      const files = (entry == null ? [] : Array.isArray(entry) ? entry : [entry])
        .map(e => (typeof e === 'string' ? e : e?.file))
        .filter(Boolean);
      if (files.some(f => fs.existsSync(path.join(AUDIO_ROOT, f)))) {
        found = true;
        break;
      }
    }
    if (!found) missing.push({ id, who, key: voiceKey(who, raw), reason: 'missing_audio' });
  }
  totalMissing += missing.length;
  console.log(`\n[${lang.toUpperCase()}] Total: ${Object.keys(L).length} | Present: ${Object.keys(L).length - missing.length} | Missing: ${missing.length}`);
  if (missing.length > 0 && missing.length <= 20) {
    for (const m of missing) console.log(`  - ${m.id} (${m.who}) [${m.reason}] ${m.key || ''}`);
  } else if (missing.length > 20) {
    console.log(`  (first 10) ` + missing.slice(0, 10).map(m => `${m.id}(${m.who})`).join(', '));
  }
}

console.log(`\nTOTAL MISSING ACROSS [${langs.join(', ')}]: ${totalMissing}`);
process.exit(totalMissing === 0 ? 0 : 1);
