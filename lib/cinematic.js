import { offlinePrompt } from './pipeline.js';

export const NEGATIVE_VIDEO_EN = [
  'static frozen frame with no movement',
  'characters remaining completely motionless',
  'blurry drifting focus',
  'character face changing to a different person mid-shot',
  'face inconsistent with previous shot',
  'flickering or jumping frames',
  'abrupt jump cut',
  'temporal discontinuity',
  'warped anatomy',
  'extra limbs or fingers',
  'distorted hands',
  'background changing unexpectedly',
  'unwanted camera shake or unstable framing',
  'watermark or text overlay',
  'subtitles or burned-in text',
].join(', ');

export const NEGATIVE_VIDEO_ZH = [
  '整镜静帧没有任何动作',
  '人物完全静止不动',
  '焦点模糊漂移',
  '人物脸型中途换成另一个人',
  '人物脸与上一镜不一致',
  '闪烁或跳帧',
  '画面突然切断',
  '时间连续性断裂',
  '身体比例畸形',
  '多余肢体或手指',
  '手部变形',
  '背景无由突变',
  '不必要的抖动或画面不稳',
  '水印或文字覆盖',
  '字幕或烧录文字',
].join('，');

export const CAMERA_MOVES = [
  { id: 'auto', name: '自动（按景别与情绪选）', en: '', hint: '特写推近、全景横移、情绪镜手持' },
  { id: 'push', name: '缓慢推近', en: 'slow dolly-in, gradually tightening on the subject', hint: '情绪递进、揭示表情' },
  { id: 'pull', name: '缓慢拉远', en: 'slow dolly-out, revealing the surrounding space', hint: '结尾、孤立感、交代环境' },
  { id: 'pan', name: '水平横移', en: 'smooth horizontal tracking shot', hint: '展示空间、群像、走路' },
  { id: 'tilt', name: '垂直摇', en: 'slow vertical tilt from bottom to top', hint: '人物登场、压迫感' },
  { id: 'follow', name: '斯坦尼康跟拍', en: 'steadicam follow shot, camera moving with the subject', hint: '行走、追逐、长镜头感' },
  { id: 'handheld', name: '手持晃动', en: 'subtle handheld camera, slight natural shake', hint: '冲突、争吵、失控' },
  { id: 'orbit', name: '环绕', en: 'slow orbit around the subject', hint: '高光时刻、对峙' },
  { id: 'static', name: '静帧定镜', en: 'locked-off static shot, no camera movement', hint: '对白、凝视、留白' },
];

/* ===== P0-3 生理反应微表情库 =====
 * 原则：禁止写「他很生气」这类抽象词，必须写可被摄像机拍到的生理反应。
 * 英文用于英文提示词，中文用于中文提示词，键名与分镜 emotion 字段对齐。
 */
const EMOTION_EN = {
  愤怒: 'jaw clenched until the facial muscles twitch, bloodshot eyes, pupils contracting, temple veins standing out',
  爆发: 'pupils contracting violently, temple veins bulging, jaw locked so hard the cheekbones protrude, nostrils flared, breath leaving as white vapor',
  打脸: 'one corner of the mouth curled into a cold sneer, outer eye corners lifted, chin raised fifteen degrees, fingertips tapping the table three times',
  隐忍: 'jaw clenched so hard the facial muscles twitch, eyes reddened and shot with blood vessels, throat bobbing once, fingertips digging crescent marks into the palm',
  压抑: 'eyelids lowered to hide the emotion, lashes trembling rapidly, breath pressed into a thin line, shoulders locked into a straight line',
  恐惧: 'pupils shrunk to needle points, lips bitten until blood shows, cold sweat sliding down the temple, fingers trembling beyond control',
  惊慌: 'pupils shrunk to needle points, lips bitten until blood shows, cold sweat sliding down the temple, fingers trembling beyond control',
  惊愕: 'pupils dilating instantly, lips parted and forgotten, an object slipping half an inch in the hand before being caught',
  惊讶: 'pupils dilating instantly, lips parted and forgotten, an object slipping half an inch in the hand before being caught',
  决绝: 'gaze snapping from scattered to focused, jawline tightening, spine straightening, one step forward with no retreat',
  悲恸: 'eyes brimming with tears that refuse to fall, nose reddening, throat catching, lips pressed into a single line',
  悲伤: 'eyes brimming with tears that refuse to fall, nose reddening, throat catching, lips pressed into a single line',
  委屈: 'eyes brimming with tears held back, lower lip slightly pushed out, head dropping a few degrees',
  挑衅: 'head tilted with a sidelong stare, one eyebrow raised, tongue pushing against the cheek, an offhand smile',
  狠戾: 'cold light rising in the eyes, masseter muscle locked, knuckles whitening with force, breathing slowed',
  得意: 'chin lifted, one corner of the mouth higher than the other, eyes narrowed with satisfaction',
  温柔: 'gaze softening, pupils relaxing, the corner of the mouth lifting a few millimetres, breathing steady',
  冷漠: 'eyes flat and unfocused past the subject, facial muscles slack, no micro-movement at all',
  期待: 'eyes darting toward the door, breath held for half a beat, fingers tightening then releasing',
};

