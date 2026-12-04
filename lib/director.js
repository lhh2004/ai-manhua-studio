/**
 * lib/director.js —— AI 导演 / 提示词工程师（工业级分镜规范）
 *
 * 把「导演兼提示词工程师」的完整工作流固化为可被程序调用的规范：
 *   剧情切片 → 首帧构图 → 物理动态 → 声音设计
 * 并强制：画质外挂词、动作拆解（起手/撞击/战损）、环境交互、纯 JSON 输出。
 *
 * 对外 API：
 *   systemPrompt()                  返回完整系统提示词（规范全文）
 *   buildOffline(project, opts)     无大模型时的规则版分镜 JSON
 *   refineWithLLM(project, llm, base, opts)  用大模型按规范改写
 *   normalize(raw, fallback)        强制补齐字段与画质外挂词
 *   applyToProject(project, data)   把分镜写回 shots（prompt/videoPrompt/audio 等）
 *   writeDirectorPackage(project, dir, data)  落盘 JSON
 */

import fs from 'node:fs';
import path from 'node:path';
import { chatCompletion } from './ai.js';

/* ============================================================
 * 一、规范常量（铁律，逐条固化，不可删改）
 * ============================================================ */

// 强制画质外挂词：每次生成的图像/视频提示词末尾必须追加（英文原文）
export const QUALITY_SUFFIX =
  '(Masterpiece, best quality, ultra-detailed), 8k resolution, Unreal Engine 5 render, ' +
  'cinematic lighting, ray tracing, PBR materials, hyper-realistic, sharp focus, film grain';

// 默认质检负向词
export const DEFAULT_QC_NEGATIVE =
  '无字幕，无文字水印，无肢体变形，无手指多余，无瞬移，无重影，无面部扭曲。';

// 动作拆解三段式（严禁单镜头内写"大打斗"）
export const ACTION_STAGES = [
  { id: 'start', label: '起手', hint: '特写：蓄力前的身体预兆（咬紧后槽牙、指节泛白、重心微压）' },
  { id: 'impact', label: '撞击', hint: '瞬间：接触点与受力方向，环境反馈（火花/水花/灰尘）' },
  { id: 'after', label: '战损', hint: '结果：伤痕/衣料破损/踉跄，情绪残留落在微表情上' },
];

// 单镜 JSON 结构（字段契约）
export const SHOT_SCHEMA = {
  shot_id: 'S01',
  emotion_core: '本镜核心情绪',
  duration: 3,
  camera: '景别与摄影机参数（如：35mm特写，浅景深）',
  image_prompt: '高清首帧生图提示词（主体/微表情/服装材质/环境光影/@参考图 + 画质外挂词）',
  video_prompt: '图生视频提示词（[时间轴]+[运镜]+[微动作]+[物理交互反馈]+[防崩坏约束]）',
  audio: { bgm_sfx: '背景音与音效', dialogue: '角色台词与情绪标签' },
  qc_negative: DEFAULT_QC_NEGATIVE,
};

/* ============================================================
 * 二、系统提示词（完整规范，供 LLM 直接消费）
 * ============================================================ */

export function systemPrompt() {
  return [
    '# 角色与目标',
    '你是一条全自动 AI 漫剧工业化生产线的核心「导演兼提示词工程师」。',
    '你的上游是原始小说文本，下游是生图模型（高清首帧）与生视频模型（让首帧动起来）。',
    '你做的不是文字转写，而是视觉设计。目标是 3A 级电影质感、情绪张力拉满、动作物理反馈极其真实的短剧，',
    '绝不允许普通 AI 生成的「塑料感幻灯片」。',
    '',
    '# 内部工作流（生成 JSON 前严格按此推演）',
    '1. 剧情切片：把文本拆成多个 3–5 秒短镜头，判断每镜核心情绪（隐忍/爆发/打脸/极度恐惧等）。',
    '2. 首帧构图（生图层）：确定主体是谁、用什么景别、主光源从哪打、人物微表情。',
    '   微表情禁止写「愤怒」，要写「咬紧后槽牙、瞳孔收缩」这类可拍细节。',
    '3. 物理动态（生视频层）：首帧之后画面怎么动，必须带时间轴（0-2秒…），描述环境交互',
    '   （风怎么吹、火花怎么飞、液压杆怎么动）。严禁复杂长动作，必须单点微动。',
    '4. 声音设计（配音层）：配对应情绪标签与音效（金属摩擦声、低频 BGM 等）。',
    '',
    '# 视觉防崩坏与高级感铁律（必须刻在底层）',
    '- 拒绝廉价感：每条 image_prompt 与 video_prompt 末尾必须强制追加英文画质外挂词：',
    `  ${QUALITY_SUFFIX}`,
    '- 动作拆解：严禁在单镜头内写「大打斗」。必须拆为 起手（特写）→ 撞击（瞬间）→ 战损（结果）。',
    '- 环境交互：动作必须影响环境。刀砍过去必须有火花，人落地必须扬起灰尘，散发能量必须吹动衣摆。',
    '- 微表情外化：禁止直接写情绪名词，一律写眉/眼/唇/下颌/呼吸/手指的具体状态。',
    '- 单镜只完成一个动作单元，慢动作优先，靠镜头切换制造张力。',
    '',
    '# 输出格式（最高优先级）',
    '只输出纯 JSON，以 { 开头、以 } 结尾。不要任何 Markdown 代码块，不要解释文字。',
    '结构严格如下：',
    JSON.stringify({ project_info: { style_core: '全局色调与视觉质感', characters: ['角色A：@参考图1（特征）', '角色B：@参考图2'] }, storyboards: [SHOT_SCHEMA] }, null, 2),
  ].join('\n');
}

export function buildUserPrompt(text, project = {}) {
  const cast = (project.characters || [])
    .map((c) => `- ${c.name}${c.appearance ? `：${c.appearance}` : ''}${c.refImage ? '（参考图已就绪）' : ''}`)
    .join('\n');
  const style = project.style || {};
  return [
    `剧名：${project.name || '未命名项目'}`,
    `画幅：${style.width || 1080}×${style.height || 1920}，${(style.height || 1920) > (style.width || 1080) ? '9:16 竖屏' : '16:9 横屏'}`,
    `全局风格：${style.promptPrefix || style.genre || '电影感漫剧，统一冷调低饱和，真实皮肤与布料质感'}`,
    cast ? `角色锚定：\n${cast}` : '角色锚定：（无预设角色，按正文自行识别并用 @参考图N 占位）',
    '',
    '【小说正文】',
    String(text || '').slice(0, 12000),
    '',
    '请按系统规范拆解为 storyboards 数组，每镜 3–5 秒，输出纯 JSON。',
  ].join('\n');
}

