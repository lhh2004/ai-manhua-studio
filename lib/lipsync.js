/** 口型同步：镜头画面 + 配音交给 Wav2Lip，产出会说话的片段，回填 shot.video */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = 'F:\\video-tools\\Wav2Lip-master';
const PY = 'C:\\Users\\Administrator\\miniconda3\\envs\\lip\\python.exe';
// Wav2Lip 依赖 OpenCV / soundfile，均不支持中文路径，所有输入输出都先落到这里
const WORK = path.join(os.tmpdir(), 'lipsync_work');

function copyTo(src, dest) {
  for (let i = 0; i < 4; i++) {
    try {
      fs.copyFileSync(src, dest);
      return true;
    } catch {
      try {
        fs.writeFileSync(dest, fs.readFileSync(src));
        return true;
      } catch { /* 下一轮重试 */ }
    }
  }
  return false;
}

export function detect(root = ROOT, python = PY) {
  const ckpt = path.join(root, 'checkpoints', 'wav2lip_gan.pth');
  const s3fd = path.join(root, 'face_detection', 'detection', 'sfd', 's3fd.pth');
  const infer = path.join(root, 'inference.py');
  const has = {
    python: fs.existsSync(python),
    infer: fs.existsSync(infer),
    ckpt: fs.existsSync(ckpt),
    s3fd: fs.existsSync(s3fd),
  };
  return { ok: Object.values(has).every(Boolean), ...has, root, python };
}

const IMG_RE = /\.(png|jpe?g|webp)$/i;

/** Wav2Lip 内部会用 PATH 里的 ffmpeg 合流，必须把本地 ffmpeg 目录塞进去 */
function exec(cmd, args, { cwd, env } = {}) {
  return new Promise((resolve) => {
    const pr = spawn(cmd, args, { windowsHide: true, ...(cwd ? { cwd } : {}), ...(env ? { env } : {}) });
    let log = '';
    pr.stdout.on('data', (d) => { log += d; });
    pr.stderr.on('data', (d) => { log += d; });
    pr.on('error', (e) => resolve({ code: -1, log: String(e.message) }));
    pr.on('close', (code) => resolve({ code, log }));
  });
}

/**
 * 处理单个镜头：优先用已有视频，没有就直接拿首图做静态口型（更快、更省内存）。
 * 成功返回新视频路径，失败返回原因，不改动原数据。
 */
export async function lipsyncShot(shot, { ffmpeg, dir, root = ROOT, python = PY, timeout = 1800000 }) {
  if (!shot?.audio || !fs.existsSync(shot.audio)) return { ok: false, error: '该镜没有配音' };
  const img = shot.image || (shot.images || []).find((p) => p && fs.existsSync(p));
  const video = shot.video && fs.existsSync(shot.video) ? shot.video : '';
  const face = video || img;
  if (!face) return { ok: false, error: '该镜没有配图' };

  fs.mkdirSync(dir, { recursive: true });
  const tag = String(shot.index).padStart(3, '0');
  const out = path.join(dir, `lip_${tag}.mp4`);

  fs.mkdirSync(WORK, { recursive: true });
  const faceCopy = path.join(WORK, `face_${tag}${path.extname(face) || '.png'}`);
  if (!copyTo(face, faceCopy)) return { ok: false, error: '画面复制失败（文件被占用）' };
  const wav = path.join(WORK, `voice_${tag}.wav`);
  const conv = await exec(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', shot.audio, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav]);
  if (conv.code !== 0 || !fs.existsSync(wav)) return { ok: false, error: '配音转 wav 失败', log: conv.log.slice(-400) };

  const raw = path.join(WORK, `out_${tag}.mp4`);
  const args = [
    path.join(root, 'inference.py'),
    '--checkpoint_path', path.join(root, 'checkpoints', 'wav2lip_gan.pth'),
    '--face', faceCopy, '--audio', wav, '--outfile', raw,
    '--pads', '0', '20', '0', '0',
  ];
  if (IMG_RE.test(faceCopy)) args.push('--fps', '25');

  const env = { ...process.env, PATH: `${path.dirname(ffmpeg || '.')};${process.env.PATH || ''}` };
  const r = await new Promise((resolve) => {
    const pr = spawn(python, args, { cwd: root, windowsHide: true, env });
    let log = '';
    const timer = setTimeout(() => { try { pr.kill(); } catch { /* 已退出 */ } }, timeout);
    pr.stdout.on('data', (d) => { log += d; });
    pr.stderr.on('data', (d) => { log += d; });
    pr.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, log: String(e.message) }); });
    pr.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0 && fs.existsSync(raw), log }); });
  });
  if (!r.ok) return { ok: false, error: '口型推理失败', log: String(r.log).slice(-1200) };
  if (!copyTo(raw, out)) return { ok: false, error: '结果回传失败' };
  return { ok: true, file: out };
}
