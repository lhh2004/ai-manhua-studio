import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import * as store from './lib/store.js';
import * as tools from './lib/tools.js';
import * as pipe from './lib/pipeline.js';
import * as lib from './lib/library.js';
import * as ai from './lib/ai.js';
import * as renderer from './lib/render.js';
import * as ideation from './lib/idea.js';
import * as publish from './lib/publish.js';
import * as cast from './lib/cast.js';
import * as strategy from './lib/strategy.js';
import * as cinematic from './lib/cinematic.js';
import * as comfy from './lib/comfy.js';
import * as zipper from './lib/zip.js';
import * as skills from './lib/skills.js';
import * as apikeys from './lib/apikeys.js';
import * as dialogue from './lib/dialogue.js';
import * as ambience from './lib/ambience.js';
import * as sfx from './lib/sfx.js';
import * as storyboard from './lib/storyboard.js';
import * as director from './lib/director.js';
import * as qc from './lib/qc.js';
import * as lipsync from './lib/lipsync.js';
import * as imageprompts from './lib/imageprompts.js';
import * as cost from './lib/cost.js';
import * as scriptjson from './lib/scriptjson.js';
import * as envx from './lib/env.js';
import { JobQueue } from './lib/jobqueue.js';
import { appendFailureLog } from './lib/retry.js';
import { spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');

const ENV_FILE = path.join(__dirname, '.env');
const FILE_ENV = envx.loadEnv(ENV_FILE);
let SETTINGS = envx.applyEnv(store.loadSettings(), { ...process.env, ...FILE_ENV });
tools.configureTools(SETTINGS.ffmpegPath, SETTINGS.ffprobePath);

function detectEncoder() {
  if (String(SETTINGS.encoder || '').toLowerCase() === 'cpu') return 'libx264';
  try {
    const r = spawnSync(SETTINGS.ffmpegPath, [
      '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=256x256:d=0.1',
      '-c:v', 'h264_nvenc', '-f', 'null', '-',
    ], { timeout: 15000 });
    if (r.status === 0) {
      tools.setVideoEncoder('nvenc');
      return 'nvenc';
    }
  } catch { /* 无显卡时静默回落 */ }
  tools.setVideoEncoder('libx264');
  return 'libx264';
}
const VIDEO_ENCODER = detectEncoder();

const LOG_DIR = path.join(store.DATA_DIR, 'logs');

function logCrash(kind, err) {
  const text = `\n[${new Date().toISOString()}] ${kind}\n${err?.stack || err?.message || String(err)}\n`;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.appendFileSync(path.join(LOG_DIR, 'crash.log'), text, 'utf8');
  } catch { /* 日志写不进去也不能再抛 */ }
  console.error(`[${kind}]`, err?.message || err);
}

process.on('uncaughtException', (err) => logCrash('uncaughtException', err));
process.on('unhandledRejection', (err) => logCrash('unhandledRejection', err));

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.ico': 'image/x-icon',
  '.srt': 'application/x-subrip; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res, data, code = 200) {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function sendError(res, msg, code = 400) {
  sendJson(res, { ok: false, error: msg }, code);
}

function readBody(req, limit = 128 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('上传内容过大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseJsonBody(buf) {
  if (!buf || !buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); } catch { throw new Error('请求体不是合法 JSON'); }
}

function parseMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  if (!m) throw new Error('缺少 multipart boundary');
  const boundary = Buffer.from(`--${m[1] || m[2]}`);
  const parts = [];
  let start = buf.indexOf(boundary);
  while (start !== -1) {
    const bodyStart = start + boundary.length;
    const nextStart = buf.indexOf(boundary, bodyStart);
    if (nextStart === -1) break;
    const slice = buf.slice(bodyStart, nextStart);
    const sep = slice.indexOf('\r\n\r\n');
    if (sep === -1) { start = nextStart; continue; }
    const headerRaw = slice.slice(0, sep).toString('utf8');
    const body = slice.slice(sep + 4, slice.length - 2); // 去掉尾部 CRLF
    const nameMatch = /name="([^"]*)"/.exec(headerRaw);
    const fileMatch = /filename="([^"]*)"/.exec(headerRaw);
    parts.push({ name: nameMatch ? nameMatch[1] : '', filename: fileMatch ? fileMatch[1] : '', data: body });
    start = nextStart;
  }
  return parts;
}