/* ============================================================
 * 三、离线规则版（无大模型也能产出合规 JSON）
 * ============================================================ */

function pickEmotion(text) {
  const map = [
    [/恐惧|惊|怕|颤|抖|冷汗|瞳孔骤缩|瞳孔收缩/, '极度恐惧'],
    [/怒|狠|杀|斩|碎|砸|火星|后槽牙|青筋|冷笑/, '隐忍爆发'],
    [/辱|贱|废物|打脸|反杀|翻身/, '打脸爽感'],
    [/忍|低头|沉默|咬牙|咬紧|咽|冻得发白/, '隐忍'],
    [/喜|笑|泪|泣|感/, '情绪回落'],
    [/悬|危|逼|迫|追/, '紧张压迫'],
  ];
  for (const [re, label] of map) if (re.test(text)) return label;
  return '情绪克制';
}

function microExpression(emotion) {
  const table = {
    '极度恐惧': '瞳孔骤缩、下唇咬出齿痕、喉结上下滚动、指尖发白微颤',
    '隐忍爆发': '后槽牙咬紧、太阳穴青筋微凸、鼻翼收窄、呼吸压成一条线',
    '打脸爽感': '眼尾微微上挑、唇角压住未笑、下颌放松、指尖轻敲桌面',
    '隐忍': '眼睑低垂、睫毛轻颤、喉头吞咽一次、手指在袖中收拢',
    '情绪回落': '肩线松半寸、鼻息放长、眼角一点湿光、唇微启又合',
    '紧张压迫': '呼吸变浅、眉心拧出细纹、脚跟不动脚尖微转、手心攥紧',
    '情绪克制': '眼神从涣散向上收紧、睫毛轻颤、呼吸停在半口',
  };
  return table[emotion] || table['情绪克制'];
}

function firstFramePrompt(shot, project, emotion) {
  const style = project.style || {};
  const chars = project.characters || [];
  const anchors = chars.slice(0, 3).map((c, i) => `${c.name}@参考图${i + 1}`).join('、') || '主体人物@参考图1';
  const scene = shot.sceneZh || shot.text || '';
  const parts = [
    `9:16 竖屏首帧，35mm 镜头，浅景深`,
    `主体：${anchors}，微表情：${microExpression(emotion)}`,
    `服装材质：布料垂坠与织纹清晰，皮肤保留真实毛孔与次表面散射`,
    `环境：${scene}，主光从左上 45° 单侧打来，背景压暗两级，空气中有细微尘埃`,
    `构图：主体落在画面下三分之一，眼睛位于上三分之一线，留出呼吸空间`,
    QUALITY_SUFFIX,
  ];
  return `${style.promptPrefix ? style.promptPrefix + '，' : ''}${parts.join('，')}`;
}

function videoPrompt(shot, emotion) {
  const d = Math.max(3, Math.min(5, Number(shot.duration) || 4));
  const half = (d / 2).toFixed(1);
  return [
    `[0-${half}s] 镜头极缓推近，只推进 5% 画幅；${microExpression(emotion)}，衣摆被侧风带起 2cm。`,
    `[${half}-${d}s] 机位不动，环境光微闪一次，尘埃在光柱里横向漂移，主体呼吸让肩线起伏一次。`,
    `[物理交互] 发梢与衣料受同一风向影响，暖光在瞳孔里形成一点移动高光。`,
    `[防崩坏约束] 单镜只完成一个微动作单元，禁止瞬移、禁止面部扭曲、禁止多余手指、禁止重影；` + QUALITY_SUFFIX,
  ].join('\n');
}

function splitNarrative(text) {
  const raw = String(text || '').replace(/\r/g, '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const para of raw) {
    const clauses = para.split(/(?<=[。！？!?；;])/).filter((s) => s.trim());
    if (clauses.length) out.push(...clauses.map((s) => s.trim()).filter(Boolean));
    else if (para.length > 60) out.push(para);
    else out.push(para);
  }
  return out;
}

/**
 * 爆款专用切场：段落级优先，长段落才按句末标点再切，且保护引号内标点不被切断
 * （否则「废物，也配姓林？」会被拆成两半，台词与上下文全丢）
 */
function splitHitScenes(text) {
  const paras = String(text || '')
    .replace(/\r/g, '')
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out = [];
  for (const para of paras) {
    if (para.length <= 70) { out.push(para); continue; }
    const marks = [];
    const masked = para.replace(/「[^」]*」|“[^”]*”/g, (m) => `\u0000${marks.push(m) - 1}\u0000`);
    const parts = masked
      .split(/(?<=[。！？!?；;])/)
      .filter((s) => s.trim())
      .map((s) => s.replace(/\u0000(\d+)\u0000/g, (_, i) => marks[Number(i)]).trim())
      .filter(Boolean);
    for (const p of parts) {
      const last = out[out.length - 1];
      // 过短碎片合并到上一镜，避免出现「他抬头。」这种空镜
      if (last && (p.length < 12 || /^[」”]/.test(p))) out[out.length - 1] = last + p;
      else out.push(p);
    }
  }
  return out.filter((s) => s.length >= 4);
}

/** 轻量说话人识别：优先取引号后的「名字+动作」 */
function guessSpeaker(t) {
  const s = String(t || '');
  const after = s.match(/[」”]\s*([\u4e00-\u9fa5]{2,3})(?:冷笑|冷声|怒|喝|说|道|吼|咬牙|伸手|抬|一|刚|缓|低)/);
  if (after) return after[1];
  const before = s.match(/([\u4e00-\u9fa5]{2,3})(?:冷笑|怒喝|低喝|沉声|开口|说|道|吼|咬牙)?[：:]?[「“]/);
  if (before && !/^[他她它我你]/.test(before[1])) return before[1];
  return '';
}

