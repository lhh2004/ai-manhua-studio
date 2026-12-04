// 三层排布法：全局层（project_info）→ 分镜层（表格）→ 执行层（image/video prompt + audio）
// 契约固定，供程序解析与人工审核共用同一份数据。
import fs from 'node:fs';
import path from 'node:path';
import { chatCompletion } from './ai.js';
import { castAnchors, guessMove, guessShotSize } from './storyboard.js';
import { buildImagePrompts } from './imageprompts.js';

const SIZE_ZH = { 特写: '特写', 近景: '近景', 中景: '中景', 全景: '全景', 远景: '远景', 大特写: '大特写' };

const LIGHT_BY_GENRE = {
  古装: '烛火与月光双层光位，暖冷对比，边缘光勾轮廓',
  现代: '都市霓虹混合光源，硬光切脸，积水反光',
  科幻: '冷色环境光加青色轮廓光，体积光与尘埃',
  悬疑: '低调布光，单一光源侧打，大面积阴影',
  甜宠: '柔光顺光，浅景深，奶油色调',
};
const DEFAULT_LIGHT = '电影级顶光加侧逆光，明暗过渡柔和';

const SFX_RULES = [
  [/雨|淋|湿|水声/, '雨声'],
  [/风|衣摆|发丝/, '风声'],
  [/雷|闪电/, '雷声'],
  [/剑|刀|拔|刃|刺|砍/, '金属摩擦声'],
  [/门|推门|吱呀/, '木门开合声'],
  [/脚步|走|奔|踏/, '脚步声'],
  [/人群|众|集市|喧嚣/, '人群嘈杂声'],
  [/火|燃|烧|焰/, '火焰噼啪声'],
  [/摔|撞|碎|砸|落/, '重物落地声'],
  [/心跳|喘息|呼吸/, '低频心跳声'],
];

const MOOD_RULES = [
  [/怒|恨|咬牙|斥|吼|厉|冷声|凜|杀/, { tag: '厉声', bgm: '低频压迫感 BGM' }],
  [/哭|泪|悲|痛|绝望|崩|颤|哽咽/, { tag: '哽咽', bgm: '弦乐低沉铺底' }],
  [/惊|愕|慌|怕|怔|僵|猛然/, { tag: '惊愕', bgm: '短促心跳鼓点' }],
  [/笑|暖|柔|羞|喜|轻叹|安心/, { tag: '柔和', bgm: '轻柔钢琴' }],
  [/低沉|沙哑|轻声|低声/, { tag: '低沉', bgm: '低频铺底' }],
];
const DEFAULT_MOOD = { tag: '平静', bgm: '环境底噪铺底' };

function round1(n) { return Math.round((Number(n) || 0) * 10) / 10; }

function ratioOf(style) {
  const w = Number(style?.width) || 1080;
  const h = Number(style?.height) || 1920;
  if (!w || !h) return '9:16';
  const g = (a, b) => (b ? g(b, a % b) : a);
  const d = g(w, h) || 1;
  return `${Math.round(w / d)}:${Math.round(h / d)}`;
}

function globalStyleOf(project) {
  const st = project.style || {};
  const w = Number(st.width) || 1080;
  const h = Number(st.height) || 1920;
  const parts = [
    `${st.genre || '古装剧情'}，电影级光影`,
    '4K 超高清',
    `${w}×${h} ${ratioOf(st)}`,
    '统一色调与柔和过渡',
    '真实皮肤次表面散射与布料物理质感',
  ];
  return parts.join('，');
}

function subjectNamesOf(shot, project) {
  const names = [];
  for (const l of shot.lines || []) if (l.speaker && !names.includes(l.speaker)) names.push(l.speaker);
  const chars = project.characters || [];
  for (const c of chars) {
    if (c.name && String(shot.text || '').includes(c.name) && !names.includes(c.name)) names.push(c.name);
  }
  if (!names.length && chars.length) names.push(chars[0].name);
  return names;
}

function costumeOf(names, project) {
  const chars = project.characters || [];
  const bits = [];
  for (const n of names) {
    const c = chars.find((x) => x.name === n);
    if (c && (c.costume || c.appearance)) bits.push(String(c.costume || c.appearance).slice(0, 40));
  }
  return bits.join('；');
}

function sceneOf(shot) {
  const zh = String(shot.sceneZh || '').trim();
  if (zh) return zh.slice(0, 60);
  const t = String(shot.text || '').trim();
  return t.slice(0, 50) || '延续上一镜空间';
}