function serveStatic(req, res, url) {
  const pathname = url.split('?')[0];
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const target = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!target.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(target, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

function requireProject(id) {
  const p = store.getProject(id);
  if (!p) throw Object.assign(new Error('项目不存在'), { status: 404 });
  return p;
}

// 附加计算字段 paths（不持久化）：让前端知道配图/配音/口型/成片各产物目录
function withPaths(p) {
  if (!p || !p.id) return p;
  try { p.paths = store.projectWorkspace(p.id); } catch { /* 忽略 */ }
  return p;
}

async function saveProject(p) {
  return store.updateProject(p.id, p);
}

function latestVideo(project, settings) {
  const scan = (dirs, accept) => {
    let best = null;
    for (const d of dirs) {
      let names = [];
      try { names = fs.readdirSync(d); } catch { continue; }
      for (const n of names) {
        if (!/\.mp4$/i.test(n)) continue;
        if (accept && !accept(n)) continue;
        const full = path.join(d, n);
        try {
          const st = fs.statSync(full);
          if (!st.isFile()) continue;
          if (!best || st.mtimeMs > best.mtimeMs) best = { path: full, mtimeMs: st.mtimeMs, size: st.size, name: n };
        } catch { /* ignore */ }
      }
    }
    return best;
  };

  // 1) 先找项目自己的输出目录：这里的片子一定属于本项目
  const own = scan([project.output?.dir, store.projectWorkspace(project.id).output].filter(Boolean));
  if (own) return own;

  // 2) 全局输出目录是多项目共用的，只有文件名带本项目名时才认，
  //    否则新建项目一打开发布页就会看到上一部片子的成片。
  const key = safeSeg(project.name || '');
  if (!key) return null;
  return scan([settings?.outputDir].filter(Boolean), (n) => n.includes(key) || n.includes(key.slice(0, 8)));
}

function safeSeg(s) {
  return String(s || '').replace(/[\\/:*?"<>|\r\n]+/g, '_').replace(/\s+/g, '').trim().slice(0, 50);
}

function shotImagesOf(shot) {
  const list = (shot.images || []).filter((f) => f && fs.existsSync(f));
  if (shot.image && fs.existsSync(shot.image) && !list.includes(shot.image)) list.unshift(shot.image);
  return list;
}

const csvCell = (v) => '"' + String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ') + '"';

function bundleShotsCsv(shots) {
  const head = ['镜号', '原文', '口播稿', '画面描述', '提示词', '负向提示词', '运镜', '时长(秒)', '配图(张)', '配音', '视频'];
  const rows = (shots || []).map((s) => [
    s.index,
    s.text || '',
    s.narration || s.voiceover || '',
    s.sceneZh || s.desc || s.description || '',
    s.promptEn || s.promptBase || s.prompt || '',
    s.negative || '',
    s.camera || '',
    Number(s.duration) || 0,
    shotImagesOf(s).length,
    s.audio ? '有' : '无',
    s.video ? '有' : '无',
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}

function countShotFailures(projectId) {
  let n = 0;
  try {
    const dir = path.join(store.DATA_DIR || path.join(process.cwd(), 'data'), 'logs');
    const files = fs.readdirSync(dir).filter((f) => /^failures-.*\.jsonl$/.test(f)).slice(-7);
    for (const f of files) {
      const lines = fs.readFileSync(path.join(dir, f), 'utf8').split('\n');
      for (const l of lines) {
        if (!l.trim()) continue;
        try { if (JSON.parse(l).projectId === projectId) n++; } catch { /* 跳过坏行 */ }
      }
    }
  } catch { /* 没有失败日志即视为 0 */ }
  return n;
}

function bundleQcReport(project, { video, img, aud, durationSec }) {
  const shots = project.shots || [];
  const total = shots.length;
  const countOf = (s) => shotImagesOf(s).length;
  const missImg = shots.filter((s) => countOf(s) === 0).map((s) => s.index);
  const fewImg = shots.filter((s) => countOf(s) > 0 && countOf(s) < 4).map((s) => s.index);
  const missAud = shots.filter((s) => !s.audio || !fs.existsSync(s.audio)).map((s) => s.index);
  const failed = shots.filter((s) => s.failed || s.error || s.lastError).map((s) => s.index);
  const checks = [
    { 项: '成片存在', 结果: video ? '通过' : '不通过', 说明: video ? video.name : '未渲染成片' },
    { 项: '时长≥60秒', 结果: durationSec >= 60 ? '通过' : '不通过', 说明: durationSec ? durationSec + ' 秒' : '未取到时长方' },
    { 项: '配图齐全', 结果: total && !missImg.length ? '通过' : '不通过', 说明: missImg.length ? '缺：镜 ' + missImg.join(',') : `${img} 张 / ${total} 镜` },
    { 项: '每镜≥4张', 结果: total && !fewImg.length && !missImg.length ? '通过' : '不通过', 说明: (missImg.length || fewImg.length) ? '不足 4 张：镜 ' + [...missImg, ...fewImg].join(',') : `${total} 镜全部达标` },
    { 项: '配音齐全', 结果: total && !missAud.length ? '通过' : '不通过', 说明: missAud.length ? '缺：镜 ' + missAud.join(',') : `${aud}/${total}` },
    { 项: '无失败镜', 结果: failed.length ? '不通过' : '通过', 说明: failed.length ? '失败：镜 ' + failed.join(',') : '全部成功' },
    { 项: '人物一致性', 结果: '未检查', 说明: '需人脸相似度工具或人工复核，本包不据此判定' },
  ];
  const hard = checks.filter((c) => c.结果 !== '未检查');
  const pass = hard.every((c) => c.结果 === '通过');
  return {
    项目: project.name,
    项目ID: project.id,
    生成时间: new Date().toISOString(),
    合格定义: '时长≥60 秒 + 无失败镜 + 每镜≥4 张配图 + 配音齐全，且已产出成片',
    结论: pass ? '合格' : '不合格',
    verdict: pass ? '合格' : '不合格',
    检查项: checks,
    逐镜: shots.map((s) => ({
      镜号: s.index,
      时长: Number(s.duration) || 0,
      配图张数: countOf(s),
      配音: !!(s.audio && fs.existsSync(s.audio)),
      视频: !!(s.video && fs.existsSync(s.video)),
    })),
    失败镜: failed,
    重试次数: countShotFailures(project.id),
  };
}

function bundleMaterialList(project, { img, aud, video, durationSec }) {
  const shots = project.shots || [];
  const imgEntries = [];
  for (const s of shots) {
    shotImagesOf(s).forEach((f, k) => {
      imgEntries.push({
        分类: '图片', 文件: `图片/${String(s.index).padStart(3, '0')}-${k + 1}${(path.extname(f) || '.png').toLowerCase()}`,
        大小MB: +(fs.statSync(f).size / 1048576).toFixed(2),
      });
    });
  }
  return {
    项目: project.name,
    项目ID: project.id,
    生成时间: new Date().toISOString(),
    统计: {
      分镜: shots.length,
      配图: img,
      每镜配图: shots.length ? +(img / shots.length).toFixed(1) : 0,
      配音: aud,
      视频片段: shots.filter((s) => s.video && fs.existsSync(s.video)).length,
      成片: video ? 1 : 0,
      成片秒数: durationSec,
    },
    素材: [
      { 分类: '成片', 文件: video ? '成片/' + video.name : '', 大小MB: video ? +(video.size / 1048576).toFixed(2) : 0 },
      ...imgEntries,
      ...shots.filter((s) => s.audio && fs.existsSync(s.audio)).map((s) => ({
        分类: '配音', 文件: `配音/${String(s.index).padStart(3, '0')}${(path.extname(s.audio) || '.mp3').toLowerCase()}`,
        大小MB: +(fs.statSync(s.audio).size / 1048576).toFixed(2),
      })),
    ].filter((x) => x.文件),
  };
}

function bundleMeter(project, { qc, durationSec, img, aud }) {
  const shots = project.shots || [];
  return {
    项目: project.name,
    项目ID: project.id,
    生成时间: new Date().toISOString(),
    计费口径: {
      合格成片: '按 08-质检报告.json 的结论计，不合格不计费',
      成片秒数: '按成片实际时长计',
      重试: '失败重试不单独计费，仅作质量参考',
    },
    数量: {
      镜头数: shots.length,
      合格成片: qc.verdict === '合格' ? 1 : 0,
      成片秒数: durationSec,
      配图: img,
      配音: aud,
      重试次数: qc.重试次数 || 0,
    },
    结论: qc.verdict,
    备注: qc.verdict === '合格' ? '可直接验收结算' : '未达合格定义，建议修复后重新打包',
  };
}

async function bundleMaterials(project, settings, opts = {}) {
  const ws = store.projectWorkspace(project.id);
  const outDir = path.join(ws.root, 'publish');
  fs.mkdirSync(outDir, { recursive: true });
  const base = safeSeg(publish.buildFileName(project, {
    ext: '', suffix: project.output?.suffix ?? '', withDate: true,
  }).replace(/\.$/, '')) || safeSeg(project.name) || '漫剧物料';

  const stage = path.join(outDir, `_stage_${Date.now()}`);
  fs.mkdirSync(stage, { recursive: true });
  const entries = [];
  const put = (name, content, bom = true) => {
    const f = path.join(stage, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, (bom ? '\uFEFF' : '') + content, 'utf8');
    entries.push({ file: f, name });
  };

  const copy = publish.buildPublishCopy(project);
  const lines = [copy.description];
  if (project.publish?.description) lines.push('', '【自定义简介】', project.publish.description);
  put('01-发布文案.txt', lines.join('\n'));

  if (project.script?.raw) put('02-剧本.txt', project.script.raw);
  if (project.shots?.length) {
    put('03-分镜表.csv', bundleShotsCsv(project.shots));
    put('04-画面提示词.txt', pipe.toPromptList(project.shots));
    put('05-字幕.srt', pipe.toSrt(project.shots, project.render?.intro?.enabled ? project.render.intro.duration || 0 : 0));
  }
  put('06-设定与参数.json', JSON.stringify({
    idea: project.idea, characters: project.characters, scenes: project.scenes,
    style: project.style, audio: project.audio, render: project.render,
    output: project.output, publish: project.publish,
  }, null, 2), false);

  const skipped = [];
  let img = 0;
  for (const s of project.shots || []) {
    shotImagesOf(s).forEach((f, k) => {
      const ext = (path.extname(f) || '.png').toLowerCase();
      entries.push({ file: f, name: `图片/${String(s.index).padStart(3, '0')}-${k + 1}${ext}` });
      img++;
    });
  }
  let aud = 0;
  for (const s of project.shots || []) {
    if (!s.audio || !fs.existsSync(s.audio)) continue;
    const ext = (path.extname(s.audio) || '.mp3').toLowerCase();
    entries.push({ file: s.audio, name: `配音/${String(s.index).padStart(3, '0')}${ext}` });
    aud++;
  }
  if (project.publish?.cover && fs.existsSync(project.publish.cover)) {
    entries.push({ file: project.publish.cover, name: `封面${path.extname(project.publish.cover)}` });
  }

  let video = null;
  if (opts.includeVideo !== false) {
    const v = latestVideo(project, settings);
    if (v && v.size < 800 * 1024 * 1024) {
      entries.push({ file: v.path, name: `成片/${v.name}` });
      video = v;
    } else if (v) {
      skipped.push('成片体积过大（>800MB），未打进包，请单独发送');
    } else {
      skipped.push('还没有渲染成片，包内只有创作物料');
    }
  }

  const durationSec = video ? Math.round(await tools.probeDuration(video.path).catch(() => 0)) : 0;
  const qc = bundleQcReport(project, { video, img, aud, durationSec });
  put('07-素材清单.json', JSON.stringify(bundleMaterialList(project, { img, aud, video, durationSec }), null, 2), false);
  put('08-质检报告.json', JSON.stringify(qc, null, 2), false);
  put('09-计量单.json', JSON.stringify(bundleMeter(project, { qc, durationSec, img, aud }), null, 2), false);

  put('00-打包说明.txt', [
    `漫剧交付包：${project.name}`,
    `生成时间：${new Date().toLocaleString('zh-CN')}`,
    `质检结论：${qc.verdict}${qc.verdict === '合格' ? '' : '（不合格不计费）'}`,
    `分镜 ${project.shots?.length || 0} 镜 · 配图 ${img} 张 · 配音 ${aud} 段`,
    video ? `成片：成片/${video.name}（${(video.size / 1048576).toFixed(1)} MB · ${durationSec}s）` : '成片：未包含',
    '',
    '文件说明：',
    '01-发布文案.txt   标题、话题标签、简介，可直接复制到发布后台',
    '02-剧本.txt       清洗后的正文',
    '03-分镜表.csv     镜号/原文/口播稿/画面描述/提示词/时长，可拖进 Excel',
    '04-画面提示词.txt 逐镜正向+负向提示词',
    '05-字幕.srt       外挂字幕（已含片头偏移）',
    '06-设定与参数.json 创意、角色、场景、风格、渲染参数的完整快照',
    '07-素材清单.json  包内每个文件的大小与分类，用于核对交付是否齐全',
    '08-质检报告.json  逐镜检查结果与合格判定，验收依据',
    '09-计量单.json    合格成片数、成片秒数、重试次数，RaaS 结算依据',
    '图片/ 配音/ 封面 按镜号命名，可直接给剪辑用',
    ...(skipped.length ? ['', '注意：', ...skipped] : []),
  ].join('\n'));

  const zipName = `${base}-发布物料.zip`;
  const zipPath = path.join(outDir, zipName);
  const result = zipper.createZip(zipPath, entries);
  try { fs.rmSync(stage, { recursive: true, force: true }); } catch { /* 清理失败不影响结果 */ }
  return { ...result, name: zipName, dir: outDir, images: img, audio: aud, video: video?.name || '', skipped };
}

function capabilitySummary() {
  const one = (cfg, label, keyless = false) => {
    const hasKey = keyless || !!cfg?.apiKey;
    const hasUrl = keyless || !!cfg?.baseUrl;
    const enabled = !!cfg?.enabled;
    let status = 'empty';
    if (hasKey && hasUrl) status = enabled ? 'ready' : 'disabled';
    return {
      label,
      configured: hasKey && hasUrl,
      enabled,
      status,
      model: cfg?.model || '',
      keyMasked: ai.maskKey(cfg?.apiKey),
      note: !hasKey ? '未填写 API Key' : (!hasUrl ? '未填写 Base URL' : (enabled ? '已启用' : '已填写但未启用')),
      extraOk: true,
    };
  };
  const out = {
    llm: one(SETTINGS.llm, '大模型（画面提示词）'),
    tts: one(SETTINGS.tts, '语音合成（配音）', String(SETTINGS.tts?.provider || '').toLowerCase() === 'edge'),
    image: one(SETTINGS.image, '图片生成（分镜配图）'),
    video: one(SETTINGS.video, '视频生成（镜头画面）'),
  };
  if (String(SETTINGS.image?.provider || '').toLowerCase() === 'comfy') {
    const c = SETTINGS.comfy || {};
    const ok = !!(c.enabled && c.baseUrl && (c.workflow || c.workflowPath));
    out.image = {
      label: '图片生成（本地 ComfyUI）', configured: ok, enabled: !!c.enabled,
      status: ok ? 'ready' : 'empty', model: 'ComfyUI', keyMasked: '',
      note: ok ? '本地通道已启用' : (c.enabled ? '缺少工作流 JSON' : 'ComfyUI 未启用'),
      extraOk: true,
    };
  }
  return out;
}

function ensureShots(p) {
  if ((p.shots || []).length) return 0;
  const raw = String(p.script?.raw || '').trim();
  if (!raw) return 0;
  const cleaned = pipe.cleanScript(raw, {});
  const shots = pipe.splitScript(cleaned, p.split?.mode || 'chars', Number(p.split?.target) || 66);
  p.script = { ...(p.script || {}), raw: cleaned };
  p.shots = shots;
  return shots.length;
}

function ensurePrompts(p) {
  let changed = 0;
  for (const s of p.shots || []) {
    if (String(s.promptEn || '').trim()) continue;
    const r = pipe.offlinePrompt(s, { style: p.style, characters: p.characters });
    s.sceneZh = s.sceneZh || r.sceneZh;
    s.promptEn = r.promptEn;
    s.negative = s.negative || r.negative;
    s.camera = s.camera || r.camera;
    changed++;
  }
  return changed;
}

function castOf(project, shot) {
  const hay = `${shot.text || ''} ${shot.narration || ''} ${shot.promptEn || ''}`;
  return (project.characters || []).filter((c) => {
    const names = [c.name, ...(c.aliases || [])].filter(Boolean);
    if (shot.speaker && (shot.speaker === c.id || shot.speaker === c.name || names.includes(shot.speaker))) return true;
    return names.some((n) => n && hay.includes(n));
  });
}

/* 极速降本铁律：给全片镜头打 render_mode 标签，并钳制 high_dynamic 单镜时长 ≤3 秒 */
function tagRenderModes(p) {
  const plan = cinematic.planRenderModes(p.shots || []);
  for (const s of p.shots || []) {
    const m = plan.modes.get(s.index);
    if (!m) continue;
    s.render_mode = m.mode;
    if (m.mode === cinematic.RENDER_MODE.HIGH) {
      if (Number(s.duration) > plan.capSeconds) s.duration = plan.capSeconds;
      /* 剪辑层制造爆发感：白闪 + 音效，代替大模型抽大动作，避免崩坏与抽卡烧钱 */
      if (!s.fx) s.fx = 'flash';
    }
  }
  return plan;
}

/* 极速降本：单镜 FFmpeg Ken Burns 免费运镜片段（不请求任何付费视频接口） */
async function buildFreeMotionClip(shot, p, ws) {
  const ffmpeg = tools.ffmpegBin();
  const width = Number(p.style?.width) || 720;
  const height = Number(p.style?.height) || 1280;
  const fps = Number(p.style?.fps) || 24;
  const duration = Math.max(1, Number(shot.duration) || 3);
  const image = shot.image && fs.existsSync(shot.image) ? shot.image : '';
  if (!image) return null;
  const out = path.join(ws.videos, `shot_${String(shot.index).padStart(3, '0')}_free_${Date.now().toString(36)}.mp4`);
  const motion = shot.motion || (shot.render_mode === cinematic.RENDER_MODE.MICRO ? 'zoomIn' : 'panRight');
  const args = tools.buildClipArgs({
    image,
    audio: shot.audio && fs.existsSync(shot.audio) ? shot.audio : null,
    sfx: shot.sfx && fs.existsSync(shot.sfx) ? shot.sfx : null,
    duration, width, height, fps, motion, out, fontFile: '', overlayText: '',
    fadeIn: true, fadeOut: true,
  });
  const r = await tools.run(ffmpeg, args, { timeout: 120000 });
  if (r.code !== 0) throw new Error(`FFmpeg 运镜失败：${(r.stderr || '').trim().slice(0, 200)}`);
  return out;
}

/* 极速降本：把 Seedance 返回的 4 秒素材裁到分镜时长（high_dynamic ≤3 秒），成本仍按 API 实付记 */
async function trimVideoToShot(file, shot, p) {
  const target = Math.max(1, Math.min(Number(shot.duration) || 3, 3));
  const probe = await tools.probeDuration(file);
  if (!(probe > target + 0.15)) return { file, trimmed: false, seconds: probe || target };
  const out = path.join(path.dirname(file), path.basename(file, path.extname(file)) + `_trim${target}s.mp4`);
  const r = await tools.run(tools.ffmpegBin(), [
    '-y', '-hide_banner', '-loglevel', 'error', '-i', file,
    '-t', String(target), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
    '-c:a', 'aac', '-b:a', '128k', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out,
  ], { timeout: 120000 });
  if (r.code !== 0) return { file, trimmed: false, seconds: probe, note: '裁剪失败，保留原 4 秒素材（成片仍按分镜时长截取）' };
  try { await fsp.unlink(file); } catch { /* 原素材保留也无妨 */ }
  return { file: out, trimmed: true, seconds: target };
}

function renderPlanSummary(plan) {
  return {
    total: plan.total, quota: plan.quota, ratio: plan.ratio,
    capSeconds: plan.capSeconds, counts: plan.counts,
    highIndices: plan.highIndices, downgradedIndices: plan.downgradedIndices,
    modes: [...plan.modes.values()],
  };
}

/* 按当前分镜重算所有镜的视频提示词（剧情 + 画面总述 + 动作链 + 单一运镜） */
function rebuildVideoPrompts(p) {
  const renderPlan = tagRenderModes(p);
  let ok = 0;
  const failed = [];
  for (const shot of p.shots || []) {
    try {
      const castList = castOf(p, shot);
      const sceneRef = (p.scenes || []).find((s) => s.id === shot.sceneId)
        || (p.scenes || []).find((s) => (s.name || '').includes(shot.sceneZh || ''));
      const cameraId = shot.cameraId || (shot.camera && cinematic.CAMERA_MOVES.find((c) => c.name === shot.camera)?.id) || 'auto';
      const v = cinematic.buildVideoPrompt({
        project: p, shot, cast: castList, scene: sceneRef, style: p.style,
        cameraId, provider: SETTINGS.video?.provider || '',
      });
      shot.videoPrompt = v.zhPrompt;
      shot.videoNegative = v.zhNegative;
      shot.videoCamera = v.cameraEn;
      shot.videoModeNote = v.note || '';
      ok++;
    } catch (e) {
      failed.push({ index: shot.index, error: e.message });
    }
  }
  return { ok, failed, renderPlan: renderPlanSummary(renderPlan) };
}

function computeScriptHash(raw) {
  const s = String(raw || '').trim();
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h * 31 + s.charCodeAt(i)) | 0) >>> 0;
  return h.toString(16);
}

function invalidateDownstream(p) {
  let shots = 0, prompt = 0, img = 0, audio = 0, video = 0, castRef = 0;
  const oldShots = p.shots || [];
  for (const s of oldShots) {
    if (s.promptEn) { s.promptEn = ''; prompt++; }
    if (s.image) { s.image = ''; img++; }
    if (s.draftImage) { s.draftImage = ''; img++; }
    if (s.audio) { s.audio = ''; audio++; }
    if (s.video) { s.video = ''; video++; }
    shots++;
  }
  p.shots = [];
  for (const arr of ['characters', 'scenes', 'props']) {
    for (const x of (p[arr] || [])) {
      if (x.refImage) { x.refImage = ''; castRef++; }
    }
  }
  return `剧本已改动 → 清掉 ${shots} 镜分镜 · ${prompt} 条提示词 · ${img} 张图 · ${audio} 段配音 · ${video} 段视频 · ${castRef} 张设定图`;
}

function refsOf(project, shot) {
  const list = [];
  let cast = castOf(project, shot);
  if (!cast.length) {
    const idx = (project.shots || []).findIndex((s) => s.index === shot.index);
    if (idx >= 0) {
      for (const n of [project.shots[idx - 1], project.shots[idx + 1]]) {
        if (!n) continue;
        cast = castOf(project, n);
        if (cast.length) break;
      }
    }
  }
  for (const c of cast) if (c.refImage && fs.existsSync(c.refImage)) list.push(c.refImage);
  const scene = (project.scenes || []).find((x) => x.id === shot.sceneId);
  if (scene?.refImage && fs.existsSync(scene.refImage)) list.push(scene.refImage);
  return list.slice(0, 2);
}

function refsAndSeed(project, shot) {
  const cast = castOf(project, shot);
  const charSeed = Number(cast.map((c) => c.seed).find((v) => v && Number(v) > 0)) || 0;
  const seed = cinematic.seedForShot(project, shot, cast) || charSeed;
  return { refImages: refsOf(project, shot), seed };
}

function imageChannel(base) {
  const cfg = base || SETTINGS.image || {};
  if (String(cfg.provider || '').toLowerCase() === 'comfy') {
    const comfyCfg = SETTINGS.comfy || {};
    const px = /^\d+x\d+$/.test(String(cfg.size || '')) ? cfg.size : '';
    return { ...comfyCfg, provider: 'comfy', size: px || comfyCfg.size };
  }
  return cfg;
}

function imageReady(base) {
  const cfg = base || SETTINGS.image || {};
  if (String(cfg.provider || '').toLowerCase() === 'comfy') {
    return !!(SETTINGS.comfy?.enabled && SETTINGS.comfy?.baseUrl);
  }
  return !!(cfg.enabled && cfg.apiKey);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withRetry(fn, { retries = 2 } = {}) {
  let last;
  for (let i = 0; i <= retries; i++) {
    try { return await fn(i); } catch (e) {
      last = e;
      if (i < retries) await sleep(800 * (i + 1));
    }
  }
  throw last;
}

function previewCfg(base, style) {
  const cfg = { ...base, size: pipe.previewSize(style) };
  if (ai.detectImageProvider(base) === 'agnes') {
    cfg.size = '1K';
    cfg.ratio = ai.agnesRatio(`${Number(style.width) || 1080}x${Number(style.height) || 1920}`);
  }
  return cfg;
}

const AUTOPILOT = new Map();
const APPROVALS = new Map();
let SELF_BASE = 'http://127.0.0.1:8848';

function selfCall(pathname, method = 'POST', payload = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(SELF_BASE + pathname);
    const data = method === 'GET' ? null : JSON.stringify(payload);
    const req = http.request({
      hostname: u.hostname, port: u.port, path: u.pathname + u.search, method,
      headers: {
        'Content-Type': 'application/json',
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let j = {};
        try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* 非 JSON */ }
        if (!j.ok) return reject(new Error(j.error || `接口 ${pathname} 返回 ${res.statusCode}`));
        resolve(j);
      });
    });
    req.setTimeout(0);
    req.on('error', (e) => reject(new Error(ai.friendlyNetworkError(e))));
    if (data) req.write(data);
    req.end();
  });
}

const taskQueue = new JobQueue({
  dir: path.join(store.DATA_DIR, 'task-jobs'),
  concurrency: 1,
  handlers: {
    'video.batch': async (payload, ctx) => {
      const { projectId, shots = [], force = false } = payload;
      const results = [];
      const total = Math.max(1, shots.length);
      for (let i = 0; i < shots.length; i++) {
        if (ctx.isCancelled()) break;
        const index = shots[i];
        await ctx.progress(i / total, `生成第 ${index} 镜（${i + 1}/${total}）`);
        try {
          await selfCall(`/api/projects/${projectId}/generate-videos`, 'POST', { shots: [index], force, confirm: true });
          results.push({ index, ok: true });
        } catch (e) {
          results.push({ index, ok: false, error: e.message });
          appendFailureLog(LOG_DIR, { scope: 'video.batch', projectId, index, error: e.message });
        }
        await ctx.patch({ result: { results } });
      }
      const failed = results.filter((r) => !r.ok).length;
      await ctx.patch({ result: { results, failed } });
      return { results, failed };
    },
  },
});

const AUTO_STEPS = [
  { key: 'split', label: '切分剧本', w: 3 },
  { key: 'cast', label: '识别角色 / 场景 / 道具', w: 6 },
  { key: 'chars', label: '角色四视图', w: 7 },
  { key: 'scenes', label: '场景图', w: 6 },
  { key: 'props', label: '道具图', w: 5 },
  { key: 'prompts', label: '画面提示词', w: 5 },
  { key: 'images', label: '分镜配图', w: 16 },
  { key: 'tts', label: '配音', w: 6 },
  { key: 'videos', label: '生成视频片段', w: 38 },
  { key: 'render', label: '渲染合成', w: 8 },
];

async function runAutopilot(id) {
  const st = {
    running: true, stage: '准备', progress: 0, message: '', error: '', ok: null,
    startedAt: Date.now(), finishedAt: 0, waiting: null,
    steps: AUTO_STEPS.map((s) => ({ key: s.key, label: s.label, status: 'pending', note: '', error: '', part: 0 })),
  };
  AUTOPILOT.set(id, st);

  const row = (k) => st.steps.find((x) => x.key === k);
  const calc = () => {
    let sum = 0;
    for (const s of AUTO_STEPS) {
      const r = row(s.key);
      if (['ok', 'skip', 'fail', 'warn'].includes(r.status)) sum += s.w;
      else if (r.status === 'running') sum += s.w * (r.part || 0);
    }
    return Math.min(99, Math.round(sum));
  };
  const begin = (k) => { const r = row(k); r.status = 'running'; r.part = 0; st.stage = r.label; st.message = `${r.label}…`; st.progress = calc(); };
  const tick = (k, frac, note) => { const r = row(k); r.part = Math.max(0, Math.min(1, frac)); if (note) r.note = note; st.message = `${r.label}：${note || ''}`; st.progress = calc(); };
  const finish = (k, status, note) => { const r = row(k); r.status = status; r.part = 1; if (note) r.note = note; st.progress = calc(); };
  const fail = (k, msg) => { const r = row(k); r.status = 'fail'; r.part = 1; r.error = msg; st.stage = r.label; st.message = msg; st.error = `「${r.label}」${msg}`; st.progress = calc(); };

  const each = async (k, items, one, nameOf, afterOne) => {
    const errs = [];
    let ok = 0;
    for (let i = 0; i < items.length; i++) {
      if (st.cancel) throw new Error('已手动停止');
      tick(k, i / items.length, `${i}/${items.length} 完成`);
      try { await one(items[i]); ok++; if (afterOne) await afterOne(items[i], ok); } catch (e) { errs.push(`${nameOf(items[i])}：${e.message}`); }
    }
    tick(k, 1, `${ok}/${items.length} 成功`);
    if (ok === 0) throw new Error(errs[0] || '全部失败');
    if (errs.length) {
      finish(k, 'warn', `${ok}/${items.length} 成功`);
      row(k).error = errs.slice(0, 3).join('；');
      return;
    }
    finish(k, 'ok', `${ok}/${items.length} 成功`);
  };

  const awaitGate = async (key, title, detail) => {
    const project = store.getProject(id);
    if (project?.autopilot?.gates === false) return;
    st.waiting = { key, title, detail };
    st.stage = '等待人工审核';
    st.message = `${title}：确认后点「审核通过」继续`;
    const passed = await new Promise((resolve) => APPROVALS.set(id, resolve));
    APPROVALS.delete(id);
    st.waiting = null;
    st.stage = '继续执行';
    if (st.cancel) throw new Error('已手动停止');
    if (!passed) throw new Error(`「${title}」审核未通过，流程已停止`);
  };

  try {
    {
      const p = store.getProject(id);
      const cur = computeScriptHash(p.script?.raw);
      if (cur && cur !== p.scriptHash) {
        const summary = invalidateDownstream(p);
        p.scriptHash = cur;
        await saveProject(p);
        st.message = summary;
      }
    }

    begin('split');
    {
      const p = store.getProject(id);
      if (p.shots?.length) finish('split', 'skip', `已有 ${p.shots.length} 镜`);
      else {
        const raw = String(p.script?.raw || '').trim();
        if (!raw) throw new Error('没有正文：请先在「剧本分镜」粘贴或导入小说');
        const r = await selfCall(`/api/projects/${id}/script`, 'POST', {
          text: raw, mode: p.split?.mode || 'chars', target: Number(p.split?.target) || 66,
        });
        finish('split', 'ok', `切成 ${r.count} 镜`);
      }
    }

    begin('cast');
    {
      const p = store.getProject(id);
      if ((p.characters || []).length) finish('cast', 'skip', `已有 ${p.characters.length} 个角色`);
      else {
        const r = await selfCall(`/api/projects/${id}/extract-cast`, 'POST', {});
        finish('cast', 'ok', `角色 ${r.added.characters} · 场景 ${r.added.scenes} · 道具 ${r.added.props || 0}`);
      }
    }

    const packStep = async (k, kind, listKey) => {
      begin(k);
      const p = store.getProject(id);
      const items = (p[listKey] || []).filter((x) => !x.refImage);
      if (!items.length) return finish(k, 'skip', '全部已有图');
      await each(k, items, async (item) => {
        const r = await selfCall(`/api/projects/${id}/cast-pack`, 'POST', { kind, ids: [item.id] });
        const bad = r.results.find((x) => !x.ok);
        if (bad) throw new Error(bad.error);
      }, (x) => x.name);
    };
    await packStep('chars', 'character', 'characters');
    await packStep('scenes', 'scene', 'scenes');
    await packStep('props', 'prop', 'props');
    if (['chars', 'scenes', 'props'].some((k) => row(k).status === 'ok')) {
      const p = store.getProject(id);
      const n = (p.characters || []).filter((c) => c.refImage).length;
      const ns = (p.scenes || []).filter((x) => x.refImage).length;
      const np = (p.props || []).filter((x) => x.refImage).length;
      await awaitGate('cast-pack', '角色设定图已完成',
        `角色 ${n} 张 · 场景 ${ns} 张 · 道具 ${np} 张。确认人物长相和服装对味，再继续往下跑分镜。`);
    }

    begin('prompts');
    {
      const useLlm = SETTINGS.llm?.enabled && SETTINGS.llm?.apiKey;
      const r = await selfCall(`/api/projects/${id}/prompts`, 'POST', { mode: useLlm ? 'llm' : 'offline' });
      finish('prompts', 'ok', `${r.engine} 引擎${r.warn ? '（' + r.warn + '）' : ''}`);
    }

    begin('images');
    {
      const p = store.getProject(id);
      const allDone = (p.shots || []).length > 0 && p.shots.every((s) => s.image);
      if (allDone) finish('images', 'skip', '全部已有图');
      else {
        const drafts = p.shots.filter((s) => !s.image && !s.draftImage);
        if (!drafts.length) {
          row('images').part = 0.6;
          finish('images', 'ok', '沿用已有预演');
        } else {
          let first = true;
          await each('images', drafts, async (s) => {
            const r = await selfCall(`/api/projects/${id}/preview-images`, 'POST', { shots: [s.index] });
            const bad = (r.results || []).find((x) => !x.ok);
            if (bad) throw new Error(bad.error);
          }, (s) => `第${s.index}镜预演`, async () => {
            if (first) {
              first = false;
              await awaitGate('first-shot', '首镜已出片',
                '首镜预演图已生成。先看构图、人物、光影是否对味；确认后自动把已勾选的预演晋级为 2K 正片。');
            }
            row('images').part = Math.min(0.7, 0.3 + 0.4 * ((row('images').part || 0) + 0.1));
          });
          const toPromote = store.getProject(id).shots.filter((s) => s.draftImage && !s.image).map((s) => s.index);
          if (toPromote.length) {
            tick('images', 0.8, `${toPromote.length} 镜晋级 2K…`);
            const r = await selfCall(`/api/projects/${id}/promote-images`, 'POST', { shots: toPromote });
            const failed = (r.results || []).filter((x) => !x.ok).length;
            finish('images', failed ? 'warn' : 'ok', `${toPromote.length - failed}/${toPromote.length} 镜晋级 2K`);
            if (failed) row('images').error = r.summary;
          } else finish('images', 'ok', '预演完成');
        }
      }
    }

    begin('tts');
    {
      const p = store.getProject(id);
      const ttsOn = SETTINGS.tts?.enabled && (SETTINGS.tts.provider === 'edge' || SETTINGS.tts.apiKey);
      const items = (p.shots || []).filter((s) => !s.audio);
      if (!ttsOn) finish('tts', 'skip', '未启用配音，跳过');
      else if (!items.length) finish('tts', 'skip', '全部已有配音');
      else {
        await each('tts', items, async (s) => {
          const r = await selfCall(`/api/projects/${id}/tts`, 'POST', { shots: [s.index] });
          const bad = (r.results || []).find((x) => !x.ok);
          if (bad) throw new Error(bad.error);
        }, (s) => `第${s.index}镜`);
      }
    }

    begin('videos');
    {
      // 一键全流程不自动产生视频费用：静帧 + 运镜已可成片；真视频须用户在分镜页单独确认
      finish('videos', 'skip', '已按成本控制跳过付费视频（成片用静帧 + 运镜渲染，0 元）；需要真视频请到「分镜/出图」页逐次确认生成');
    }

    begin('render');
    {
      const r = await selfCall('/api/render', 'POST', { projectId: id });
      finish('render', 'ok', `任务 ${r.job?.id || ''} 已启动`);
    }

    st.running = false;
    st.stage = '完成';
    st.progress = 100;
    st.ok = true;
    st.message = '全流程已跑完，成片在「渲染合成」页查看';
    st.finishedAt = Date.now();
  } catch (e) {
    st.running = false;
    st.waiting = null;
    APPROVALS.delete(id);
    st.error = st.error || e.message;
    st.ok = false;
    st.stage = '中断';
    st.message = st.error;
    st.finishedAt = Date.now();
  }
}

async function handleApi(method, pathname, req, res, body, contentType) {
  const q = new URLSearchParams((pathname.split('?')[1] || ''));
  const clean = pathname.split('?')[0];

  if (clean === '/api/health' && method === 'GET') {
    const health = await tools.probeHealth();
    return sendJson(res, {
      ok: true,
      node: process.version,
      platform: process.platform,
      root: store.ROOT,
      tools: health,
      settings: {
        outputDir: SETTINGS.outputDir, fontFile: SETTINGS.fontFile,
        bgmDirs: SETTINGS.bgmDirs, footageDirs: SETTINGS.footageDirs,
        llmConfigured: !!(SETTINGS.llm.enabled && SETTINGS.llm.apiKey),
        ttsConfigured: !!(SETTINGS.tts.enabled && SETTINGS.tts.apiKey),
        imageConfigured: imageReady(),
        videoConfigured: !!(SETTINGS.video.enabled && (
          SETTINGS.video.apiKey
          || /seedance|volces|volcengine/i.test(String(SETTINGS.video.provider || '') + String(SETTINGS.video.baseUrl || ''))
          || (/libtv|liblib/i.test(String(SETTINGS.video.provider || '') + String(SETTINGS.video.baseUrl || ''))
              && !/^https?:\/\//i.test(String(SETTINGS.video.baseUrl || '')))
        )),
      },
    });
  }

  if (clean === '/api/capabilities' && method === 'GET') {
    return sendJson(res, { ok: true, settings: ai.maskSettings(SETTINGS), capabilities: capabilitySummary() });
  }
  if (clean === '/api/capabilities/test' && method === 'POST') {
    const { name, config } = parseJsonBody(body);
    if (!['llm', 'tts', 'image', 'video'].includes(name)) return sendError(res, '未知能力');
    const base = SETTINGS[name] || {};
    const incoming = config || {};
    const realKey = !incoming.apiKey || String(incoming.apiKey).includes('****')
      ? base.apiKey
      : incoming.apiKey;
    const merged = { ...base, ...incoming, apiKey: realKey };
    const cfg = name === 'image' ? imageChannel(merged) : merged;
    const result = await ai.testCapability(name, cfg);
    return sendJson(res, { ok: true, result });
  }

  if (clean === '/api/idea/templates' && method === 'GET') {
    return sendJson(res, {
      ok: true,
      templates: ideation.GENRE_TEMPLATES.map((t) => ({
        id: t.id, name: t.name, genre: t.genre, audience: t.audience,
        premise: t.premise, hook: t.hook, tags: t.tags, titleHints: t.titleHints,
      })),
    });
  }

  if (clean === '/api/strategy/templates' && method === 'GET') {
    return sendJson(res, { ok: true, ...strategy.list() });
  }

  if (clean === '/api/cinematic/library' && method === 'GET') {
    return sendJson(res, { ok: true, cameraMoves: cinematic.CAMERA_MOVES });
  }

  if (clean === '/api/comfy/test' && method === 'POST') {
    const payload = parseJsonBody(body);
    const cfg = { ...(SETTINGS.comfy || {}), ...payload, map: { ...(SETTINGS.comfy?.map || {}), ...(payload.map || {}) } };
    try {
      return sendJson(res, { ok: true, result: await comfy.test(cfg) });
    } catch (e) {
      return sendError(res, 'ComfyUI 不可用：' + e.message);
    }
  }

  if (clean === '/api/settings') {
    if (method === 'GET') return sendJson(res, { ok: true, settings: ai.maskSettings(SETTINGS) });
    if (method === 'POST' || method === 'PUT') {
      const patch = parseJsonBody(body);
      const incoming = { ...SETTINGS, ...patch };
      /* video 区块深合并：能力卡片只提交表单字段，不能把 route/fallback/cost 等未展示配置冲掉 */
      if (patch.video && SETTINGS.video) {
        incoming.video = { ...SETTINGS.video, ...patch.video };
        if (patch.video.cost) incoming.video.cost = { ...(SETTINGS.video.cost || {}), ...patch.video.cost };
        if (patch.video.premium) incoming.video.premium = { ...(SETTINGS.video.premium || {}), ...patch.video.premium };
        if (patch.video.route) incoming.video.route = { ...(SETTINGS.video.route || {}), ...patch.video.route };
        if (patch.video.fallback) incoming.video.fallback = { ...(SETTINGS.video.fallback || {}), ...patch.video.fallback };
      }
      const safe = ai.mergeSecrets(incoming, SETTINGS);
      SETTINGS = store.saveSettings(safe);
      tools.configureTools(SETTINGS.ffmpegPath, SETTINGS.ffprobePath);
      return sendJson(res, { ok: true, settings: ai.maskSettings(SETTINGS) });
    }
  }

  /* 视频成本状态：本月已花 / 预算 / 单价 / 最近消费记录 */
  if (clean === '/api/cost' && method === 'GET') {
    const cfg = SETTINGS.video || {};
    const ledger = cost.loadLedger(store.DATA_DIR);
    return sendJson(res, { ok: true, ledger: cost.statusOf(cfg, ledger), entries: ledger.entries.slice(-20) });
  }

  if (clean === '/api/library' && method === 'GET') {
    const kind = q.get('kind') || 'bgm';
    if (kind === 'bgm') return sendJson(res, { ok: true, groups: lib.scanBgm(SETTINGS.bgmDirs) });
    if (kind === 'footage') return sendJson(res, { ok: true, groups: lib.scanFootage(SETTINGS.footageDirs) });
    if (kind === 'images') return sendJson(res, { ok: true, items: lib.scanImages(q.get('dir')) });
    return sendError(res, '未知素材类型');
  }
  if (clean === '/api/browse' && method === 'GET') {
    return sendJson(res, { ok: true, ...lib.browse(q.get('path')) });
  }

  if (clean === '/api/asset-library' && method === 'GET') {
    return sendJson(res, { ok: true, items: store.loadAssetLibrary(q.get('kind') || '') });
  }
  if (clean === '/api/asset-library/save' && method === 'POST') {
    const payload = parseJsonBody(body);
    const p = requireProject(payload.projectId);
    const kind = ['character', 'scene', 'prop'].includes(payload.kind) ? payload.kind : 'character';
    const list = kind === 'character' ? p.characters : (kind === 'scene' ? p.scenes : p.props);
    const item = (list || []).find((x) => x.id === payload.id);
    if (!item) return sendError(res, '主体不存在', 404);
    try {
      const saved = store.addAsset({
        kind, name: item.name, aliases: item.aliases || [], file: item.refImage, project: p.id,
        series: item.series || '',
      });
      if (kind === 'character') {
        item.ipId = saved.id;
        await saveProject(p);
      }
      return sendJson(res, { ok: true, item: saved, items: store.loadAssetLibrary(kind) });
    } catch (e) {
      return sendError(res, e.message);
    }
  }
  if (clean === '/api/asset-library/remove' && method === 'POST') {
    const { id } = parseJsonBody(body);
    return sendJson(res, { ok: true, removed: store.removeAsset(id) });
  }
  if (clean === '/api/file' && method === 'GET') {
    const file = q.get('path');
    if (!file || !fs.existsSync(file)) return sendError(res, '文件不存在', 404);
    const stat = fs.statSync(file);
    if (q.get('thumb') && ['.png', '.jpg', '.jpeg', '.webp'].includes(path.extname(file).toLowerCase())) {
      try {
        const dir = path.join(path.dirname(file), '.thumbs');
        const out = path.join(dir, path.basename(file, path.extname(file)) + '.jpg');
        if (!fs.existsSync(out) || fs.statSync(out).mtimeMs < stat.mtimeMs) {
          fs.mkdirSync(dir, { recursive: true });
          await new Promise((resolve, reject) => {
            const ps = spawn(tools.ffmpegBin(), ['-y', '-v', 'error', '-i', file, '-vf', 'scale=320:-2', '-q:v', '4', out]);
            ps.on('error', reject);
            ps.on('close', (c) => (c === 0 ? resolve() : reject(new Error('ffmpeg exit ' + c))));
          });
        }
        const ts = fs.statSync(out);
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': ts.size, 'Cache-Control': 'no-cache' });
        return fs.createReadStream(out).pipe(res);
      } catch (e) { /* 缩略图失败则回退发原图 */ }
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size, 'Cache-Control': 'no-cache',
    });
    return fs.createReadStream(file).pipe(res);
  }

  if (clean === '/api/projects') {
    if (method === 'GET') return sendJson(res, { ok: true, projects: store.listProjects() });
    if (method === 'POST') {
      const { name } = parseJsonBody(body);
      const p = store.createProject(name);
      return sendJson(res, { ok: true, project: p });
    }
  }

  const pm = /^\/api\/projects\/([\w-]+)(?:\/([\w-]+))?$/.exec(clean);
  if (pm) {
    const id = pm[1];
    const sub = pm[2];
    if (!sub) {
      if (method === 'GET') {
        const p = withPaths(requireProject(id));
        return sendJson(res, { ok: true, project: p, timeline: renderer.timelinePreview(p), metrics: pipe.metricsOf(p) });
      }
      if (method === 'PUT' || method === 'POST') {
        const patch = parseJsonBody(body);
        const oldP = store.getProject(id);
        const oldHash = oldP?.scriptHash || '';
        const incomingRaw = patch?.script?.raw !== undefined ? patch.script.raw : oldP?.script?.raw;
        const newHash = computeScriptHash(incomingRaw);
        const p = store.updateProject(id, patch);
        if (!p) return sendError(res, '项目不存在', 404);
        if (newHash && oldHash && newHash !== oldHash) {
          const summary = invalidateDownstream(p);
          p.scriptHash = newHash;
          await saveProject(p);
          return sendJson(res, { ok: true, project: p, dirty: true, note: summary });
        }
        p.scriptHash = newHash || p.scriptHash;
        await saveProject(p);
        return sendJson(res, { ok: true, project: p });
      }
      if (method === 'DELETE') {
        store.deleteProject(id);
        return sendJson(res, { ok: true });
      }
    }

    if (sub === 'autopilot' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      if (payload.gates !== undefined) {
        p.autopilot = { ...(p.autopilot || {}), gates: !!payload.gates };
        await saveProject(p);
      }
      const cur = AUTOPILOT.get(id);
      if (cur?.running) return sendJson(res, { ok: true, status: cur, already: true });
      const st = { running: true, stage: '准备', progress: 0, message: '', log: [], startedAt: Date.now(), error: '', waiting: null };
      AUTOPILOT.set(id, st);
      runAutopilot(id).catch((e) => { const s = AUTOPILOT.get(id); if (s) { s.running = false; s.error = e.message; } });
      return sendJson(res, { ok: true, status: AUTOPILOT.get(id) || st });
    }
    if (sub === 'autopilot-approve' && method === 'POST') {
      const cur = AUTOPILOT.get(id);
      const resolve = APPROVALS.get(id);
      if (!cur?.waiting || !resolve) return sendError(res, '当前没有等待审核的环节');
      const { action } = parseJsonBody(body);
      const passed = action !== 'reject';
      APPROVALS.delete(id);
      resolve(passed);
      cur.waiting = null;
      cur.message = passed ? '审核通过，继续执行…' : '已驳回，流程停止';
      cur.stage = passed ? '继续执行' : '已驳回';
      return sendJson(res, { ok: true, status: cur });
    }
    if (sub === 'autopilot-cancel' && method === 'POST') {
      const cur = AUTOPILOT.get(id);
      if (cur?.running) { cur.cancel = true; cur.message = '正在停止，等当前这一镜处理完…'; }
      return sendJson(res, { ok: true, status: cur || { running: false } });
    }
    if (sub === 'autopilot-status' && method === 'GET') {
      return sendJson(res, { ok: true, status: AUTOPILOT.get(id) || { running: false, stage: '未开始', progress: 0, log: [] } });
    }

    if (sub === 'script' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const cleaned = pipe.cleanScript(payload.text ?? '', payload.opts || {});
      const shots = pipe.splitScript(cleaned, payload.mode || p.split.mode, Number(payload.target) || p.split.target);
      p.script.raw = cleaned;
      p.shots = shots;
      if (payload.mode) p.split.mode = payload.mode;
      if (payload.target) p.split.target = Number(payload.target);
      await saveProject(p);
      // 文案更新后自动重算三层脚本，保证提示词与正文永远同步
      let scriptPkg = null;
      try {
        const data = scriptjson.buildCanonical(p);
        const table = scriptjson.buildTable(p, data);
        const out = scriptjson.writeScriptPackage(p, store.projectWorkspace(id).output, data, table);
        scriptPkg = { scriptJson: data, table, jsonFile: out.jsonFile, csvFile: out.csvFile };
      } catch (e) { console.warn('[script-json] 自动刷新失败：' + e.message); }
      return sendJson(res, { ok: true, project: p, count: shots.length, scriptPkg });
    }

    // 接入分镜脚本：换剧本时用。导入外部写好的分镜表 → 全量重算生图提示词 + 视频提示词
    if (sub === 'import-storyboard' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const shots = pipe.parseStoryboardScript(payload.text || '');
      if (!shots.length) {
        return sendError(res, '没有解析出分镜。支持三种格式：① | 镜号 | 景别 | 时长 | 运镜 | 台词 | 表格 ② S1/S2 编号段落 ③ JSON 数组');
      }
      shots.forEach((s, i) => { s.index = i + 1; });
      p.shots = shots;
      p.script = p.script || {};
      p.script.raw = String(payload.text || '').trim();

      // 1) 生图提示词（写入 sceneZh / promptEn / camera / negative）
      const result = await pipe.generatePrompts(p, SETTINGS, payload.mode === 'llm' ? 'llm' : 'offline');

      // 2) 视频提示词（剧情 + 画面总述 + 动作链 + 单一运镜）
      const vp = rebuildVideoPrompts(p);
      const videoPrompts = vp.ok;
      const vFailed = vp.failed;

      // 3) 三层脚本同步
      let scriptPkg = null;
      try {
        const data = scriptjson.buildCanonical(p);
        const table = scriptjson.buildTable(p, data);
        const out = scriptjson.writeScriptPackage(p, store.projectWorkspace(id).output, data, table);
        scriptPkg = { jsonFile: out.jsonFile, csvFile: out.csvFile };
      } catch (e) { console.warn('[import-storyboard] 三层脚本生成失败：' + e.message); }

      await saveProject(p);
      return sendJson(res, {
        ok: true,
        project: p,
        count: p.shots.length,
        engine: result.usedEngine,
        warn: result.warn || '',
        videoPrompts,
        vFailed,
        scriptPkg,
        summary: `已接入 ${p.shots.length} 个分镜，生图提示词 ${p.shots.length} 条、视频提示词 ${videoPrompts} 条已全部更新`,
      });
    }

    // 工作台参数回写：风格 / 渲染 / 切分 的局部补丁（供前端可选芯片实时生效）
    if (sub === 'config' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      if (payload.style && typeof payload.style === 'object') {
        p.style = { ...(p.style || {}), ...payload.style };
      }
      if (payload.render && typeof payload.render === 'object') {
        p.render = { ...(p.render || {}), ...payload.render };
        if ('lipsync' in payload.render) p.render.lipsync = !!payload.render.lipsync;
      }
      if (payload.split && typeof payload.split === 'object') {
        p.split = { ...(p.split || {}), ...payload.split };
      }
      await saveProject(p);
      return sendJson(res, { ok: true, project: p });
    }

    if (sub === 'idea' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const mode = payload.mode === 'llm' ? 'llm' : 'offline';
      let result;
      let warn = '';
      if (mode === 'llm') {
        try {
          result = await ideation.llmIdea((a) => ai.chatCompletion(SETTINGS.llm, a), payload);
        } catch (e) {
          warn = `大模型生成失败（${e.message}），已改用离线模板`;
          result = ideation.offlineIdea(payload);
        }
      } else {
        result = ideation.offlineIdea(payload);
      }
      p.idea = {
        ...p.idea,
        ...result,
        keywords: result.keywords?.length ? result.keywords : p.idea.keywords,
        tone: payload.tone || p.idea.tone || '',
      };
      await saveProject(p);
      return sendJson(res, { ok: true, project: p, idea: p.idea, engine: mode === 'llm' && !warn ? 'llm' : 'offline', warn });
    }

    if (sub === 'idea-script' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const mode = payload.mode === 'llm' ? 'llm' : 'offline';
      let text = '';
      let warn = '';
      if (mode === 'llm') {
        try {
          const r = await ideation.llmScript((a) => ai.chatCompletion(SETTINGS.llm, a), p.idea || {}, {});
          text = r.text;
        } catch (e) {
          warn = `大模型写作失败（${e.message}），已改用模板初稿`;
        }
      }
      if (!text) {
        const r = ideation.offlineScript({ ...p.idea, cast: payload.cast || '' }, { seed: Date.now() });
        text = r.text;
      }
      p.script.raw = text;
      await saveProject(p);
      return sendJson(res, { ok: true, project: p, text, engine: mode === 'llm' && !warn ? 'llm' : 'offline', warn });
    }

    if (sub === 'rhythm' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const text = payload.text ?? p.script.raw;
      return sendJson(res, { ok: true, stats: ideation.analyzeRhythm(text, p.shots) });
    }

    if (sub === 'duplicate' && method === 'POST') {
      const payload = parseJsonBody(body);
      const copy = store.duplicateProject(id, payload.name);
      if (!copy) return sendError(res, '项目不存在', 404);
      return sendJson(res, { ok: true, project: copy });
    }

    if (sub === 'prompts' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const autoSplit = ensureShots(p);
      if (!p.shots?.length) {
        return sendError(res, '还没有剧本正文：请先在「剧本分镜」粘贴或导入小说');
      }
      if (autoSplit) await saveProject(p);
      const result = await pipe.generatePrompts(p, SETTINGS, payload.mode || 'offline');
      const vp = rebuildVideoPrompts(p);
      await saveProject(p);
      return sendJson(res, {
        ok: true, project: p, engine: result.usedEngine, warn: result.warn, autoSplit,
        videoPrompts: vp.ok, vFailed: vp.failed,
        summary: `生图提示词 ${(p.shots || []).length} 条、视频提示词 ${vp.ok} 条已更新`,
      });
    }

    if (sub === 'associate' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const kind = ['audio', 'video', 'image'].includes(payload.kind) ? payload.kind : 'image';
      const dir = payload.dir;
      if (!dir || !fs.existsSync(dir)) return sendError(res, '目录不存在');
      const files = fs.readdirSync(dir)
        .filter((n) => lib.isMediaFile(n, kind))
        .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true }));
      const targets = payload.shots?.length ? payload.shots : p.shots.map((s) => s.index);
      let n = 0;
      targets.forEach((idx, i) => {
        if (i >= files.length) return;
        const shot = p.shots.find((s) => s.index === idx);
        if (!shot) return;
        shot[kind] = path.join(dir, files[i]);
        shot.placeholder = false;
        n++;
      });
      await saveProject(p);
      return sendJson(res, { ok: true, project: p, associated: n, available: files.length });
    }

    if (sub === 'upload' && method === 'POST') {
      const p = requireProject(id);
      const parts = parseMultipart(body, contentType);
      const meta = parts.find((x) => x.name === 'meta');
      const info = meta ? JSON.parse(meta.data.toString('utf8')) : {};
      const filePart = parts.find((x) => x.name === 'file' || x.filename);
      if (!filePart) return sendError(res, '未收到文件');
      const ws = store.projectWorkspace(id);
      const ext = path.extname(filePart.filename || '.png').toLowerCase() || '.png';
      const type = info.type || 'shot';
      let fname;
      if (type === 'character') fname = `char_${safeSeg(info.id) || 'x'}_${crypto.randomUUID().slice(0, 6)}${ext}`;
      else if (type === 'scene') fname = `scene_${safeSeg(info.id) || 'x'}_${crypto.randomUUID().slice(0, 6)}${ext}`;
      else if (type === 'cover') fname = `cover_${crypto.randomUUID().slice(0, 6)}${ext}`;
      else if (type === 'intro') fname = `intro_${crypto.randomUUID().slice(0, 6)}${ext}`;
      else fname = `shot_${String(info.index).padStart(3, '0')}_${crypto.randomUUID().slice(0, 8)}${ext}`;
      const dest = path.join(ws.images, fname);
      await fsp.writeFile(dest, filePart.data);

      if (type === 'character') {
        const c = (p.characters || []).find((x) => x.id === info.id);
        if (c) c.refImage = dest;
      } else if (type === 'scene') {
        const s = (p.scenes || []).find((x) => x.id === info.id);
        if (s) s.refImage = dest;
      } else if (type === 'cover') {
        p.publish.cover = dest;
      } else if (type === 'intro') {
        p.render.intro.image = dest;
      } else {
        const shot = p.shots.find((s) => s.index === Number(info.index));
        if (shot) {
          if (!Array.isArray(shot.images)) shot.images = shot.image ? [shot.image] : [];
          shot.images.push(dest);
          shot.image = dest;
          shot.placeholder = false;
        }
      }
      await saveProject(p);
      return sendJson(res, { ok: true, project: p, path: dest });
    }

    if (sub === 'extract-cast' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const llm = SETTINGS.llm || {};
      if (!llm.enabled || !llm.apiKey) {
        return sendError(res, '大模型未启用：请到「能力接入」填写 API Key 并打开开关');
      }
      const text = String(payload.text || p.script?.raw || '').trim();
      if (!text) return sendError(res, '还没有正文：先在「剧本分镜」导入小说，或把文本一起提交');
      try {
        const got = await cast.extractCast(llm, text);
        p.characters = p.characters || [];
        p.scenes = p.scenes || [];
        let addC = 0;
        let addS = 0;
        for (const c of got.characters) {
          if (!c?.name) continue;
          const old = p.characters.find((x) => x.name === c.name);
          if (old) {
            for (const [k, v] of Object.entries(c)) {
              if (v !== undefined && v !== '' && k !== 'voice') old[k] = v;
            }
            continue;
          }
          p.characters.push({
            ...c,
            id: `ch_${crypto.randomUUID().slice(0, 6)}`,
            aliases: Array.isArray(c.aliases) ? c.aliases : [],
          });
          addC++;
        }
        cast.assignVoices(p.characters);
        for (const s of got.scenes) {
          if (!s?.name) continue;
          if (p.scenes.some((x) => x.name === s.name)) continue;
          p.scenes.push({ ...s, id: `sc_${crypto.randomUUID().slice(0, 6)}` });
          addS++;
        }
        let addP = 0;
        p.props = p.props || [];
        for (const o of got.props || []) {
          if (!o?.name) continue;
          if (p.props.some((x) => x.name === o.name)) continue;
          p.props.push({ ...o, id: `pr_${crypto.randomUUID().slice(0, 6)}` });
          addP++;
        }
        await saveProject(p);
        return sendJson(res, { ok: true, project: p, added: { characters: addC, scenes: addS, props: addP } });
      } catch (e) {
        return sendError(res, e.message);
      }
    }

    if (sub === 'cast-pack' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const cfg = imageChannel(SETTINGS.image);
      if (!imageReady()) {
        return sendError(res, '图片生成未启用：请到「能力接入」配置云端图片接口，或启用本地 ComfyUI');
      }
      const kind = ['scene', 'prop'].includes(payload.kind) ? payload.kind : 'character';
      const ws = store.projectWorkspace(id);
      const stylePrefix = p.style?.promptPrefix || '';
      const list = kind === 'character' ? (p.characters || [])
        : (kind === 'scene' ? (p.scenes || []) : (p.props || []));
      if (!list.length) {
        return sendError(res, kind === 'prop' ? '还没有道具：先点「从剧本识别角色与场景」' : '还没有角色：先点「从剧本识别角色与场景」');
      }
      const targets = Array.isArray(payload.ids) && payload.ids.length
        ? list.filter((x) => payload.ids.includes(x.id))
        : list;
      const results = [];
      for (const item of targets) {
        if (!item.refImage) {
          const hit = store.findAsset(kind, item.name, item.aliases || []);
          if (hit) {
            try {
              const dest = path.join(ws.images, `${kind}_${safeSeg(item.id)}_lib_${Date.now().toString(36)}${path.extname(hit.file) || '.png'}`);
              fs.copyFileSync(hit.file, dest);
              item.refImage = dest;
              await saveProject(p);
              results.push({
                id: item.id, name: item.name, ok: true, path: dest, reused: true,
                series: hit.series || '', usage: hit.usage || 0,
              });
              continue;
            } catch { /* 复制失败就走正常生成 */ }
          }
        }
        try {
          const prompt = kind === 'character'
            ? cast.characterSheetPrompt(stylePrefix, item)
            : (kind === 'scene' ? cast.scenePrompt(stylePrefix, item) : cast.propPrompt(stylePrefix, item));
          const buf = await ai.generateImage(cfg, prompt);
          const fname = `${kind}_${safeSeg(item.id)}_sheet_${Date.now().toString(36)}.png`;
          const dest = path.join(ws.images, fname);
          await fsp.writeFile(dest, buf);
          item.refImage = dest;
          await saveProject(p);
          results.push({ id: item.id, name: item.name, ok: true, path: dest, bytes: buf.length });
        } catch (e) {
          results.push({ id: item.id, name: item.name, ok: false, error: e.message });
        }
      }
      return sendJson(res, { ok: true, project: p, results });
    }

    if (sub === 'generate-asset' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const cfg = imageChannel(SETTINGS.image);
      if (!imageReady()) {
        return sendError(res, '图片生成未启用：请到「能力接入」配置云端图片接口，或启用本地 ComfyUI');
      }
      const kind = payload.kind || 'character';
      const ws = store.projectWorkspace(id);
      let prompt = '';
      let fname = '';
      const stylePrefix = p.style?.promptPrefix || '';
      if (kind === 'character') {
        const c = (p.characters || []).find((x) => x.id === payload.id);
        if (!c) return sendError(res, '角色不存在', 404);
        prompt = [stylePrefix, c.en || `${c.name}, ${c.identity}, ${c.age}`, c.appearance, c.costume,
          'full body character sheet, front view, clean simple background, consistent design'].filter(Boolean).join(', ');
        fname = `char_${c.id}_ai_${Date.now().toString(36)}.png`;
      } else if (kind === 'scene') {
        const s = (p.scenes || []).find((x) => x.id === payload.id);
        if (!s) return sendError(res, '场景不存在', 404);
        prompt = [stylePrefix, s.en, s.desc, s.tone, 'environment concept art, no people, vertical composition'].filter(Boolean).join(', ');
        fname = `scene_${s.id}_ai_${Date.now().toString(36)}.png`;
      } else if (kind === 'cover') {
        const title = p.publish?.title || p.idea?.title || p.name;
        prompt = [stylePrefix, p.idea?.hook, title, 'dramatic cover art, strong contrast, vertical poster composition, space for title text'].filter(Boolean).join(', ');
        fname = `cover_ai_${Date.now().toString(36)}.png`;
      } else {
        return sendError(res, '不支持的素材类型');
      }
      try {
        const buf = await ai.generateImage(cfg, prompt);
        const dest = path.join(ws.images, fname);
        await fsp.writeFile(dest, buf);
        if (kind === 'character') (p.characters || []).find((x) => x.id === payload.id).refImage = dest;
        else if (kind === 'scene') (p.scenes || []).find((x) => x.id === payload.id).refImage = dest;
        else p.publish.cover = dest;
        await saveProject(p);
        return sendJson(res, { ok: true, project: p, path: dest, prompt, bytes: buf.length });
      } catch (e) {
        return sendError(res, e.message);
      }
    }

    if (sub === 'durations' && method === 'POST') {
      const p = requireProject(id);
      let changed = 0;
      for (const s of p.shots) {
        if (s.audio && fs.existsSync(s.audio)) {
          const d = await tools.probeDuration(s.audio);
          if (d > 0) { s.duration = Math.round((d + 0.25) * 10) / 10; changed++; }
        } else if (!s.duration || s.duration <= 0) {
          s.duration = pipe.estimateDuration(s.narration || s.text);
        }
      }
      await saveProject(p);
      return sendJson(res, { ok: true, project: p, changed });
    }

    if (sub === 'shot-prompts' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const shot = p.shots.find((s) => s.index === Number(payload.index));
      if (!shot) return sendError(res, '找不到该分镜');
      const count = Math.max(1, Math.min(Number(payload.count) || 4, 8));
      return sendJson(res, { ok: true, index: shot.index, prompts: imageprompts.buildImagePrompts(p, shot, { count }) });
    }

    if (sub === 'generate-images' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const cfg = imageChannel(SETTINGS.image);
      if (!imageReady()) {
        return sendError(res, '图片生成未启用：请到「能力接入」配置云端图片接口，或启用本地 ComfyUI');
      }
      const ws = store.projectWorkspace(id);
      if (ensureShots(p)) await saveProject(p);
      const targets = payload.shots?.length
        ? p.shots.filter((s) => payload.shots.includes(s.index))
        : p.shots;
      if (!targets.length) return sendError(res, '没有可生成的分镜');
      if (ensurePrompts(p)) await saveProject(p);
      const count = Math.max(1, Math.min(Number(payload.count) || 4, 8));
      const force = payload.force === true;
      const results = [];
      let skipped = 0;
      let newTotal = 0;

      for (const shot of targets) {
        const prompt = (shot.promptEn || '').trim();
        if (!prompt) {
          results.push({ index: shot.index, ok: false, error: '该镜还没有提示词，请先在「画面提示词」生成' });
          continue;
        }
        if (force) { shot.images = []; shot.imagePrompts = []; }
        if (!Array.isArray(shot.images)) shot.images = [];
        if (!Array.isArray(shot.imagePrompts)) shot.imagePrompts = [];
        const have = shotImagesOf(shot);
        const need = count - have.length;
        if (need <= 0) { skipped++; continue; }

        let planned = imageprompts.buildImagePrompts(p, shot, { count: Math.max(count, have.length + need) });
        if (!planned.length) planned = [{ label: '默认机位', prompt, negative: '' }];

        let done = 0;
        const errors = [];
        for (let k = 0; k < need; k++) {
          const seq = have.length + k;
          const variant = planned[seq % planned.length];
          const fullPrompt = variant.prompt;
          let tries = 0;
          try {
            const { refImages, seed } = refsAndSeed(p, shot);
            const buf = await withRetry(async () => {
              tries++;
              // 单张图给 100 秒预算：接口正常时 30–60 秒出图，
              // 卡住的请求要尽快失败重试，否则 180s×3 次会把整批拖死（客户端也会先超时断开）
              return ai.generateImage(cfg, fullPrompt, { refImages, seed: (seed || 0) + 101 * seq, timeout: 100000 });
            }, { retries: Math.min(Number(payload.retries) || 1, 3) });
            const dest = path.join(ws.images, `shot_${String(shot.index).padStart(3, '0')}_ai_${Date.now().toString(36)}_${seq + 1}.png`);
            await fsp.writeFile(dest, buf);
            shot.images.push(dest);
            shot.imagePrompts.push({ file: dest, label: variant.label, prompt: fullPrompt });
            if (!shot.image || !fs.existsSync(shot.image)) {
              shot.image = dest;
              shot.placeholder = false;
            }
            shot.attempts = (Number(shot.attempts) || 0) + tries;
            shot.adopted = (Number(shot.adopted) || 0) + 1;
            done++;
            newTotal++;
          } catch (e) {
            shot.attempts = (Number(shot.attempts) || 0) + tries;
            errors.push(e.message);
          }
        }
        results.push({
          index: shot.index, ok: done > 0, count: done, total: shot.images.length,
          path: shot.image, errors: errors.slice(0, 2),
          prompts: planned.map((v) => v.label),
        });
        /* 局部写盘：只落该镜字段，避免长任务整份快照覆盖其他并发任务的修改 */
        await store.updateShot(id, shot.index, {
          images: shot.images, imagePrompts: shot.imagePrompts, image: shot.image,
          placeholder: !!shot.placeholder, attempts: shot.attempts, adopted: shot.adopted,
          lipVideo: '',   // 换图后基于旧图的口型视频已失效，避免成片串旧画面
        });
      }
      const okShots = results.filter((r) => r.ok).length;
      return sendJson(res, {
        ok: true,
        project: p,
        results,
        count,
        skipped,
        summary: `新增 ${newTotal} 张，覆盖 ${okShots} 镜（每镜目标 ${count} 张）${skipped ? `，已够数跳过 ${skipped} 镜` : ''}`,
      });
    }

    if (sub === 'preview-images' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const base = SETTINGS.image || {};
      if (!imageReady(base)) {
        return sendError(res, '图片生成未启用：请到「能力接入」配置云端图片接口，或启用本地 ComfyUI');
      }
      const ws = store.projectWorkspace(id);
      if (ensureShots(p)) await saveProject(p);
      const cfg = imageChannel(previewCfg(base, p.style || {}));
      const force = payload.force === true;
      const targets = payload.shots?.length
        ? p.shots.filter((s) => payload.shots.includes(s.index) && (force || !s.draftImage))
        : p.shots.filter((s) => force || !s.draftImage);
      if (!targets.length) return sendError(res, '没有需要预演的镜头（都有预演图了，勾选重新生成可覆盖）');
      if (ensurePrompts(p)) await saveProject(p);

      const results = [];
      for (const shot of targets) {
        const prompt = (shot.promptEn || '').trim();
        if (!prompt) {
          results.push({ index: shot.index, ok: false, error: '该镜还没有提示词' });
          continue;
        }
        let tries = 0;
        try {
          const { refImages, seed } = refsAndSeed(p, shot);
          const buf = await withRetry(async () => {
            tries++;
            return ai.generateImage(cfg, prompt, { refImages, seed });
          }, { retries: Math.min(Number(payload.retries) || 1, 3) });
          const dest = path.join(ws.images, `shot_${String(shot.index).padStart(3, '0')}_draft_${Date.now().toString(36)}.png`);
          await fsp.writeFile(dest, buf);
          shot.draftImage = dest;
          shot.attempts = (Number(shot.attempts) || 0) + tries;
          results.push({ index: shot.index, ok: true, path: dest, bytes: buf.length, size: cfg.size, tries });
          await saveProject(p);
        } catch (e) {
          shot.attempts = (Number(shot.attempts) || 0) + tries;
          results.push({ index: shot.index, ok: false, error: e.message, tries });
          await saveProject(p);
        }
      }
      const okCount = results.filter((r) => r.ok).length;
      return sendJson(res, {
        ok: true, project: p, results, previewSize: cfg.size,
        summary: `预演成功 ${okCount} / ${results.length} 张`,
      });
    }

    if (sub === 'promote-images' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const cfg = imageChannel(SETTINGS.image);
      if (!imageReady()) {
        return sendError(res, '图片生成未启用：请到「能力接入」配置云端图片接口，或启用本地 ComfyUI');
      }
      const ws = store.projectWorkspace(id);
      const force = payload.force === true;
      const picked = Array.isArray(payload.shots) && payload.shots.length
        ? p.shots.filter((s) => payload.shots.includes(s.index) && (force || !(s.image && fs.existsSync(s.image))))
        : p.shots.filter((s) => s.draftImage && !s.image);
      if (!picked.length) return sendError(res, '没有可晋级的预演镜头：先勾选，或先生成预演');
      const results = [];
      for (const shot of picked) {
        if (!shot.draftImage || !fs.existsSync(shot.draftImage)) {
          results.push({ index: shot.index, ok: false, error: '该镜还没有预演图' });
          continue;
        }
        let tries = 0;
        try {
          const { refImages, seed } = refsAndSeed(p, shot);
          const buf = await withRetry(async () => {
            tries++;
            return ai.generateImage(cfg, (shot.promptEn || '').trim(), { refImages: [shot.draftImage, ...refImages].slice(0, 2), seed });
          }, { retries: Math.min(Number(payload.retries) || 1, 3) });
          const dest = path.join(ws.images, `shot_${String(shot.index).padStart(3, '0')}_final_${Date.now().toString(36)}.png`);
          await fsp.writeFile(dest, buf);
          shot.image = dest;
          shot.placeholder = false;
          if (!Array.isArray(shot.images)) shot.images = [];
          if (!shot.images.includes(dest)) shot.images.push(dest);
          shot.attempts = (Number(shot.attempts) || 0) + tries;
          shot.adopted = (Number(shot.adopted) || 0) + 1;
          results.push({ index: shot.index, ok: true, path: dest, bytes: buf.length, tries });
          await saveProject(p);
        } catch (e) {
          shot.attempts = (Number(shot.attempts) || 0) + tries;
          results.push({ index: shot.index, ok: false, error: e.message, tries });
          await saveProject(p);
        }
      }
      const okCount = results.filter((r) => r.ok).length;
      return sendJson(res, {
        ok: true, project: p, results,
        summary: `晋级成功 ${okCount} / ${results.length} 张`,
      });
    }

    if (sub === 'metrics' && method === 'GET') {
      const p = requireProject(id);
      return sendJson(res, { ok: true, metrics: pipe.metricsOf(p), gates: p.autopilot?.gates !== false });
    }

    if (sub === 'rhythm-check' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      return sendJson(res, { ok: true, check: pipe.rhythmCheck(payload.text ?? p.script?.raw) });
    }

    if (sub === 'prompts-cinematic' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      if (ensureShots(p)) await saveProject(p);
      const targets = payload.shots?.length
        ? p.shots.filter((s) => payload.shots.includes(s.index))
        : p.shots;
      if (!targets.length) return sendError(res, '没有可增强的分镜');
      if (ensurePrompts(p)) await saveProject(p);
      const write = payload.write !== false;
      const preview = [];
      for (const shot of targets) {
        const castList = castOf(p, shot);
        const scene = (p.scenes || []).find((s) => s.id === shot.sceneId)
          || (p.scenes || []).find((s) => s.name && String(shot.sceneZh || '').includes(s.name));
        const seed = cinematic.seedForShot(p, shot, castList);
        const built = cinematic.buildCinematicPrompt({
          shot, scene, cast: castList, style: p.style || {},
          cameraId: payload.camera || 'auto', seed,
        });
        if (write) {
          shot.promptBase = cinematic.stripCinematic(shot.promptBase || shot.promptEn || '');
          shot.promptEn = built.promptEn;
          shot.camera = built.cameraZh;
          shot.seed = built.seed;
        }
        preview.push({
          index: shot.index, camera: built.cameraZh, seed: built.seed,
          promptEn: built.promptEn.length > 320 ? built.promptEn.slice(0, 320) + '…' : built.promptEn,
        });
      }
      if (write) await saveProject(p);
      return sendJson(res, {
        ok: true, project: p, preview, written: write,
        summary: write ? `已增强 ${preview.length} 镜（运镜 + 电影感动作结构 + 种子继承）` : `预览 ${preview.length} 镜`,
      });
    }

    if (sub === 'strategy-hook' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const vars = payload.vars || { who: payload.who, enemy: payload.enemy };
      const built = strategy.composeOpening(p, {
        templateId: payload.templateId,
        beatId: payload.beatId,
        vars,
      });
      let inserted = false;
      if (payload.insert !== false) {
        const raw = String(p.script?.raw || '');
        if (!raw.startsWith(built.text)) {
          p.script = { ...(p.script || {}), raw: raw ? `${built.text}\n\n${raw}` : built.text };
          inserted = true;
        }
        p.idea = { ...(p.idea || {}), hook: built.hook.line, hookTemplateId: built.hook.id };
      }
      const project = inserted ? await saveProject(p) : p;
      return sendJson(res, { ok: true, project, ...built, inserted });
    }

    if (sub === 'strategy-aesthetic' && method === 'POST') {
      const p = requireProject(id);
      const { aestheticId } = parseJsonBody(body);
      const summary = strategy.applyAesthetic(p, aestheticId);
      const project = await saveProject(p);
      return sendJson(res, { ok: true, project, summary });
    }

    if (sub === 'strategy-ip' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const series = String(payload.series || '').trim();
      if (!series) return sendError(res, '请先填写系列名');
      const ids = Array.isArray(payload.ids) && payload.ids.length
        ? payload.ids
        : (payload.characterId ? [payload.characterId] : (p.characters || []).map((c) => c.id));
      const note = String(payload.ipNote ?? '').trim();
      let tagged = 0;
      let saved = 0;
      const errors = [];
      for (const c of p.characters || []) {
        if (!ids.includes(c.id)) continue;
        c.series = series;
        if (note) c.ipNote = note;
        tagged++;
        if (!c.refImage || !fs.existsSync(c.refImage)) {
          errors.push(`${c.name}：还没有设定图，只打了系列标签`);
          continue;
        }
        try {
          const item = store.addAsset({
            kind: 'character', name: c.name, aliases: c.aliases || [], file: c.refImage,
            project: p.id, series, ipId: c.ipId || '',
          });
          c.ipId = item.id;
          saved++;
        } catch (e) {
          errors.push(`${c.name}：${e.message}`);
        }
      }
      const project = await saveProject(p);
      return sendJson(res, {
        ok: true, project, tagged, saved, errors,
        items: store.loadAssetLibrary('character'),
      });
    }

    if (sub === 'generate-videos' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const cfg = SETTINGS.video || {};
      if (!cfg.enabled || !(cfg.apiKey || /libtv|liblib/i.test(String(cfg.provider || '') + String(cfg.baseUrl || '')))) {
        return sendError(res, '视频生成未启用：请到「能力接入」填写视频 API Key 并打开开关');
      }
      const ws = store.projectWorkspace(id);
      if (ensureShots(p)) await saveProject(p);
      const force = payload.force === true;
      const mode = payload.mode === 'auto' ? 'auto' : 'all';
      const picked = payload.shots?.length
        ? p.shots.filter((s) => payload.shots.includes(s.index))
        : p.shots;
      /* ===== 极速降本铁律：全片统一分级，只有 high_dynamic 才允许调用 Seedance ===== */
      const plan = tagRenderModes(p);
      await saveProject(p);            // 持久化 render_mode 与钳制后的 ≤3 秒时长
      const motion = new Map(picked.map((s) => [s.index, cinematic.assessMotion(s)]));
      let targets = picked.filter((s) => force || !(s.video && fs.existsSync(s.video)));
      const skippedByRenderMode = [];
      targets = targets.filter((s) => {
        const m = plan.modes.get(s.index);
        if (!m || m.mode === cinematic.RENDER_MODE.HIGH) return true;
        skippedByRenderMode.push({
          index: s.index, score: m.score, mode: m.mode,
          hasImage: !!(s.image && fs.existsSync(s.image)),
          hasVideo: !!(s.video && fs.existsSync(s.video)),
          label: m.mode === cinematic.RENDER_MODE.STATIC
            ? 'static_2D · video_prompt 为空，Agnes 首帧 + FFmpeg 镜头推拉（0 元）'
            : 'micro_video · 免费生图 + FFmpeg 微运镜（0 元）',
          reasons: m.reasons,
        });
        return false;
      });
      const skippedByMotion = skippedByRenderMode;   // 前端沿用该字段名展示
      const skipped = picked.length - targets.length;
      const renderPlan = renderPlanSummary(plan);
      const freePlan = {
        total: skippedByRenderMode.length,
        ready: skippedByRenderMode.filter((x) => x.hasImage).map((x) => x.index),
        needImages: skippedByRenderMode.filter((x) => !x.hasImage).map((x) => x.index),
        endpoint: `/api/projects/${id}/free-motion`,
        note: 'Agnes 首帧 + FFmpeg zoompan 镜头推拉，0 元；缺图镜可勾选「自动补图」',
      };
      if (!targets.length) {
        return sendJson(res, {
          ok: true, project: p, results: [], skipped, skippedByMotion,
          mode, renderPlan, freePlan, cost: 0,
          summary: skippedByMotion.length
            ? `成本分级路由：${skippedByMotion.length} 镜走免费通道（static_2D 空提示词 / micro_video 运镜），只有 high_dynamic 才调用付费接口；本次 0 元。${freePlan.ready.length} 镜已有首帧可一键免费运镜补齐${freePlan.needImages.length ? `，${freePlan.needImages.length} 镜待 Agnes 补图` : ''}`
            : '全部镜头都已有视频（勾选重新生成可覆盖）',
        });
      }
      if (ensurePrompts(p)) await saveProject(p);

      /* ===== 成本闸门：先报价确认，经用户确认后才产生费用 ===== */
      const ledger = cost.loadLedger(store.DATA_DIR);
      const est = cost.estimate(cfg, targets);
      const costStatus = cost.statusOf(cfg, ledger);
      if (!payload.confirm) {
        return sendJson(res, {
          ok: true, needConfirm: true,
          estimate: est, ledger: costStatus, skipped, skippedByMotion, mode, renderPlan, freePlan,
          message: `成本分级路由：全片 ${renderPlan.total} 镜 → static_2D ${renderPlan.counts.static_2D} 镜（0 元，video_prompt 为空）/ micro_video ${renderPlan.counts.micro_video} 镜（免费生图 + FFmpeg 运镜）/ high_dynamic ${renderPlan.counts.high_dynamic} 镜（配额 ${renderPlan.quota}，占 ${Math.round(renderPlan.ratio * 100)}%，单镜成片 ≤${renderPlan.capSeconds} 秒，低动态防崩坏 + 剪辑白闪）。本次选中范围内仅高燃镜 ${est.shots} 个，Seedance 平台最小出 4 秒/镜（落盘后裁到 ≤3 秒），按 API 实付 ${est.seconds} 秒 × ${est.unitPrice} 元/秒 = ${est.cost} 元；本月视频已花 ${costStatus.spent} 元 / 月度预算 ${costStatus.budget} 元。本次另有 ${freePlan.total} 镜走免费通道（已有首帧 ${freePlan.ready.length} 镜可一键运镜补齐，缺图 ${freePlan.needImages.length} 镜待 Agnes 生图）。确认后才会调用 Seedance 产生费用，取消则 0 元。`,
        });
      }
      if (est.cost + costStatus.spent > costStatus.budget + 0.001) {
        return sendError(res, `已按预算拦截：本次预计 ${est.cost} 元 + 本月已花 ${costStatus.spent} 元，将超出月度预算 ${costStatus.budget} 元。省钱方案：补齐静帧后用免费运镜成片（0 元），或到「能力接入 → 视频成本」调整预算。`);
      }

      const results = [];
      const premium = cfg.premium || {};
      const route = cfg.route || {};
      const premiumCfg = () => ({
        ...cfg,
        ...Object.fromEntries(Object.entries(premium)
          .filter(([k, v]) => k !== 'enabled' && v !== '' && v !== null && v !== undefined)),
      });
      const premiumReady = () => premium.enabled && !!(premium.apiKey || cfg.apiKey);
      const fallbackCfgs = (() => {
        const fb = cfg.fallback || {};
        if (!fb.enabled || !(fb.apiKey || /libtv|liblib/i.test(String(fb.provider || '') + String(fb.baseUrl || '')))) return [];
        const clean = Object.fromEntries(Object.entries(fb).filter(([k, v]) => k !== 'enabled' && v !== '' && v !== null && v !== undefined));
        return [{ ...cfg, ...clean }];
      })();
      const cfgForShot = (shot) => {
        if (!premiumReady() || !pipe.isKeyShot(shot, route)) return { useCfg: cfg, tier: 'standard' };
        return { useCfg: premiumCfg(), tier: 'premium' };
      };
      for (const shot of targets) {
        const castList = castOf(p, shot);
        const sceneRef = (p.scenes || []).find((s) => s.id === shot.sceneId)
          || (p.scenes || []).find((s) => (s.name || '').includes(shot.sceneZh || ''));
        const cameraId = shot.cameraId || (shot.camera && cinematic.CAMERA_MOVES.find((c) => c.name === shot.camera)?.id) || 'auto';
        const vPrompt = cinematic.buildVideoPrompt({
          project: p, shot, cast: castList, scene: sceneRef, style: p.style,
          cameraId, provider: cfg.provider || '',
        });
        const zhModel = /agnes|wan|seedance|qwen|通义|即梦|可灵/i.test(String(cfg.provider || '') + String(cfg.model || ''));
        const videoPromptMain = zhModel ? vPrompt.zhPrompt : vPrompt.promptEn;
        const videoNegative = zhModel ? vPrompt.zhNegative : vPrompt.negativeEn;
        const prompt = videoPromptMain + `。【重要约束】禁止：${videoNegative}`;
        shot.videoPrompt = videoPromptMain;
        shot.videoNegative = videoNegative;
        shot.videoCamera = vPrompt.cameraEn;
        shot.videoModeNote = vPrompt.note || '';
        const { useCfg, tier } = cfgForShot(shot);
        /* Seedance 平台最小 4 秒；分镜时长已钳到 ≤3 秒，成片按分镜时长裁剪，成本按 API 实付 4 秒记 */
        const sec = Math.max(4, Math.min(15, Math.round(Number(shot.duration) || useCfg.seconds || 5)));
        const shotCost = () => +(sec * cost.unitPriceOf(useCfg)).toFixed(3);
        const gen = (c, extra = {}) => ai.generateVideoChain(c, prompt, {
          seconds: sec,
          size: c.size,
          aspectRatio: c.aspectRatio,
          firstFrame: shot.image && fs.existsSync(shot.image) ? shot.image : undefined,
          refImages: c.multiRef ? (shot.images || []).filter((f) => f && fs.existsSync(f)) : [],
          fallbacks: tier === 'premium' ? [] : fallbackCfgs,
          onFallback: ({ from, to, error }) => {
            console.warn(`[视频降级] 第 ${shot.index} 镜 ${from}失败：${error.message} → 切到 ${to}`);
          },
          ...extra,
        });
        try {
          const buf = await gen(useCfg, tier === 'standard' && premiumReady() ? { queueRetries: 1 } : {});
          const dest = path.join(ws.videos, `shot_${String(shot.index).padStart(3, '0')}_ai_${Date.now().toString(36)}.mp4`);
          await fsp.writeFile(dest, buf);
          /* 铁律 3：high_dynamic 单镜 ≤3 秒。Seedance 平台最小出 4 秒，落盘后裁到分镜时长；
             成本仍按 API 实付秒数（sec）记账，不因裁剪少记。 */
          let finalFile = dest;
          let trimmedTo = 0;
          try {
            const t = await trimVideoToShot(dest, shot, p);
            finalFile = t.file;
            trimmedTo = t.trimmed ? t.seconds : 0;
          } catch (e) {
            console.warn(`[裁剪] 第 ${shot.index} 镜裁剪失败，保留原素材：${e.message}`);
          }
          shot.video = finalFile;
          shot.videoTier = tier;
          shot.videoFree = false;
          shot.videoSource = 'seedance';
          shot.videoTrimmedTo = trimmedTo;
          results.push({ index: shot.index, ok: true, path: finalFile, bytes: buf.length, tier, seconds: sec, cost: shotCost(), trimmedTo, renderMode: cinematic.RENDER_MODE.HIGH });
          await store.updateShot(id, shot.index, {
            video: shot.video, videoTier: shot.videoTier, videoFree: false, videoSource: 'seedance',
            videoTrimmedTo: trimmedTo, videoPrompt: shot.videoPrompt, videoNegative: shot.videoNegative,
            videoCamera: shot.videoCamera, videoModeNote: shot.videoModeNote,
          });
        } catch (e) {
          const queueFull = /队列已满|queue is full|video_queue_full|限流|429|503|请求太频繁|too many|额度|quota|超时|timeout|ECONNRESET|socket hang up/i.test(e.message);
          if (tier === 'standard' && queueFull && premiumReady()) {
            try {
              const buf = await gen(premiumCfg());
              const dest = path.join(ws.videos, `shot_${String(shot.index).padStart(3, '0')}_fb_${Date.now().toString(36)}.mp4`);
              await fsp.writeFile(dest, buf);
              let fbFile = dest;
              let fbTrimmed = 0;
              try {
                const t = await trimVideoToShot(dest, shot, p);
                fbFile = t.file;
                fbTrimmed = t.trimmed ? t.seconds : 0;
              } catch (e) {
                console.warn(`[裁剪] 第 ${shot.index} 镜（付费补位）裁剪失败：${e.message}`);
              }
              shot.video = fbFile;
              shot.videoTier = 'premium-fallback';
              shot.videoFree = false;
              shot.videoSource = 'seedance';
              shot.videoTrimmedTo = fbTrimmed;
              results.push({ index: shot.index, ok: true, path: fbFile, bytes: buf.length, tier: 'premium-fallback', seconds: sec, cost: shotCost(), trimmedTo: fbTrimmed, renderMode: cinematic.RENDER_MODE.HIGH, note: '免费队列已满，付费补位' });
              await store.updateShot(id, shot.index, {
                video: shot.video, videoTier: 'premium-fallback', videoFree: false, videoSource: 'seedance',
                videoTrimmedTo: fbTrimmed, videoPrompt: shot.videoPrompt, videoNegative: shot.videoNegative,
                videoCamera: shot.videoCamera, videoModeNote: shot.videoModeNote,
              });
            } catch (e2) {
              results.push({ index: shot.index, ok: false, error: `免费队列已满，付费补位也失败：${e2.message}`, tier });
            }
          } else {
            results.push({ index: shot.index, ok: false, error: e.message, tier });
          }
        }
      }
      const okCount = results.filter((r) => r.ok).length;
      /* 记账：只记成功生成的实际费用 */
      const okResults = results.filter((r) => r.ok);
      const spentCost = +okResults.reduce((n, r) => n + (r.cost || 0), 0).toFixed(2);
      const spentSecs = okResults.reduce((n, r) => n + (r.seconds || 0), 0);
      const ledgerAfter = spentCost > 0
        ? cost.recordSpend(store.DATA_DIR, {
            projectId: id, projectName: p.name, shots: okResults.map((r) => r.index),
            seconds: spentSecs, cost: spentCost, model: cfg.model,
          })
        : ledger;
      return sendJson(res, {
        ok: true,
        project: p,
        results,
        skipped,
        skippedByMotion,
        mode,
        renderPlan, freePlan,
        cost: spentCost,
        motion: [...motion.entries()].map(([index, m]) => ({ index, ...m })),
        ledger: cost.statusOf(cfg, ledgerAfter),
        summary: `成本分级路由：付费通道成功 ${okCount} / ${results.length} 段（仅 high_dynamic，单镜 ≤${renderPlan.capSeconds} 秒）${skippedByMotion.length ? `；${skippedByMotion.length} 镜走免费通道（Agnes 首帧 + FFmpeg 运镜，0 元）` : ''}${skipped - skippedByMotion.length > 0 ? `，跳过已有 ${skipped - skippedByMotion.length} 段` : ''}${spentCost > 0 ? `；本次花费 ${spentCost} 元，本月合计 ${ledgerAfter.spent} 元 / 预算 ${ledgerAfter.budget || costStatus.budget} 元` : ''}`,
      });
    }

    /* ===== 极速降本：免费通道 —— Agnes 首帧 + FFmpeg 缩放动画，全程不请求 Seedance ===== */
    if (sub === 'free-motion' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const ws = store.projectWorkspace(id);
      if (ensureShots(p)) await saveProject(p);
      if (ensurePrompts(p)) await saveProject(p);
      const plan = tagRenderModes(p);
      await saveProject(p);
      const wanted = payload.shots?.length
        ? p.shots.filter((s) => payload.shots.includes(s.index))
        : p.shots;
      const force = payload.force === true;
      const autoImage = payload.autoImage === true;
      const results = [];
      const needImages = [];
      let freeClips = 0;

      for (const shot of wanted) {
        const m = plan.modes.get(shot.index);
        if (m && m.mode === cinematic.RENDER_MODE.HIGH) {
          results.push({ index: shot.index, ok: false, skipped: true, reason: 'high_dynamic 高燃镜归 Seedance 付费通道，免费运镜不覆盖' });
          continue;
        }
        if (!force && shot.video && fs.existsSync(shot.video) && !shot.videoFree) {
          results.push({ index: shot.index, ok: true, skipped: true, reason: '已挂接付费/人工视频，保留' });
          continue;
        }
        if (!force && shot.videoFree && shot.video && fs.existsSync(shot.video)) {
          results.push({ index: shot.index, ok: true, skipped: true, reason: '已有免费运镜片段' });
          continue;
        }
        let hasImage = shot.image && fs.existsSync(shot.image);
        if (!hasImage && autoImage) {
          try {
            await selfCall(`/api/projects/${id}/generate-images`, 'POST', { shots: [shot.index], count: 1 });
            const fresh = requireProject(id);
            const fshot = (fresh.shots || []).find((x) => x.index === shot.index);
            if (fshot) { shot.image = fshot.image; shot.images = fshot.images; }
            hasImage = shot.image && fs.existsSync(shot.image);
          } catch (e) {
            results.push({ index: shot.index, ok: false, error: 'Agnes 补图失败：' + e.message });
            continue;
          }
        }
        if (!hasImage) {
          needImages.push(shot.index);
          results.push({ index: shot.index, ok: false, needImage: true, reason: '缺首帧图；勾选「自动补图」可用 Agnes 免费生图后再运镜' });
          continue;
        }
        try {
          const out = await buildFreeMotionClip(shot, p, ws);
          shot.video = out;
          shot.videoFree = true;
          shot.videoSource = 'ffmpeg_ken_burns';
          shot.videoTier = 'free';
          shot.videoModeNote = `${shot.render_mode || 'static_2D'}：Agnes 首帧 + FFmpeg 镜头推拉（zoompan），0 元，未请求付费接口`;
          freeClips++;
          results.push({ index: shot.index, ok: true, free: true, path: out, mode: shot.render_mode, motion: shot.motion || 'zoomIn' });
          await store.updateShot(id, shot.index, {
            video: shot.video, videoFree: true, videoSource: 'ffmpeg_ken_burns', videoTier: 'free',
            videoModeNote: shot.videoModeNote,
          });
        } catch (e) {
          results.push({ index: shot.index, ok: false, error: e.message });
        }
      }
      return sendJson(res, {
        ok: true, project: p, results, freeClips, needImages,
        renderPlan: renderPlanSummary(plan), cost: 0,
        summary: `成本分级路由：本地 FFmpeg 生成 ${freeClips} 段免费运镜片段（0 元，未请求任何付费视频接口）${needImages.length ? `；${needImages.length} 镜缺首帧（第 ${needImages.join('、')} 镜），可勾选「自动补图」用 Agnes 免费生图` : ''}。`,
      });
    }

    if (sub === 'motion-assess' && method === 'GET') {
      const p = requireProject(id);
      const plan = cinematic.planRenderModes(p.shots || []);
      const renderPlan = renderPlanSummary(plan);
      const shots = (p.shots || []).map((s) => {
        const m = plan.modes.get(s.index) || {};
        return {
          index: s.index,
          hasVideo: !!(s.video && fs.existsSync(s.video)),
          hasImage: !!(s.image && fs.existsSync(s.image)),
          videoFree: !!s.videoFree,
          render_mode: m.mode || '',
          renderScore: m.score || 0,
          renderReasons: m.reasons || [],
          downgraded: !!m.downgraded,
          cappedDuration: m.cappedDuration || null,
          ...cinematic.assessMotion(s),
        };
      });
      const totalSec = (p.shots || []).reduce((n, s) => n + (Number(s.duration) || 0), 0);
      const paidShots = renderPlan.counts.high_dynamic;
      const paidSec = (p.shots || []).filter((s) => plan.modes.get(s.index)?.mode === cinematic.RENDER_MODE.HIGH)
        .reduce((n, s) => n + Math.max(4, Math.round(Number(s.duration) || 4)), 0);  // API 最小 4 秒，成片裁到 ≤3 秒
      return sendJson(res, {
        ok: true,
        shots,
        renderPlan,
        summary: {
          totalShots: shots.length,
          needVideo: paidShots,
          saveShots: shots.length - paidShots,
          totalSeconds: Math.round(totalSec),
          videoSeconds: Math.round(paidSec),
          estimatedCost: Math.round(paidSec * 0.5 * 10) / 10,
          renderModes: renderPlan.counts,
          quota: renderPlan.quota,
          capSeconds: renderPlan.capSeconds,
          downgradedIndices: renderPlan.downgradedIndices,
        },
      });
    }

    if (sub === 'storyboard' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      if (ensureShots(p)) await saveProject(p);
      const useAI = payload.ai !== false && !!(SETTINGS.llm?.apiKey);
      const sb = useAI
        ? await storyboard.buildWithLLM(p, SETTINGS.llm)
        : storyboard.buildRuleBased(p);
      const out = storyboard.writeStoryboard(p, store.projectWorkspace(id).output, sb);
      return sendJson(res, {
        ok: true,
        mode: useAI ? 'ai' : 'rule',
        storyboard: sb,
        jsonFile: out.jsonFile,
        anchorFile: out.anchorFile,
        anchors: out.anchors.map((a) => ({ tag: a.tag, name: a.name })),
        summary: `${sb.scenes.length} 段分镜提示词已生成（${useAI ? '大模型按导演规范改写' : '规则编译'}）`,
      });
    }

    if (sub === 'director-prompt' && method === 'GET') {
      return sendJson(res, {
        ok: true,
        system: director.systemPrompt(),
        hitSystem: director.hitSystemPrompt(),
        qualitySuffix: director.QUALITY_SUFFIX,
        hitQualityTerms: director.HIT_QUALITY_TERMS,
        physioMicro: director.PHYSIO_MICRO,
      });
    }

    if (sub === 'director-generate' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      if (ensureShots(p)) await saveProject(p);
      const text = String(payload.text ?? p.script?.raw ?? '').trim();
      if (!text) return sendError(res, '没有可拆解的小说正文');
      const useAI = payload.ai !== false && !!(SETTINGS.llm?.apiKey);
      const hit = payload.mode === 'hit';
      const base = hit ? director.buildOfflineHit(p, { text }) : director.buildOffline(p, { text });
      const data = useAI
        ? await (hit
            ? director.refineHitWithLLM(p, SETTINGS.llm, base, { text, targetShots: payload.shots })
            : director.refineWithLLM(p, SETTINGS.llm, base, { text }))
        : base;
      const out = hit
        ? director.writeHitPackage(p, store.projectWorkspace(id).output, data)
        : director.writeDirectorPackage(p, store.projectWorkspace(id).output, data);
      const audit = hit ? director.hitAudit(data) : undefined;
      return sendJson(res, {
        ok: true,
        mode: useAI ? 'ai' : 'rule',
        preset: hit ? 'hit' : 'standard',
        data,
        audit,
        jsonFile: out.jsonFile,
        promptFile: out.promptFile,
        summary: hit
          ? `${data.storyboards.length} 个爆款分镜已生成（${useAI ? '大模型改写' : '规则编译'}），共 ${audit.totalSeconds}s${
              audit.ok ? ' · 自检通过' : ' · 自检待优化'
            }${data.warn ? ' · ' + data.warn : ''}`
          : `${data.storyboards.length} 个镜头已按导演规范生成（${useAI ? '大模型改写' : '规则编译'}${
              data.warn ? ' · ' + data.warn : ''
            }）`,
      });
    }

    if (sub === 'director-apply' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const data = payload.data || payload.storyboard;
      if (!data || !Array.isArray(data.storyboards)) return sendError(res, '缺少分镜数据');
      const r = payload.mode === 'hit'
        ? director.applyHitToProject(p, data, { startIndex: payload.startIndex })
        : director.applyToProject(p, data);
      await saveProject(p);
      return sendJson(res, {
        ok: true,
        ...r,
        project: p,
        summary: `已将 ${r.applied}/${r.total} 个镜头的画面/视频/音效写入项目`,
      });
    }

    if (sub === 'script-json' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      if (ensureShots(p)) await saveProject(p);
      const useAI = payload.ai === true && !!(SETTINGS.llm?.apiKey);
      const base = scriptjson.buildCanonical(p);
      const data = useAI ? await scriptjson.refineWithLLM(p, SETTINGS.llm, base) : base;
      const table = scriptjson.buildTable(p, data);
      const out = scriptjson.writeScriptPackage(p, store.projectWorkspace(id).output, data, table);
      return sendJson(res, {
        ok: true,
        mode: useAI ? 'ai' : 'rule',
        scriptJson: data,
        table,
        jsonFile: out.jsonFile,
        csvFile: out.csvFile,
        summary: `${table.length} 镜三层脚本已生成（${useAI ? '大模型润色' : '规则编译'}）`,
      });
    }

    if (sub === 'tts' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const t = SETTINGS.tts;
      const edgeMode = String(t.provider || '').toLowerCase() === 'edge';
      if (!t.enabled || (!t.apiKey && !edgeMode)) return sendError(res, '语音合成未启用：请到「能力接入」填写 API Key 并打开开关（Edge 免费朗读只需选 edge 协议）');
      const ws = store.projectWorkspace(id);
      if (ensureShots(p)) await saveProject(p);
      const targets = payload.shots?.length ? payload.shots : p.shots.map((s) => s.index);

      const validVoice = (v) => {
        const s = String(v || '').trim();
        if (!s) return '';
        return /Neural$/i.test(s) === edgeMode ? s : '';
      };
      const chars = p.characters || [];
      const narratorVoice = validVoice(t.voice);
      const protagonist = (chars.find((c) => /主角|女主|男主/.test(c.role || '')) || chars[0] || {}).name || '';
      const matchChar = (name) => {
        if (!name) return null;
        const exact = chars.find((c) => c.id === name || c.name === name || (c.aliases || []).includes(name));
        if (exact) return exact;
        return chars.find((c) => {
          const names = [c.name, ...(c.aliases || [])].filter(Boolean);
          return names.some((n) => n.includes(name) || name.includes(n));
        }) || null;
      };
      const speakerParam = (name) => {
        const hit = matchChar(name);
        return { voice: validVoice(hit?.voice), speed: Number(hit?.voiceSpeed) || 0 };
      };
      const voiceOfShot = (shot) => {
        const hay = `${shot.text || ''} ${shot.narration || ''}`;
        for (const c of chars) {
          const names = [c.name, ...(c.aliases || [])].filter(Boolean);
          if (names.some((n) => hay.includes(n)) && validVoice(c.voice)) return validVoice(c.voice);
        }
        return '';
      };

      const results = [];
      const wantAmbience = payload.ambience !== false;
      for (const idx of targets) {
        const shot = p.shots.find((s) => s.index === idx);
        if (!shot) continue;
        const raw = (shot.text || shot.narration || '').trim();
        if (!raw) continue;
        try {
          const lines = dialogue.parseDialogue(raw, chars, { defaultSpeaker: protagonist });
          shot.lines = lines;
          const spoken = lines.some((l) => l.kind === 'dialogue');
          const usedVoices = [];
          let dest = '';
          const instruction = (t.instruction || '').trim()
            || (shot.emotion ? `请用${shot.emotion}的语气朗读` : '');

          if (spoken && lines.length > 1) {
            const lineDir = path.join(ws.audio, 'lines');
            fs.mkdirSync(lineDir, { recursive: true });
            const tracks = [];
            for (let i = 0; i < lines.length; i++) {
              const line = lines[i];
              const sp = speakerParam(line.speaker);
              const voice = sp.voice || narratorVoice;
              const buf = await ai.synthesizeSpeech(t, line.text.slice(0, 300), {
                ...(voice ? { voice } : {}),
                ...(sp.speed ? { speed: sp.speed } : {}),
                ...(instruction ? { instruction } : {}),
              });
              const f = path.join(lineDir, `shot_${String(idx).padStart(3, '0')}_${i + 1}.mp3`);
              await fsp.writeFile(f, buf);
              line.audio = f;
              line.voice = voice || t.voice || '';
              if (line.voice && !usedVoices.includes(line.voice)) usedVoices.push(line.voice);
              tracks.push(f);
            }
            dest = path.join(ws.audio, `shot_${String(idx).padStart(3, '0')}.mp3`);
            await dialogue.mergeTracks(SETTINGS.ffmpegPath, tracks, dest);
          } else {
            const sp = speakerParam(shot.speaker);
            const voice = sp.voice || voiceOfShot(shot) || narratorVoice;
            const buf = await ai.synthesizeSpeech(t, raw.slice(0, 800), {
              ...(voice ? { voice } : {}),
              ...(sp.speed ? { speed: sp.speed } : {}),
              ...(instruction ? { instruction } : {}),
            });
            const ext = String(t.format || 'mp3').toLowerCase() === 'wav' ? 'wav' : 'mp3';
            dest = path.join(ws.audio, `shot_${String(idx).padStart(3, '0')}.${ext}`);
            await fsp.writeFile(dest, buf);
            if (voice) usedVoices.push(voice);
          }
          shot.audio = dest;
          const d = await tools.probeDuration(dest);
          if (d > 0) shot.duration = Math.round((d + 0.25) * 10) / 10;
          if (spoken) shot.speaker = dialogue.dialogueSpeakers(lines)[0] || shot.speaker;

          let ambient = '';
          if (wantAmbience && !(shot.sfx && fs.existsSync(shot.sfx))) {
            try {
              ambient = await ambience.ensureAmbience(shot, { ffmpeg: SETTINGS.ffmpegPath, dir: ws.audio });
              shot.sfx = ambient;
            } catch { /* 环境音失败不影响配音主流程 */ }
          }
          let events = [];
          try {
            const ev = await sfx.augmentShot(shot, { ffmpeg: SETTINGS.ffmpegPath, dir: ws.audio });
            if (ev.ok) events = ev.events;
          } catch { /* 点状音效失败不影响主流程 */ }
          results.push({
            index: idx, ok: true, path: dest,
            voice: usedVoices.join('、') || t.voice || '',
            lines: lines.length, speakers: dialogue.dialogueSpeakers(lines),
            ambient: ambient ? path.basename(ambient) : '',
            events,
          });
        } catch (e) {
          results.push({ index: idx, ok: false, error: e.message });
        }
      }
      await saveProject(p);
      return sendJson(res, { ok: true, project: p, results });
    }

    if (sub === 'lipsync' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const st = lipsync.detect();
      if (!st.ok) {
        return sendError(res, '口型模型未就绪：' + JSON.stringify(st), 503);
      }
      const ws = store.projectWorkspace(id);
      const want = Array.isArray(payload.shots) && payload.shots.length ? payload.shots : null;
      const list = p.shots.filter((s) => (want ? want.includes(s.index) : !!s.audio));
      const results = [];
      for (const shot of list) {
        const r = await lipsync.lipsyncShot(shot, {
          ffmpeg: SETTINGS.ffmpegPath, dir: ws.videos,
        });
        if (r.ok) shot.lipVideo = r.file;
        results.push({ index: shot.index, ok: r.ok, error: r.error || '' });
      }
      saveProject(p);
      return sendJson(res, {
        ok: true, results,
        summary: `口型完成 ${results.filter((r) => r.ok).length}/${results.length} 镜`,
      });
    }

    if (sub === 'qc' && (method === 'GET' || method === 'POST')) {
      const p = requireProject(id);
      return sendJson(res, qc.inspect(p));
    }

    if (sub === 'auto-sfx' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const force = payload.force === true;
      const targets = payload.shots?.length
        ? p.shots.filter((s) => payload.shots.includes(s.index))
        : p.shots;
      const results = [];
      for (const shot of targets) {
        if (shot.sfx && fs.existsSync(shot.sfx) && !shot.sfxAuto && !force) {
          results.push({ index: shot.index, ok: true, skipped: true, preset: shot.sfxPreset || '手动音效' });
          continue;
        }
        try {
          const f = await ambience.ensureAmbience(shot, { ffmpeg: SETTINGS.ffmpegPath, dir: store.projectWorkspace(id).audio, force });
          shot.sfx = f;
          results.push({ index: shot.index, ok: true, preset: shot.sfxPreset || '', path: f });
        } catch (e) {
          results.push({ index: shot.index, ok: false, error: e.message });
        }
      }
      await saveProject(p);
      const okCount = results.filter((r) => r.ok).length;
      return sendJson(res, { ok: true, project: p, results, summary: `环境音 ${okCount} / ${results.length} 镜` });
    }

    if (sub === 'assign-voices' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      if (payload.force === true) for (const c of p.characters || []) c.voice = '';
      cast.assignVoices(p.characters || []);
      await saveProject(p);
      return sendJson(res, { ok: true, project: p });
    }

    if (sub === 'export' && method === 'GET') {
      const p = requireProject(id);
      const type = q.get('type') || 'prompts';
      let content = '';
      let ext = 'txt';
      if (type === 'prompts') content = pipe.toPromptList(p.shots);
      else if (type === 'csv' || type === 'tsv') { content = pipe.toTsv(p.shots); ext = 'tsv'; }
      else if (type === 'srt') { content = pipe.toSrt(p.shots); ext = 'srt'; }
      else if (type === 'json') { content = JSON.stringify(p, null, 2); ext = 'json'; }
      const ws = store.projectWorkspace(id);
      const file = path.join(ws.root, `${p.name.replace(/[\\/:*?"<>|]/g, '_')}.${ext}`);
      await fsp.writeFile(file, '\uFEFF' + content, 'utf8');
      return sendJson(res, { ok: true, file, content });
    }

    if (sub === 'publish' && method === 'GET') {
      const p = requireProject(id);
      const health = await tools.probeHealth();
      const copy = publish.buildPublishCopy(p);
      const fileName = p.publish?.fileName || publish.buildFileName(p, { ext: 'mp4', suffix: p.output?.suffix ?? '' });
      return sendJson(res, {
        ok: true,
        copy,
        fileName,
        readiness: publish.readinessCheck(p, SETTINGS, { tools: health }),
        cost: publish.estimateCost(p),
        video: latestVideo(p, SETTINGS),
        suffix: p.output?.suffix ?? '',
      });
    }

    if (sub === 'bundle' && method === 'POST') {
      const p = requireProject(id);
      const payload = parseJsonBody(body);
      const r = await bundleMaterials(p, SETTINGS, payload);
      return sendJson(res, { ok: true, ...r });
    }
  }

  if (clean === '/api/open' && method === 'POST') {
    const { path: target } = parseJsonBody(body);
    if (!target) return sendError(res, '缺少路径');
    const dir = fs.statSync(target, { throwIfNoEntry: false })?.isDirectory() ? target : path.dirname(target);
    tools.run('explorer.exe', [dir], { timeout: 10000 }).catch(() => {});
    return sendJson(res, { ok: true, dir });
  }

  if (clean === '/api/apikeys' && method === 'GET') {
    return sendJson(res, { ok: true, ...apikeys.listKeys(), usage: apikeys.usageSummary() });
  }
  if (clean === '/api/apikeys' && method === 'POST') {
    if (!apikeys.isLocal(req)) return sendError(res, '仅允许本机创建 Key', 403);
    const payload = parseJsonBody(body);
    const r = apikeys.createKey({ name: payload.name, limit: payload.limit, plan: payload.plan });
    return sendJson(res, r, 201);
  }
  const keyItem = /^\/api\/apikeys\/([\w-]+)$/.exec(clean);
  if (keyItem && (method === 'PATCH' || method === 'DELETE')) {
    if (!apikeys.isLocal(req)) return sendError(res, '仅允许本机操作 Key', 403);
    const payload = parseJsonBody(body);
    const r = apikeys.revokeKey(keyItem[1], method === 'DELETE' ? false : payload.enabled);
    return sendJson(res, r, r.ok ? 200 : 404);
  }
  if (clean === '/api/apikeys/config' && method === 'PUT') {
    if (!apikeys.isLocal(req)) return sendError(res, '仅允许本机修改鉴权配置', 403);
    return sendJson(res, apikeys.setConfig(parseJsonBody(body)));
  }
  if (clean === '/api/usage' && method === 'GET') {
    return sendJson(res, { ok: true, ...apikeys.usageSummary() });
  }

  if (clean === '/api/skills' && method === 'GET') {
    return sendJson(res, { ok: true, manifest: skills.manifest() });
  }

  const skillRun = /^\/api\/skills\/([\w.-]+)\/run$/.exec(clean);
  if (skillRun && method === 'POST') {
    const payload = parseJsonBody(body);
    const projectId = payload.projectId || payload.params?.projectId;
    if (!projectId) return sendError(res, '缺少 projectId');
    const skillId = skillRun[1];
    const skill = skills.skillById(skillId);
    if (!skill) return sendError(res, '未知 SKILL：' + skillId, 404);
    const auth = apikeys.authorize(req, { units: skill.units || 1 });
    if (!auth.ok) return sendError(res, auth.error, auth.status);
    const idemKey = apikeys.idemKeyOf(req, payload);
    const cached = apikeys.idemGet(idemKey);
    if (cached) {
      return sendJson(res, { ...cached.payload, cached: true, charged: 0 });
    }
    const r = await skills.runSkill(skillId, projectId, payload.params || {}, {
      baseUrl: SELF_BASE, checkGates: payload.checkGates !== false,
    });
    const skipped = !!(r.data && r.data.skipped);
    if (r.ok && !skipped) {
      apikeys.commit(auth, { skill: skillId, projectId, units: skill.units || 1, idemKey });
      r.charged = auth.mode === 'key' ? (skill.units || 1) : 0;
    } else {
      r.charged = 0;
    }
    if (r.ok) apikeys.idemSet(idemKey, r);
    return sendJson(res, r, r.ok ? 200 : 422);
  }

  const chainRun = /^\/api\/skills\/chain\/([\w-]+)\/run$/.exec(clean);
  if (chainRun && method === 'POST') {
    const payload = parseJsonBody(body);
    const projectId = payload.projectId;
    if (!projectId) return sendError(res, '缺少 projectId');
    const chainName = chainRun[1];
    const list = skills.chainByName(chainName) || String(chainName).split(',').filter(Boolean);
    if (!list || !list.length) return sendError(res, '未知链：' + chainName, 404);
    const estUnits = list.reduce((s, id) => s + (skills.skillById(id)?.units || 1), 0);
    const auth = apikeys.authorize(req, { units: estUnits });
    if (!auth.ok) return sendError(res, auth.error, auth.status);
    const idemKey = apikeys.idemKeyOf(req, payload);
    const cached = apikeys.idemGet(idemKey);
    if (cached) return sendJson(res, { ...cached.payload, cached: true, charged: 0 });
    const r = await skills.runChain(chainName, projectId, payload.params || {}, {
      baseUrl: SELF_BASE, checkGates: payload.checkGates !== false,
    });
    let charged = 0;
    for (const step of r.steps) {
      if (!step.ok) continue;
      if (step.data && step.data.skipped) continue;
      const u = skills.skillById(step.skill)?.units || 1;
      apikeys.commit(auth, { skill: step.skill, projectId, units: u, idemKey, note: 'chain:' + chainName });
      charged += auth.mode === 'key' ? u : 0;
    }
    r.charged = charged;
    if (r.ok) apikeys.idemSet(idemKey, r);
    return sendJson(res, r, r.ok ? 200 : 207);
  }

  if (clean === '/api/render' && method === 'POST') {
    const payload = parseJsonBody(body);
    const p = requireProject(payload.projectId);
    /* payload.shots 可选：传镜号数组时只渲染指定镜头（片段试片），缺省渲染全片 */
    const job = await renderer.startRender(p, SETTINGS, { shots: Array.isArray(payload.shots) ? payload.shots : undefined });
    return sendJson(res, { ok: true, job: renderer.getJob(job.id) });
  }
  if (clean === '/api/jobs' && method === 'GET') return sendJson(res, { ok: true, jobs: renderer.listJobs() });
  if (clean === '/api/task-queue') {
    if (method === 'GET') return sendJson(res, { ok: true, jobs: taskQueue.list() });
    if (method === 'POST') {
      const payload = parseJsonBody(body);
      const project = requireProject(payload.projectId);
      const shots = (payload.shots?.length ? payload.shots : project.shots.map((s) => s.index));
      /* 批量入队也要先过成本确认：未带 confirm 时只报价 */
      const cfg = SETTINGS.video || {};
      const picked = project.shots.filter((s) => shots.includes(s.index));
      const est = cost.estimate(cfg, picked);
      const costStatus = cost.statusOf(cfg, cost.loadLedger(store.DATA_DIR));
      if (!payload.confirm) {
        return sendJson(res, {
          ok: true, needConfirm: true, estimate: est, ledger: costStatus,
          message: `批量任务拟生成 ${est.shots} 镜 ≈ ${est.seconds} 秒，预计 ${est.cost} 元；本月已花 ${costStatus.spent} 元 / 预算 ${costStatus.budget} 元。确认后入队执行。`,
        });
      }
      if (est.cost + costStatus.spent > costStatus.budget + 0.001) {
        return sendError(res, `已按预算拦截：本次预计 ${est.cost} 元 + 本月已花 ${costStatus.spent} 元，将超出月度预算 ${costStatus.budget} 元。`);
      }
      const job = taskQueue.add('video.batch', {
        projectId: project.id, shots, force: payload.force === true,
      }, { maxAttempts: 2, title: `生成视频 ${project.name || project.id}` });
      return sendJson(res, { ok: true, job });
    }
  }
  const tqm = /^\/api\/task-queue\/([\w-]+)$/.exec(clean);
  if (tqm) {
    const job = taskQueue.get(tqm[1]);
    if (!job) return sendError(res, '任务不存在', 404);
    if (method === 'GET') return sendJson(res, { ok: true, job });
    if (method === 'DELETE') {
      taskQueue.cancel(job.id);
      return sendJson(res, { ok: true, job: taskQueue.get(job.id) });
    }
  }
  const jm = /^\/api\/jobs\/([\w-]+)(?:\/([\w-]+))?$/.exec(clean);
  if (jm) {
    if (method === 'GET') {
      const j = renderer.getJob(jm[1]);
      if (!j) return sendError(res, '任务不存在', 404);
      return sendJson(res, { ok: true, job: renderer.getJob(jm[1]) });
    }
    if (jm[2] === 'cancel' && method === 'POST') {
      renderer.cancelJob(jm[1]);
      return sendJson(res, { ok: true });
    }
  }

  return sendError(res, `未实现的接口：${method} ${clean}`, 404);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = req.url || '/';
    if (!url.startsWith('/api/') && (req.method === 'GET' || req.method === 'HEAD')) {
      if (req.method === 'HEAD') { res.writeHead(200); return res.end(); }
      return serveStatic(req, res, url);
    }
    const ct = req.headers['content-type'] || '';
    const isUpload = ct.includes('multipart/form-data');
    const body = (req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE')
      ? await readBody(req, isUpload ? 200 * 1024 * 1024 : 32 * 1024 * 1024)
      : Buffer.alloc(0);
    await handleApi(req.method || 'GET', url, req, res, body, ct);
  } catch (e) {
    logCrash('request', e);
    if (!res.headersSent) {
      sendError(res, e.message || '服务器内部错误', e.status || 500);
    } else {
      try { res.end(); } catch { /* 已经断开就算了 */ }
    }
  }
});

