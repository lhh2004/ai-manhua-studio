import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');

export const DATA_DIR = process.env.MANJU_DATA_DIR ? path.resolve(process.env.MANJU_DATA_DIR) : path.join(ROOT, 'data');
export const WORK_DIR = process.env.MANJU_WORK_DIR ? path.resolve(process.env.MANJU_WORK_DIR) : path.join(ROOT, 'workspace');
export const PUBLIC_DIR = path.join(ROOT, 'public');

for (const d of [DATA_DIR, WORK_DIR, path.join(DATA_DIR, 'projects')]) {
  try { fs.mkdirSync(d, { recursive: true }); } catch { /* ignore */ }
}

export const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
export const PROJECTS_DIR = path.join(DATA_DIR, 'projects');

export const DEFAULT_SETTINGS = {
  ffmpegPath: '',
  ffprobePath: '',
  bgmDirs: [],
  footageDirs: [],
  fontFile: '',
  outputDir: '',
  llm: { enabled: false, baseUrl: 'https://api.deepseek.com/v1', apiKey: '', model: 'deepseek-chat' },
  tts: {
    enabled: false, baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'tts-1', voice: 'alloy', speed: 1.0,
    provider: 'auto',
    instruction: '', format: 'mp3', sampleRate: 44100,
  },
  image: { enabled: false, baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-image-1', size: '1080x1920', responseFormat: '', provider: 'auto', negative: '' },
  video: {
    enabled: false, baseUrl: 'https://apihub.agnes-ai.com/v1', apiKey: '', model: 'agnes-video-2.5-flash',
    size: '1080P', aspectRatio: 'adaptive', seconds: 10,
    provider: 'auto',
    secretKey: '',
    premium: {
      enabled: false, provider: 'minimax', baseUrl: '', apiKey: '', model: '',
      size: '', aspectRatio: '9:16',
    },
    route: {
      enabled: true,
      premiumTypes: ['特写', '大特写'],
      premiumEmotions: ['愤怒', '悲伤', '决绝', '惊慌', '得意'],
    },
    fallback: { enabled: false, provider: '', baseUrl: '', apiKey: '', model: '' },
    token: '',
    webid: '',
  },
  comfy: {
    enabled: false,
    baseUrl: 'http://127.0.0.1:8188',
    workflow: '',
    workflowPath: '',
    negative: '',
    autoUnload: true,
    size: '1080x1920',
    faceWeight: 0.5,
    styleWeight: 0.6,
    steps: 24,
    cfg: 7,
    map: {},
  },
};

function candidateToolPaths() {
  const list = [];
  const pushed = new Set();
  const add = (p) => {
    if (!p) return;
    const norm = path.normalize(p);
    if (!pushed.has(norm)) { pushed.add(norm); list.push(norm); }
  };

  const pathext = (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';');
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const name of ['ffmpeg', 'ffprobe']) {
      for (const ext of ['', ...pathext]) {
        add(path.join(dir, name + ext));
      }
    }
  }
  add(path.join(ROOT, 'bin', 'ffmpeg.exe'));
  add(path.join(ROOT, 'bin', 'ffprobe.exe'));
  const known = [
    'F:\\商业2.0\\视频剪辑工具\\resources\\ffmpeg\\ffmpeg.exe',
    'F:\\商业2.0\\视频剪辑工具\\resources\\ffmpeg\\ffprobe.exe',
    'F:\\商业2.0\\视频剪辑工具\\node_modules\\ffmpeg-static\\ffmpeg.exe',
    'F:\\商业2.0\\视频剪辑工具\\node_modules\\ffprobe-static\\bin\\win32\\x64\\ffprobe.exe',
    'C:\\ffmpeg\\bin\\ffmpeg.exe',
    'C:\\ffmpeg\\bin\\ffprobe.exe',
  ];
  known.forEach(add);
  return list;
}

function firstExisting(names) {
  for (const cand of candidateToolPaths()) {
    try {
      if (fs.existsSync(cand) && names.some((n) => path.basename(cand).toLowerCase().startsWith(n))) {
        return cand;
      }
    } catch { /* ignore */ }
  }
  return '';
}