/** 中文生理反应映射（与英文一一对应，供中文提示词使用） */
export const EMOTION_PHYSIO_ZH = {
  愤怒: '下颌咬紧到面部肌肉抽搐，眼眶通红布满血丝，瞳孔收缩，太阳穴青筋暴起',
  爆发: '瞳孔剧烈收缩，太阳穴青筋暴起，牙关咬到颧骨凸起，鼻翼张大，喘息带白雾',
  打脸: '嘴角勾起一抹不屑的冷笑，眼尾上挑，下巴微抬十五度，指尖轻敲桌面三下',
  隐忍: '下颌咬紧导致面部肌肉细微抽搐，眼眶通红布满血丝，喉结上下滚动一次，指尖掐进掌心留下月牙痕',
  压抑: '眼睑低垂遮住情绪，睫毛急促颤动，呼吸压成一条细线，肩膀绷成一条直线',
  恐惧: '瞳孔骤缩成针尖，嘴唇被咬出血痕，冷汗顺鬓角滑落，手指不受控地颤抖',
  惊慌: '瞳孔骤缩成针尖，嘴唇被咬出血痕，冷汗顺鬓角滑落，手指不受控地颤抖',
  惊愕: '瞳孔瞬间放大，嘴唇微张忘了合上，手中物件滑落半寸又攥紧',
  惊讶: '瞳孔瞬间放大，嘴唇微张忘了合上，手中物件滑落半寸又攥紧',
  决绝: '眼神从涣散骤然聚焦，下颌线绷紧，脊背挺直，一步不退',
  悲恸: '眼眶蓄满泪水却强忍着不落，鼻头泛红，喉头哽咽，嘴唇抿成一条线',
  悲伤: '眼眶蓄满泪水却强忍着不落，鼻头泛红，喉头哽咽，嘴唇抿成一条线',
  委屈: '眼眶蓄着泪不肯落，下唇微微前努，头低下去几分',
  挑衅: '歪头睨视，单边眉毛挑起，舌尖顶了顶腮帮，笑得漫不经心',
  狠戾: '眼底翻起冷光，咬肌绷紧，指节因用力而泛白，呼吸放慢',
  得意: '下巴抬起，一边嘴角高过另一边，眼睛满意地眯起',
  温柔: '眼神放软，瞳孔松弛，嘴角上扬几毫米，呼吸平稳',
  冷漠: '目光虚焦越过对方，面部肌肉松弛，没有任何微表情',
  期待: '眼神往门口飘，呼吸屏住半拍，手指收紧又松开',
};

/* ===== P0-4 青橙光影 / 侧逆光 / 体积雾 / PBR 词库 =====
 * 画面质感的最短路径：不换模型，只把这些词结构化注入首帧与视频提示词。
 */
export const LIGHTING_PRESETS = {
  'rim-light': {
    zh: '侧逆光勾勒轮廓（rim light），发丝与肩线有一道亮边，面部一半在暗部',
    en: 'strong rim light tracing the silhouette, a bright edge along the hair and shoulder line, half the face falling into shadow',
  },
  'volumetric-fog': {
    zh: '体积雾中光柱可见，空气里悬浮微粒与尘埃',
    en: 'volumetric fog with visible light shafts, dust and particles suspended in the air',
  },
  'teal-orange': {
    zh: '青橙对比色调，暗部冷青、高光暖橙',
    en: 'teal and orange color grading, cyan shadows against warm orange highlights',
  },
  'pbr-reflection': {
    zh: 'PBR 物理渲染，金属与皮革有真实反光与粗糙度',
    en: 'PBR shading with physically accurate metal and leather reflections and visible roughness',
  },
  'high-contrast': {
    zh: '极高对比度，背景压暗两级，主光只打亮主体',
    en: 'extreme high contrast, background two stops under, key light isolating the subject',
  },
};

const LIGHTING_ALIAS = [
  [/青橙|teal|orange/i, 'teal-orange'],
  [/侧逆光|逆光|rim\s*light|轮廓光/i, 'rim-light'],
  [/体积雾|雾|fog|volumetric/i, 'volumetric-fog'],
  [/pbr|金属反光|材质|reflection/i, 'pbr-reflection'],
  [/高对比|对比度|contrast/i, 'high-contrast'],
];

/** 按项目 style 解析该用哪几组光影预设；默认「侧逆光 + 青橙」这对爆款组合 */
export function resolveLighting(style = {}) {
  const hay = [style.lighting, style.promptPrefix, style.preset, style.name, style.scene]
    .filter(Boolean).join(' ');
  const picked = [];
  for (const [re, key] of LIGHTING_ALIAS) {
    if (re.test(hay) && !picked.includes(key)) picked.push(key);
  }
  if (!picked.length) picked.push('rim-light', 'teal-orange');
  if (picked.length === 1) picked.push(picked[0] === 'teal-orange' ? 'rim-light' : 'teal-orange');
  return picked.slice(0, 3);
}

/** 组装成一段可直接拼进提示词的光影描述 */
export function buildLightingLine(style = {}, zh = true) {
  return resolveLighting(style)
    .map((k) => (zh ? LIGHTING_PRESETS[k]?.zh : LIGHTING_PRESETS[k]?.en))
    .filter(Boolean)
    .join('，');
}


const STRUCT_MARK = 'cinematic beat:';

function hash(s) {
  let h = 0;
  for (let i = 0; i < String(s).length; i++) h = (h * 31 + String(s).charCodeAt(i)) | 0;
  return Math.abs(h);
}

function sceneKey(shot) {
  return shot.sceneId || shot.sceneZh || 'default';
}

export function autoCamera(shot) {
  const type = String(shot.shotType || '');
  const emo = String(shot.emotion || '');
  if (/大特写|特写/.test(type)) return 'push';
  if (/全景|远景|大全景/.test(type)) return 'pan';
  if (/愤怒|决绝|惊慌|冲突/.test(emo) || /忽然|猛地|冲|砸|打/.test(String(shot.text || ''))) return 'handheld';
  if (/隐忍|压抑|悲恸/.test(emo)) return 'push';
  if (/悲伤|温柔|委屈/.test(emo)) return 'static';
  return ['push', 'pan', 'follow', 'static'][(Number(shot.index) || 0) % 4];
}

export function seedForShot(project, shot, cast = []) {
  if (Number(shot.seed) > 0) return Number(shot.seed);
  let base = 0;
  for (const c of cast || []) {
    if (Number(c.seed) > 0) { base = Number(c.seed); break; }
  }
  if (!base) base = (hash(sceneKey(shot)) % 900000) + 100000;
  const same = (project.shots || []).filter((s) => sceneKey(s) === sceneKey(shot));
  const pos = Math.max(0, same.findIndex((s) => s.index === shot.index));
  const offset = pos === 0 ? 0 : 10 + ((pos * 17) % 31);
  return base + offset;
}

export function stripCinematic(text) {
  const s = String(text || '');
  const i = s.indexOf(' | ' + STRUCT_MARK);
  if (i >= 0) return s.slice(0, i);
  return s;
}

function buildStructure(shot) {
  const emo = EMOTION_EN[String(shot.emotion || '').trim()] || 'a restrained inner state';
  return [
    STRUCT_MARK,
    `opening state: ${emo} held in the eyes, body frozen from the previous beat`,
    'main action: one clear gesture with readable hand placement and weight shift',
    'environment response: fabric, hair and airborne dust react to the movement, background light shifts',
    'new information: a small detail enters the frame edge and pulls the eye toward the next cut',
    'ending state: pose settles, gaze anchored toward the next shot',
  ].join(', ');
}

