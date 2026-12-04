import fs from 'node:fs';
import path from 'node:path';
import { run } from './tools.js';

const EVENT_RULES = [
  { name: 'impact', re: /撞|摔|砸|打斗|砍|刺|拳|踢|爆炸|碎|断裂|掌|剑|刀/ },
  { name: 'magic', re: /合成|觉醒|金光|白光|亮起|雷|术|法|气劲|系统|提示音|叮/ },
  { name: 'door', re: /门|推开|闯入|关门|帘|窗/ },
  { name: 'step', re: /走|跑|追|逃|踏|脚步|奔/ },
];

const DURATION = { impact: 0.36, magic: 0.9, door: 0.5, step: 0.14 };

/** 从镜头文本判断需要哪些点状音效，最多 3 个 */
export function detectEvents(shot) {
  const text = String(shot?.prompt || shot?.description || shot?.text || shot?.dialogue || '');
  const list = [];
  for (const r of EVENT_RULES) {
    if (r.re.test(text) && !list.includes(r.name)) list.push(r.name);
  }
  return list.slice(0, 3);
}

function sourceOf(name, d) {
  if (name === 'magic') return `sine=f=760:d=${d},volume=0.45,afade=t=in:d=0.12,afade=t=out:st=${(d * 0.5).toFixed(2)}:d=${(d * 0.5).toFixed(2)}`;
  if (name === 'door') return `anoisesrc=d=${d}:c=brown:a=0.65,lowpass=f=380,afade=t=out:st=${(d * 0.3).toFixed(2)}:d=${(d * 0.7).toFixed(2)}`;
  if (name === 'step') return `anoisesrc=d=${d}:c=white:a=0.5,highpass=f=650,afade=t=out:st=0.03:d=0.11`;
  return `anoisesrc=d=${d}:c=pink:a=0.75,lowpass=f=950,afade=t=out:st=${(d * 0.35).toFixed(2)}:d=${(d * 0.65).toFixed(2)}`;
}

/**
 * 生成一条与镜头等长的音效轨：静音底 + 若干事件音按节拍落在时间点上。
 * 返回 false 表示该镜不需要音效。
 */
export async function buildEventTrack({ ffmpeg, events, duration, out }) {
  if (!events.length || !(duration > 0)) return false;
  const total = Number(duration);
  const points = events.map((e, i) => ({
    name: e,
    t: Math.min(total - DURATION[e] - 0.1, 0.45 + i * (total / (events.length + 1))),
  })).filter((p) => p.t > 0);
  if (!points.length) return false;

  const args = ['-y', '-hide_banner', '-loglevel', 'error'];
  const chains = [];
  points.forEach((p, i) => {
    const d = DURATION[p.name];
    args.push('-f', 'lavfi', '-t', String(d), '-i', sourceOf(p.name, d));
    const ms = Math.max(0, Math.round(p.t * 1000));
    const vol = p.name === 'magic' ? 0.32 : 0.42;
    chains.push(`[${i}:a]volume=${vol},adelay=${ms}|${ms}[e${i}]`);
  });
  const base = points.length;
  args.push('-f', 'lavfi', '-t', String(total), '-i', 'anullsrc=r=48000:cl=stereo');
  const labels = points.map((_, i) => `[e${i}]`).join('');
  chains.push(`${labels}[${base}:a]amix=inputs=${base + 1}:duration=first:dropout_transition=0,atrim=0:${total},aformat=sample_fmts=fltp:channel_layouts=stereo[a]`);
  args.push('-filter_complex', chains.join(';'), '-map', '[a]', '-ar', '48000', '-ac', '2', out);

  const r = await run(ffmpeg, args, { timeout: 120000 });
  return r.code === 0 && fs.existsSync(out);
}

/**
 * 给一个镜头补点状音效：把事件轨与已有环境音混成一条，写回 shot.sfx。
 * 没有事件或没有时长时原样返回。
 */
export async function augmentShot(shot, { ffmpeg, dir }) {
  const events = detectEvents(shot);
  const duration = Number(shot?.duration) || 0;
  if (!events.length || !(duration > 0.4)) return { ok: false, reason: '该镜不需要点状音效' };
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const evFile = path.join(dir, `ev_${String(shot.index).padStart(3, '0')}.wav`);
  const ok = await buildEventTrack({ ffmpeg, events, duration, out: evFile });
  if (!ok) return { ok: false, reason: '音效生成失败' };

  const old = shot.sfx && fs.existsSync(shot.sfx) ? shot.sfx : '';
  const out = path.join(dir, `sfx_${String(shot.index).padStart(3, '0')}.mp3`);
  if (old) {
    const r = await run(ffmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', old, '-i', evFile,
      '-filter_complex', '[0:a][1:a]amix=inputs=2:duration=longest:dropout_transition=0,atrim=0:' + duration + ',aformat=sample_fmts=fltp:channel_layouts=stereo[a]',
      '-map', '[a]', '-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '48000', '-ac', '2', out,
    ], { timeout: 120000 });
    if (r.code !== 0) return { ok: false, reason: '音效混合失败' };
  } else {
    fs.copyFileSync(evFile, out);
  }
  shot.sfx = out;
  shot.sfxEvents = events;
  return { ok: true, events, file: out };
}