function defaultFont() {
  const fontDir = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts');
  for (const f of ['msyh.ttc', 'msyhbd.ttc', 'simhei.ttf', 'NotoSansSC-VF.ttf']) {
    try { if (fs.existsSync(path.join(fontDir, f))) return path.join(fontDir, f); } catch { /* ignore */ }
  }
  return '';
}

function discoverResourceDirs() {
  const bgm = [];
  const footage = [];
  const roots = ['F:\\商业2.0\\新建文件夹\\audio', 'F:\\商业2.0\\背景音乐'];
  for (const r of roots) {
    try {
      if (fs.existsSync(r)) {
        const subs = fs.readdirSync(r, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(r, d.name));
        if (subs.length) bgm.push(...subs); else bgm.push(r);
      }
    } catch { /* ignore */ }
  }
  const fRoots = ['F:\\商业2.0\\解压视频'];
  for (const r of fRoots) {
    try {
      if (fs.existsSync(r)) {
        const subs = fs.readdirSync(r, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(r, d.name));
        if (subs.length) footage.push(...subs); else footage.push(r);
      }
    } catch { /* ignore */ }
  }
  return { bgm, footage };
}

export function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { /* ignore */ }
  const res = discoverResourceDirs();
  const merged = {
    ...DEFAULT_SETTINGS,
    ...saved,
    llm: { ...DEFAULT_SETTINGS.llm, ...(saved.llm || {}) },
    tts: { ...DEFAULT_SETTINGS.tts, ...(saved.tts || {}) },
    image: { ...DEFAULT_SETTINGS.image, ...(saved.image || {}) },
    video: {
      ...DEFAULT_SETTINGS.video,
      ...(saved.video || {}),
      premium: { ...DEFAULT_SETTINGS.video.premium, ...(saved.video?.premium || {}) },
      route: { ...DEFAULT_SETTINGS.video.route, ...(saved.video?.route || {}) },
      fallback: { ...DEFAULT_SETTINGS.video.fallback, ...(saved.video?.fallback || {}) },
    },
    comfy: {
      ...DEFAULT_SETTINGS.comfy,
      ...(saved.comfy || {}),
      map: { ...DEFAULT_SETTINGS.comfy.map, ...(saved.comfy?.map || {}) },
    },
  };
  if (!merged.ffmpegPath) merged.ffmpegPath = firstExisting(['ffmpeg']);
  if (!merged.ffprobePath) merged.ffprobePath = firstExisting(['ffprobe']);
  if (!merged.fontFile) merged.fontFile = defaultFont();
  if (!merged.bgmDirs?.length) merged.bgmDirs = res.bgm;
  if (!merged.footageDirs?.length) merged.footageDirs = res.footage;
  if (!merged.outputDir) merged.outputDir = path.join(WORK_DIR, 'output');
  return merged;
}

export function saveSettings(s) {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2), 'utf8');
  return s;
}

function projectFile(id) {
  return path.join(PROJECTS_DIR, `${id}.json`);
}

export function newId(prefix = 'p') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createProject(name, template = {}) {
  const id = newId();
  const now = new Date().toISOString();
  const project = normalizeProject({
    id,
    name: name || '未命名漫剧',
    createdAt: now,
    updatedAt: now,
    ...template,
    id,
  });
  fs.writeFileSync(projectFile(id), JSON.stringify(project, null, 2), 'utf8');
  return project;
}