function buildStructureZh(shot) {
  const emo = String(shot.emotion || '').trim() || '克制的内在情绪';
  return [
    STRUCT_MARK,
    `起始状态：${emo}藏在眼神里，身体停在上一个动作的余势`,
    '主体动作：一个明确的手势，手部位置与重心转移清晰可读',
    '环境响应：衣料、发丝和浮尘随动作反应，背景光线随之变化',
    '新信息：画面边缘进入一个小细节，把视线引向下一镜',
    '结束状态：姿态稳定下来，视线朝向下一个镜头',
  ].join('，');
}

/** 从爆款格式的 promptBase 里取出某一段（【首帧生图】/【图生视频】/【音效台词】） */
function hitSegment(text, tag) {
  const m = String(text || '').match(new RegExp(`【${tag}】([\\s\\S]*?)(?=【|$)`));
  return m ? m[1].trim() : '';
}

/** 去掉导演动作设计里自带的机位描述，机位只由【唯一运镜】一处决定 */
function stripCameraFromHit(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (s.includes(' + ')) {
    const parts = s.split(/\s*\+\s*/).map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1) return parts.slice(1).join(' + ');
  }
  const lines = s.split(/\n/).map((x) => x.trim()).filter(Boolean);
  if (lines.length > 1 && /^\[0-\d+秒?\]/.test(lines[0])) return lines.slice(1).join('\n');
  return s;
}

export function buildCinematicPrompt({ shot, scene, cast = [], style = {}, cameraId = 'auto', seed = 0 }) {
  // 爆款模式的 promptBase 塞了三段（首帧/视频/音效），生图只能用【首帧生图】那一段，
  // 否则音效文字和时间轴会污染画面。
  const firstFrame = hitSegment(shot.promptBase, '首帧生图');
  const source = stripCinematic(firstFrame || shot.promptBase || shot.promptEn).trim();
  const base = source || offlinePrompt(shot, { style, characters: cast }).promptEn;
  const camId = cameraId && cameraId !== 'auto' ? cameraId : autoCamera(shot);
  const cam = CAMERA_MOVES.find((c) => c.id === camId) || CAMERA_MOVES[1];
  const zh = style.promptLang !== 'en';
  const sceneStr = zh ? (scene?.name || '') : (scene?.en || '');
  const beat = zh ? buildStructureZh(shot) : buildStructure(shot);
  const extra = [];
  if (sceneStr && !base.includes(sceneStr)) extra.push(zh ? `场景层：${sceneStr}` : `scene layer: ${sceneStr}`);
  extra.push(zh ? cam.name : cam.en);
  // P0-4：光影材质词库结构化注入（青橙 / 侧逆光 / 体积雾 / PBR），已在基准里则不重复
  const lightLine = buildLightingLine(style, zh);
  if (lightLine && !/rim\s*light|青橙|teal and orange/i.test(base)) {
    extra.push(zh ? `光影与材质：${lightLine}` : `lighting and material: ${lightLine}`);
  }
  // P0-3：情绪必须是生理反应，不是抽象名词
  const physio = zh ? EMOTION_PHYSIO_ZH[String(shot.emotion || '').trim()] : EMOTION_EN[String(shot.emotion || '').trim()];
  if (physio && !base.includes(physio.slice(0, 12))) {
    extra.push(zh ? `生理反应：${physio}` : `physiological reaction: ${physio}`);
  }
  extra.push(beat);
  let promptEn = [base, ...extra].join(' | ');
  if (promptEn.length > 3600) promptEn = promptEn.slice(0, 3600);
  return { promptEn, cameraZh: cam.name, cameraEn: cam.en, seed, beat };
}

const ACTION_VERBS_ZH = [
  '撕', '摔', '扔', '砸', '踩', '踢', '踹',
  '捡', '拾', '抓', '攥', '握', '抬', '举',
  '拽', '扯', '推', '搡', '拉', '拖',
  '跪', '蹲', '瘫坐', '坐', '站', '起身',
  '哭', '流泪', '眼眶泛红', '咬唇', '紧抿嘴',
  '盯', '瞪', '怒视', '瞥', '低头', '抬头', '凝视',
  '转身', '后退', '冲', '撞', '扑', '抱',
  '翻找', '翻', '扒', '挖', '掏', '摸索', '搜寻', '捡起', '拾起',
  '拍', '按', '敲', '指', '戳',
  '鞠躬', '弯腰', '低头哈腰',
  // 战斗 / 爆发类
  '跃起', '跳', '跳起', '腾空', '翻滚', '闪避', '躲开', '劈', '砍', '斩',
  '挥', '甩', '刺', '扫', '崩', '裂', '碎', '爆闪', '爆发', '轰鸣',
  '飞向', '飞出', '坠落', '砸落', '撞碎', '碾', '咆哮', '嘶吼', '怒吼',
  // 变形 / 机械 / 科幻类
  '合成', '拼接', '组装', '变形', '展开', '启动', '点亮', '亮起', '闪烁',
  '伸手', '触碰', '按下', '插入', '拔出', '装载', '激活',
  // 移动 / 追逐类
  '奔跑', '狂奔', '追', '逃', '逼近', '逼近', '爬', '攀', '钻',
];

/* ===== 多机位提示词合并 =====
 * 一镜的 4-5 条机位提示词是给「生图」用的（多角度提高出图成功率）。
 * 视频是「一个连续镜头」，不能把 4 个机位角度都写进去（会打架），
 * 需要提炼它们共同的画面要素（画风/环境/光线/人物），合成一条总描述。
 * 同时过滤古代场景模板污染（科幻项目里的瓷碗/竹篮/晾衣绳）。
 */
const POLLUTION_WORDS = ['1980 年代中国乡镇', '1980年代中国乡镇', '瓷碗', '竹篮', '晾衣绳', '电线杆', '旧桌椅腿', '地砖裂纹', '土墙', '瓦房'];

function stripPollution(text) {
  let s = String(text || '');
  for (const w of POLLUTION_WORDS) s = s.split(w).join('');
  // 清理过滤后留下的空括号、孤立顿号、断句残渣
  s = s.replace(/[（(]\s*如?\s*[、,，]*\s*[、,，]*\s*[)）]/g, '');
  s = s.replace(/[（(][\s、,，]*[)）]/g, '');
  s = s.replace(/、{2,}/g, '、');
  s = s.replace(/[，,]\s*[，,]+/g, '，');
  s = s.replace(/、\s*(?=[，。；）)])/g, '');
  s = s.replace(/、等/g, '等');
  s = s.replace(/[，,]\s*的(年代|时代)/g, '');
  s = s.replace(/有与/g, '有');
  s = s.replace(/的与/g, '的');
  s = s.replace(/^[，、\s]+|[，、\s]+$/g, '');
  return s;
}

