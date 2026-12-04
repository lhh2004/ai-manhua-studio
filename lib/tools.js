import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const TOOL = { ffmpeg: '', ffprobe: '' };
let VIDEO_ENCODER = 'libx264';

export function configureTools(ffmpegPath, ffprobePath) {
  TOOL.ffmpeg = ffmpegPath || '';
  TOOL.ffprobe = ffprobePath || '';
}

export function setVideoEncoder(name) {
  VIDEO_ENCODER = String(name || '').toLowerCase() === 'nvenc' ? 'nvenc' : 'libx264';
}

export function getVideoEncoder() { return VIDEO_ENCODER; }

function encArgs(crf = 20) {
  if (VIDEO_ENCODER === 'nvenc') return ['-c:v', 'h264_nvenc', '-preset', 'p5', '-cq', String(crf + 2), '-b:v', '0'];
  return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf)];
}

function existsFile(p) {
  try { return !!p && fs.statSync(p).isFile(); } catch { return false; }
}

export function run(cmd, args, { timeout = 0, onLine, cwd } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let child;
    try {
      child = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...(cwd ? { cwd } : {}) });
    } catch (e) {
      return reject(new Error(`无法启动 ${cmd}：${e.message}`));
    }
    let stdout = '';
    let stderr = '';
    let timer = null;
    if (timeout > 0) {
      timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { child.kill('SIGKILL'); } catch { /* ignore */ }
          reject(new Error(`命令超时（${timeout}ms）：${path.basename(cmd)}`));
        }
      }, timeout);
    }
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ code: child.exitCode ?? -1, stdout, stderr });
    };
    child.stdout.on('data', (b) => {
      const s = b.toString();
      stdout += s;
      if (onLine) {
        for (const line of s.split(/\r?\n/)) if (line.trim()) onLine('stdout', line);
      }
    });
    child.stderr.on('data', (b) => {
      const s = b.toString();
      stderr += s;
      if (onLine) {
        for (const line of s.split(/\r?\n/)) if (line.trim()) onLine('stderr', line);
      }
    });
    child.on('error', (e) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      reject(new Error(`执行失败：${e.message}`));
    });
    child.on('close', finish);
  });
}

export async function probeHealth() {
  const info = {
    ffmpeg: { path: TOOL.ffmpeg, ok: false, version: '', features: [] },
    ffprobe: { path: TOOL.ffprobe, ok: false, version: '' },
    encoders: { libx264: false, aac: false, libass: false },
  };
  if (existsFile(TOOL.ffmpeg)) {
    try {
      const r = await run(TOOL.ffmpeg, ['-version'], { timeout: 20000 });
      if (r.code === 0) {
        info.ffmpeg.ok = true;
        info.ffmpeg.version = (r.stdout.match(/ffmpeg version ([^\s]+)/) || [])[1] || 'unknown';
        const cfg = (r.stdout.match(/configuration:\s*(.+)/) || [])[1] || '';
        info.ffmpeg.features = cfg.trim().split(/\s+/).filter((x) => x.startsWith('--enable'));
      }
    } catch (e) { info.ffmpeg.error = e.message; }
  }
  if (existsFile(TOOL.ffprobe)) {
    try {
      const r = await run(TOOL.ffprobe, ['-version'], { timeout: 20000 });
      if (r.code === 0) {
        info.ffprobe.ok = true;
        info.ffprobe.version = (r.stdout.match(/ffprobe version ([^\s]+)/) || [])[1] || 'unknown';
      }
    } catch (e) { info.ffprobe.error = e.message; }
  }
  if (info.ffmpeg.ok) {
    try {
      const r = await run(TOOL.ffmpeg, ['-hide_banner', '-encoders'], { timeout: 30000 });
      info.encoders.libx264 = /libx264\b/.test(r.stdout);
      info.encoders.aac = /\baac\b/.test(r.stdout);
      info.encoders.libass = /libass\b/.test(r.stdout) || /ass\b/.test(r.stdout);
    } catch { /* ignore */ }
  }
  return info;
}