export function normalizeProject(p) {
  if (!p) return p;
  const out = { ...p };
  out.script = { raw: '', ...(out.script || {}) };
  out.scriptHash = out.scriptHash || '';
  out.split = { mode: 'chars', target: 66, ...(out.split || {}) };

  out.style = {
    width: 1080, height: 1920, fps: 30,
    motion: 'zoomIn',
    promptLang: 'zh',
    promptPrefix: 'Chinese comics style manhua illustration, cinematic lighting, high detail, vertical composition',
    promptSuffix: 'masterpiece, best quality, ultra detailed, 4k',
    negative: 'lowres, bad anatomy, bad hands, text, watermark, blurry, deformed, extra fingers, jpeg artifacts',
    subtitlePreset: 'classic',
    ...(out.style || {}),
  };

  out.idea = {
    genre: '', premise: '', hook: '', conflict: '', twist: '', audience: '',
    title: '', titles: [], keywords: [],
    ...(out.idea || {}),
  };

  out.characters = (out.characters || []).map((c, i) => ({
    id: c.id || `ch_${i + 1}`,
    name: c.name || `角色${i + 1}`,
    aliases: c.aliases || [],
    identity: c.identity || '',
    age: c.age || '',
    personality: c.personality || '',
    appearance: c.appearance || '',
    costume: c.costume || '',
    refImage: c.refImage || '',
    seed: c.seed || '',
    en: c.en || '',
    voice: c.voice || '',
    series: c.series || '',
    ipId: c.ipId || '',
    ipNote: c.ipNote || '',
  }));

  out.scenes = (out.scenes || []).map((s, i) => ({
    id: s.id || `sc_${i + 1}`,
    name: s.name || `场景${i + 1}`,
    desc: s.desc || '',
    tone: s.tone || '',
    refImage: s.refImage || '',
    en: s.en || '',
  }));

  out.props = (out.props || []).map((o, i) => ({
    id: o.id || `pr_${i + 1}`,
    name: o.name || `道具${i + 1}`,
    desc: o.desc || '',
    en: o.en || '',
    refImage: o.refImage || '',
  }));

  out.shots = (out.shots || []).map((s, i) => ({
    index: s.index || i + 1,
    text: s.text || '',
    narration: s.narration ?? '',
    sceneZh: s.sceneZh || '',
    promptEn: s.promptEn || '',
    negative: s.negative || '',
    camera: s.camera || '',
    shotType: s.shotType || '',
    motion: s.motion || '',
    transition: s.transition || '',
    sceneId: s.sceneId || '',
    emotion: s.emotion || '',
    speaker: s.speaker || '',
    image: s.image || '',
    images: Array.isArray(s.images) ? s.images.filter(Boolean) : (s.image ? [s.image] : []),
    imagePrompts: Array.isArray(s.imagePrompts) ? s.imagePrompts.filter((x) => x && x.file) : [],
    draftImage: s.draftImage || '',
    attempts: Number(s.attempts) || 0,
    adopted: Number(s.adopted) || 0,
    videoTier: s.videoTier || '',
    seed: Number(s.seed) || 0,
    promptBase: s.promptBase || '',
    video: s.video || '',
    lipVideo: s.lipVideo || '',
    fx: s.fx || '',
    audio: s.audio || '',
    sfx: s.sfx || '',
    sfxAuto: !!s.sfxAuto,
    sfxPreset: s.sfxPreset || '',
    lines: Array.isArray(s.lines) ? s.lines : [],
    duration: Number(s.duration) || 0,
    placeholder: !!s.placeholder,
    /* 极速降本工作流：镜像分级标签 + 视频提示词持久化 */
    render_mode: s.render_mode || '',
    videoPrompt: s.videoPrompt || '',
    videoNegative: s.videoNegative || '',
    videoCamera: s.videoCamera || '',
    videoModeNote: s.videoModeNote || '',
    /* 免费运镜通道：FFmpeg Ken Burns 片段标记（0 元，绝不动付费接口） */
    videoFree: !!s.videoFree,
    videoSource: s.videoSource || '',
    videoTrimmedTo: Number(s.videoTrimmedTo) || 0,
  }));

  out.audio = { bgm: '', bgmVolume: 0.22, narration: true, sfx: '', sfxVolume: 0.5, ...(out.audio || {}) };
  out.output = { dir: '', name: '', naming: 'date-title', suffix: '灰灰', ...(out.output || {}) };

  out.subtitle = {
    burn: true,
    fontSize: 0,
    preset: 'classic',
    marginV: 0,
    primaryColor: '',
    outlineColor: '',
    ...(out.subtitle || {}),
  };

  out.render = {
    transition: 'fade',       // fade | none
    fadeDuration: 0.4,
    ducking: true,            // 有配音时自动压低 BGM
    intro: { enabled: false, title: '', subtitle: '', duration: 2.5, image: '' },
    outro: { enabled: false, footage: '', duration: 0 },
    ...(out.render || {}),
  };
  out.render.intro = { enabled: false, title: '', subtitle: '', duration: 2.5, image: '', ...(out.render.intro || {}) };
  out.render.outro = { enabled: false, footage: '', duration: 0, ...(out.render.outro || {}) };

  out.publish = {
    title: '', tags: [], description: '', cover: '', fileName: '',
    platform: '', publishAt: '',
    ...(out.publish || {}),
  };

  out.autopilot = { gates: true, ...(out.autopilot || {}) };

  return out;
}