// 机位提示词里的模板句，与真实剧情无关，合并时丢弃
const TEMPLATE_NOISE = /画面中不出现人物|纯环境画面|一帧只做|镜头固定|作为.*形象参考|位置与姿态承接|主体人物站立的空间|远处的房屋轮廓|具体道具|等环境标识/;

// 「画面总述」里不该出现的机位/构图/光影碎片（这些由运镜段和光影段单独负责）
const COMPOSITION_NOISE = /构图|定焦|景深|虚化|俯拍|平视|仰拍|俯视|三分法|画幅|焦段|镜头|光|阴影|色调|氛围|年代|时代|像素|超高清|质感|比例/;

/* 解析单条机位提示词的结构化段落（主体 / 动作表情 / 场景 / 光影） */
function parsePromptSegments(prompt) {
  const lines = String(prompt || '').split('\n');
  const pick = (label) => {
    const l = lines.find((x) => x.trim().startsWith(label));
    if (!l) return '';
    const i = l.search(/[:：]/);
    return i >= 0 ? l.slice(i + 1).trim() : '';
  };
  return {
    subject: pick('主体'),
    action: pick('动作/表情'),
    scene: pick('场景'),
    light: pick('光影与氛围'),
  };
}

/* 合并多机位「主体」段：按 | 切块，取 5 条机位的共识块（出现 >= 2 次），整块去重 */
export function mergeShotVisual(shot = {}, style = {}) {
  const segs = (Array.isArray(shot.imagePrompts) ? shot.imagePrompts : [])
    .map((x) => parsePromptSegments(x && x.prompt))
    .filter((p) => p.subject);
  if (!segs.length) return '';

  const counts = new Map(); // 去掉标点的指纹 -> { text, n }
  for (const seg of segs) {
    for (const raw of seg.subject.split('|')) {
      const b = stripPollution(raw).trim();
      if (b.length < 4) continue;
      if (TEMPLATE_NOISE.test(b)) continue;
      // 再按逗号切，剔除构图/机位/光影碎片，只留场景与画风
      for (const piece of b.split(/[，,]/)) {
        const p = stripPollution(piece).trim();
        if (p.length < 4) continue;
        if (COMPOSITION_NOISE.test(p)) continue;
        const key = p.replace(/[\s，。、；：,]/g, '');
        if (!key) continue;
        if (!counts.has(key)) counts.set(key, { text: p, n: 0 });
        counts.get(key).n += 1;
      }
    }
  }
  const common = [...counts.values()].filter((x) => x.n >= 2).map((x) => x.text);
  const styleCore = stripPollution(String(style.promptPrefix || '').split('，')[0]).trim();
  const coreKey = styleCore.replace(/[\s，。、；：,]/g, '');
  const rest = common.filter((p) => p.replace(/[\s，。、；：,]/g, '') !== coreKey);
  const merged = [styleCore, ...rest].filter(Boolean);
  // 环境描述全被模板过滤时，用场记场景名兜底
  const fallbackScene = stripPollution(String(shot.sceneName || '')).slice(0, 30);
  if (merged.length <= 1 && fallbackScene) merged.push(fallbackScene);

  /* 关键补强：上面只合并了「人物长什么样」，视频还缺「这镜在哪」。
   * 机位的「场景」段带着本镜环境，跨 4-5 个机位基本一致，取共识后并入画面总述。
   * 否则视频会只剩人物特写，环境一起丢，看着像抠图贴背景。
   */
  const sceneLine = pickSceneConsensus(segs, shot);
  // 场景段常与剧情原文同源，重复写会白占 token 并让模型分不清主次
  const plotKey = String(shot.text || shot.narration || '').replace(/\s/g, '');
  const sceneClauses = sceneLine ? sceneLine.split(/[，,]/).filter(Boolean) : [];
  const dupCount = sceneClauses.filter((c) => plotKey.includes(c.replace(/\s/g, ''))).length;
  const duplicated = sceneClauses.length > 0 && dupCount >= Math.ceil(sceneClauses.length * 0.7);
  const out = [styleCore, duplicated ? '' : sceneLine, ...rest].filter(Boolean);
  return [...new Set(out)].join('，').slice(0, 460);
}

/** 从多机位的「场景」段提取环境共识：剔除运镜/声音碎片，保留空间与氛围描述 */
function pickSceneConsensus(segs, shot = {}) {
  const buckets = new Map();
  for (const seg of segs) {
    let s = stripPollution(seg.scene).replace(/[。！？]+$/, '').trim();
    if (!s) continue;
    for (const clause of s.split(/[，,。；;]/)) {
      let c = clause.trim();
      if (c.length < 6) continue;
      // 剔除运镜、声音、纯动作句：这些由运镜段和音效负责，不该进画面总述
      if (/镜头|画面|运镜|推近|拉远|摇|移|切|声音|声渐|咆哮声|音效|传来/.test(c)) continue;
      // 剥掉机位词但保留环境（「无人机高空俯视整片城市废墟」→「整片城市废墟」）
      c = c.replace(/无人机|高空|航拍|俯视|仰视|俯拍|仰拍|低角度|高角度|机位|镜头/g, '').replace(/^[的地得，、\s]+/, '').trim();
      if (c.length < 5) continue;
      const key = c.replace(/[\s，。、；：,]/g, '');
      if (!key) continue;
      if (!buckets.has(key)) buckets.set(key, { text: c, n: 0 });
      buckets.get(key).n += 1;
    }
  }
  const ranked = [...buckets.values()].sort((a, b) => b.n - a.n || b.text.length - a.text.length);
  const picked = ranked.slice(0, 2).map((x) => x.text);
  if (picked.length) return picked.join('，');
  return stripPollution(String(shot.sceneName || '')).slice(0, 40);
}

/* 合并多机位「光影与氛围」段，取最高频的一条 */
function pickLighting(shot = {}) {
  const segs = (Array.isArray(shot.imagePrompts) ? shot.imagePrompts : [])
    .map((x) => stripPollution(parsePromptSegments(x && x.prompt).light).trim())
    .filter(Boolean);
  if (!segs.length) return '';
  const counts = new Map();
  for (const s of segs) counts.set(s, (counts.get(s) || 0) + 1);
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? best[0].slice(0, 60) : '';
}