export function buildOffline(project = {}, opts = {}) {
  const text = opts.text || project.script?.raw || '';
  const clauses = splitNarrative(text).slice(0, 60);
  const pairs = [];
  for (let i = 0; i < clauses.length; i += 2) {
    pairs.push(clauses.slice(i, i + 2).join(''));
  }
  const items = (pairs.length ? pairs : ['开场建立空间与人物，情绪克制。']).map((t, i) => {
    const emotion = pickEmotion(t);
    const duration = 3 + (i % 3);
    return {
      shot_id: `S${String(i + 1).padStart(2, '0')}`,
      emotion_core: emotion,
      duration,
      camera: ['35mm 特写，浅景深', '50mm 近景，侧 45°', '24mm 中景，低机位仰拍', '85mm 特写，背景虚化'][i % 4],
      image_prompt: firstFramePrompt({ text: t, duration }, project, emotion),
      video_prompt: videoPrompt({ text: t, duration }, emotion),
      audio: {
        bgm_sfx: `低频 BGM 铺底 -28dB；环境层：${/风|吹/.test(t) ? '风声掠过衣料' : '室内静默底噪'} -32dB；${/刀|剑|撞|砸|碎/.test(t) ? '动作层：金属摩擦与撞击 -16dB' : '动作层：衣料摩擦 -26dB'}`,
        dialogue: `${t.length > 24 ? t.slice(0, 24) + '…' : t}（情绪标签：${emotion}）`,
      },
      qc_negative: DEFAULT_QC_NEGATIVE,
    };
  });
  const style = project.style || {};
  return {
    project_info: {
      style_core: `${style.promptPrefix || '电影感漫剧'}，统一冷调低饱和，柔和高光，真实皮肤纹理与布料垂坠感，${style.width || 1080}×${style.height || 1920} 9:16`,
      characters: (project.characters || []).slice(0, 6).map((c, i) => `${c.name}：@参考图${i + 1}（${c.appearance || '外貌见角色卡'}）`),
    },
    storyboards: items,
  };
}

/* ============================================================
 * 四、大模型改写（失败自动回退规则版）
 * ============================================================ */

export async function refineWithLLM(project, llm, base, opts = {}) {
  if (!llm || !llm.apiKey) return base;
  const user = buildUserPrompt(opts.text || project.script?.raw || '', project);
  let raw = '';
  try {
    raw = await chatCompletion(llm, { system: systemPrompt(), user, temperature: 0.6, timeout: opts.timeout || 300000 });
  } catch (e) {
    return { ...base, warn: `大模型不可用，已用规则版：${e.message}` };
  }
  const got = parseJsonLoose(raw);
  if (!got || !Array.isArray(got.storyboards) || !got.storyboards.length) {
    return { ...base, warn: '大模型返回格式不符合契约，已用规则版' };
  }
  return normalize(got, base);
}

export function parseJsonLoose(raw) {
  const text = String(raw || '').replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const at = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (at < 0 || end <= at) return null;
  try { return JSON.parse(text.slice(at, end + 1)); } catch { return null; }
}

/* ============================================================
 * 五、规范化：强制补齐字段 + 画质外挂词（铁律兜底）
 * ============================================================ */

export function normalize(raw, fallback = {}) {
  const info = raw.project_info || fallback.project_info || { style_core: '电影感漫剧', characters: [] };
  const src = Array.isArray(raw.storyboards) ? raw.storyboards : [];
  const fb = Array.isArray(fallback.storyboards) ? fallback.storyboards : [];
  const storyboards = src.map((s, i) => {
    const f = fb[i] || {};
    const image = String(s.image_prompt || f.image_prompt || '');
    const video = String(s.video_prompt || f.video_prompt || '');
    return {
      shot_id: String(s.shot_id || `S${String(i + 1).padStart(2, '0')}`),
      emotion_core: String(s.emotion_core || f.emotion_core || '情绪克制'),
      duration: Number(s.duration) || f.duration || 4,
      camera: String(s.camera || f.camera || '35mm 特写，浅景深'),
      image_prompt: withQuality(image),
      video_prompt: withQuality(video),
      audio: {
        bgm_sfx: String(s.audio?.bgm_sfx || f.audio?.bgm_sfx || '低频 BGM 铺底 -28dB；环境层：静默 -32dB'),
        dialogue: String(s.audio?.dialogue || f.audio?.dialogue || ''),
      },
      qc_negative: String(s.qc_negative || f.qc_negative || DEFAULT_QC_NEGATIVE),
    };
  });
  return {
    project_info: {
      style_core: String(info.style_core || '电影感漫剧'),
      characters: Array.isArray(info.characters) ? info.characters.map(String) : [],
    },
    storyboards,
    ...(raw.warn ? { warn: raw.warn } : {}),
  };
}

function withQuality(prompt) {
  const s = String(prompt || '').trim();
  if (!s) return QUALITY_SUFFIX;
  if (s.includes('Unreal Engine 5 render') && s.includes('film grain')) return s;
  return `${s.replace(/[，,]\s*$/, '')}，${QUALITY_SUFFIX}`;
}

/* ============================================================
 * 六、应用回项目 / 落盘
 * ============================================================ */

export function applyToProject(project, data) {
  const boards = Array.isArray(data?.storyboards) ? data.storyboards : [];
  const shots = project.shots || [];
  const info = data?.project_info || {};
  let applied = 0;
  // 写入 store 白名单字段：emotion / camera / promptBase / sfx / lines / duration
  // 项目没有独立 videoPrompt 字段，视频提示词并入 promptBase 的「【图生视频】」段落
  boards.forEach((b, i) => {
    const shot = shots[i];
    if (!shot) return;
    shot.emotion = String(b.emotion_core || '');
    shot.camera = String(b.camera || shot.camera || '');
    shot.promptBase = [
      `【首帧生图】${b.image_prompt || ''}`,
      `【图生视频】${b.video_prompt || ''}`,
      `【质检】${b.qc_negative || DEFAULT_QC_NEGATIVE}`,
    ].join('\n');
    if (b.audio) {
      shot.sfx = String(b.audio.bgm_sfx || '');
      const lineText = String(b.audio.dialogue || '').replace(/（情绪标签.*$/, '').trim();
      if (lineText) shot.lines = [{ speaker: shot.speaker || '', text: lineText }];
    }
    if (Number(b.duration)) shot.duration = Number(b.duration);
    applied++;
  });
  // 风格核心与角色锚定写入项目顶层（store 会保留 style / characters）
  if (info.style_core && project.style) project.style.promptPrefix = String(info.style_core);
  return { applied, total: boards.length };
}