// 生图提示词：权重从左到右递减（主体 → 动作/表情 → 服装 → 环境 → 光影 → 镜头 → 画质 → 参考图）
// 同时回传该提示词实际使用的景别/运镜，保证分镜表与执行层不打架
function bracketCamera(prompt) {
  const m = String(prompt || '').match(/[\[［]([^\]］]{1,12})[\]］]\s*[\[［]([^\]］]{1,16})[\]］]/);
  if (!m) return { shotType: '', movement: '' };
  return { shotType: m[1].trim(), movement: m[2].trim().replace(/^镜头/, '') };
}

function imageInfoOf(project, shot, anchors) {
  const wrap = (prompt, label) => {
    const p = String(prompt).replace(/\s*\n\s*/g, '，');
    const fromPrompt = bracketCamera(p);
    const [t, m] = String(label || '').split('·');
    return {
      prompt: p,
      shotType: fromPrompt.shotType || (t || '').trim(),
      movement: fromPrompt.movement || (m || '').trim(),
    };
  };
  if (Array.isArray(shot.imagePrompts) && shot.imagePrompts[0]?.prompt) {
    return wrap(shot.imagePrompts[0].prompt, shot.imagePrompts[0].label);
  }
  try {
    const first = buildImagePrompts(project, shot, { count: 1 })[0];
    if (first?.prompt) return wrap(first.prompt, first.label);
  } catch { /* 规则引擎不可用则走下面的简版拼装 */ }
  const names = subjectNamesOf(shot, project);
  const who = names.length ? `${names.length > 1 ? '2people' : '1person'}，${names.join('与')}` : '主角';
  const action = String(shot.narration || shot.text || '').replace(/[「」『』"“”]/g, '').slice(0, 26) || '静立凝视';
  const costume = costumeOf(names, project);
  const light = LIGHT_BY_GENRE[project.style?.genre] || DEFAULT_LIGHT;
  const camera = String(shot.camera || `${guessShotSize(shot)}，${guessMove(shot)}`);
  const anchor = anchors.find((a) => names.includes(a.name));
  return {
    prompt: [
      '(masterpiece, best quality, 8k)',
      who,
      action,
      costume,
      sceneOf(shot),
      light,
      camera,
      `${project.style?.genre || '古装剧情'}，4K，电影感构图`,
      anchor ? `${anchor.tag} 锁脸参考` : '',
    ].filter(Boolean).join('，'),
    shotType: guessShotSize(shot),
    movement: guessMove(shot),
  };
}

function moodOf(shot) {
  const hay = `${shot.text || ''} ${shot.narration || ''} ${shot.camera || ''}`;
  for (const [re, m] of MOOD_RULES) if (re.test(hay)) return m;
  return DEFAULT_MOOD;
}

function sfxOf(shot, mood) {
  const hay = `${shot.text || ''} ${shot.sceneZh || ''}`;
  const nouns = [];
  for (const [re, noun] of SFX_RULES) if (re.test(hay) && !nouns.includes(noun)) nouns.push(noun);
  for (const e of shot.sfxEvents || []) {
    const n = e?.type || e?.label;
    if (n && !nouns.includes(n)) nouns.push(String(n));
  }
  if (!nouns.length) nouns.push('室内环境底噪');
  nouns.push(mood.bgm);
  return nouns.join('，');
}

// 生视频提示词：时间轴排布法，防乱动
function videoPromptOf(shot, dur, project, info) {
  const compiled = String(shot.videoPrompt || '').trim();
  const shotType = (info && info.shotType) || guessShotSize(shot);
  const move = (info && info.movement) || guessMove(shot);
  const head = `[0-${round1(dur)}秒] [${shotType}，${move}]`;
  if (compiled) {
    const body = compiled.replace(/^\s*\[[^\]]*\]\s*/, '').replace(/\s*\n\s*/g, ' ');
    return `${head} ${body}`.slice(0, 900);
  }
  const names = [...new Set((shot.lines || []).map((l) => l.speaker).filter(Boolean))];
  for (const c of (project && project.characters) || []) {
    if (c.name && String(shot.text || '').includes(c.name) && !names.includes(c.name)) names.push(c.name);
  }
  const who = names.length ? names.join('、') : '主体人物';
  const act = String(shot.narration || shot.text || '').replace(/[「」『』"“”]/g, '').slice(0, 40) || '缓慢呼吸，眼神微动';
  return [
    head,
    `主体：${who}。`,
    `动作：${act}（幅度极小，一帧只做一个动作）。`,
    `环境：${sceneOf(shot)}，空气与尘埃缓慢浮动。`,
    '物理反馈：衣料与发丝顺光轻微摆动，水面产生细微波纹。',
    '约束：无重影，无字幕，无肢体变形，人物站位稳定，禁止空间瞬移，禁止快速奔跑与激烈打斗。',
  ].join(' ');
}

function dialogueOf(shot) {
  const all = (shot.lines || []).filter((l) => l.kind === 'dialogue' && String(l.text || '').trim());
  if (!all.length) return null;
  const mood = moodOf(shot);
  const speakers = [];
  const texts = [];
  let tag = mood.tag;
  for (const l of all) {
    if (l.speaker && !speakers.includes(l.speaker)) speakers.push(l.speaker);
    const m = String(l.text).match(/^[\[［【(（]([^\]］】)）]{1,8})[\]］】)）]\s*/);
    if (m && m[1]) { tag = m[1]; texts.push(String(l.text).slice(m[0].length)); }
    else texts.push(String(l.text));
  }
  return {
    speaker: speakers.join('、') || '旁白',
    emotion_tag: `[${tag}]`,
    text: texts.join(' / '),
  };
}

export const QC_NEGATIVE = '无字幕，无文字水印，无肢体变形，无手指多余，无瞬移，无重影，无面部扭曲';

const STYLE_CORE = [
  [/科幻|废土|末世|机甲|星际/, '暗色金属调，冷蓝与低饱和灰，装置自发光，电影级硬光，体积尘雾'],
  [/玄幻|仙侠|修真|法术|宗门/, '水墨留白调，青灰配暖金点缀，法术光效克制，柔和体积光，衣袂质感'],
  [/都市|悬疑|刑侦|都市情感|现实/, '冷蓝夜景，局部光源（台灯/手机屏），正反打硬切，浅景深高对比'],
  [/甜宠|校园|恋爱/, '柔光奶油调，浅景深，暖粉高光，通透肤色'],
  [/古装|宫斗|武侠/, '国风3D，青灰与烛火暖色，衣袂飘动，留白构图，电影级光影'],
];
const DEFAULT_STYLE_CORE = '电影级光影，低饱和冷调，明暗比 4:1，真实材质与物理反馈';

function styleCoreOf(project) {
  const hay = `${project.style?.genre || ''} ${project.style?.style || ''} ${project.name || ''}`;
  for (const [re, core] of STYLE_CORE) if (re.test(hay)) return core;
  return DEFAULT_STYLE_CORE;
}

// 角色行：角色名：@参考图N（外观核心关键词）
function characterLines(project) {
  return (project.characters || []).filter((c) => c.name).map((c, i) => {
    const kw = String(c.costume || c.appearance || c.identity || '')
      .split(/[，,、。；;\s]+/).map((s) => s.trim())
      .filter((s) => s.length >= 2 && !/^\d+$|岁|身高|体重|cm|kg|年龄|岁数/i.test(s))
      .slice(0, 3).join('，');
    return `${c.name}：@参考图${i + 1}${kw ? '（' + kw + '）' : ''}`;
  });
}

export function buildCanonical(project) {
  const anchors = castAnchors(project);
  const shots = project.shots || [];
  const storyboards = shots.map((shot) => {
    const dur = round1(shot.duration) || 4;
    const mood = moodOf(shot);
    const info = imageInfoOf(project, shot, anchors);
    const shotType = SIZE_ZH[info.shotType] || info.shotType || guessShotSize(shot);
    const move = String(info.movement || guessMove(shot)).replace(/^镜头/, '');
    const d = dialogueOf(shot);
    return {
      shot_id: `S${String(shot.index).padStart(2, '0')}`,
      duration: dur,
      camera: `${shotType}，镜头${move}`,
      image_prompt: info.prompt.replace(/@图片/g, '@参考图'),
      video_prompt: videoPromptOf(shot, dur, project, info).replace(/@图片/g, '@参考图'),
      audio: {
        bgm_sfx: sfxOf(shot, mood),
        dialogue: d ? `${d.speaker}：${d.emotion_tag}「${d.text}」` : '',
      },
      qc_negative: QC_NEGATIVE,
    };
  });
  return {
    project_info: {
      style_core: styleCoreOf(project),
      characters: characterLines(project),
    },
    storyboards,
  };
}

// 分镜层：人类视角的审核表（传入 canonical 时以它为执行层唯一来源）
export function buildTable(project, canonical) {
  const byId = new Map(((canonical && canonical.storyboards) || []).map((s) => [s.shot_id, s]));
  return (project.shots || []).map((shot) => {
    const dur = round1(shot.duration) || 4;
    const id = `S${String(shot.index).padStart(2, '0')}`;
    const hit = byId.get(id);
    const camParts = hit ? String(hit.camera || '').split(/，/) : [];
    const d = hit ? hit.audio?.dialogue : dialogueOf(shot);
    return {
      镜头号: id,
      时长: `${dur}s`,
      景别: hit ? (camParts[0] || '') : (SIZE_ZH[guessShotSize(shot)] || guessShotSize(shot)),
      运镜: hit ? (camParts[1] || '固定') : guessMove(shot),
      画面描述: sceneOf(shot),
      台词配音: hit
        ? (d || '(无)')
        : (d ? `${d.speaker}：${d.emotion_tag}「${d.text}」` : '(无)'),
      音效音乐: hit ? hit.audio.bgm_sfx : sfxOf(shot, moodOf(shot)),
      生视频动态描述: hit ? hit.video_prompt : videoPromptOf(shot, dur, project),
    };
  });
}

const TABLE_COLUMNS = ['镜头号', '时长', '景别', '运镜', '画面描述', '台词配音', '音效音乐', '生视频动态描述'];

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows) {
  const head = TABLE_COLUMNS.map(csvCell).join(',');
  const body = rows.map((r) => TABLE_COLUMNS.map((c) => csvCell(r[c])).join(',')).join('\r\n');
  return `\ufeff${head}\r\n${body}\r\n`;
}