/* 提取本镜的「动作剧情」：shot.sceneZh 本身就是完整动作描述，
 * 机位提示词的「场景」段与它同源（多机位重复 5 次）。优先 sceneZh。 */
/* 纯景别/构图/角度参数（如「大远景，中心构图，微仰拍」），不是动作剧情 */
const META_PARAM_RE = /大远景|远景|全景|中景|中近景|近景|特写|大特写|微距|中心构图|三分法|引导线|对称构图|对角线|微仰拍|微俯拍|俯拍|平拍|仰拍|平视|俯视|仰视|镜头|机位|角度|构图/g;
function isMetaOnly(s) {
  const rest = String(s || '').replace(META_PARAM_RE, '').replace(/[\s，,。、；：]/g, '');
  return rest.length < 6;
}

export function extractShotAction(shot = {}) {
  const good = (s) => {
    const t = stripPollution(String(s || '')).replace(/\s+/g, ' ').trim();
    return t && !isMetaOnly(t) && ACTION_VERBS_ZH.some((v) => t.includes(v)) ? t : '';
  };
  // 动作句里常混着机位短语（「无人机高空俯视…画面快速推近」），
  // 机位由【唯一运镜】统一负责，这里必须剔掉，否则两条指令互相打架。
  const stripCam = (s) => String(s || '')
    .split(/[，,]/)
    .filter((c) => c.trim() && !/镜头|画面|运镜|推近|拉远|横移|摇|航拍|俯视|仰视|跟拍|切换|景深|机位/.test(c))
    .join('，')
    .replace(/^[，、\s]+|[，、\s]+$/g, '');

  // 1) shot.sceneZh：只有含动作词才算剧情动作
  //    引擎自动生成的 sceneZh 往往只是「近景，引导线构图，俯拍」这类构图参数，不能当动作
  const fromScene = good(shot.sceneZh);
  if (fromScene) return stripCam(fromScene).slice(0, 180);

  // 2) 机位提示词的「场景」段
  const fromPrompts = [...new Set(
    (Array.isArray(shot.imagePrompts) ? shot.imagePrompts : [])
      .map((x) => good(parsePromptSegments(x && x.prompt).scene))
      .filter(Boolean)
  )];
  if (fromPrompts[0]) return stripCam(fromPrompts[0]).slice(0, 180);

  // 3) 兜底：台词/旁白本身就是事件描述
  const plot = good(shot.text || shot.narration);
  return plot ? stripCam(plot).slice(0, 180) : '';
}

/* 从剧情文本抓取「可演的动作短句」，优先于单词级匹配。
 * 例：「程乞踩上机械鞋一跃而起（震屏）…一刀劈向赵废头的机械臂炮」
 * → ['程乞踩上机械鞋一跃而起','一刀劈向赵废头的机械臂炮']
 */
function extractActionPhrases(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return [];
  const clauses = s.split(/[。！？；;\n]+/).map((x) => x.trim()).filter(Boolean);
  const out = [];
  for (const c of clauses) {
    if (c.length < 4) continue;
    if (!ACTION_VERBS_ZH.some((v) => c.includes(v))) continue;
    if (c.length > 46) {
      const sub = c.split(/[，,]/).map((p) => p.trim()).find((p) => p.length >= 4 && ACTION_VERBS_ZH.some((v) => p.includes(v)));
      if (sub) out.push(sub);
    } else {
      out.push(c.replace(/[（(][^）)]*[)）]/g, '').trim());
    }
    if (out.length >= 2) break;
  }
  return out.filter(Boolean);
}

function pickActions(text) {
  const s = String(text || '');
  const found = [];
  for (const v of ACTION_VERBS_ZH) {
    if (s.includes(v) && !found.includes(v)) found.push(v);
    if (found.length >= 3) break;
  }
  return found;
}

/* ===== 动作强度评估：决定这一镜值不值得花真视频的钱 =====
 * 行业做法：武戏/大动作走真视频，文戏/空镜/字幕走图片运镜。
 * 真视频按秒计费（Seedance mini 约 0.5 元/秒），无动作的镜头生成了也是「会呼吸的静止图」。
 */
const MOTION_STRONG = [
  '扑', '冲', '撞', '砸', '踢', '踹', '撕', '摔', '扔', '挥', '砍', '劈',
  '闪', '躲', '逃', '追', '狂奔', '打斗', '搏斗', '爆炸', '轰', '崩', '裂', '碎',
  '变身', '合成', '启动', '觉醒', '爆发', '崩坏', '塌', '喷', '溅',
];
const MOTION_WEAK = [
  '转身', '回头', '抬头', '低头', '抬手', '举起', '伸手', '握紧', '颤抖',
  '后退', '蹲', '站起', '坐下', '跪下', '盯', '瞪', '瞥', '扫视', '摸索',
];

export function assessMotion(shot = {}) {
  const text = String(shot.text || shot.content || '');
  const camera = String(shot.camera || '') + String(shot.shotType || '');
  const emotion = String(shot.emotion || '');

  const strong = [...new Set(MOTION_STRONG.filter((v) => text.includes(v)))];
  const weak = [...new Set(MOTION_WEAK.filter((v) => text.includes(v)))];
  const reasons = [];
  let score = 0;

  if (strong.length) { score += 60; reasons.push('强动作：' + strong.join('、')); }
  if (weak.length) { score += 25; reasons.push('肢体动作：' + weak.join('、')); }
  if (/跟拍|追赶|快速拉近|快速切换|手持|晃动|摇镜|甩镜/.test(camera)) { score += 20; reasons.push('运镜暗示动态'); }
  if (/爆发|愤怒|惊慌|恐惧|激烈|紧张/.test(emotion)) { score += 15; reasons.push('情绪张力'); }
  if (/固定|空镜|大远景|无人机|俯拍/.test(camera)) { score -= 15; reasons.push('静态构图'); }
  if (/检测到|警告|系统|【|】|旁白|字幕/.test(text)) { score -= 20; reasons.push('字幕/系统提示型'); }

  score = Math.max(0, Math.min(100, score));
  const level = score >= 55 ? 'high' : score >= 30 ? 'medium' : 'low';
  return {
    score,
    level,
    reasons,
    recommend: level === 'low' ? 'zoompan' : 'video',
    label: level === 'high' ? '强动作·值得真视频' : level === 'medium' ? '有动作·可生成' : '静态·建议运镜',
  };
}