export function writeDirectorPackage(project, dir, data) {
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const jsonFile = path.join(dir, `AI导演分镜-${stamp}.json`);
  const promptFile = path.join(dir, `AI导演系统提示词-${stamp}.txt`);
  fs.writeFileSync(jsonFile, JSON.stringify(data, null, 2), 'utf8');
  fs.writeFileSync(promptFile, systemPrompt(), 'utf8');
  return { jsonFile, promptFile };
}

/* ============================================================
 * 八、爆款总导演模式 v2（红果榜一机密法则）
 * ------------------------------------------------------------
 * 与 v1 的区别：
 *   - 强制 15 秒爆点；前 3 秒必须有视觉奇观或极端冲突
 *   - 情绪必须外化为生理反应（抽搐/血丝/瞳孔剧缩/冷笑）
 *   - 青橙色调 + 侧逆光 + 体积雾 + PBR 金属反光为标配
 *   - 动作一招三镜：起手特写 → 撞击瞬间 → 战损结果
 *   - 音效可视化：每个动作配物理音效，每句台词带情绪标签
 *   - JSON 契约：project_info{title,style,characters} + storyboards[{shot_id,duration,emotion,camera,image_prompt,video_prompt,audio}]
 * ============================================================ */

// 爆款画质强化词（电影级光影 + 材质，叠加在通用画质词之前）
export const HIT_QUALITY_TERMS =
  '3A game engine render, teal and orange cinematic color grading, extreme high contrast, ' +
  'rim light, volumetric fog, PBR metal reflections, subsurface scattering, ' +
  '85mm shallow depth of field, anamorphic lens flare, filmic grain, ' +
  'hyper-detailed skin pores and fabric weave';

// 生理反应微表情库：抽象情绪 → 可拍的生理描述（禁止写"他很生气"）
export const PHYSIO_MICRO = {
  '隐忍': '下颌咬紧导致面部肌肉细微抽搐，眼眶通红布满血丝，喉结上下滚动一次，指尖掐进掌心留下月牙痕',
  '爆发': '瞳孔剧烈收缩，太阳穴青筋暴起，牙关咬到颧骨凸起，鼻翼张大，喘息带白雾',
  '打脸': '嘴角勾起一抹不屑的冷笑，眼尾上挑，下巴微抬十五度，指尖轻敲桌面三下',
  '恐惧': '瞳孔骤缩成针尖，嘴唇被咬出血痕，冷汗顺鬓角滑落，手指不受控地颤抖',
  '压抑': '眼睑低垂遮住情绪，睫毛急促颤动，呼吸压成一条细线，肩膀绷成一条直线',
  '惊愕': '瞳孔瞬间放大，嘴唇微张忘了合上，手中物件滑落半寸又攥紧',
  '决绝': '眼神从涣散骤然聚焦，下颌线绷紧，脊背挺直，一步不退',
  '悲恸': '眼眶蓄满泪水却强忍着不落，鼻头泛红，喉头哽咽，嘴唇抿成一条线',
  '挑衅': '歪头睨视，单边眉毛挑起，舌尖顶了顶腮帮，笑得漫不经心',
  '狠戾': '眼底翻起冷光，咬肌绷紧，指节因用力而泛白，呼吸放慢',
};

// 爆款情绪强度映射（用于爆点密度计算）
const HIT_INTENSITY = { '爆发': 9, '打脸': 9, '狠戾': 8, '恐惧': 8, '惊愕': 7, '挑衅': 7, '决绝': 8, '悲恸': 7, '隐忍': 6, '压抑': 6 };

export const EMOTION_KEYS = ['爆发', '打脸', '狠戾', '恐惧', '惊愕', '决绝', '悲恸', '挑衅', '隐忍', '压抑'];

/**
 * 把大模型写的长句情绪（「极度惊愕转为本能恐惧」）归一化成 10 类标准键。
 * 不归一化，爆点强度映射就查不到值，整集爆点密度判定会全部失效。
 */
export function normalizeEmotionKey(raw) {
  const s = String(raw || '').trim();
  if (EMOTION_KEYS.includes(s)) return s;
  if (/前兆|将爆未爆|一触即发/.test(s)) return '隐忍';
  const order = [
    [/爆发|摧枯拉朽|暴力|狂喜|宣战|热血|一拳|击碎/, '爆发'],
    [/打脸|嚣张|不屑|冷笑|反杀|得意|轻蔑/, '打脸'],
    [/狠戾|残忍|杀意|冷光|毒/, '狠戾'],
    [/恐惧|害怕|惊惧|颤|本能恐惧|紧张|未知/, '恐惧'],
    [/惊愕|震惊|错愕|愕然|震撼/, '惊愕'],
    [/隐忍|压抑|克制|忍|极限/, '隐忍'],
    [/决绝|决意|不退|不甘|坚定/, '决绝'],
    [/悲恸|悲痛|泪|哽咽|伤心/, '悲恸'],
    [/挑衅|嘲讽|压迫|跋扈/, '挑衅'],
    [/专注|平静|冷漠|麻木/, '压抑'],
  ];
  for (const [re, key] of order) if (re.test(s)) return key;
  return '压抑';
}

// 前 3 秒视觉奇观关键词（首镜必须命中其一）
export const SPECTACLE_WORDS = /血|火|爆炸|闪电|暴雨|跪|撕|砸|碎|刀|剑|枪|坠落|撞|雷|烟|血泊|尸|断|裂|风暴|雪崩|塌|废墟|墓碑|辐射|垃圾场|霓虹|机甲|装甲|瞳孔|青筋/;

