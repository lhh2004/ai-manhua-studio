import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  run, probeDuration, buildClipArgs, buildFinalArgs, buildPlaceholderArgs,
  buildTitleCardArgs, buildFootageClipArgs, buildVideoClipArgs, buildMultiImageClipArgs,
} from './tools.js';
import { buildTimeline, toSrt, toAss, estimateDuration } from './pipeline.js';
import { projectWorkspace, tempWorkspace, newId } from './store.js';
import { buildFileName } from './publish.js';

const JOBS = new Map();

export function getJob(id) { return JOBS.get(id) || null; }

export function listJobs() {
  return [...JOBS.values()].map((j) => ({
    id: j.id, projectId: j.projectId, status: j.status, progress: j.progress,
    stage: j.stage, message: j.message, output: j.output, startedAt: j.startedAt, endedAt: j.endedAt,
  }));
}

function set(job, patch) {
  Object.assign(job, patch);
  job.updatedAt = Date.now();
}

function safeName(s) {
  return String(s || '').replace(/[\\/:*?"<>|\r\n]+/g, '_').trim().slice(0, 80) || 'output';
}

async function prepareAssets(job, project, ctx, onStage) {
  const { ffmpeg, onProgress } = ctx;
  const ws = projectWorkspace(project.id);
  const { shots } = project;
  const total = shots.length || 1;

  for (let i = 0; i < shots.length; i++) {
    if (job.canceled) throw new Error('任务已取消');
    const shot = shots[i];

    if (shot.audio && fs.existsSync(shot.audio)) {
      const d = await probeDuration(shot.audio);
      if (d > 0) shot.duration = Math.round((d + 0.25) * 10) / 10;
    }
    if (!shot.duration || shot.duration <= 0) {
      if (shot.video && fs.existsSync(shot.video)) {
        const d = await probeDuration(shot.video);
        if (d > 0) shot.duration = Math.round(Math.min(d, 30) * 10) / 10;
      }
    }
    if (!shot.duration || shot.duration <= 0) {
      shot.duration = estimateDuration(shot.narration || shot.text);
    }

    const hasVideo = !!(shot.video && fs.existsSync(shot.video));
    if (!hasVideo && (!shot.image || !fs.existsSync(shot.image))) {
      const placeholder = path.join(ws.images, `shot_${String(shot.index).padStart(3, '0')}_placeholder.png`);
      if (!fs.existsSync(placeholder)) {
        const args = buildPlaceholderArgs({
          out: placeholder,
          width: project.style.width,
          height: project.style.height,
          fontFile: ctx.fontFile,
          lines: (shot.narration || shot.text || `第${shot.index}镜`).slice(0, 40),
          seed: shot.index,
        });
        const r = await run(ffmpeg, args, { timeout: 60000 });
        if (r.code !== 0) throw new Error(`生成占位图失败（第${shot.index}镜）：${(r.stderr || '').slice(0, 300)}`);
      }
      shot.image = placeholder;
      shot.placeholder = true;
    }

    const alive = (shot.images || []).filter((f) => f && fs.existsSync(f));
    if (shot.image && fs.existsSync(shot.image) && !alive.includes(shot.image)) alive.unshift(shot.image);
    shot.images = alive;

    set(job, { progress: Math.round((i / total) * 30), stage: '准备素材', message: `第 ${shot.index} / ${shots.length} 镜素材就绪` });
    onStage?.(job);
  }
}

/** 口型视频是否还新鲜：它基于某一版首帧图生成，若图/视频后来被换过，
 *  口型视频里的画面就是过期的（典型症状：换了科幻图，成片却还是古装），必须跳过。 */
function lipVideoFresh(shot) {
  const lip = shot.lipVideo;
  if (!lip || !fs.existsSync(lip)) return false;
  try {
    const lipM = fs.statSync(lip).mtimeMs;
    for (const f of [shot.image, shot.video, ...(Array.isArray(shot.images) ? shot.images : [])]) {
      if (f && fs.existsSync(f) && fs.statSync(f).mtimeMs > lipM + 1000) return false;
    }
  } catch { return false; }
  return true;
}

async function renderClips(job, project, ctx, tmpDir) {
  const { ffmpeg, onStage } = ctx;
  const { shots } = project;
  const total = shots.length || 1;
  const render = project.render || {};
  const fadeOn = (render.transition || 'fade') === 'fade';
  const fadeDuration = Number(render.fadeDuration) || 0.25;

  const concurrency = Math.max(1, Math.min(
    Number(process.env.RENDER_CONCURRENCY) || Math.max(2, (os.cpus().length || 4) - 1),
    8, shots.length || 1,
  ));
  let done = 0;
  let failed = null;
  let cursor = 0;

  const renderOne = async (shot) => {
    if (job.canceled) throw new Error('任务已取消');
    const motion = shot.motion || pickMotion(project.style.motion, shot.index);
    const out = path.join(tmpDir, `clip_${String(shot.index).padStart(4, '0')}.mp4`);
    const shotFade = shot.transition ? shot.transition === 'fade' : fadeOn;
    const audio = shot.audio && fs.existsSync(shot.audio) ? shot.audio : null;
    const sfx = shot.sfx && fs.existsSync(shot.sfx) ? shot.sfx : null;
    const useLip = render.lipsync === true && lipVideoFresh(shot);
    const clipVideo = useLip ? shot.lipVideo : (shot.video && fs.existsSync(shot.video) ? shot.video : '');
    const hasVideo = !!clipVideo;

    const common = {
      audio, sfx,
      duration: shot.duration,
      width: project.style.width,
      height: project.style.height,
      fps: project.style.fps,
      out,
      fx: pickFx(shot),
      fadeIn: shotFade,
      fadeOut: shotFade,
      fadeDuration,
    };
    const imgs = (shot.images || []).filter((f) => f && fs.existsSync(f));
    const useMulti = !hasVideo && imgs.length >= 2;
    const args = hasVideo
      ? buildVideoClipArgs({ ...common, video: clipVideo })
      : (useMulti
        ? buildMultiImageClipArgs({
          ...common,
          images: imgs,
          motions: imgs.map((_, k) => pickMotionAt(motion, k)),
        })
        : buildClipArgs({
          ...common,
          image: shot.image,
          motion,
          fontFile: '',
          overlayText: '',
        }));

    const r = await run(ffmpeg, args, { timeout: 300000 });
    if (r.code !== 0) {
      throw new Error(`第 ${shot.index} 镜渲染失败：${(r.stderr || '').trim().slice(0, 400)}`);
    }
    set(job, {
      progress: 30 + Math.round((++done / total) * 55),
      stage: '渲染镜头',
      message: `已完成 ${done} / ${shots.length} 个镜头（${concurrency} 路并行）`,
    });
    onStage?.(job);
  };

  const worker = async () => {
    while (!failed && cursor < shots.length) {
      if (job.canceled) throw new Error('任务已取消');
      const shot = shots[cursor++];
      try {
        await renderOne(shot);
      } catch (e) {
        failed = failed || e;
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  if (failed) throw failed;
  return shots.map((s) => `clip_${String(s.index).padStart(4, '0')}.mp4`);
}

function pickMotion(mode, index) {
  if (mode === 'random') {
    const pool = ['zoomIn', 'zoomOut', 'panLeft', 'panRight'];
    return pool[index % pool.length];
  }
  if (mode === 'alternate') {
    return index % 2 === 0 ? 'zoomIn' : 'zoomOut';
  }
  if (mode === 'none') return 'static';
  return mode || 'zoomIn';
}

const FX_FLASH = /合成|爆炸|闪|雷|亮起|白光|碎裂|打脸|巴掌|爆发|觉醒|金光/;
const FX_SHAKE = /打斗|冲|撞|摔|踢|拳|砍|刺|扑|逃|追|斩/;

/** 按镜头内容挑特效：高光瞬间闪白，动作瞬间轻微震屏 */
function pickFx(shot) {
  if (shot?.fx === 'shake' || shot?.fx === 'flash') return shot.fx;
  const text = String(shot?.prompt || shot?.description || shot?.text || shot?.dialogue || '');
  if (FX_FLASH.test(text)) return 'flash';
  if (FX_SHAKE.test(text)) return 'shake';
  return '';
}

function pickMotionAt(base, k) {
  const seq = ['zoomIn', 'panLeft', 'zoomOut', 'panRight'];
  if (base === 'static') return 'static';
  const lead = seq.includes(base) ? base : 'zoomIn';
  if (k === 0) return lead;
  const others = seq.filter((m) => m !== lead);
  return others[(k - 1) % others.length];
}

async function assemble(job, project, ctx, tmpDir, clipNames) {
  const { ffmpeg, onStage } = ctx;
  const render = project.render || {};
  const { width, height, fps } = project.style;

  let introDur = 0;
  const ordered = [];
  if (render.intro?.enabled) {
    const introOut = path.join(tmpDir, 'clip_0000_intro.mp4');
    const args = buildTitleCardArgs({
      out: introOut, width, height, fps,
      duration: render.intro.duration || 2.5,
      title: render.intro.title || project.publish?.title || project.idea?.title || project.name,
      subtitle: render.intro.subtitle || '',
      fontFile: ctx.fontFile,
      image: render.intro.image || '',
    });
    const r = await run(ffmpeg, args, { timeout: 180000 });
    if (r.code === 0 && fs.existsSync(introOut)) {
      ordered.push('clip_0000_intro.mp4');
      introDur = Number(render.intro.duration) || 2.5;
    } else {
      set(job, { message: `片头生成失败，已跳过：${(r.stderr || '').trim().slice(0, 160)}` });
    }
  }
  ordered.push(...clipNames);

  if (render.outro?.enabled && render.outro.footage && fs.existsSync(render.outro.footage)) {
    const outroOut = path.join(tmpDir, 'clip_9999_outro.mp4');
    const args = buildFootageClipArgs({
      footage: render.outro.footage, out: outroOut,
      width, height, fps, duration: render.outro.duration || 3,
    });
    const r = await run(ffmpeg, args, { timeout: 300000 });
    if (r.code === 0 && fs.existsSync(outroOut)) ordered.push('clip_9999_outro.mp4');
    else set(job, { message: `片尾生成失败，已跳过：${(r.stderr || '').trim().slice(0, 160)}` });
  }

  const listFile = path.join(tmpDir, 'concat_list.txt');
  fs.writeFileSync(listFile, ordered.map((n) => `file '${n}'`).join('\n') + '\n', 'ascii');

  let subPath = '';
  const burning = project.subtitle?.burn !== false && project.subtitle?.preset !== 'none';
  if (burning) {
    const ass = toAss(project.shots, {
      width, height,
      fontSize: project.subtitle?.fontSize,
      style: project.subtitle || {},
      offset: introDur,
    });
    if (ass.trim()) {
      subPath = path.join(tmpDir, 'subtitle.ass');
      fs.writeFileSync(subPath, ass, 'utf8');
    }
  }

  const outName = pickOutputName(project);
  const tmpOut = path.join(tmpDir, 'final.mp4');

  const bgm = project.audio?.bgm && fs.existsSync(project.audio.bgm) ? project.audio.bgm : '';
  const sfx = project.audio?.sfx && fs.existsSync(project.audio.sfx) ? project.audio.sfx : '';
  const common = {
    listFile, fontFile: ctx.fontFile, subFile: subPath, out: tmpOut,
    bgm, bgmVolume: project.audio?.bgmVolume ?? 0.22,
    sfx, sfxVolume: project.audio?.sfxVolume ?? 0.5,
    fps, width, height,
    subtitleStyle: project.subtitle || {}, cwd: tmpDir,
  };

  set(job, { progress: 88, stage: '合成成片', message: `正在合并 ${ordered.length} 段画面、混入背景音乐与字幕` });
  onStage?.(job);

  let r = await run(ffmpeg, buildFinalArgs({ ...common, ducking: !!render.ducking }), { timeout: 1800000, cwd: tmpDir });
  if (r.code !== 0 && render.ducking) {
    set(job, { message: '配乐自动闪避不可用，已改用普通混音重试' });
    r = await run(ffmpeg, buildFinalArgs({ ...common, ducking: false }), { timeout: 1800000, cwd: tmpDir });
  }
  if (r.code !== 0) {
    throw new Error(`成片合成失败：${(r.stderr || '').trim().slice(0, 500)}`);
  }
  if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size < 1024) {
    throw new Error('成片文件未生成或为空，请检查素材是否完整');
  }
  return { tmpOut, outName, introDur };
}

function pickOutputName(project) {
  const custom = safeName(project.output?.name || '');
  if (custom && custom !== 'output') return `${custom}.mp4`;
  const pub = (project.publish?.fileName || '').trim();
  if (pub) return safeName(pub).endsWith('.mp4') ? safeName(pub) : `${safeName(pub)}.mp4`;
  if ((project.output?.naming || 'date-title') === 'date-title') {
    return buildFileName(project, { ext: 'mp4', suffix: project.output?.suffix ?? '', withDate: true });
  }
  return `${safeName(project.name)}.mp4`;
}

export async function startRender(project, settings, opts = {}) {
  const id = newId('job');
  const job = {
    id, projectId: project.id, status: 'running', progress: 0, stage: '排队',
    message: '正在启动渲染', output: '', error: '', canceled: false,
    startedAt: new Date().toISOString(), endedAt: '',
  };
  JOBS.set(id, job);

  const ffmpeg = settings.ffmpegPath;
  const ctx = {
    ffmpeg,
    fontFile: settings.fontFile,
    onStage: opts.onStage,
  };
  const tmpDir = tempWorkspace(`${project.id}_${id}`);

  (async () => {
    try {
      if (!ffmpeg || !fs.existsSync(ffmpeg)) throw new Error('未找到可用的 ffmpeg，请在「设置 / 体检」中指定路径');
      if (!project.shots?.length) throw new Error('还没有分镜，请先在「剧本分镜」中导入剧本');

      /* 支持子集渲染：opts.shots 传镜号数组时只渲染指定镜头（如成片片段 / 前 15 秒试片） */
      const allShots = project.shots;
      const wanted = Array.isArray(opts.shots) && opts.shots.length
        ? allShots.filter((s) => opts.shots.includes(s.index))
        : allShots;
      if (!wanted.length) throw new Error('没有匹配的镜头可渲染');
      const rp = wanted === allShots ? project : { ...project, shots: wanted };

      await prepareAssets(job, rp, ctx, () => {});
      const clipNames = await renderClips(job, rp, ctx, tmpDir);
      const { tmpOut, outName, introDur } = await assemble(job, rp, ctx, tmpDir, clipNames);

      const ws = projectWorkspace(project.id);
      let targetDir = project.output?.dir || settings.outputDir || ws.output;
      try { fs.mkdirSync(targetDir, { recursive: true }); } catch { targetDir = ws.output; }
      const outBase = (opts.shots?.length && wanted !== allShots)
        ? outName.replace(/\.mp4$/i, `_镜${wanted[0].index}-${wanted[wanted.length - 1].index}.mp4`)
        : outName;
      const target = path.join(targetDir, outBase);
      try {
        fs.copyFileSync(tmpOut, target);
      } catch (e) {
        const fallback = path.join(ws.output, outBase);
        fs.mkdirSync(ws.output, { recursive: true });
        fs.copyFileSync(tmpOut, fallback);
        set(job, { output: fallback, message: `目标目录不可写，已保存到：${fallback}` });
      }
      if (!job.output) set(job, { output: target, message: `已导出：${target}` });

      try {
        const base = outBase.replace(/\.mp4$/i, '');
        const sidecar = path.join(path.dirname(job.output), `${base}.srt`);
        fs.writeFileSync(sidecar, toSrt(rp.shots, introDur || 0), 'utf8');
      } catch { /* 副产物失败不影响主流程 */ }

      const totalDur = rp.shots.reduce((a, s) => a + (Number(s.duration) || 0), 0) + (introDur || 0);
      set(job, {
        status: 'done', progress: 100, stage: '完成',
        message: `成片已导出，共 ${rp.shots.length} 镜 / ${Math.round(totalDur)} 秒${introDur ? '（含片头）' : ''}`,
        endedAt: new Date().toISOString(),
      });
    } catch (e) {
      set(job, {
        status: job.canceled ? 'canceled' : 'error',
        stage: '失败',
        error: e.message,
        message: job.canceled ? '任务已取消' : `渲染失败：${e.message}`,
        endedAt: new Date().toISOString(),
      });
    } finally {
      ctx.onStage?.(job);
    }
  })();

  return job;
}

export function cancelJob(id) {
  const j = JOBS.get(id);
  if (!j) return false;
  if (j.status === 'running') j.canceled = true;
  return true;
}

export function timelinePreview(project) {
  return buildTimeline(project.shots || []);
}