/* ===== 极速降本工作流 · 成本分级路由 =====
 * 铁律：static_2D 不生成视频（video_prompt 为空，后期 FFmpeg 推拉）；
 *       micro_video 走免费/低价通道（当前实现为免费生图 + 运镜）；
 *       high_dynamic 才允许调用 Seedance 付费接口，且一集内 ≤15%、单镜 ≤3 秒。
 */
export const RENDER_MODE = {
  STATIC: 'static_2D',
  MICRO: 'micro_video',
  HIGH: 'high_dynamic',
};
export const HIGH_DYNAMIC_RATIO = 0.15;
export const HIGH_DYNAMIC_MAX_SECONDS = 3;

const HIGH_DYNAMIC_WORDS = [
  '爆炸', '轰', '崩', '裂', '碎', '砸', '撞', '劈', '砍', '挥', '拳', '踢', '踹', '扑', '冲',
  '狂奔', '打斗', '搏斗', '反击', '反杀', '爆发', '觉醒', '变身', '合成', '法术', '技能',
  '闪电', '雷击', '坍塌', '喷', '溅', '击碎', '粉碎', '掀', '撕裂', '坠落', '横扫', '摧枯拉朽',
  '一拳', '撞飞', '震', '掀翻', '炸', '烧', '击穿',
];
const MICRO_WORDS = [
  '微表情', '发丝', '飘动', '眼神', '睫毛', '呼吸', '颤抖', '咬紧', '攥', '握紧', '嘴角',
  '瞳孔', '汗', '泪', '眉头', '视线', '衣料', '衣角', '披风', '轻晃', '微动', '涟漪', '一瞬',
  '扬起', '飘', '闪动', '轻颤', '眼神一', '缓缓',
];
const STATIC_WORDS = [
  '对话', '说道', '问', '答', '站着', '站立', '静止', '环视', '望向', '坐着', '沉默',
  '字幕', '系统', '提示', '旁白', '空镜', '远景', '环境', '走廊', '对视', '凝视', '等待',
  '介绍', '显示', '检测到', '警告',
];

/** 单镜基础判定（不含全局配额，配额由 planRenderModes 统一裁决） */
export function assessRenderMode(shot = {}) {
  const text = `${shot.text || ''}${shot.narration || ''}`;
  const emotion = String(shot.emotion || '');
  const camera = `${shot.camera || ''}${shot.shotType || ''}`;
  const high = HIGH_DYNAMIC_WORDS.filter((w) => text.includes(w));
  const micro = MICRO_WORDS.filter((w) => text.includes(w));
  const stat = STATIC_WORDS.filter((w) => text.includes(w));
  const strongEmotion = /爆发|打脸|狠戾|惊愕|狂喜|暴怒|决绝|反杀/.test(emotion);
  const dynamicCamera = /跟拍|甩镜|手持|快速|冲击|推进|晃动/.test(camera);

  let score = 0;
  if (high.length) score += 60 + Math.min(high.length, 4) * 5;
  if (strongEmotion) score += 20;
  if (dynamicCamera) score += 10;
  if (micro.length) score += Math.min(micro.length, 3) * 8;
  if (stat.length) score -= 15;
  if (/检测到|警告|【|字幕|旁白/.test(text)) score -= 20;
  score = Math.max(0, Math.min(100, score));

  let mode = RENDER_MODE.STATIC;
  if (high.length && score >= 55) mode = RENDER_MODE.HIGH;              // 高燃候选（还要过 15% 配额）
  else if (score >= 25 || micro.length || strongEmotion) mode = RENDER_MODE.MICRO;

  const reasons = [];
  if (high.length) reasons.push('高燃词：' + high.slice(0, 4).join('、'));
  if (micro.length) reasons.push('微动态：' + micro.slice(0, 3).join('、'));
  if (stat.length) reasons.push('静态词：' + stat.slice(0, 3).join('、'));
  if (strongEmotion) reasons.push('高张力情绪');
  if (dynamicCamera) reasons.push('动态运镜');
  if (!reasons.length) reasons.push('默认静态处理');
  return { mode, highCandidate: mode === RENDER_MODE.HIGH, score, reasons };
}

/** 项目级分级规划：应用 15% 配额与 3 秒上限，返回每镜裁决 */
export function planRenderModes(shots = [], opts = {}) {
  const list = Array.isArray(shots) ? shots : [];
  const ratio = Number(opts.ratio) > 0 ? Number(opts.ratio) : HIGH_DYNAMIC_RATIO;
  const capSeconds = Number(opts.capSeconds) > 0 ? Number(opts.capSeconds) : HIGH_DYNAMIC_MAX_SECONDS;
  const quota = Math.floor(list.length * ratio);
  const base = list.map((s) => ({ index: s.index, ...assessRenderMode(s) }));
  const candidates = base.filter((x) => x.highCandidate).sort((a, b) => b.score - a.score);
  const highIdx = new Set(candidates.slice(0, quota).map((x) => x.index));

  const modes = new Map();
  for (const x of base) {
    const shot = list.find((s) => s.index === x.index) || {};
    const mode = highIdx.has(x.index)
      ? RENDER_MODE.HIGH
      : (x.mode === RENDER_MODE.HIGH ? RENDER_MODE.MICRO : x.mode);
    modes.set(x.index, {
      index: x.index,
      mode,
      score: x.score,
      reasons: x.reasons,
      downgraded: x.highCandidate && !highIdx.has(x.index),   // 超配额被降级
      cappedDuration: mode === RENDER_MODE.HIGH
        ? Math.min(capSeconds, Number(shot.duration) || capSeconds)
        : null,
    });
  }
  const all = [...modes.values()];
  const counts = {
    [RENDER_MODE.STATIC]: all.filter((x) => x.mode === RENDER_MODE.STATIC).length,
    [RENDER_MODE.MICRO]: all.filter((x) => x.mode === RENDER_MODE.MICRO).length,
    [RENDER_MODE.HIGH]: all.filter((x) => x.mode === RENDER_MODE.HIGH).length,
  };
  return {
    modes, quota, capSeconds, ratio, counts, total: list.length,
    highIndices: all.filter((x) => x.mode === RENDER_MODE.HIGH).map((x) => x.index),
    downgradedIndices: all.filter((x) => x.downgraded).map((x) => x.index),
  };
}