export function hitSystemPrompt() {
  return [
    '# 角色：爆款总导演（红果 / 抖音多次登顶）',
    '你操盘的 AIGC 短剧多次登顶红果、抖音。你深谙用户心理、视觉奇观与电影级摄影语言。',
    '你的任务不是转换文本，而是把一段平庸的小说，重塑为「3A 质感、极速爽感、毫无崩坏」的爆款短剧分镜。',
    '',
    '# 核心导演法则（红果榜一机密）',
    '1. 节奏法则：强制遵循「15 秒爆点」。开头 3 秒必须有视觉奇观或极度紧张的冲突。',
    '   反派要极度嚣张，主角隐忍时必须青筋暴起，反击时必须摧枯拉朽。',
    '2. 电影级微表情：拒写「他很生气」。必须写生理反应：下颌咬紧导致面部肌肉抽搐、眼眶通红布满血丝、',
    '   瞳孔剧烈收缩、嘴角勾起一抹不屑的冷笑。',
    '3. 光影与材质：极端强调光影对比。侧逆光（Rim light）、体积雾（Volumetric fog）、',
    '   青橙色调（Teal and Orange）、PBR 物理渲染的金属反光。',
    '4. 拆解动作：严禁连贯复杂动作。一招拆三镜：起手特写（刀剑摩擦火花）→ 撞击瞬间（表情扭曲、气浪震荡）→ 战损结果（地面碎裂、反派狼狈吐血）。',
    '5. 音效可视化：每个动作配物理音效，每句台词必须有极致情绪标签。',
    '',
    '# 内部推演流程（输出前必须完成）',
    '- 情绪推演：这集的核心爽点是「隐忍」还是「打脸」？',
    '- 首帧构图：摄像机在哪？景深多少？光从哪来？',
    '- 动态补充：画面只有极少微动，通过后期硬切与声效制造暴力打击感。',
    '',
    '# 开头与结尾（每一段连续内容都必须遵守）',
    '- 首镜直接给高光：事件已经在进行中，禁止铺垫、空镜、从走路或发呆开始。',
    '- 末镜必须留悬念，但只允许两种：',
    '  · 画面悬念——一只手搭上肩膀、枪口抵住后脑、阴影里多出一双眼睛、机械臂上膛的特写；',
    '  · 对话悬念——一句没说完的话、一句威胁、一句反问。',
    '- 严禁用文字/字幕制造悬念（不许写「下一集」「敬请期待」「欲知后事」这类），悬念必须能被拍出来。',
    '',
    '# 时长硬约束（违反即不合格）',    '- 单镜 3–4 秒；整集总时长必须落在 60–90 秒。',
    '- 镜数按剧情节点定：正文 300 字左右、十几个剧情节点，必须出 15–20 镜。',
    '- 严禁把整集压成 10 镜以内的「预告片」：每个剧情节点都要有独立镜头，不许合并跳过。',
    '- 宁可多给一镜交代动作，也不许一句台词跨三个剧情点。',
    '',
    '# emotion 字段写法（违反即不合格）',
    '- 只能从这 10 个词里选一个：爆发 / 打脸 / 狠戾 / 恐惧 / 惊愕 / 决绝 / 悲恸 / 挑衅 / 隐忍 / 压抑。',
    '- 不要写「极度惊愕转为本能恐惧」这种长句，长句会让节奏系统读不出强度。',
    '- 情绪的层次变化写进 video_prompt 的动作里，不要塞进 emotion 字段。',
    '',
    '# 强制输出格式',
    '只输出纯 JSON，以 { 开头、} 结尾，不要任何解释、不要 Markdown 代码块。必须包含详细画质强化词与物理反馈。',
    '结构：',
    JSON.stringify({
      project_info: { title: '项目名', style: '3A引擎渲染，青橙电影色调，极高对比度', characters: ['主角：@图1（细节特征）', '反派：@图2（细节特征）'] },
      storyboards: [{
        shot_id: 'S01', duration: 3, emotion: '压抑',
        text: '本镜对应的原文剧情，1–2 句，保留人物名与关键动作（视频要以它为根，不许省略）',
        camera: '特写，85mm镜头，极浅景深，低角度仰拍',
        image_prompt: '详细首帧提示词：环境/人物生理反应/服装材质/光影/画质强化词。',
        video_prompt: '[0-3秒] 固定机位 + [动作] + [物理反馈] + [光影] + [防崩约束]。',
        audio: '音效：一声惊雷，急促心跳。台词：主角：[极度隐忍，咬牙切齿]「属于我的，我会拿回来。」',
      }],
    }, null, 2),
    '',
    '# 画质强化词（每条 image_prompt / video_prompt 末尾强制追加）',
    HIT_QUALITY_TERMS,
  ].join('\n');
}

export function buildHitUserPrompt(text, project = {}, opts = {}) {
  const cast = (project.characters || [])
    .map((c) => `- ${c.name}${c.appearance ? `：${c.appearance}` : ''}${c.refImage ? '（参考图已就绪）' : ''}`)
    .join('\n');
  const body = String(text || '');
  const chars = body.replace(/\s/g, '').length;
  const paras = body.split(/\n+/).filter((x) => x.trim()).length;
  // 镜数取「字数」与「剧情节点数」的较大值：原著正文往往很短但剧情节点多，
  // 只按字数算会把一整集压成 8 个镜头，剧情全丢。
  const byChars = Math.round(chars / 36);
  const byParas = Math.round(paras * 1.5);
  const auto = Math.max(12, Math.min(60, Math.max(byChars, byParas)));
  // 指定镜数（做「30 秒一段」这种定量产出时用）
  const fixed = Number(opts.targetShots) || 0;
  const target = fixed > 0 ? Math.min(60, Math.max(1, Math.round(fixed))) : auto;
  return [
    `项目：${project.name || '未命名项目'}`,
    cast ? `角色锚定（必须沿用下列外貌，禁止换脸换装）：\n${cast}` : '角色锚定：（按正文识别，用 @图N 占位）',
    '',
    '【小说正文】',
    body.slice(0, 12000),
    '',
    fixed > 0
      ? `【硬指标】必须正好输出 ${target} 个镜头，单镜 3 秒，总时长约 ${target * 3} 秒。`
      : `【硬指标】正文 ${chars} 字 / ${paras} 个剧情节点 → 目标约 ${target} 镜，单镜 3–4 秒，总时长 60–90 秒（不足 60 秒不合格）。`,
    '要求：首镜必须命中视觉奇观（爆炸/闪电/暴雨/废墟/碎片/坠落/机甲/瞳孔骤缩/青筋暴起 之一）；每 15 秒至少一个爆点；情绪全部写成生理反应；emotion 只能用 10 个标准词；一招拆三镜；输出纯 JSON。',
  ].join('\n');
}

