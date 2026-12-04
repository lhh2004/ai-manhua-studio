import fs from 'node:fs';
import path from 'node:path';
import { run } from './tools.js';

const PRESETS = [
  {
    key: 'rain', label: '雨声',
    re: /雨|雷|淋|潮湿|屋檐|暴雨|水汽/,
    src: 'anoisesrc=color=pink:amplitude=0.7',
    af: 'highpass=f=500,lowpass=f=6500,tremolo=f=9:d=0.35,volume=0.22',
  },
  {
    key: 'wind', label: '风声',
    re: /风|荒野|山|雪|沙漠|旷野|雪地|城郊/,
    src: 'anoisesrc=color=brown:amplitude=0.9',
    af: 'lowpass=f=900,tremolo=f=0.4:d=0.6,volume=0.3',
  },
  {
    key: 'crowd', label: '人群嘈杂',
    re: /街|市|集|人群|酒楼|茶馆|朝堂|宫宴|集市|闹|铺子|客栈/,
    src: 'anoisesrc=color=pink:amplitude=0.6',
    af: 'highpass=f=250,lowpass=f=3200,tremolo=f=2.5:d=0.45,volume=0.18',
  },
  {
    key: 'fire', label: '火声',
    re: /火|烧|烛|炉|灶|炭/,
    src: 'anoisesrc=color=brown:amplitude=0.8',
    af: 'highpass=f=200,lowpass=f=4000,tremolo=f=11:d=0.5,volume=0.2',
  },
  {
    key: 'water', label: '水声',
    re: /水|河|湖|井|溪|池|船|渡口/,
    src: 'anoisesrc=color=pink:amplitude=0.5',
    af: 'lowpass=f=1400,tremolo=f=1.6:d=0.3,volume=0.18',
  },
  {
    key: 'tension', label: '低频紧张',
    re: /杀|血|刀|剑|死|毒|追|逃|暗|阴|冷|棺|刑/,
    src: 'anoisesrc=color=brown:amplitude=0.9',
    af: 'lowpass=f=300,volume=0.35',
  },
  {
    key: 'room', label: '室内底噪',
    re: /./,
    src: 'anoisesrc=color=brown:amplitude=0.5',
    af: 'lowpass=f=600,volume=0.16',
  },
];

export function detectPreset(text) {
  const s = String(text || '');
  return PRESETS.find((p) => p.re.test(s)) || PRESETS[PRESETS.length - 1];
}

export function buildAmbienceArgs({ preset, duration, out }) {
  const D = Math.max(1, Math.min(Number(duration) || 4, 30));
  const fd = Math.min(0.8, D / 4);
  const filter = `${preset.af},afade=t=in:st=0:d=${fd.toFixed(2)},afade=t=out:st=${(D - fd).toFixed(2)}:d=${fd.toFixed(2)}`;
  return [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', `${preset.src}:duration=${D}:sample_rate=44100`,
    '-af', filter, '-t', String(D),
    '-c:a', 'libmp3lame', '-q:a', '5', out,
  ];
}

export async function ensureAmbience(shot, { ffmpeg, dir, force = false }) {
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `amb_${String(shot.index).padStart(3, '0')}.mp3`);
  if (!force && fs.existsSync(out) && shot.sfxAuto) return out;
  const preset = detectPreset(`${shot.sceneZh || ''} ${shot.text || ''} ${shot.emotion || ''}`);
  const r = await run(ffmpeg, buildAmbienceArgs({ preset, duration: shot.duration || 4, out }), { timeout: 120000 });
  if (r.code !== 0) throw new Error(`第${shot.index}镜环境音生成失败：${(r.stderr || '').slice(0, 200)}`);
  shot.sfxAuto = true;
  shot.sfxPreset = preset.key;
  return out;
}