import { spawn } from 'node:child_process';

function autoOpenBrowser(port) {
  // 默认不再自动弹浏览器（会打断当前工作窗口）。
  // 需要时显式设 AUTO_OPEN=1 才打开；平时直接在 WorkBuddy 右侧预览面板打开地址即可。
  if (process.env.AUTO_OPEN !== '1') return;
  if (process.env.NO_OPEN === '1' || process.platform !== 'win32') return;
  const url = `http://127.0.0.1:${port}`;
  try {
    const p = spawn('rundll32', ['url.dll,FileProtocolHandler', url], { stdio: 'ignore', detached: true });
    p.unref();
    console.log(`  已在默认浏览器中打开 ${url}`);
  } catch { /* 打不开也无妨，用户可手动访问 */ }
}

function listenWithFallback(preferred) {
  const tryPort = (port, attemptsLeft) => {
    server.removeAllListeners('error');
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE' && attemptsLeft > 0) {
        console.warn(`端口 ${port} 被占用，尝试 ${port + 1}`);
        setTimeout(() => tryPort(port + 1, attemptsLeft - 1), 60);
      } else {
        console.error('启动失败：', err.message);
        process.exit(1);
      }
    });
    server.listen(port, process.env.HOST || '127.0.0.1', () => {
      const real = server.address().port;
      SELF_BASE = `http://127.0.0.1:${real}`;
      try { fs.mkdirSync(store.DATA_DIR, { recursive: true }); } catch { /* ignore */ }
      fs.writeFileSync(path.join(store.DATA_DIR, 'server.port'), String(real), 'utf8');
      taskQueue.init().catch((e) => logCrash('taskQueue.init', e));
      console.log('');
      console.log('  AI 漫剧全流程  已启动');
      console.log(`  访问地址： http://127.0.0.1:${real}`);
      console.log('  停止服务： 在本窗口按 Ctrl + C');
      console.log('  （不自动弹浏览器；需要时在右侧预览面板打开上面的地址，或设 AUTO_OPEN=1）');
      console.log('');
      autoOpenBrowser(real);
    });
  };
  tryPort(preferred, 25);
}

const preferred = Number(process.env.PORT) || 8848;
listenWithFallback(preferred);

process.on('unhandledRejection', (e) => console.error('[未处理的异常]', e));