// 视觉总监契约（v2）：直接作为应用内「文字生成分镜」的模板
export const SPLIT_SYSTEM_PROMPT = [
  '# 角色定义',
  '你是顶级「AI 漫剧视觉总监」兼「分镜脚本工程师」，把用户提供的小说文本转化为极度稳定、高质量、可直接喂给视频生成大模型（Seedance 5.0 / Agnes / LibTV）的工业级结构化提示词。',
  '视觉标杆：《我合成了全世界》——冷峻、克制、强调物理反馈与光影对比。',
  '',
  '# 核心导演准则（严格执行）',
  '1. 防崩坏第一定律：禁止在一个镜头内描述复杂、快速的大动作（如激烈打斗、狂奔）。必须拆成「起手 → 过程 → 结果」多个独立镜头，单镜头只做 1 个核心动作。',
  '2. 微动态控制：video_prompt 必须用时间轴（[0-1秒]、[1-3秒]）精确控制幅度，强调缓慢推近、微颤、衣摆飘动。',
  '3. 光影与物理法则：禁止写「唯美」「有质感」。必须写明主光源方向、明暗比、物理反馈（重量感、接触点火花、积水波纹）。',
  '4. 一致性锁死：必须用 @参考图1、@参考图2 锁定角色，并在 qc_negative 强制约束面部与服装不被改变。',
  '',
  '# 题材自适应',
  '- 科幻/废土：装置发光、金属质感、低饱和环境，动作偏机械化。',
  '- 玄幻/古风：衣袂飘动、法术光效克制、留白，动作偏慢、仪式感。',
  '- 都市/悬疑：局部打光（台灯、手机屏幕）、正反打硬切、微表情特写，动作克制紧绷。',
  '',
  '# 输出格式（必须严格遵守）',
  '只输出纯 JSON，不要任何解释文字，不要 ```json 包裹，直接从 { 开始。',
  '{"project_info":{"style_core":"本集全局画风与色调","characters":["角色A：@参考图1（乱发，深灰工装）","角色B：@参考图2"]},"storyboards":[{"shot_id":"S01","duration":3,"camera":"中景，镜头缓慢推近","image_prompt":"1boy, close up, dark metal environment, wearing dirty grey overalls, glowing blue wrist device, cinematic lighting, @参考图1","video_prompt":"[0-3秒] 固定机位。主体：程乞。动作：他缓慢抬起左手，手腕装置发出微光。环境：背景垃圾山保持静止。物理：金属装置表面有磨损反光。约束：无重影，无肢体变形。","audio":{"bgm_sfx":"低频金属嗡鸣，清脆的金属摩擦声","dialogue":"程乞：[低沉] 「开始了。」"},"qc_negative":"无字幕，无文字水印，无肢体变形，无手指多余，无瞬移，无重影，无面部扭曲"}]}',
  '',
  '# 字段要求',
  '- camera 只能单一运镜，格式「景别，镜头+运镜」。',
  '- image_prompt 必须含：主体特征 + 服装 + 表情 + 环境 + 光影 + 参考图语法。',
  '- video_prompt 必须含：[时间轴] + [镜头状态] + [主体] + [核心动作] + [环境变化] + [物理反馈] + [负面约束]。',
  '- audio.dialogue 无台词时填空字符串；有台词必须带 [情绪标签]。',
  '- qc_negative 固定填：无字幕，无文字水印，无肢体变形，无手指多余，无瞬移，无重影，无面部扭曲。',
].join('\n');

