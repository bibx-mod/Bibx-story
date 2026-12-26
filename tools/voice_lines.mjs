// Lists every recorded line in Hindi, English, and Nepali: node tools/voice_lines.mjs [--json]
import { L } from '../src/story/script.js'; import { EN } from '../src/story/script_en.js'; import { NE } from '../src/story/script_ne.js'; import { voiceKey } from '../src/audio/key.js';
const out = Object.entries(L).flatMap(([id, [who, caption, text]]) => {
  const x = EN[id], [ec, et] = Array.isArray(x) ? x : [x, x];
  const n = NE[id], [nc, nt] = Array.isArray(n) ? n : [n, n];
  return [
    { id, lang: 'hi', key: voiceKey(who, text), who, text, caption },
    { id, lang: 'en', key: voiceKey(who, et), who, text: et, caption: ec },
    { id, lang: 'ne', key: voiceKey(who, nt), who, text: nt, caption: nc },
  ];
});
if (process.argv[2] === '--json') console.log(JSON.stringify(out)); else out.forEach(o => console.log(o.id, o.lang, o.key, o.caption));
