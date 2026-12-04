import fs from 'node:fs';
import { run } from './tools.js';

const QUOTE_RE = /「([^」]{1,300})」|“([^”]{1,300})”|『([^』]{1,300})』|"([^"]{1,300})"/g;

const LOOK = 14;

export function parseDialogue(text, characters = [], { defaultSpeaker = '' } = {}) {
  const raw = String(text || '').trim();
  if (!raw) return [];

  const names = [];
  for (const c of characters || []) {
    for (const n of [c.name, ...(c.aliases || [])]) {
      const v = String(n || '').trim();
      if (v.length >= 2) names.push(v);
    }
  }
  names.sort((a, b) => b.length - a.length);

  const inTail = (chunk) => {
    const tail = chunk.slice(-LOOK);
    for (const n of names) if (tail.includes(n)) return n;
    return '';
  };
  const inHead = (chunk) => {
    const head = chunk.slice(0, LOOK);
    for (const n of names) {
      const at = head.indexOf(n);
      if (at >= 0 && at <= 4) return n;
    }
    return '';
  };

  const lines = [];
  let last = 0;
  let m;
  QUOTE_RE.lastIndex = 0;
  while ((m = QUOTE_RE.exec(raw)) !== null) {
    const before = raw.slice(last, m.index);
    const quote = String(m[1] || m[2] || m[3] || m[4] || '').trim();
    const after = raw.slice(m.index + m[0].length, m.index + m[0].length + LOOK * 2);
    const narr = before.trim();
    if (narr) lines.push({ speaker: '', text: narr, kind: 'narration' });
    if (quote) {
      let speaker = inTail(before) || inHead(after);
      if (!speaker && defaultSpeaker && /我[^。！？]{0,10}(说|道|喊|问|开口|回|答|骂|笑)/.test(before.slice(-24))) {
        speaker = defaultSpeaker;
      }
      lines.push({ speaker, text: quote, kind: 'dialogue' });
    }
    last = m.index + m[0].length;
  }
  const rest = raw.slice(last).trim();
  if (rest) lines.push({ speaker: '', text: rest, kind: 'narration' });

  return lines.filter((l) => l.text);
}

export function dialogueSpeakers(lines) {
  const out = [];
  for (const l of lines || []) {
    if (l.kind === 'dialogue' && l.speaker && !out.includes(l.speaker)) out.push(l.speaker);
  }
  return out;
}

export async function mergeTracks(ffmpeg, tracks, out, { gap = 0.12 } = {}) {
  const list = (tracks || []).filter((f) => f && fs.existsSync(f));
  if (!list.length) return '';
  if (list.length === 1) {
    fs.copyFileSync(list[0], out);
    return out;
  }
  const build = (withGap) => {
    const args = ['-y', '-hide_banner', '-loglevel', 'error'];
    for (const f of list) args.push('-i', f);
    const chains = list.map((_, i) => {
      const pad = withGap && i < list.length - 1 ? `apad=pad_dur=${gap},` : '';
      return `[${i}:a]aresample=44100,${pad}anull[a${i}]`;
    });
    chains.push(`${list.map((_, i) => `[a${i}]`).join('')}concat=n=${list.length}:v=0:a=1[aout]`);
    args.push('-filter_complex', chains.join(';'), '-map', '[aout]', '-c:a', 'libmp3lame', '-q:a', '3', out);
    return args;
  };
  let r = await run(ffmpeg, build(true), { timeout: 180000 });
  if (r.code !== 0) {
    r = await run(ffmpeg, build(false), { timeout: 180000 });
  }
  if (r.code !== 0) throw new Error('多角色配音合并失败：' + (r.stderr || '').slice(0, 240));
  return out;
}