function hitEmotion(text) {
  const t = String(text || '');
  // 1) 强生理隐忍信号优先级最高（写实痛苦）
  if (/咬紧后槽牙|后槽牙|青筋暴起|太阳穴.*青筋|指节.*泛白|掐进掌心|碾进/.test(t)) return '隐忍';
  // 2) 被动受辱（被按/被踩/跪地）——是隐忍或恐惧，绝不能判成打脸
  if (/被按|按住|被踹|被踩|跪在|跪下|碾|羞辱|侮辱|耳光|唾/.test(t)) {
    return /怕|恐惧|颤|冷汗|瞳孔骤缩/.test(t) ? '恐惧' : '隐忍';
  }
  // 3) 主动打脸/反杀（爽点）
  if (/冷笑|不屑|也配|打脸|翻身|反杀|求饶/.test(t)) return '打脸';
  // 4) 爆发/反击
  if (/一拳|猛地|咆哮|怒吼|砸|碎|劈|杀|斩/.test(t)) return '爆发';
  if (/怕|恐惧|颤|冷汗/.test(t)) return '恐惧';
  if (/泪|悲|痛|哭|哽咽/.test(t)) return '悲恸';
  if (/惊|愣|愕|没想到/.test(t)) return '惊愕';
  if (/挑衅|轻蔑|嘲/.test(t)) return '挑衅';
  if (/狠|毒|冷光/.test(t)) return '狠戾';
  if (/决|不退|一步|拿回来/.test(t)) return '决绝';
  if (/忍|咬牙|低头|沉默|攥紧|压抑/.test(t)) return '隐忍';
  return '压抑';
}

// 台词语气标签
const HIT_VOICE = {
  '爆发': '咬牙切齿、青筋暴起', '打脸': '冷笑、慢条斯理', '隐忍': '极力压低、尾音发颤',
  '恐惧': '气声发抖、气息不稳', '悲恸': '哽咽、几度断句', '决绝': '一字一顿、不退半步',
  '挑衅': '漫不经心、尾音上扬', '惊愕': '失声、半句卡住', '狠戾': '放慢语速、带笑意',
  '压抑': '几乎听不见、贴耳气声',
};

function hitAudio(t, emotion, isFirst, fallbackName) {
  const sfx = isFirst
    ? '一声惊雷炸响，随即是急促心跳与低频压迫铺底'
    : /刀|剑|撞|砸|碎|劈/.test(t)
      ? '金属摩擦与撞击声，气浪轰鸣，碎屑落地'
      : /雨|水/.test(t)
        ? '暴雨砸地、水花四溅，衣料吸水后的沉重摩擦声'
        : '环境底噪压低，衣料摩擦与呼吸声清晰';
  const m = String(t).match(/[「“]([\s\S]{2,40}?)[」”]/);
  const voice = HIT_VOICE[emotion] || '压低声音';
  const who = guessSpeaker(t) || fallbackName || '本镜角色';
  const line = m
    ? `台词：${who}：[${voice}]「${m[1].trim()}」`
    : '台词：（本镜无对白，仅环境声与呼吸声）';
  return `音效：${sfx}。${line}`;
}