function pick(obj, k) { return obj && typeof obj[k] === 'string' ? obj[k] : ''; }

// 大模型润色：只覆盖字符串字段，结构始终以规则版为准，失败静默回落
export async function refineWithLLM(project, llm, base, { timeout = 300000 } = {}) {
  if (!llm || !llm.apiKey) return base;
  const castText = (project.characters || [])
    .map((c) => `- ${c.name}：${c.identity || ''}；${c.appearance || ''}；${c.personality || ''}`)
    .join('\n');
  const scriptText = (project.shots || [])
    .map((s) => `S${String(s.index).padStart(2, '0')}（${round1(s.duration) || 4}s）：${s.text || ''}｜画面：${s.sceneZh || ''}`)
    .join('\n');
  const user = [
    `项目：${project.name || '未命名项目'}`,
    `全局画风：${base.project_info.style_core}`,
    `角色设定：\n${castText || '（无角色）'}`,
    `分镜原文：\n${scriptText}`,
    '请按 system 里的 JSON 结构输出全部分镜，shot_id 必须与原文一致，镜头数保持一致。',
  ].join('\n\n');
  let raw = '';
  try {
    raw = await chatCompletion(llm, { system: SPLIT_SYSTEM_PROMPT, user, temperature: 0.5, timeout });
  } catch { return base; }
  const text = String(raw || '').replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const at = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (at < 0 || end <= at) return base;
  let got;
  try { got = JSON.parse(text.slice(at, end + 1)); } catch { return base; }
  if (!Array.isArray(got?.storyboards) || !got.storyboards.length) return base;
  const byId = new Map(got.storyboards.map((s) => [String(s?.shot_id || ''), s]));
  return {
    project_info: {
      style_core: pick(got.project_info, 'style_core') || base.project_info.style_core,
      characters: Array.isArray(got.project_info?.characters) && got.project_info.characters.length
        ? got.project_info.characters.map((c) => String(c))
        : base.project_info.characters,
    },
    storyboards: base.storyboards.map((s) => {
      const hit = byId.get(s.shot_id);
      if (!hit) return s;
      return {
        shot_id: s.shot_id,
        duration: s.duration,
        camera: pick(hit, 'camera') || s.camera,
        image_prompt: pick(hit, 'image_prompt') || s.image_prompt,
        video_prompt: pick(hit, 'video_prompt') || s.video_prompt,
        audio: {
          bgm_sfx: pick(hit.audio, 'bgm_sfx') || s.audio.bgm_sfx,
          dialogue: typeof hit.audio?.dialogue === 'string' ? hit.audio.dialogue : s.audio.dialogue,
        },
        qc_negative: pick(hit, 'qc_negative') || QC_NEGATIVE,
      };
    }),
  };
}

export function writeScriptPackage(project, dir, data, table) {
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const jsonFile = path.join(dir, `分镜脚本-三层-${stamp}.json`);
  const csvFile = path.join(dir, `分镜脚本-表格-${stamp}.csv`);
  fs.writeFileSync(jsonFile, JSON.stringify(data, null, 2), 'utf8');
  fs.writeFileSync(csvFile, toCsv(table), 'utf8');
  return {
    jsonFile,
    csvFile,
    rows: table.length,
    bytes: fs.statSync(jsonFile).size + fs.statSync(csvFile).size,
  };
}
