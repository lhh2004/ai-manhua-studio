
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_VOICE = 'zh-CN-XiaoxiaoNeural';
const BIN_CANDIDATES = [
  process.env.EDGE_TTS_BIN,
  path.join(os.homedir(), '.local', 'bin', 'edge-tts.exe'),
  path.join(os.homedir(), '.local', 'bin', 'edge-tts'),
].filter(Boolean);

function resolveBin() {
  for (const p of BIN_CANDIDATES) {
    try {
      if (fs.statSync(p).isFile()) return p;
    } catch { /* 继续找 */ }
  }
  return 'edge-tts';
}

function toPercent(v, fallback = '+0%') {
  const n = Math.round((Number(v) - 1) * 100);
  if (!Number.isFinite(n) || n === 0) return fallback;
  return `${n > 0 ? '+' : ''}${n}%`;
}

export async function edgeSynthesize(text, opts = {}) {
  const content = String(text || '').trim();
  if (!content) throw new Error('文本为空，无法合成');

  const voice = String(opts.voice || DEFAULT_VOICE).trim();
  const rate = toPercent(opts.speed ?? 1);
  const pitch = opts.pitch ? `+${Number(opts.pitch)}Hz` : '+0Hz';
  const volume = opts.volume ? `+${Number(opts.volume)}%` : '+0%';
  const timeout = Number(opts.timeout) || 90000;

  const tmp = path.join(os.tmpdir(), `edge-tts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp3`);
  const bin = resolveBin();
  const args = ['--voice', voice, '--text', content, '--write-media', tmp, `--rate=${rate}`, `--pitch=${pitch}`, `--volume=${volume}`];

  try {
    await new Promise((resolve, reject) => {
      let stderr = '';
      let child;
      try {
        child = spawn(bin, args, { windowsHide: true });
      } catch (e) {
        reject(new Error(`无法启动 edge-tts：${e.message}`));
        return;
      }
      const timer = setTimeout(() => {
        try { child.kill(); } catch { /* ignore */ }
        reject(new Error('Edge TTS 超时：请检查网络是否能访问微软语音服务'));
      }, timeout);
      child.stderr?.on('data', (d) => { stderr += d.toString(); });
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(new Error(/ENOENT/i.test(e.message)
          ? '未找到 edge-tts 命令，请先执行 uv tool install edge-tts，或设置环境变量 EDGE_TTS_BIN'
          : `edge-tts 启动失败：${e.message}`));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) return resolve();
        const tail = stderr.trim().split('\n').slice(-2).join(' ').slice(0, 200);
        reject(new Error(`Edge TTS 失败（退出码 ${code}）：${tail || '无错误输出'}`));
      });
    });

    const buf = await fsp.readFile(tmp);
    if (buf.length < 800) throw new Error('Edge TTS 返回的音频过小，可能音色名不被支持');
    return buf;
  } finally {
    fsp.rm(tmp, { force: true }).catch(() => {});
  }
}

export const EDGE_VOICES = [
  { voice: 'zh-CN-XiaoxiaoNeural', gender: '女', scene: '温柔少女，通用女主/旁白' },
  { voice: 'zh-CN-XiaoyiNeural', gender: '女', scene: '活泼少女' },
  { voice: 'zh-CN-YunxiNeural', gender: '男', scene: '清朗青年，男主' },
  { voice: 'zh-CN-YunjianNeural', gender: '男', scene: '低沉浑厚，硬汉/老者' },
  { voice: 'zh-CN-YunyangNeural', gender: '男', scene: '播音腔，专业旁白' },
  { voice: 'zh-CN-YunxiaNeural', gender: '男', scene: '少年音' },
  { voice: 'zh-CN-liaoning-XiaobeiNeural', gender: '女', scene: '东北话' },
  { voice: 'zh-CN-shaanxi-XiaoniNeural', gender: '女', scene: '陕西话' },
  { voice: 'zh-HK-HiuMaanNeural', gender: '女', scene: '粤语女声' },
  { voice: 'zh-TW-HsiaoChenNeural', gender: '女', scene: '台湾腔女声' },
];