export function listProjects() {
  const out = [];
  let files = [];
  try { files = fs.readdirSync(PROJECTS_DIR).filter((f) => f.endsWith('.json')); } catch { /* ignore */ }
  for (const f of files) {
    try {
      const p = JSON.parse(fs.readFileSync(path.join(PROJECTS_DIR, f), 'utf8'));
      out.push({
        id: p.id, name: p.name, createdAt: p.createdAt, updatedAt: p.updatedAt,
        shotCount: (p.shots || []).length,
        imageCount: (p.shots || []).filter((s) => s.image).length,
        audioCount: (p.shots || []).filter((s) => s.audio).length,
        totalDuration: (p.shots || []).reduce((a, s) => a + (Number(s.duration) || 0), 0),
      });
    } catch { /* 跳过损坏文件，不让单个坏文件拖垮整个应用 */ }
  }
  return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export function getProject(id) {
  try { return normalizeProject(JSON.parse(fs.readFileSync(projectFile(id), 'utf8'))); } catch { return null; }
}

export function updateProject(id, patch) {
  const p = getProject(id);
  if (!p) return null;
  const merged = normalizeProject({ ...p, ...patch, id: p.id });
  merged.updatedAt = new Date().toISOString();
  fs.writeFileSync(projectFile(id), JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

/** 长任务并发安全写盘：只更新指定镜的字段（读盘 → 改该镜 → 写回），
 *  避免生图 / 视频两个长任务各自持整份快照互相覆盖对方修改。 */
export function updateShot(id, index, patch) {
  const p = getProject(id);
  if (!p) return null;
  const s = p.shots.find((x) => x.index === index);
  if (!s) return null;
  Object.assign(s, patch);
  const merged = normalizeProject(p);
  merged.updatedAt = new Date().toISOString();
  fs.writeFileSync(projectFile(id), JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

export function duplicateProject(id, newName) {
  const p = getProject(id);
  if (!p) return null;
  const copy = JSON.parse(JSON.stringify(p));
  copy.id = newId();
  copy.name = newName || `${p.name}（副本）`;
  copy.createdAt = new Date().toISOString();
  copy.updatedAt = copy.createdAt;
  const src = projectWorkspace(id);
  const dst = projectWorkspace(copy.id);
  copy.shots = copy.shots.map((s) => {
    const out = { ...s };
    for (const k of ['image', 'audio', 'video', 'sfx']) {
      if (s[k] && s[k].startsWith(src.root)) out[k] = s[k].replace(src.root, dst.root);
    }
    return out;
  });
  if (copy.characters) {
    copy.characters = copy.characters.map((c) => ({
      ...c,
      refImage: c.refImage && c.refImage.startsWith(src.root) ? c.refImage.replace(src.root, dst.root) : c.refImage,
    }));
  }
  fs.writeFileSync(projectFile(copy.id), JSON.stringify(copy, null, 2), 'utf8');
  const copyDir = (a, b) => {
    try {
      if (!fs.existsSync(a)) return;
      fs.mkdirSync(b, { recursive: true });
      for (const e of fs.readdirSync(a, { withFileTypes: true })) {
        const sa = path.join(a, e.name);
        const sb = path.join(b, e.name);
        if (e.isDirectory()) copyDir(sa, sb);
        else fs.copyFileSync(sa, sb);
      }
    } catch { /* 素材复制失败不影响项目本体 */ }
  };
  copyDir(src.images, dst.images);
  copyDir(src.audio, dst.audio);
  return copy;
}

export function deleteProject(id) {
  try { fs.unlinkSync(projectFile(id)); return true; } catch { return false; }
}

export function projectWorkspace(id) {
  const base = path.join(WORK_DIR, id);
  const sub = {
    root: base,
    images: path.join(base, 'images'),
    audio: path.join(base, 'audio'),
    videos: path.join(base, 'videos'),
    output: path.join(base, 'output'),
  };
  for (const k of ['root', 'images', 'audio', 'videos', 'output']) {
    try { fs.mkdirSync(sub[k], { recursive: true }); } catch { /* ignore */ }
  }
  return sub;
}

export function tempWorkspace(tag) {
  const base = path.join(os.tmpdir(), 'aimanju_render', tag);
  try { fs.mkdirSync(base, { recursive: true }); } catch { /* ignore */ }
  return base;
}

export const ASSET_DIR = path.join(DATA_DIR, 'asset-library');
const ASSET_INDEX = path.join(ASSET_DIR, 'index.json');

function slug(s) {
  return String(s || '').replace(/[\\/:*?"<>|\s]+/g, '_').replace(/_+/g, '_').slice(0, 40) || 'asset';
}

export function loadAssetLibrary(kind = '') {
  let items = [];
  try {
    const j = JSON.parse(fs.readFileSync(ASSET_INDEX, 'utf8'));
    items = Array.isArray(j.items) ? j.items : [];
  } catch { return []; }
  return kind ? items.filter((x) => x.kind === kind) : items;
}

function saveAssetIndex(items) {
  try {
    fs.mkdirSync(ASSET_DIR, { recursive: true });
    fs.writeFileSync(ASSET_INDEX, JSON.stringify({ items }, null, 2), 'utf8');
  } catch { /* ignore */ }
}

export function addAsset({ kind = 'character', name, aliases = [], file, project = '', series = '', ipId = '' }) {
  if (!name) throw new Error('缺少主体名');
  if (!file || !fs.existsSync(file)) throw new Error('参考图不存在，先出图或上传');
  const dir = path.join(ASSET_DIR, kind);
  fs.mkdirSync(dir, { recursive: true });
  const items = loadAssetLibrary();
  const idx = items.findIndex((x) => x.kind === kind && x.name === name);
  const id = idx >= 0 ? items[idx].id : `as_${slug(name)}_${Date.now().toString(36)}`;
  const dest = path.join(dir, `${id}${path.extname(file) || '.png'}`);
  fs.copyFileSync(file, dest);
  const item = {
    id, kind, name,
    aliases: Array.isArray(aliases) ? aliases.filter(Boolean) : [],
    file: dest, project,
    series: series || (idx >= 0 ? items[idx].series : '') || '',
    ipId: ipId || (idx >= 0 ? items[idx].ipId : '') || '',
    usage: idx >= 0 ? Number(items[idx].usage) || 0 : 0,
    createdAt: idx >= 0 ? (items[idx].createdAt || new Date().toISOString()) : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (idx >= 0) {
    try { if (items[idx].file && items[idx].file !== dest) fs.unlinkSync(items[idx].file); } catch { /* ignore */ }
    items[idx] = item;
  } else items.push(item);
  saveAssetIndex(items);
  return item;
}

export function findAsset(kind, name, aliases = []) {
  const names = [name, ...(aliases || [])].filter(Boolean).map((v) => String(v).trim());
  if (!names.length) return null;
  const items = loadAssetLibrary();
  const hit = items.find((x) => x.kind === kind && x.file && fs.existsSync(x.file)
    && (names.includes(x.name) || (x.aliases || []).some((a) => names.includes(a)))) || null;
  if (!hit) return null;
  hit.usage = (Number(hit.usage) || 0) + 1;
  hit.lastUsedAt = new Date().toISOString();
  saveAssetIndex(items);
  return hit;
}

export function removeAsset(id) {
  const items = loadAssetLibrary();
  const idx = items.findIndex((x) => x.id === id);
  if (idx < 0) return false;
  try { fs.unlinkSync(items[idx].file); } catch { /* ignore */ }
  items.splice(idx, 1);
  saveAssetIndex(items);
  return true;
}