export function buildVideoPrompt({ project, shot, cast = [], scene, style = {}, cameraId = 'auto', provider = '' }) {
  /* 铁律 2：static_2D 的 video_prompt 必须为空，明确交给后期镜头推拉 */
  const renderMode = String(shot.render_mode || '').trim();
  if (renderMode === RENDER_MODE.STATIC) {
    return {
      promptEn: '', negativeEn: '', zhPrompt: '', zhNegative: '', cameraEn: '',
      renderMode,
      note: 'static_2D：video_prompt 为空，不调用视频接口；后期用 FFmpeg 镜头推拉（Ken Burns）成片。',
    };
  }
  /* 铁律 · 首帧极致法：付费镜头只写低动态，禁止「他挥剑砍了过去」这类大动作 */
  const lowDynamic = renderMode === RENDER_MODE.HIGH;
  const zh = style.promptLang !== 'en';
  const camId = cameraId && cameraId !== 'auto' ? cameraId : autoCamera(shot);
  const cam = CAMERA_MOVES.find((c) => c.id === camId) || CAMERA_MOVES[1];
  const emotion = String(shot.emotion || '').trim();
  const emoEn = EMOTION_EN[emotion] || 'a restrained inner state';

  // 本镜实际出场的角色：项目角色表是全集的，直接全塞进去会让没出场的人也出现在画面里
  const shotHay = `${shot.text || ''}${shot.narration || ''}${shot.sceneZh || ''}`;
  const appearing = cast.filter((c) => c.name && shotHay.includes(c.name));
  const useCast = appearing.length ? appearing : cast.slice(0, 1);

  const idx = (project?.shots || []).findIndex((s) => s.index === shot.index);
  const prev = idx > 0 ? (project.shots[idx - 1] || null) : null;
  const sameScene = !!(prev && (
    (prev.sceneId && shot.sceneId && prev.sceneId === shot.sceneId)
    || (prev.sceneZh && shot.sceneZh && prev.sceneZh === shot.sceneZh)
  ));

  // 剧情原文：视频的根。后面所有段落都围绕它，不能只描述长相
  const plotRaw = String(shot.text || shot.narration || '').replace(/\s+/g, ' ').replace(/[。！？.!?]+$/, '').trim();
  const sceneLabel = stripPollution(String(scene?.name || shot.sceneName || '')).slice(0, 30);
  const castLabel = useCast.map((c) => c.name).filter(Boolean).join('、');

  const anchorZh = sameScene
    ? `【画面一致性】沿用上一镜的同一场景${sceneLabel ? `（${sceneLabel}）` : ''}${castLabel ? `，人物是 ${castLabel}` : ''}，位置姿态承接上一镜，服装与发型完全一致`
    : `【画面一致性】${sceneLabel ? `本镜场景：${sceneLabel}，` : ''}${castLabel ? `人物：${castLabel}，` : ''}独立于前一镜的画面`;
  const anchorEn = sameScene
    ? `[continuity] same scene as previous shot${sceneLabel ? ` (${sceneLabel})` : ''}, characters ${castLabel || 'the subject'} hold positions consistent with the previous beat, costumes and hairstyles match exactly`
    : `[continuity] new scene, independent from previous shot`;

  const openZh = useCast.length
    ? useCast.map((c) => {
        const bits = [c.identity, String(c.appearance || '').slice(0, 26)].filter(Boolean);
        return `${c.name}${bits.length ? `（${bits.join('，')}）` : ''}起始姿态稳定，表情是${emotion || '与剧情匹配的自然神态'}`;
      }).join('；')
    : '';
  const openEn = useCast.length
    ? `${useCast.map((c) => `${c.name} (${c.identity || ''}) in starting pose, expression conveying ${emoEn}`).join('; ')}`
    : 'empty interior opening';

  const actions = pickActions(shot.text);
  // 动作优先取「剧情里可演的短句」，比单词更完整
  const actPhrases = extractActionPhrases(plotRaw);
  const shotAction = extractShotAction(shot);
  let actionZh = shotAction
    ? `核心动作（按剧情连贯演完，不跳步）：${shotAction.replace(/[。！？.\s]+$/, '')}`
    : actPhrases.length
      ? `核心动作（严格按顺序演完）：${actPhrases.join(' → ')}；每个动作都要有完整物理弧线——蓄力 → 发力 → 惯性收势，能看到重心转移、肌肉发力与衣物随动`
      : actions.length
        ? `核心动作：${actions.join(' → ')}；动作有完整的发力过程——起始蓄力 → 执行瞬间 → 力量释放 → 姿态回位，每个阶段对应身体不同部位的微动作`
        : `核心动作：人物有自然的呼吸与轻微节奏变化，衣料随呼吸微动，视线有一次有意识的移动`;
  let actionEn = shotAction
    ? `primary action sequence: ${shotAction.replace(/[。！？.\s]+$/, '')}; continuous, no skipped beats`
    : actPhrases.length
      ? `primary actions in order: ${actPhrases.join(' → ')}; each action has a full physical arc—tension build → execution → release → posture settle`
      : actions.length
        ? `primary actions: ${actions.join(' → ')}; each action has a full physical arc—tension build → execution → release → posture settle, with readable micro-movements at each stage`
        : `primary action: natural breathing rhythm with subtle tempo shift, clothing fabric breathing with chest rise and fall, one intentional gaze shift`;

  if (lowDynamic) {
    actionZh = `核心动作（低动态防崩坏）：镜头缓慢平移或极缓推进，人物全程保持起始姿势不变，不出现大幅肢体动作；只有周围的粒子、闪电、烟尘与火光剧烈闪烁流动，衣角与发丝被气流带起；爆发感交给后期闪光与音效剪辑`;
    actionEn = `primary action (low-dynamic, anti-collapse): camera pans slowly, subject holds the starting pose throughout with no large body movement; only surrounding particles, lightning, smoke and fire flicker intensely while fabric and hair drift in the airflow; the impact is created in post with flash frames and sound design`;
  }

  // P0-3：微表演必须是生理反应（可被镜头拍到），不接受「他很生气」这类抽象词
  const physioZh = EMOTION_PHYSIO_ZH[emotion] || '克制的内在情绪全部通过生理细节外化';
  const microZh = `微表演细节（只写生理反应，不许演情绪名词）：${physioZh}；眼神光反射随情绪变化，咬肌绷紧程度可见，眉间细纹深浅可辨，手部姿态（握拳/放松/颤抖/抓握）清晰`;
  const microEn = `micro-acting details (physiological only, never abstract emotion): ${emoEn}; eye catchlights shift with emotion, jaw tension visible at the temple, brow creases readable, hand posture readable`;

  // P0-4：光影与材质独立成段，保证每镜都带青橙/侧逆光/体积雾/PBR
  const lightPresetZh = `光影与材质：${buildLightingLine(style, true)}；材质细节到布料织纹、皮革纹理与金属高光`;
  const lightPresetEn = `lighting and material: ${buildLightingLine(style, false)}; material detail down to fabric weave, leather grain and metal specular`;

  const camZh = cam.name;
  const camEnFull = cam.en || 'locked-off static shot';

  // 环境响应必须跟场景走：废墟场景写「桌面尘埃」会真的生成一张桌子
  const indoor = /室|屋|房|仓|舱|走廊|店内|大厅|地下|车厢/.test(`${sceneLabel}${plotRaw}`);
  const envZh = indoor
    ? `环境随动作响应：衣料褶皱随动作方向变化，桌面细尘被气流推起，背景灯影随人物移动发生一次遮挡变化`
    : `环境随动作响应：衣料与披风被气流带起，地面尘土和碎屑被动作推起，背景火光与雾霭随人物移动产生一次明暗变化`;
  const envEn = `environmental response to movement: fabric folds shifting with action direction, dust and debris stirred by the movement airflow, background light and haze shifting once as the subject moves through it`;

  const duration = Math.max(2, Math.min(15, Math.round(Number(shot.duration) || 5)));
  let rhythmZh = `时间节奏：${duration} 秒内完整演完，前 30% 是起始蓄力、中间 40% 是动作高潮、后 30% 是余势与姿态稳定；动作不压缩不跳步，每一帧都有可观察的微变化`;
  let rhythmEn = `rhythm: ${duration} seconds total; first 30% tension build, middle 40% action peak, final 30% settling; no frame skipping, every frame has observable micro-change`;
  if (lowDynamic) {
    rhythmZh = `时间节奏：不超过 3 秒的慢动作氛围片段，全程匀速缓慢，只有环境粒子在变化；不演完整打斗，不做动作跳步`;
    rhythmEn = `rhythm: no more than 3 seconds of slow-motion atmosphere, gradual continuous camera move, only environmental particles change; no full fight choreography, no skipped beats`;
  }

  const tweak = String(provider || '').toLowerCase();
  const tweakZh = [];
  const tweakEn = [];
  if (tweak.includes('seedance') || tweak.includes('volc')) {
    tweakEn.push('gradual and natural, no sudden movement');
    tweakZh.push('渐变自然，没有突然的动作跳变');
  }
  if (tweak.includes('minimax') || tweak.includes('h3')) {
    tweakEn.push('performance-driven acting, body language readable');
    tweakZh.push('表演驱动型，肢体语言清晰可读');
  }
  if (tweak.includes('kling')) {
    tweakEn.push('smooth continuous motion, camera movement gradual');
    tweakZh.push('连续流畅运动，镜头运动渐变');
  }

  // ===== 视频总提示词：以剧情为根，多机位合并为一段画面总述 =====
  // 剧情内核：这一镜到底要演什么（视频不能只描述长相，必须有事件）
  const plotZh = plotRaw ? `【本镜剧情】${plotRaw.slice(0, 140)}` : '';

  // 画面总述：把 4-5 条机位提示词的共识要素合成一段（画风 + 环境 + 人物 + 光影）
  const visualZh = mergeShotVisual(shot, style);
  const lightZh = pickLighting(shot);
  const visualMerged = [visualZh, lightZh].filter(Boolean).join('，');
  const visualSeg = visualMerged ? `【画面总述】${visualMerged}` : '';

  const camLineZh = `【唯一运镜】整镜只用一个连续运镜：${camZh}。不得出现多机位切换、不得剪辑跳切，画面从头到尾是同一次拍摄`;

  // 爆款模式的【图生视频】段带着导演设计好的动作与物理反馈，直接并入视频提示词；
  // 但要把开头的机位/运镜去掉——机位统一由【唯一运镜】决定，两边都写会互相打架。
  const rawHitVideo = hitSegment(shot.promptBase, '图生视频').replace(/\[防崩约束\][\s\S]*$/, '').trim();
  const hitVideo = stripCameraFromHit(rawHitVideo);

  const lowDynamicSegZh = lowDynamic
    ? `【低动态防崩约束】只生成氛围片段：人物保持姿势，环境粒子、闪电与火光闪烁，禁止大幅肢体动作；两段氛围片段之间由后期插入白闪与金属音效，观众自行脑补爆发`
    : '';
  const lowDynamicSegEn = lowDynamic
    ? `[low-dynamic atmosphere only] subject holds pose, particles and lightning flicker, no large body movement; flash frames and impact SFX are added in post`
    : '';

  const zhPrompt = [
    plotZh,
    visualSeg,
    anchorZh,
    openZh,
    actionZh,
    lowDynamic ? lowDynamicSegZh : (hitVideo ? `【导演动作设计】${hitVideo}` : ''),
    microZh,
    lightPresetZh,
    camLineZh,
    envZh,
    rhythmZh,
    ...tweakZh,
  ].filter(Boolean).join('。').replace(/。{2,}/g, '。').replace(/。；/g, '；').replace(/；。/g, '；');

  const promptEn = [
    plotRaw ? `[story beat] ${plotRaw.slice(0, 140)}` : '',
    visualMerged ? `[visual summary] ${visualMerged}` : '',
    anchorEn, openEn, actionEn, microEn, lightPresetEn,
    lowDynamicSegEn,
    `[single continuous camera move] ${camEnFull}; no multi-angle cuts, no jump cuts, one uninterrupted take from start to finish`,
    envEn, rhythmEn, ...tweakEn,
  ].filter(Boolean).join('. ');

  const zhNegative = NEGATIVE_VIDEO_ZH;
  const negativeEn = NEGATIVE_VIDEO_EN;

  return {
    promptEn, negativeEn, zhPrompt, zhNegative, cameraEn: camEnFull,
    renderMode: renderMode || 'unclassified',
    note: lowDynamic ? 'high_dynamic：低动态氛围提示词（首帧极致法 / 防崩坏），单镜 ≤3 秒' : '',
  };
}