export async function probeDuration(file) {
  if (!existsFile(TOOL.ffprobe)) return 0;
  try {
    const r = await run(TOOL.ffprobe, [
      '-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1', file,
    ], { timeout: 30000 });
    const v = parseFloat((r.stdout || '').trim());
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch { return 0; }
}

export async function probeVideoSize(file) {
  if (!existsFile(TOOL.ffprobe)) return null;
  try {
    const r = await run(TOOL.ffprobe, [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height', '-of', 'csv=s=x:p=0', file,
    ], { timeout: 30000 });
    const m = (r.stdout || '').trim().match(/^(\d+)x(\d+)$/);
    return m ? { width: +m[1], height: +m[2] } : null;
  } catch { return null; }
}

export async function hasAudio(file) {
  if (!existsFile(TOOL.ffprobe)) return false;
  try {
    const r = await run(TOOL.ffprobe, [
      '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type',
      '-of', 'default=noprint_wrappers=1:nokey=1', file,
    ], { timeout: 30000 });
    return (r.stdout || '').includes('audio');
  } catch { return false; }
}

export function buildClipArgs({ image, audio, sfx, duration, width, height, fps, motion, out, fontFile, overlayText,
  fadeIn = false, fadeOut = false, fadeDuration = 0.25 }) {
  const frames = Math.max(1, Math.round(duration * fps));
  const zoomMax = 1.18;
  const step = ((zoomMax - 1) / frames).toFixed(8);

  let chain = `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,` +
    `crop=${width}:${height},setsar=1,scale=${width}:${height}`;

  const cx = `iw/2-(iw/zoom/2)`;
  const cy = `ih/2-(ih/zoom/2)`;
  let z = `min(1+${step}*on,${zoomMax})`;
  let x = cx;
  let y = cy;
  if (motion === 'zoomOut') {
    z = `max(${zoomMax}-${step}*on,1)`;
  } else if (motion === 'panLeft') {
    z = `${zoomMax}`;
    x = `(iw-iw/zoom)*on/${frames}`;
    y = cy;
  } else if (motion === 'panRight') {
    z = `${zoomMax}`;
    x = `(iw-iw/zoom)*(1-on/${frames})`;
    y = cy;
  } else if (motion === 'static') {
    z = '1'; x = '0'; y = '0';
  }

  chain += `,zoompan=z='${z}':x='${x}':y='${y}':d=${frames}:s=${width}x${height}:fps=${fps}`;
  chain += `,format=yuv420p,setsar=1`;

  const fd = Math.max(0.08, Math.min(Number(fadeDuration) || 0.25, duration * 0.18, 0.5));
  if (fadeIn) chain += `,fade=t=in:st=0:d=${fd.toFixed(2)}`;
  if (fadeOut) chain += `,fade=t=out:st=${Math.max(0, duration - fd).toFixed(2)}:d=${fd.toFixed(2)}`;

  if (overlayText && fontFile) {
    const safe = String(overlayText).replace(/\\/g, '').replace(/:/g, '\\:').replace(/'/g, '').slice(0, 60);
    chain += `,drawtext=fontfile='${filterPath(fontFile)}':text='${safe}':fontcolor=white@0.92:fontsize=${Math.round(height / 28)}:borderw=3:bordercolor=black@0.6:x=(w-tw)/2:y=(h-th)/2:line_spacing=12`;
  }

  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', image];
  if (audio) {
    args.push('-i', audio);
  } else {
    args.push('-f', 'lavfi', '-t', String(duration), '-i', 'anullsrc=r=44100:cl=stereo');
  }
  if (sfx) args.push('-i', sfx);
  args.push('-vf', chain);
  if (sfx) {
    args.push('-filter_complex', '[1:a][2:a]amix=inputs=2:duration=first:dropout_transition=0[aout]');
    args.push('-map', '0:v', '-map', '[aout]');
  } else {
    args.push('-map', '0:v', '-map', '1:a');
  }
  if (sfx) {
    args.push('-t', String(duration), '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
  } else if (audio) {
    args.push('-af', 'apad', '-shortest', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
  } else {
    args.push('-c:a', 'aac', '-b:a', '96k', '-ar', '48000', '-ac', '2');
  }
  args.push(...encArgs(20), '-pix_fmt', 'yuv420p', '-r', String(fps), '-frames:v', String(frames),
    '-movflags', '+faststart', out);
  return args;
}

export function buildMultiImageClipArgs({ images, audio, sfx, duration, width, height, fps, motions, out,
  fadeIn = false, fadeOut = false, fadeDuration = 0.25, fx = '' }) {
  const list = (images || []).filter(Boolean);
  const n = list.length;
  if (!n) throw new Error('多图镜头至少需要 1 张图');
  const totalFrames = Math.max(n, Math.round(duration * fps));
  const baseFrames = Math.floor(totalFrames / n);
  const zoomMax = 1.18;
  const chains = [];

  for (let i = 0; i < n; i++) {
    const frames = i === n - 1 ? totalFrames - baseFrames * (n - 1) : baseFrames;
    const motion = (motions && motions[i]) || 'zoomIn';
    const step = ((zoomMax - 1) / Math.max(1, frames)).toFixed(8);
    const cx = 'iw/2-(iw/zoom/2)';
    const cy = 'ih/2-(ih/zoom/2)';
    let z = `min(1+${step}*on,${zoomMax})`;
    let x = cx;
    let y = cy;
    if (motion === 'zoomOut') {
      z = `max(${zoomMax}-${step}*on,1)`;
    } else if (motion === 'panLeft') {
      z = `${zoomMax}`;
      x = `(iw-iw/zoom)*on/${frames}`;
    } else if (motion === 'panRight') {
      z = `${zoomMax}`;
      x = `(iw-iw/zoom)*(1-on/${frames})`;
    } else if (motion === 'static') {
      z = '1'; x = '0'; y = '0';
    }
    chains.push(
      `[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,` +
      `crop=${width}:${height},setsar=1,` +
      `zoompan=z='${z}':x='${x}':y='${y}':d=${frames}:s=${width}x${height}:fps=${fps}[v${i}]`,
    );
  }
  chains.push(`${Array.from({ length: n }, (_, i) => `[v${i}]`).join('')}concat=n=${n}:v=1:a=0[vcat]`);

  const fd = Math.max(0.08, Math.min(Number(fadeDuration) || 0.25, duration * 0.18, 0.5));
  const post = [];
  if (fx === 'shake') post.push(`crop=${width - 24}:${height - 24}:${12}+8*sin(28*t):${12}+8*cos(24*t),scale=${width}:${height}:flags=bicubic`);
  if (fx === 'flash') post.push('fade=t=in:st=0:d=0.18:color=white', 'eq=saturation=1.12');
  if (fadeIn) post.push(`fade=t=in:st=0:d=${fd.toFixed(2)}`);
  if (fadeOut) post.push(`fade=t=out:st=${Math.max(0, duration - fd).toFixed(2)}:d=${fd.toFixed(2)}`);
  post.push('format=yuv420p');
  chains.push(`[vcat]${post.join(',')}[vout]`);

  const args = ['-y', '-hide_banner', '-loglevel', 'error'];
  for (const img of list) args.push('-i', img);

  const audioIdx = n;
  if (audio) args.push('-i', audio);
  else args.push('-f', 'lavfi', '-t', String(duration), '-i', 'anullsrc=r=44100:cl=stereo');
  const sfxIdx = n + 1;
  if (sfx) args.push('-i', sfx);

  if (sfx) chains.push(`[${audioIdx}:a][${sfxIdx}:a]amix=inputs=2:duration=first:dropout_transition=0[aout]`);
  else if (audio) chains.push(`[${audioIdx}:a]apad[aout]`);

  args.push('-filter_complex', chains.join(';'));
  args.push('-map', '[vout]');
  if (audio || sfx) args.push('-map', '[aout]');
  else args.push('-map', `${audioIdx}:a`);

  args.push('-t', String(duration));
  if (audio || sfx) args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
  else args.push('-c:a', 'aac', '-b:a', '96k', '-ar', '48000', '-ac', '2');
  args.push(...encArgs(20), '-pix_fmt', 'yuv420p', '-r', String(fps), '-frames:v', String(totalFrames),
    '-movflags', '+faststart', out);
  return args;
}

export function buildVideoClipArgs({ video, audio, sfx, duration, width, height, fps, out,
  fadeIn = false, fadeOut = false, fadeDuration = 0.25, fx = '' }) {
  const D = Math.max(0.5, Number(duration) || 3);
  const frames = Math.max(1, Math.round(D * fps));
  const fd = Math.max(0.08, Math.min(Number(fadeDuration) || 0.25, D * 0.18, 0.5));

  let chain = `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,` +
    `crop=${width}:${height},setsar=1,fps=${fps},format=yuv420p`;
  /* 极速降本：高燃镜在剪辑层插入 2 帧白闪 / 轻微震屏，用剪辑制造爆发感，不靠大模型抽大动作 */
  if (fx === 'shake') chain += `,crop=${width - 24}:${height - 24}:${12}+8*sin(28*t):${12}+8*cos(24*t),scale=${width}:${height}:flags=bicubic`;
  if (fx === 'flash') chain += ',fade=t=in:st=0:d=0.18:color=white,eq=saturation=1.12';
  if (fadeIn) chain += `,fade=t=in:st=0:d=${fd.toFixed(2)}`;
  if (fadeOut) chain += `,fade=t=out:st=${Math.max(0, D - fd).toFixed(2)}:d=${fd.toFixed(2)}`;

  const args = ['-y', '-hide_banner', '-loglevel', 'error',
    '-stream_loop', '-1', '-t', String(D), '-i', video];
  if (audio) args.push('-i', audio);
  else args.push('-f', 'lavfi', '-t', String(D), '-i', 'anullsrc=r=44100:cl=stereo');
  if (sfx) args.push('-i', sfx);

  args.push('-vf', chain);
  if (sfx) {
    args.push('-filter_complex', '[1:a][2:a]amix=inputs=2:duration=first:dropout_transition=0[aout]');
    args.push('-map', '0:v', '-map', '[aout]');
    args.push('-t', String(D), '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
  } else {
    args.push('-map', '0:v', '-map', '1:a');
    if (audio) args.push('-af', 'apad', '-shortest', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
    else args.push('-c:a', 'aac', '-b:a', '96k', '-ar', '48000', '-ac', '2');
  }
  args.push(...encArgs(20), '-pix_fmt', 'yuv420p', '-r', String(fps), '-frames:v', String(frames),
    '-movflags', '+faststart', out);
  return args;
}

export function buildPlaceholderArgs({ out, width, height, fontFile, lines, seed = 0 }) {
  const palette = ['#1f2d3d', '#3b2b45', '#2b3b36', '#453a2b', '#2b3550', '#472b34'];
  const color = palette[Math.abs(seed) % palette.length].replace('#', '0x');
  const args = ['-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', `color=c=${color}:s=${width}x${height}:d=1`];
  const drew = ['setsar=1'];
  if (fontFile && lines) {
    const raw = String(lines).replace(/\s+/g, '');
    const fs_ = Math.round(height / 26);
    const maxChars = Math.max(6, Math.floor((width * 0.86) / fs_));
    const rows = [];
    for (let i = 0; i < raw.length && rows.length < 3; i += maxChars) rows.push(raw.slice(i, i + maxChars));
    const gap = Math.round(fs_ * 1.35);
    const startY = Math.round(height / 2 - ((rows.length - 1) * gap) / 2 - fs_ / 2);
    rows.forEach((row, i) => {
      const safe = row.replace(/\\/g, '').replace(/:/g, '\\:').replace(/'/g, '');
      drew.push(
        `drawtext=fontfile='${filterPath(fontFile)}':text='${safe}':fontcolor=white@0.9:` +
        `fontsize=${fs_}:x=(w-tw)/2:y=${startY + i * gap}:line_spacing=8`
      );
    });
  }
  args.push('-vf', drew.join(','), '-frames:v', '1', out);
  return args;
}

function dtFilter({ text, fontFile, fontSize, y, color = 'white', alpha = 0.95, borderw = 0, spacing = 0 }) {
  const safe = String(text || '')
    .replace(/\\/g, '')
    .replace(/:/g, '\\:')
    .replace(/'/g, '')
    .replace(/%/g, '％')
    .replace(/\r?\n/g, ' ')
    .slice(0, 60);
  return `drawtext=fontfile='${filterPath(fontFile)}':text='${safe}':fontcolor=${color}@${alpha}:` +
    `fontsize=${fontSize}:borderw=${borderw}:bordercolor=black@0.45:line_spacing=${spacing}:x=(w-tw)/2:y=${y}`;
}

export function buildTitleCardArgs({ out, width, height, fps, duration, title, subtitle, fontFile, image }) {
  const D = Math.max(1, Number(duration) || 2.5);
  const frames = Math.max(1, Math.round(D * fps));
  const fadeD = Math.min(0.5, D * 0.22).toFixed(2);
  const chains = [];
  if (image && fs.existsSync(image)) {
    chains.push(`scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos`, `crop=${width}:${height}`, 'setsar=1');
  }
  chains.push('format=yuv420p');
  const titleSize = Math.round(height / 15);
  const subSize = Math.round(height / 34);
  if (fontFile && title) {
    chains.push(dtFilter({ text: title, fontFile, fontSize: titleSize, y: 'h*0.40', color: 'white', borderw: 0 }));
  }
  if (fontFile && subtitle) {
    chains.push(dtFilter({ text: subtitle, fontFile, fontSize: subSize, y: 'h*0.52', color: '0xE5E7EB', alpha: 0.88 }));
  }
  chains.push(`fade=t=in:st=0:d=${fadeD}`, `fade=t=out:st=${Math.max(0, D - Number(fadeD)).toFixed(2)}:d=${fadeD}`);

  const args = ['-y', '-hide_banner', '-loglevel', 'error'];
  if (image && fs.existsSync(image)) {
    args.push('-loop', '1', '-t', String(D), '-i', image);
  } else {
    args.push('-f', 'lavfi', '-i', `color=c=0x0b1220:s=${width}x${height}:d=${D}:r=${fps}`);
  }
  args.push('-f', 'lavfi', '-t', String(D), '-i', 'anullsrc=r=44100:cl=stereo');
  args.push('-vf', chains.join(','), '-map', '0:v', '-map', '1:a',
    ...encArgs(20), '-pix_fmt', 'yuv420p',
    '-r', String(fps), '-frames:v', String(frames),
    '-c:a', 'aac', '-b:a', '96k', '-ar', '48000', '-ac', '2', '-shortest', out);
  return args;
}

export function buildFootageClipArgs({ footage, out, width, height, fps, duration }) {
  const D = Math.max(1, Number(duration) || 3);
  const fadeD = Math.min(0.6, D * 0.2).toFixed(2);
  const chain = [
    `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos`,
    `crop=${width}:${height}`, 'setsar=1', `fps=${fps}`,
    `fade=t=out:st=${Math.max(0, D - Number(fadeD)).toFixed(2)}:d=${fadeD}`,
    'format=yuv420p',
  ].join(',');
  return ['-y', '-hide_banner', '-loglevel', 'error',
    '-i', footage,
    '-f', 'lavfi', '-t', String(D), '-i', 'anullsrc=r=44100:cl=stereo',
    '-t', String(D), '-vf', chain, '-map', '0:v', '-map', '1:a',
    ...encArgs(20), '-pix_fmt', 'yuv420p',
    '-r', String(fps), '-c:a', 'aac', '-b:a', '96k', '-ar', '48000', '-ac', '2', out];
}

export function buildFinalArgs({ listFile, fontFile, subFile, out, bgm, bgmVolume, sfx, sfxVolume,
  fps, width, height, subtitleStyle, cwd, ducking = false }) {
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile];
  const hasBgm = !!(bgm && fs.existsSync(bgm));
  const hasSfx = !!(sfx && fs.existsSync(sfx));
  let nextIdx = 1;
  const bgmIdx = hasBgm ? nextIdx++ : -1;
  if (hasBgm) args.push('-stream_loop', '-1', '-i', bgm);
  const sfxIdx = hasSfx ? nextIdx++ : -1;
  if (hasSfx) args.push('-stream_loop', '-1', '-i', sfx);

  const filters = [];

  const canBurn = !!(fontFile && subFile && fs.existsSync(subFile));
  let vchain = '[0:v]';
  if (canBurn) {
    const subName = path.basename(subFile);
    const fontDir = relativeFontDir(fontFile, cwd);
    const dirPart = fontDir ? `:fontsdir='${fontDir}'` : '';
    const isAss = subFile.toLowerCase().endsWith('.ass');
    if (isAss) {
      vchain += `subtitles=${subName}${dirPart}`;
    } else {
      const st = subtitleStyle || {};
      const style = [
        'FontName=Microsoft YaHei',
        `FontSize=${st.fontSize || Math.round(height / 24)}`,
        `PrimaryColour=${st.primaryColor || '&H00FFFFFF'}`,
        `OutlineColour=${st.outlineColor || '&H00000000'}`,
        `Outline=${st.outline ?? 3}`,
        `Shadow=${st.shadow ?? 1}`,
        'Alignment=2',
        `MarginV=${st.marginV || Math.round(height * 0.09)}`,
        `MarginL=${st.marginL || Math.round(width * 0.08)}`,
        `MarginR=${st.marginR || Math.round(width * 0.08)}`,
      ].join(',');
      vchain += `subtitles=${subName}${dirPart}:force_style='${style}'`;
    }
  } else {
    vchain += 'null';
  }
  filters.push(vchain + '[vout]');

  let mix = '[0:a]';
  if (hasBgm) {
    filters.push(`[${bgmIdx}:a]volume=${bgmVolume ?? 0.22}[bg]`);
    if (ducking) {
      filters.push('[bg][0:a]sidechaincompress=threshold=0.04:ratio=6:attack=15:release=350[bgd]');
      filters.push('[0:a][bgd]amix=inputs=2:duration=first:dropout_transition=0[amix0]');
    } else {
      filters.push('[0:a][bg]amix=inputs=2:duration=first:dropout_transition=2[amix0]');
    }
    mix = '[amix0]';
  }
  if (hasSfx) {
    filters.push(`[${sfxIdx}:a]volume=${sfxVolume ?? 0.5}[sfx]`);
    filters.push(`${mix}[sfx]amix=inputs=2:duration=first:dropout_transition=0[amixf]`);
  } else {
    filters.push(`${mix}anull[amixf]`);
  }
  // 母带：统一到 -14 LUFS / -1.5 dBTP，平台播放音量一致，不再忽大忽小
  filters.push('[amixf]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[aout]');

  args.push('-filter_complex', filters.join(';'));
  args.push('-map', '[vout]', '-map', '[aout]');
  args.push(...encArgs(21),
    '-pix_fmt', 'yuv420p', '-r', String(fps), '-c:a', 'aac', '-b:a', '192k',
    '-ar', '48000', '-ac', '2',
    '-movflags', '+faststart', out);
  return args;
}

function relativeFontDir(fontFile, cwd) {
  if (!fontFile) return '';
  try {
    const dir = path.dirname(path.resolve(fontFile));
    const base = path.resolve(cwd || process.cwd());
    const rootA = path.parse(dir).root.toLowerCase();
    const rootB = path.parse(base).root.toLowerCase();
    if (rootA !== rootB) return ''; // 跨盘时不做转换，交给 ffmpeg 走系统字体回退
    return '/' + dir.slice(path.parse(dir).root.length).replace(/\\/g, '/');
  } catch { return ''; }
}

export function ffmpegBin() { return TOOL.ffmpeg; }
export function ffprobeBin() { return TOOL.ffprobe; }
export function isAsciiPath(p) { return /^[\x20-\x7E]+$/.test(p); }

export function filterPath(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^([A-Za-z]):/, '$1\\:');
}

export function asciiTemp(name) {
  return path.join(os.tmpdir(), 'aimanju', name);
}