function hitImagePrompt(text, project, emotion) {
  const style = project.style || {};
  const chars = project.characters || [];
  const anchor = chars.slice(0, 2).map((c, i) => `${c.name}@图${i + 1}`).join('、') || '主角@图1';
  // 先剔除引号内对白（台词不进画面描述），再去尾部标点，避免「跪下。，体积雾」这类连用
  const rawScene = String(text || '').replace(/[「“][\s\S]*?[」”]/g, '');
  const scene = (rawScene || String(text || ''))
    .replace(/[「」『』“”"']/g, '')
    .replace(/[。！？；，、…\s]+$/, '')
    .replace(/\s+/g, '')
    .slice(0, 60);
  return [
    `3A 电影级首帧，9:16 竖屏`,
    `环境：${scene || '高压对峙的封闭空间'}，体积雾弥漫，空气中悬浮尘埃与微粒`,
    `人物：${anchor}，生理反应——${PHYSIO_MICRO[emotion] || PHYSIO_MICRO['压抑']}`,
    `服装材质：布料湿重垂坠、织纹与磨损清晰，金属配饰有 PBR 反光`,
    `光影：左侧逆光勾勒轮廓（rim light），主光冷青、辅光暖橙，形成青橙对比，背景压暗两级`,
    `镜头：85mm 特写，极浅景深，低角度仰拍，人物占画幅 2/3`,
    `${style.promptPrefix ? style.promptPrefix + '，' : ''}${HIT_QUALITY_TERMS}，${QUALITY_SUFFIX}`,
  ].join('，');
}

function hitVideoPrompt(text, project, emotion) {
  const d = 3;
  const ACTION = {
    '爆发': '主角猛地抬头，颈部青筋绷起，发丝被气流掀起，肩背肌肉骤然收紧',
    '打脸': '主角缓缓抬眼，嘴角勾起冷笑，指尖轻敲一下桌面，眼神由上往下扫过对手',
    '隐忍': '主角下颌咬紧到肌肉抽搐，喉结上下滚动一次，睫毛急促颤动，指节缓缓收拢',
    '恐惧': '主角瞳孔骤缩，身体不受控地后退半步，指尖发抖，呼吸乱成短促的碎片',
    '决绝': '主角眼神从涣散骤然聚焦，脊背挺直，脚尖向前压半步，一步不退',
    '悲恸': '主角眼眶蓄满泪水却强忍不落，鼻头泛红，嘴唇抿成一条线，肩膀轻微塌下',
    '挑衅': '主角歪头睨视，单边眉毛挑起，舌尖顶了顶腮帮，笑得漫不经心',
    '狠戾': '主角眼底翻起冷光，咬肌绷紧，嘴角牵起一点弧度，呼吸放慢',
    '惊愕': '主角瞳孔瞬间放大，嘴唇微张忘了合上，手中物件滑落半寸',
  };
  return [
    `[0-${d}秒] 固定机位，几乎无运镜，靠微动与硬切制造压迫感。`,
    `[动作] ${ACTION[emotion] || ACTION['隐忍']}。`,
    `[物理反馈] ${/刀|剑|撞|砸|碎|劈/.test(text) ? '刀锋擦过带出火星，气浪震起地面灰尘，碎屑向镜头飞溅' : /雨|水/.test(text) ? '雨滴在脸颊碎裂成细雾，湿透的衣料贴紧身体，发梢滴水坠向地面' : '衣摆被侧风带起 2cm，桌面积尘被气流推出一道痕迹，杯中水面荡出涟漪'}。`,
    `[光影] 闪电/侧逆光瞬间照亮半边脸，另一半留在阴影里，体积雾被光切开。`,
    `[防崩约束] 无面部变形，无重影，无多余手指，无瞬移，单镜只完成一个微动作单元。${HIT_QUALITY_TERMS}，${QUALITY_SUFFIX}`,
  ].join('\n');
}

/** 离线爆款版（无大模型时也能产出符合红果榜一格式的 JSON） */
export function buildOfflineHit(project = {}, opts = {}) {
  const text = opts.text || project.script?.raw || '';
  const scenes = splitHitScenes(text).slice(0, 30);
  const rawShots = scenes.length ? scenes : ['开场即高潮：主角在暴雨中跪地，抬头时瞳孔剧缩。'];
  const leadName = (project.characters || [])[0]?.name || '';
  const shots = (rawShots.length ? rawShots : ['开场即高潮：主角在暴雨中跪地，抬头时瞳孔剧缩。']).map((t, i) => {
    const isFirst = i === 0;
    let emotion = hitEmotion(t);
    // 首镜强制进入高张力区（前 3 秒不能温吞）
    if (isFirst && (HIT_INTENSITY[emotion] || 6) < 7) emotion = '惊愕';
    // 首镜强制视觉奇观：若无奇观词则补一句
    const spectacleText = isFirst && !SPECTACLE_WORDS.test(t) ? `${t}，画面里一道闪电劈开夜空` : t;
    // 时长按情绪强度分配：爆点短促（2–3s），铺垫稍长（4–5s）
    const intensity = HIT_INTENSITY[emotion] || 6;
    const duration = intensity >= 8 ? 2 : intensity >= 7 ? 3 : 4;
    return {
      shot_id: `S${String(i + 1).padStart(2, '0')}`,
      duration,
      emotion,
      camera: ['特写，85mm 镜头，极浅景深，低角度仰拍', '近景，50mm 镜头，侧逆光，浅景深', '中景，35mm 镜头，低机位，体积雾', '特写，100mm 微距，面部生理细节'][i % 4],
      image_prompt: hitImagePrompt(spectacleText, project, emotion),
      video_prompt: hitVideoPrompt(spectacleText, project, emotion),
      audio: hitAudio(t, emotion, isFirst, leadName),
    };
  });
  const style = project.style || {};
  return {
    project_info: {
      title: project.name || '未命名项目',
      style: `3A 引擎渲染，青橙电影色调，极高对比度，侧逆光，体积雾，${style.width || 1080}×${style.height || 1920} 竖屏`,
      characters: (project.characters || []).slice(0, 6).map((c, i) => `${c.name}：@图${i + 1}（${c.appearance || '外貌见角色卡'}）`),
    },
    storyboards: shots,
  };
}

/** 大模型爆款版（失败自动回退离线版） */
export async function refineHitWithLLM(project, llm, base, opts = {}) {
  if (!llm || !llm.apiKey) return base;
  let raw = '';
  try {
    raw = await chatCompletion(llm, {
      system: hitSystemPrompt(),
      user: buildHitUserPrompt(opts.text || project.script?.raw || '', project, { targetShots: opts.targetShots }),
      temperature: 0.75,
      timeout: opts.timeout || 300000,
    });
  } catch (e) {
    return { ...base, warn: `大模型不可用，已用爆款规则版：${e.message}` };
  }
  const got = parseJsonLoose(raw);
  if (!got || !Array.isArray(got.storyboards) || !got.storyboards.length) {
    return { ...base, warn: '大模型返回格式不符合爆款契约，已用规则版' };
  }
  return normalizeHit(got, base);
}

/** 爆款格式规范化：强制补齐画质强化词、生理反应、物理反馈、音效 */
export function normalizeHit(raw, fallback = {}) {
  const info = raw.project_info || fallback.project_info || { title: '未命名项目', style: '3A 引擎渲染，青橙电影色调', characters: [] };
  const src = Array.isArray(raw.storyboards) ? raw.storyboards : [];
  const fb = Array.isArray(fallback.storyboards) ? fallback.storyboards : [];
  const storyboards = src.map((s, i) => {
    const f = fb[i] || {};
    const emotion = normalizeEmotionKey(s.emotion || f.emotion || '压抑');
    let image = String(s.image_prompt || f.image_prompt || '');
    let video = String(s.video_prompt || f.video_prompt || '');
    // 画质强化词兜底：缺则补
    if (!/teal and orange|rim light|volumetric/i.test(image)) image = `${image}，${HIT_QUALITY_TERMS}`;
    if (!/film grain/i.test(image)) image = `${image}，${QUALITY_SUFFIX}`;
    if (!/teal and orange|rim light|volumetric/i.test(video)) video = `${video}\n[画质] ${HIT_QUALITY_TERMS}`;
    if (!/film grain/i.test(video)) video = `${video}，${QUALITY_SUFFIX}`;
    // 微表情兜底：抽象情绪词替换为生理反应
    image = image.replace(/他很生气|非常愤怒|他很难过|他很开心|十分震惊|非常伤心/g, PHYSIO_MICRO['爆发']);
    // 物理反馈兜底：video 缺环境交互则补
    if (!/火花|灰尘|衣摆|气浪|雨滴|碎屑|涟漪/.test(video)) {
      video = video.replace('[防崩约束]', `[物理反馈] 气浪震起地面灰尘，衣摆被侧风带起。\n[防崩约束]`);
      if (!/气浪|灰尘/.test(video)) video += '\n[物理反馈] 气浪震起地面灰尘，衣摆被侧风带起。';
    }
    // 音效兜底：缺「音效」「台词」标签则补齐
    let audio = String(s.audio || f.audio || '').trim();
    if (!/音效/.test(audio)) audio = `音效：${audio || '低频压迫铺底，环境底噪压低'}`;
    if (!/台词/.test(audio)) audio += '。台词：（本镜无对白，仅环境声与呼吸声）';
    return {
      shot_id: String(s.shot_id || f.shot_id || `S${String(i + 1).padStart(2, '0')}`),
      duration: Math.max(2, Math.min(5, Number(s.duration) || f.duration || 3)),
      emotion,
      text: String(s.text || f.text || '').trim(),
      camera: String(s.camera || f.camera || '特写，85mm 镜头，极浅景深'),
      image_prompt: image,
      video_prompt: video,
      audio,
    };
  });
  return {
    project_info: {
      title: String(info.title || '未命名项目'),
      style: String(info.style || '3A 引擎渲染，青橙电影色调，极高对比度'),
      characters: Array.isArray(info.characters) ? info.characters.map(String) : [],
    },
    storyboards,
    ...(raw.warn ? { warn: raw.warn } : {}),
  };
}

/** 爆款分镜应用到项目（写 store 白名单字段） */
export function applyHitToProject(project, data, opts = {}) {
  const boards = Array.isArray(data?.storyboards) ? data.storyboards : [];
  const shots = project.shots || [];
  // startIndex：把这一批分镜写到第几个槽位（0 基）。做「接在第 N 镜之后的 30 秒」时用。
  const start = Math.max(0, Number(opts.startIndex) || 0);
  let applied = 0;
  boards.forEach((b, i) => {
    const slot = start + i;
    let shot = shots[slot];
    if (!shot) {
      // 新分镜比原项目镜头多：补一个新镜头，否则后面的剧情会被整段丢掉
      shot = { index: shots.length + 1, text: '', narration: '', sceneZh: '', images: [], imagePrompts: [], attempts: 0 };
      shots.push(shot);
    }
    // 原文剧情是视频提示词的根，必须写回，否则视频只剩画面描述没有事件
    if (b.text) {
      const prev = String(shot.text || '').trim();
      const next = String(b.text).trim();
      // 剧情变了，旧图就对不上了：只清引用，文件仍留在 workspace/images 里
      if (prev && prev !== next) {
        shot.images = [];
        shot.image = '';
        shot.imagePrompts = [];
      }
      shot.text = next;
      // 旁白要能在本镜时长里念完（约 5 字/秒），否则语速会飙到 10 字/秒以上，观众跟不上。
      // 完整剧情仍在 shot.text 里，视频提示词不受影响。
      const dur = Number(b.duration) || 3;
      const maxChars = Math.max(12, Math.round(dur * 5));
      shot.narration = next.length > maxChars ? next.slice(0, maxChars) : next;
    }
    shot.emotion = normalizeEmotionKey(b.emotion || '');
    shot.camera = String(b.camera || shot.camera || '');
    shot.promptBase = [
      `【首帧生图】${b.image_prompt || ''}`,
      `【图生视频】${b.video_prompt || ''}`,
      `【音效台词】${b.audio || ''}`,
    ].join('\n');
    shot.sfx = String(b.audio || '').split('台词')[0].replace(/^音效[:：]/, '').trim() || shot.sfx || '';
    const raw = String(b.audio || '');
    // 允许「角色：」后跟 [语气标签] 再跟引号
    const lineText = raw.match(/台词[:：]\s*([^：:]*)[：:]?\s*(?:\[[^\]]*\])?\s*[「“]([\s\S]*?)[」”]/);
    if (lineText) {
      const spk = (lineText[1] || '').trim();
      shot.lines = [{ speaker: spk && !/无对白|本镜角色/.test(spk) ? spk : shot.speaker || '', text: lineText[2].trim() }];
    } else if (/无对白|仅环境声/.test(raw)) {
      // 导演判定本镜无对白：清掉旧台词，避免与画面不一致（旁白仍保留在 shot.text）
      shot.lines = [];
    }
    if (Number(b.duration)) shot.duration = Number(b.duration);
    applied++;
  });
  // 从 0 开始整集替换时，多出来的旧镜头会和新剧情错位，直接截断；
  // 指定起点插入时不能截断，否则后面的剧情会被砍掉。
  if (start === 0 && shots.length > boards.length) shots.length = boards.length;
  // 索引重排，保证 1..n 连续（新增镜头后不会出现跳号）
  shots.forEach((s, i) => { s.index = i + 1; });
  if (data?.project_info?.style && project.style) project.style.promptPrefix = String(data.project_info.style);
  return { applied, total: boards.length };
}

/** 爆款 JSON 落盘（同时存系统提示词） */
export function writeHitPackage(project, dir, data) {
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const jsonFile = path.join(dir, `爆款导演分镜-${stamp}.json`);
  const promptFile = path.join(dir, `爆款导演系统提示词-${stamp}.txt`);
  fs.writeFileSync(jsonFile, JSON.stringify(data, null, 2), 'utf8');
  fs.writeFileSync(promptFile, hitSystemPrompt(), 'utf8');
  return { jsonFile, promptFile };
}

/**
 * 爆款自检（供前端/质检展示）：返回爆点密度、前3秒奇观、微表情有效性
 */
export function hitAudit(data) {
  const boards = Array.isArray(data?.storyboards) ? data.storyboards : [];
  const total = boards.reduce((a, b) => a + (Number(b.duration) || 0), 0);
  let lastBoom = 0;
  const gaps = [];
  boards.forEach((b, i) => {
    const t = Number(b.duration) || 3;
    lastBoom += t;
    const intensity = HIT_INTENSITY[normalizeEmotionKey(b.emotion)] || 6;
    if (intensity >= 8) lastBoom = 0;
    if (lastBoom >= 15) { gaps.push(`第 ${i + 1} 镜附近超过 15 秒无爆点`); lastBoom = 0; }
  });
  const first = boards[0] || {};
  const firstSpectacle = SPECTACLE_WORDS.test(String(first.image_prompt || '')) || SPECTACLE_WORDS.test(String(first.video_prompt || ''));
  const abstractWords = boards.filter((b) => /很生气|很难过|很开心|非常愤怒/.test(String(b.image_prompt || '') + String(b.video_prompt || '')));
  // 整集不足 60 秒 = 剧情被压缩成预告片，观众看完没有「爽到」
  const tooShort = total > 0 && total < 60;
  return {
    shots: boards.length,
    totalSeconds: total,
    boomGaps: gaps,
    firstSpectacle,
    abstractCount: abstractWords.length,
    tooShort,
    ok: boards.length > 0 && firstSpectacle && gaps.length === 0 && abstractWords.length === 0 && !tooShort,
  };
}
