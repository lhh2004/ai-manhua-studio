import fs from 'node:fs';
import path from 'node:path';
import { chatCompletion } from './ai.js';

const SENTENCE_END = /[。！？!?…]+/g;
const NOISE_PATTERNS = [
  /\bhttps?:\/\/\S+/g,
  /\(?\s*(本书|小说|著作权|版权).{0,20}?请勿.{0,10}/g,
  /淘宝|京东|微信公众号|扫码|关注\s*\+?\s*收藏|请记住本站|笔趣阁|顶点小说|八一中文/g,
  /^第[零一二三四五六七八九十百千\d]+章\s*[^\n]{0,40}?$/gm,
];

/* ===== 分镜脚本解析 =====
 * 换剧本时用：把外部写好的分镜表导进来，替代自动切分。
 * 支持三种格式：
 *   1) Markdown/文本表格：| 镜号 | 景别 | 时长 | 运镜 | 情绪 | 台词/画面 |
 *   2) 编号段落：S1 大远景·俯拍 9s 程乞在垃圾场翻找…
 *   3) JSON 数组：[{"index":1,"text":"…","shotType":"近景"}]
 */
const SHOT_TYPE_WORDS = ['大远景', '远景', '全景', '中景', '中近景', '近景', '特写', '大特写', '微距'];
const CAMERA_WORDS = ['跟拍', '推近', '拉远', '摇镜', '横移', '升降', '环绕', '手持', '固定', '航拍', '俯拍', '仰拍', '平视'];

function parseShotIndex(v) {
  const m = String(v || '').match(/\d{1,3}/);
  return m ? Number(m[0]) : 0;
}

function normalizeImportedShot(o) {
  const text = String(o.text || '').trim();
  if (!text) return null;
  return {
    index: Number(o.index) || 0,
    text,
    shotType: String(o.shotType || '').trim(),
    camera: String(o.camera || '').trim(),
    duration: Number(o.duration) || 5,
    emotion: String(o.emotion || '').trim(),
    sceneZh: '',
    promptEn: '',
    negative: '',
    image: null, audio: null, lipVideo: null, video: null,
    videoPrompt: null, videoNegative: null, videoCamera: null,
  };
}

/* 剥离正文开头的结构标记（景别·运镜·时长·情绪），直到剩下真正的画面/台词 */
function stripLeadingMeta(input) {
  const types = [...SHOT_TYPE_WORDS].sort((a, b) => b.length - a.length);
  let t = String(input || '').trim();
  for (let guard = 0; guard < 12 && t; guard++) {
    const before = t;
    t = t.replace(/^[\s|·•,，、:：\-—\/]+/, '');
    let hit = false;
    for (const w of types) {
      if (t.startsWith(w)) { t = t.slice(w.length); hit = true; break; }
    }
    if (!hit) {
      for (const w of CAMERA_WORDS) {
        if (t.startsWith(w)) { t = t.slice(w.length); hit = true; break; }
      }
    }
    const dm = t.match(/^\d+(?:\.\d+)?\s*(?:s|秒|sec)/i);
    if (dm) { t = t.slice(dm[0].length); hit = true; }
    const em = t.match(/^[【「\[]([^】」\]]{1,8})[】」\]]/);
    if (em) { t = t.slice(em[0].length); hit = true; }
    if (before === t) break;
    if (!hit) break;
  }
  return t.trim();
}

function parseShotBody(rest) {
  const s = String(rest || '');
  const out = { shotType: '', camera: '', duration: 0, emotion: '' };
  // 景别
  const st = SHOT_TYPE_WORDS.find((w) => s.includes(w));
  if (st) out.shotType = st;
  // 时长：9s / 9秒 / 9 秒
  const dm = s.match(/(\d+(?:\.\d+)?)\s*(?:s|秒|sec)/i);
  if (dm) out.duration = Number(dm[1]);
  // 运镜
  const cams = CAMERA_WORDS.filter((w) => s.includes(w));
  if (cams.length) out.camera = cams.join('·');
  // 情绪：【紧张】或「愤怒」
  const em = s.match(/[【「\[]([^】」\]]{1,8})[】」\]]/);
  if (em) out.emotion = em[1];
  out.text = stripLeadingMeta(s);
  return out;
}

export function parseStoryboardScript(raw) {
  const text = String(raw || '').replace(/\r\n?/g, '\n').trim();
  if (!text) return [];

  // 1) JSON 数组
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const data = JSON.parse(text);
      const arr = Array.isArray(data) ? data : (Array.isArray(data.shots) ? data.shots : null);
      if (arr) return arr.map(normalizeImportedShot).filter(Boolean);
    } catch { /* 不是 JSON，继续走文本解析 */ }
  }

  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  // 2) 表格
  const tableRows = lines.filter((l) => l.startsWith('|') && l.endsWith('|'));
  const dataRows = tableRows.filter((l) => !/^\|[\s\-:|]+\|$/.test(l));
  if (dataRows.length >= 2) {
    const cells = dataRows.map((l) => l.slice(1, -1).split('|').map((c) => c.trim()));
    const header = cells[0].map((h) => h.replace(/\s/g, ''));
    const col = (keys, def) => {
      for (let i = 0; i < header.length; i++) {
        if (keys.some((k) => header[i].includes(k))) return i;
      }
      return def;
    };
    const iNo = col(['镜号', '序号', '编号', 'shot', 'no'], 0);
    const iType = col(['景别', '镜别'], -1);
    const iDur = col(['时长', '秒', 'duration'], -1);
    const iCam = col(['运镜', '机位', '镜头'], -1);
    const iEmo = col(['情绪', '氛围', 'emotion'], -1);
    const iText = col(['台词', '画面', '内容', '描述', '正文', '情节', 'text'], -1);
    const bodyIdx = iText >= 0 ? iText : header.length - 1;
    return cells.slice(1)
      .map((r, i) => {
        const body = r[bodyIdx] || r[r.length - 1] || '';
        const parsed = parseShotBody([r[iType], r[iCam], r[iEmo], r[iDur], body].filter(Boolean).join(' '));
        return normalizeImportedShot({
          index: parseShotIndex(r[iNo]) || i + 1,
          shotType: iType >= 0 ? r[iType] : parsed.shotType,
          camera: iCam >= 0 ? r[iCam] : parsed.camera,
          emotion: iEmo >= 0 ? r[iEmo] : parsed.emotion,
          duration: iDur >= 0 ? Number(String(r[iDur]).replace(/[^\d.]/g, '')) : parsed.duration,
          text: body || parsed.text,
        });
      })
      .filter(Boolean);
  }

  // 3) 编号段落
  const blocks = [];
  let cur = null;
  for (const line of lines) {
    const m = line.match(/^[【\[]?\s*(?:S|镜号?|镜头|shot)?\s*(\d{1,3})\s*[】\]]?\s*[.、:：\-—|]?\s*(.*)$/i);
    if (m && m[1] && Number(m[1]) <= 999) {
      if (cur) blocks.push(cur);
      cur = { index: Number(m[1]), rest: m[2] || '' };
    } else if (cur) {
      cur.rest += ' ' + line;
    }
  }
  if (cur) blocks.push(cur);
  if (!blocks.length) return [];

  return blocks
    .map((b) => {
      const parsed = parseShotBody(b.rest);
      return normalizeImportedShot({ index: b.index, ...parsed });
    })
    .filter(Boolean);
}

export function cleanScript(raw, opts = {}) {
  let t = String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+/g, ' ');
  if (opts.stripMarks) t = t.replace(/[【】\[\]《》<>]/g, '');
  if (opts.denoise) {
    for (const re of NOISE_PATTERNS) t = t.replace(re, '');
  }
  t = t.replace(/\n{3,}/g, '\n\n').trim();
  return t;
}

export const SHOT_MIN_SECONDS = 10;
export const SHOT_MAX_SECONDS = 15;
const CHARS_PER_SEC = 5.5;
export const SHOT_TARGET_CHARS = Math.round(12 * CHARS_PER_SEC);

export function splitScript(text, mode = 'chars', target = SHOT_TARGET_CHARS) {
  const body = String(text || '').trim();
  if (!body) return [];

  const paragraphs = body.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const units = [];
  for (const p of paragraphs) {
    const sentences = [];
    let last = 0;
    SENTENCE_END.lastIndex = 0;
    let m;
    while ((m = SENTENCE_END.exec(p)) !== null) {
      const piece = p.slice(last, m.index + m[0].length).trim();
      if (piece) sentences.push(piece);
      last = m.index + m[0].length;
    }
    if (last < p.length) {
      const tail = p.slice(last).trim();
      if (tail) sentences.push(tail);
    }
    if (!sentences.length) sentences.push(p);
    units.push(...sentences);
  }

  const shots = [];
  let buf = '';
  const flush = () => {
    const t = buf.trim();
    if (t) shots.push(t);
    buf = '';
  };
  const counter = mode === 'sentence'
    ? (s) => (s.match(SENTENCE_END) || []).length || 1
    : (s) => s.replace(/[^\u4e00-\u9fa5]/g, '').length;

  let acc = 0;
  for (const s of units) {
    buf += (buf ? '' : '') + s;
    acc += counter(s);
    if (acc >= target) { flush(); acc = 0; }
  }
  flush();

  const merged = [];
  for (const t of shots) {
    const dur = estimateDuration(toNarration(t));
    const prev = merged[merged.length - 1];
    if (dur < SHOT_MIN_SECONDS * 0.7 && prev
      && estimateDuration(toNarration(prev + t)) <= SHOT_MAX_SECONDS + 2) {
      merged[merged.length - 1] = prev + t;
      continue;
    }
    merged.push(t);
  }

  return merged.map((text, i) => ({
    index: i + 1,
    text,
    narration: toNarration(text),
    sceneZh: '',
    promptEn: '',
    negative: '',
    camera: '',
    image: '',
    audio: '',
    duration: estimateDuration(toNarration(text)),
  }));
}

export function toNarration(text) {
  return String(text || '')
    .replace(/[「」『』"'"']/g, '')
    .replace(/\s*[—－]\s*/g, '，')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function estimateDuration(text) {
  const chars = String(text || '').replace(/\s/g, '').length;
  const base = chars / 5.5;
  const v = Math.max(1.6, Math.min(16, base + 0.6));
  return Math.round(v * 10) / 10;
}

const HOOK_CHARS = Math.round(3 * CHARS_PER_SEC);
const BEAT_GAP = 15;

const HOOK_MARKERS = /谁|为何|为什么|凭什么|竟|居然|突然|忽然|没想到|谁知|不料|死|血|毒|刀|剑|杀|打|抢|夺|滚|跪|哭|退婚|离婚|休书|背叛|羞辱|巴掌|阴谋|秘密|真相|身份|复仇/;
const BEAT_MARKERS = /却|但|可是|然而|反而|原来|竟|居然|没想到|谁知|不料|岂料|忽然|突然|猛地|转身|其实|真相|阴谋|变故|逆转|翻盘/;

export function rhythmCheck(text) {
  const body = String(text || '').trim();
  const issues = [];
  const suggestions = [];
  if (!body) return { ok: false, hook: { passed: false, chars: 0 }, reversals: [], issues: ['还没有正文'], suggestions: [] };

  const totalChars = body.replace(/\s/g, '').length;
  const totalSeconds = Math.round((totalChars / CHARS_PER_SEC) * 10) / 10;
  const head = body.slice(0, HOOK_CHARS);
  const hookPassed = HOOK_MARKERS.test(head);
  if (!hookPassed) {
    issues.push(`前 3 秒没有钩子：「${head}」是平铺叙述，观众会直接划走`);
    suggestions.push('把冲突、悬念或反常结论提到第一句（如「我被退婚的第七天，他跪在了我家门前」）');
  }

  const reversals = [];
  let acc = 0;
  for (const raw of body.split(/(?<=[。！？!?…])/)) {
    const sentence = raw.trim();
    if (!sentence) continue;
    const start = acc;
    acc += sentence.replace(/\s/g, '').length / CHARS_PER_SEC;
    const m = sentence.match(BEAT_MARKERS);
    if (m) reversals.push({ at: Math.round(start), word: m[0], text: sentence.slice(0, 24) });
  }

  if (!reversals.length) {
    issues.push('整段没有反转：缺少「却 / 没想到 / 原来 / 突然」这类转折，看完没有情绪落差');
    suggestions.push('每 15 秒安排一次小反转：先给预期，再打破预期');
  }
  let maxGap = 0;
  for (let i = 0; i < reversals.length; i++) {
    const prev = i === 0 ? 0 : reversals[i - 1].at;
    const gap = reversals[i].at - prev;
    maxGap = Math.max(maxGap, gap);
    if (gap > BEAT_GAP) {
      issues.push(`第 ${prev} 秒到第 ${reversals[i].at} 秒之间（${gap} 秒）没有反转，这段容易掉观众`);
    }
  }
  const tailGap = Math.round(acc - (reversals.length ? reversals[reversals.length - 1].at : 0));
  if (reversals.length && tailGap > BEAT_GAP) {
    issues.push(`结尾前最后 ${tailGap} 秒没有反转，结尾悬念可能撑不住`);
    suggestions.push('结尾留一个未解释的动作或一句话（钩子式收尾），给下一集留扣');
  }

  return {
    ok: issues.length === 0,
    chars: totalChars,
    seconds: totalSeconds,
    hook: { passed: hookPassed, chars: HOOK_CHARS, text: head, expected: '前 3 秒必须出现冲突 / 悬念 / 反常结论' },
    reversals,
    maxGap,
    issues,
    suggestions,
  };
}

export function metricsOf(project = {}) {
  const shots = (project.shots || []).map((s) => {
    const attempts = Number(s.attempts) || 0;
    const adopted = Number(s.adopted) || 0;
    const rate = adopted > 0 ? attempts / adopted : (attempts > 0 ? attempts : 0);
    const wasteRate = Math.round(rate * 100) / 100;
    return {
      index: s.index, attempts, adopted, wasteRate, over: wasteRate > 2.5,
      hasDraft: !!s.draftImage, hasImage: !!s.image, videoTier: s.videoTier || '',
      paid: String(s.videoTier || '').startsWith('premium'),
    };
  });
  const attempts = shots.reduce((a, x) => a + x.attempts, 0);
  const adopted = shots.reduce((a, x) => a + x.adopted, 0);
  return {
    shots,
    attempts,
    adopted,
    wasteRate: adopted > 0 ? Math.round((attempts / adopted) * 100) / 100 : 0,
    overCount: shots.filter((x) => x.over).length,
    paidShots: shots.filter((x) => x.paid).length,
    freeShots: shots.filter((x) => x.videoTier === 'standard').length,
  };
}

export function previewSize(style = {}) {
  const w = Number(style.width) || 1080;
  const h = Number(style.height) || 1920;
  const pw = 768;
  const ph = Math.max(448, Math.round((pw * h / w) / 8) * 8);
  return `${pw}x${ph}`;
}

export function isKeyShot(shot = {}, route = {}) {
  if (route.enabled === false) return false;
  const types = route.premiumTypes || ['特写', '大特写'];
  const emotions = route.premiumEmotions || ['愤怒', '悲伤', '决绝', '惊慌', '得意'];
  return types.includes(String(shot.shotType || '').trim())
    || emotions.includes(String(shot.emotion || '').trim());
}

const SCENE_RULES = [
  [/马车|街道|市集|街市|长街/, 'ancient Chinese town street with market stalls', '街道环境'],
  [/竹林|柳林|林间/, 'bamboo forest, dappled sunlight', '林间'],
  [/雪|寒梅|腊月/, 'snowy winter courtyard, falling snow', '雪景'],
  [/雨|淋/, 'rainy night, rain streaks, wet stone ground', '雨景'],
  [/灯会|花灯|上元|元宵|灯笼/, 'lantern festival night, warm glowing lanterns', '灯会夜景'],
  [/殿|朝堂|圣旨|太子|皇上|皇帝/, 'imperial palace hall, golden light, ornate columns', '宫殿大殿'],
  [/花园|庭院|院中|后院|亭/, 'classical Chinese garden with pavilion and pond', '庭院园景'],
  [/书房|案前|书桌/, 'study room, ink brush and scrolls, warm lamp', '书房内景'],
  [/厨房|糕点|食物|美食/, 'traditional kitchen with delicate pastries', '厨房食物'],
  [/战场|军营|刀剑|拔剑|马蹄/, 'battlefield, dust, dramatic sunset light', '战场军营'],
  [/围猎|猎场|骑射|策马/, 'royal hunting ground, forest clearing, horses', '皇家猎场'],
  [/湖|池塘|水池|河畔|石桥/, 'lake with stone bridge, willow trees, mist', '湖畔水景'],
  [/房内|闺房|床榻|铜镜|镜子/, 'bedroom interior, bronze mirror, curtain', '内室'],
  [/山崖|山峰|悬崖|群山|山巅/, 'mountain cliff with sea of clouds', '山崖'],
];

const ACTION_RULES = [
  [/跪|叩首/, 'kneeling down', '跪伏'],
  [/拔剑|剑出鞘|挥剑/, 'drawing a sword, dynamic combat pose', '拔剑'],
  [/拥抱|揽入|扑进/, 'embrace hug, emotional', '相拥'],
  [/掌掴|打.*巴掌|扇了/, 'slap in the face, intense', '掌掴'],
  [/哭|泪|哽咽/, 'tears streaming down cheeks, sorrowful expression', '落泪'],
  [/笑|勾唇|莞尔|讥笑/, 'slight sneer smile, confident expression', '笑意'],
  [/怒|冷笑|沉了脸|铁青/, 'angry stern expression, tense atmosphere', '怒意'],
  [/转身|拂袖/, 'turning away, sleeves sweeping', '转身拂袖'],
  [/回眸|回头|抬眸/, 'looking back over shoulder, gaze', '回眸'],
  [/奔跑|疾步|冲/, 'running fast, motion blur', '疾行'],
  [/骑马|策马/, 'riding a horse, galloping', '策马'],
  [/医|诊脉|药|毒/, 'medical examination, herbal medicine', '诊病用药'],
  [/婚|嫁|喜服|红妆/, 'wedding scene, red bridal attire', '婚嫁'],
  [/铜镜|镜中|浮现/, 'bronze mirror close-up with glowing text reflection', '铜镜特写'],
];

const SHOT_RULES = [
  [/[「」『』"'"']/, 'close-up shot, shallow depth of field', '对白特写'],
  [/忽然|瞬间|猛地|竟然/, 'dramatic medium shot, strong contrast lighting', '戏剧中景'],
  [/京城|满城|天下|大殿|千军/, 'wide establishing shot, epic scale', '宏大全景'],
  [/目光|眼眸|眼神/, 'extreme close-up of eyes', '眼神特写'],
];

const STYLE_POOL = ['Chinese manhua comic style', 'ancient costume drama illustration', 'cinematic vertical composition'];

function pickFirst(rules, text) {
  for (const [re, en, zh] of rules) {
    if (re.test(text)) return { en, zh };
  }
  return null;
}

// 把镜头标注（如「大远景·俯拍」）映射为英文景别，保证提示词与分镜角标一致
function shotTypeEn(zh) {
  const t = String(zh || '');
  if (/大特写/.test(t)) return 'extreme close-up';
  if (/特写/.test(t)) return 'close-up';
  if (/中近景/.test(t)) return 'medium close-up';
  if (/近景/.test(t)) return 'medium close-up';
  if (/大远景/.test(t)) return 'extreme wide shot';
  if (/中远景/.test(t)) return 'medium wide shot';
  if (/远景|全景/.test(t)) return 'wide shot';
  if (/中景/.test(t)) return 'medium shot';
  return 'medium shot';
}

function detectCharacters(text, characters) {
  return (characters || []).filter((c) => {
    const names = [c.name, ...(c.aliases || [])].filter(Boolean);
    return names.some((n) => text.includes(n));
  });
}

const COMPOS = [
  'rule of thirds composition', 'centered symmetric composition',
  'leading lines composition', 'frame-within-frame composition',
];
const ANGLES = ['eye-level shot', 'slightly low angle', 'high angle looking down', 'three-quarter side angle'];
const LIGHTS = [
  'soft natural window light from the side, gentle rim light, medium contrast',
  'warm tungsten practical light, deep shadows, low-key atmosphere',
  'harsh noon sunlight, hard directional shadows, high contrast',
  'diffused overcast daylight, flat soft light, muted shadows',
];
const COLORS = [
  'muted desaturated palette, teal shadows and warm skin tones',
  'earthy brown and ochre palette, aged film grade',
  'cool gray-blue palette with warm highlight accents',
];
const QUALITY = 'cinematic 3A game keyframe render, Unreal Engine 5, ray traced global illumination, subsurface skin scattering, volumetric god rays, ambient occlusion, HDR deep depth of field, nanite photoreal textures, cloth weave micro-detail, skin micro-pores and fine hairs, cinematic color grading, 8k native resolution, sharp focus on subject, film grain, color aberration, motion blur for moving elements';

const LIGHTS_ZH = [
  '侧面自然窗光，柔和轮廓光，中等反差，光丁达尔效应从窗沿斜射入尘埃',
  '暖色钨丝台灯，深阴影，低调氛围，灯丝的次表面散射使灯罩边缘泛光',
  '正午硬光，强烈方向性阴影，高反差，地面上的光斑与焦散',
  '阴天漫射光，平淡柔光，阴影微弱，空气中悬浮的水汽使远处轮廓朦胧',
];
const COLORS_ZH = [
  '低饱和色调，青灰暗部配暖调肤色，蓝橙调色，HDR 高光不过曝',
  '土褐与赭石色调，做旧胶片质感，暗部泛红，轻微颗粒与色差',
  '冷灰蓝色调，点缀暖色高光，青橙色电影调色，低饱和高细节',
];
const QUALITY_ZH = '3A 游戏级画面，虚幻引擎 5 渲染，光线追踪全局光照，皮肤次表面散射呈现透明感，体积光丁达尔效应，环境光遮蔽，HDR 深景深，纳米几何照片级纹理，布料织物质感，皮肤微毛孔细汗毛，电影调色，8K 原生分辨率，主体锐利对焦，胶片颗粒，色差，动态元素运动模糊';

export function offlinePrompt(shot, ctx = {}) {
  const { style = {}, characters = [] } = ctx;
  const lang = style.promptLang === 'en' ? 'en' : 'zh';
  const genre = String(style.genre || '');
  const SCENE_PACKS = {
    // 默认古装/民国
    default: {
      zh: [
        '1980 年代中国乡镇的年代细节',
        '前景有具体道具（如瓷碗、竹篮、旧桌椅腿）',
        '中景是主体人物站立的空间，地面有地砖裂纹与灰尘',
        '背景有远处的房屋轮廓、晾衣绳、电线杆等环境标识',
      ],
      en: [
        'period-accurate 1980s rural China detail',
        'foreground props visible: earthenware bowls, bamboo baskets, worn chair legs',
        'mid-ground space with cracked floor tiles and dust particles',
        'background distant rooftops, clotheslines, utility poles for environmental context',
      ],
    },
    sci: {
      zh: [
        '赛博朋克末世科技垃圾场，辐射尘笼罩废墟城市，报废摩天楼倒插地面',
        '前景有锈蚀机械零件、破损等离子电池、废弃撬棍、管道残骸',
        '中景是变形金属与机械臂在蓝紫霓虹灯光下发亮的空间',
        '背景有破碎的太空船甲板、漂浮的外星科技造物、霓虹紫+靛青发光体',
      ],
      en: [
        'cyberpunk apocalyptic tech junkyard, radiation dust covering ruined city, toppled skyscrapers',
        'foreground: rusted mechanical parts, broken plasma cells, crowbars, pipe debris',
        'mid-ground: deformed metal and robotic arms glowing under blue-purple neon',
        'background: shattered spacecraft hulls, floating alien tech, neon purple and indigo glow',
      ],
    },
  };
  const isSci = /科幻|赛博|末世|宇宙|太空|未来|机甲|外星|机械|合成|废土/.test(genre);
  const pack = isSci ? SCENE_PACKS.sci : SCENE_PACKS.default;
  const langPack = lang === 'zh' ? pack.zh : pack.en;

  const text = shot.text || shot.narration || '';
  // 科幻题材不使用古代场景关键词库，避免「电池→湖畔」「垃圾山→山崖」等误匹配
  const scene = isSci ? null : pickFirst(SCENE_RULES, text);
  const action = pickFirst(ACTION_RULES, text);
  const shotType = shot.shotType
    ? { zh: shot.shotType, en: shotTypeEn(shot.shotType) }
    : (pickFirst(SHOT_RULES, text) || { en: 'medium shot', zh: '中景' });
  const cast = detectCharacters(text, characters);
  const i = Number(shot.index) || 0;

  const castZh = cast.map((c) => c.name).join('、');
  const castEn = cast.map((c) => (c.en || c.appearance || c.name)).join(', ');
  const castZhDetail = cast
    .map((c) => [...new Set([c.name, c.appearance, c.costume].filter(Boolean))].join('，'))
    .join('；');

  // 角度优先取自分镜标注（如「大远景·俯拍」），避免与轮转角度矛盾
  const st = String(shot.shotType || '');
  const angleZh = /俯拍/.test(st) ? '俯拍'
    : /仰拍|低机位/.test(st) ? '微仰拍'
      : /侧面|侧/.test(st) ? '侧三分之四角度'
        : ANGLES_ZH[i % ANGLES_ZH.length];
  const angleEn = /俯拍/.test(st) ? 'high angle'
    : /仰拍|低机位/.test(st) ? 'low angle heroic'
      : /侧面|侧/.test(st) ? 'three-quarter side'
        : ANGLES[i % ANGLES.length];

  const partsZh = [];
  if (castZh) partsZh.push(`${castZh}在同框`);
  if (scene) partsZh.push(scene.zh);
  if (action) partsZh.push(action.zh);
  partsZh.push(shotType.zh, COMPOS_ZH[i % COMPOS_ZH.length], angleZh);
  const sceneZh = partsZh.join('，');

  const blocks = lang === 'zh'
    ? [
      castZhDetail
        ? `${castZhDetail}；微表情与肢体细节：眼神状态、嘴角弧度、眉间细纹、指甲与手部姿态清晰可读；衣服的布料纹理、针脚、磨损边缘、补丁位置全部可见；同一角色的五官比例、发型、服装颜色与设定图完全一致`
        : '纯环境画面，画面中不出现人物',
      [scene?.zh, action?.zh, ...langPack].filter(Boolean).join('，'),
      `${shotType.zh}，${COMPOS_ZH[i % COMPOS_ZH.length]}，${angleZh}，85mm 定焦人像镜，浅景深使背景柔和虚化`,
      `${LIGHTS_ZH[i % LIGHTS_ZH.length]}，${COLORS_ZH[i % COLORS_ZH.length]}`,
      QUALITY_ZH,
    ]
    : [
      castEn
        ? `${castEn}, facial micro-details readable: skin pores, fine hairs, eye catchlights, wrinkle lines at temples and mouth corners, exact clothing fabric weave and wear marks, consistent facial proportions with the character sheet`
        : 'environment only, no visible person',
      [scene?.en, action?.en, ...langPack].filter(Boolean).join(', '),
      `${shotType.en}, ${COMPOS[i % COMPOS.length]}, ${angleEn}, 85mm prime portrait lens, shallow depth of field bokeh on background`,
      `${LIGHTS[i % LIGHTS.length]}, ${COLORS[i % COLORS.length]}`,
      QUALITY,
    ];

  const prefix = style.promptPrefix || STYLE_POOL[0];
  const suffix = style.promptSuffix || '';
  const promptEn = [prefix, ...blocks.filter(Boolean)].concat(suffix ? [suffix] : []).join(' | ');

  const seed = cast.length ? Math.abs(hashCode(cast[0].name)) % 999999 : 0;
  return {
    sceneZh,
    promptEn,
    negative: style.negative || '',
    camera: `${shotType.zh} · ${COMPOS_ZH[i % COMPOS_ZH.length]} · ${ANGLES_ZH[i % ANGLES_ZH.length]}`,
    seed,
  };
}

const COMPOS_ZH = ['三分法构图', '中心构图', '引导线构图', '框架构图'];
const ANGLES_ZH = ['平视', '微仰拍', '俯拍', '侧三分之四角度'];

function hashCode(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

export async function llmPrompts(shots, ctx = {}) {
  const { llm = {}, style = {}, characters = [], scenes = [], props = [] } = ctx;
  if (!llm.enabled || !llm.apiKey) throw new Error('未配置大模型');
  const zh = style.promptLang !== 'en';

  const charDesc = characters.map((c) => `- ${c.name}｜${c.role || ''}｜外貌：${c.appearance || c.en || '无'}｜服装：${c.costume || '无'}`).join('\n');
  const sceneDesc = scenes.map((s) => `- ${s.name}｜${s.description || s.en || ''}`).join('\n');
  const propDesc = props.map((o) => `- ${o.name}｜${o.description || o.en || ''}`).join('\n');
  const payloadShots = shots.map((s) => ({
    i: s.index, text: s.text.slice(0, 240), emotion: s.emotion || '', shotType: s.shotType || '', scene: s.sceneId || '',
  }));

  const sci = /科幻|赛博|末世|宇宙|太空|未来|机甲|外星|机械|合成|废土/.test(`${style.genre || ''} ${style.promptPrefix || ''}`);
  const sceneGuidance = sci
    ? `   - 前景：可触及的具体人造物（锈蚀零件/破损电池/断裂管道/金属箱体），必须有至少一件带材质描述（金属锈斑的颗粒感、断口结晶）
   - 中景：主体所在的废墟或舱内空间（地面碎屑与积尘、墙面剥落的合金板与裸露线缆、照明装置投射的冷光）
   - 背景：远处环境标识（倒插的摩天楼轮廓/悬停装置/巨型结构体/霓虹光带），给出**大气透视描述**（辐射尘或雾霾让远处轮廓朦胧）`
    : `   - 前景：可触及的具体物体（碗/篮/桌腿/工具/植物），必须有至少一件带材质描述（瓷碗的裂纹、竹篮的编织纹）
   - 中景：主体人物的地面/墙面/空间边界（地砖裂纹/墙面石灰剥落/门框木纹）
   - 背景：远处环境标识（屋顶轮廓/晾衣绳/电线杆/远山），给出**大气透视描述**（远处因为水汽/灰尘朦胧）`;
  const eraConstraint = sci
    ? '严格遵循赛博朋克末世科幻设定（禁止出现古代/民国/1980年代乡镇道具、灯笼、木门、青砖瓦房、瓷碗竹篮等），时代细节以科技造物与废墟质感为准'
    : '严格遵循 1980 年代中国乡镇的时代细节（无手机/塑料瓶/LED/玻璃幕墙等现代物品）';

  const system = `你是 3A 大作影视级分镜师 + AI 绘画提示词工程师，输出必须达到 Unreal Engine 5 关键帧 / 电影级静态画面的画质。服务对象是 Midjourney / Stable Diffusion / DALL·E / 即梦 / Agnes 等主流工具。

为每条分镜输出严格五段式${zh ? '中文' : '英文'}正向提示词 promptEn，段落之间用 " | " 分隔，按以下顺序且**不可缺任何细节**：

1) 主体（最核心）：每个角色都必须包含
   - 面部：五官比例（脸型/眼型/眉形/鼻唇宽度与高度）、微表情肌肉（眼神的光反射/瞳孔大小/嘴角弧度/眉间细纹深度/咬肌紧绷度/泪光位置）、皮肤细节（毛孔/细微汗毛/皱纹走向/暗沉区域）
   - 服装：**具体材质纹理**（粗棉布/真丝/皮质/尼龙各有不同的织法描述）、**磨损痕迹位置**（袖口起球/膝盖磨白/领口泛黄/补丁形状与针脚）、配饰（纽扣/皮带/首饰的金属反光）
   - 动作：**手部姿态**（手指弯曲度/指甲长度/掌心朝向/与身体的距离）、重心（前倾/后坐/侧倾）、与下一个镜头的衔接姿态
   - 多角色同框：各自位置（前景/中景/背景）、朝向差异、**必须显式写 "consistent facial features and costume as the character sheet"** 以锁定五官比例和服装颜色
2) 场景（三层空间）：
${sceneGuidance}
   - 氛围基调（压抑/温暖/冷清/紧张）用具体物理细节暗示而非直接写词
3) 镜头语言（必须给出焦段）：景别（extreme close-up / close-up / medium shot / full shot / wide shot / establishing shot）+ 构图（rule of thirds / centered symmetry / leading lines / frame-within-frame / golden ratio）+ 视角（eye-level / low angle heroic / high angle vulnerable / three-quarter side / bird's eye / Dutch angle）+ **焦段与景深**（24mm wide angle deep focus 大场景 / 50mm normal 日常 / 85mm portrait shallow bokeh 人物 / 135mm telephoto compressed background）
4) 光影与色彩（必须有物理描述）：
   - 光源类型（natural window light / tungsten practical lamp / overcast sky / candle flame / fluorescent tube / backlit silhouette）
   - 方向（key light from left 45° / back rim light / top-down overhead / fill light from below creating 低光氛围）
   - 强度与物理效应（soft with visible volumetric god rays / harsh casting sharp shadow with penumbra / subsurface scattering translucent skin / caustics on floor from sunlight through water）
   - 色彩系统（teal and orange complementary / desaturated earth tones with warm skin accent / cool blue-gray with neon accent）
5) 3A 大作画质（必须覆盖）：
   - Unreal Engine 5 keyframe render, ray traced global illumination, subsurface skin scattering with blood vessel translucency, volumetric god rays and atmospheric haze, ambient occlusion in crevices, HDR 10-bit color depth, nanite photoreal 4K textures, cloth weave micro-detail visible, skin micro-pores and fine vellus hairs resolved, professional cinematic color grading with teal shadows and warm highlights, sharp focus on subject with natural bokeh falloff, subtle film grain, controlled color aberration on edges, motion blur on moving elements only

规范：
- ${zh
    ? '全中文，逗号分隔短语，不写编号、不写解释；焦段/景别/材质等专业术语可保留英文（如 85mm, subsurface scattering），主体和场景段以中文为主'
    : '全英文，逗号分隔短语，不写编号、不写解释、不写中文'}
- 总长 **150–250 词**，信息密度优先到每一个短语都有视觉价值，禁止空泛形容词（beautiful、nice、great、cool、amazing）
- 角色外貌**必须与给定设定逐字对应**，不得自行改写年龄、发型、服装颜色、身材
- 道具和环境细节**必须从给定的场景/道具设定里提取**，不得凭空添加（如给定场景有"旧瓷碗"就必须写"带有裂纹的米白色瓷碗"）
- ${eraConstraint}

另输出：
- sceneZh：中文画面描述，30 字内，含 人物+场景+景别
- camera：中文「景别 · 构图 · 视角」，如「近景 · 三分法 · 平视」

角色设定：
${charDesc || '（未提供）'}
场景设定：
${sceneDesc || '（未提供）'}
道具设定：
${propDesc || '（未提供）'}
统一风格前缀：${style.promptPrefix || ''}
统一负向词：${style.negative || ''}

只输出 JSON 数组，不要任何多余文字：[{"i":1,"sceneZh":"","promptEn":"","camera":""}]`;

  let content = await chatCompletion(llm, {
    system,
    user: JSON.stringify(payloadShots, null, 1),
    temperature: 0.7,
  });
  content = content.replace(/```json/gi, '').replace(/```/g, '').trim();
  const start = content.indexOf('[');
  const end = content.lastIndexOf(']');
  if (start < 0 || end < 0) throw new Error('大模型未返回合法 JSON 数组');
  return JSON.parse(content.slice(start, end + 1));
}

export async function generatePrompts(project, settings, mode = 'offline') {
  const ctx = { style: project.style, characters: project.characters, scenes: project.scenes, props: project.props, llm: settings.llm };
  let remote = null;
  let usedEngine = 'offline';
  let warn = '';
  if (mode === 'llm') {
    try {
      remote = await llmPrompts(project.shots, ctx);
      usedEngine = 'llm';
    } catch (e) {
      warn = `大模型调用失败（${e.message}），已自动降级为离线提示词引擎`;
    }
  }
  const map = new Map((remote || []).map((r) => [Number(r.i), r]));
  for (const shot of project.shots) {
    if (map.has(shot.index)) {
      const r = map.get(shot.index);
      shot.sceneZh = r.sceneZh || '';
      shot.promptEn = r.promptEn || '';
      shot.camera = r.camera || '';
      shot.negative = project.style.negative || '';
    } else {
      const p = offlinePrompt(shot, ctx);
      shot.sceneZh = p.sceneZh;
      shot.promptEn = p.promptEn;
      shot.camera = p.camera;
      shot.negative = p.negative;
    }
  }
  return { usedEngine, warn };
}

function toSrtTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const secs = (s % 60);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(Math.floor(secs))},${String(Math.floor((secs % 1) * 1000)).padStart(3, '0')}`;
}

export function wrapLine(text, max = 16) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  const out = [];
  let line = '';
  for (const ch of clean) {
    line += ch;
    if (line.length >= max && /[，。！？、；：,.!? ]/.test(ch)) {
      out.push(line.trim()); line = '';
    } else if (line.length >= max + 4) {
      out.push(line.trim()); line = '';
    }
  }
  if (line.trim()) out.push(line.trim());
  return out.slice(0, 2);
}

function splitCueSentences(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  const parts = t.match(/[^。！？!?…；;]+[。！？!?…；;]*/g) || [t];
  return parts.map((s) => s.trim()).filter(Boolean);
}

/** 一屏最多两行（wrapLine 上限 16 字/行），超出的句子按标点再切，避免字幕被截断丢字 */
function splitLongPiece(text, max = 30) {
  const t = String(text || '').trim();
  if (t.length <= max) return [t];
  const segs = t.match(/[^，、,：:]+[，、,：:]*/g) || [t];
  const out = [];
  let line = '';
  for (const seg of segs) {
    if (line && (line + seg).length > max) { out.push(line.trim()); line = ''; }
    if (seg.length > max) {
      for (let i = 0; i < seg.length; i += max) out.push(seg.slice(i, i + max).trim());
      line = '';
      continue;
    }
    line += seg;
  }
  if (line.trim()) out.push(line.trim());
  return out.filter(Boolean);
}

/** 一段口播稿 → 一屏一条的字幕数组（供字幕生成和质检共用） */
export function splitCues(text) {
  return splitCueSentences(text).flatMap((p) => splitLongPiece(p));
}

export function buildTimeline(shots, offset = 0) {
  const MIN_CUE = 0.8;
  let cursor = Number(offset) || 0;
  const cues = [];
  for (const s of shots) {
    const d = Number(s.duration) || estimateDuration(s.narration || s.text);
    const start = cursor;
    const end = start + d;
    cursor = end;
    const text = String(s.narration || s.text || '').trim();
    const pieces = splitCues(text);
    if (!pieces.length) continue;

    const totalChars = pieces.reduce((a, p) => a + p.replace(/\s/g, '').length, 0) || pieces.length;
    let t = start;
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      const isLast = i === pieces.length - 1;
      const share = (p.replace(/\s/g, '').length || 1) / totalChars;
      let stop = isLast ? end : Math.min(end, t + Math.max(MIN_CUE, d * share));
      if (stop - t < 0.2) stop = Math.min(end, t + 0.2);
      cues.push({ index: s.index, start: t, end: stop, duration: stop - t, text: p, lines: wrapLine(p) });
      t = stop;
      if (t >= end - 0.01) break;
    }
  }
  return cues;
}

export function toSrt(shots, offset = 0) {
  const tl = buildTimeline(shots, offset);
  return tl.map((c, i) => `${i + 1}\n${toSrtTime(c.start)} --> ${toSrtTime(c.end)}\n${c.lines.join('\n')}\n`).join('\n');
}

function toAssTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${h}:${pad(m)}:${pad(Math.floor(rest))}.${String(Math.floor((rest % 1) * 100)).padStart(2, '0')}`;
}

export const SUBTITLE_PRESETS = {
  classic: { label: '经典白字黑边', color: '&H00FFFFFF', outline: 3, shadow: 1, sizeDiv: 26, bold: 0 },
  drama: { label: '短剧大字（暖黄加粗）', color: '&H0000E5FF', outline: 4, shadow: 2, sizeDiv: 23, bold: 1 },
  elegant: { label: '素雅小字', color: '&H00F5F5F5', outline: 1, shadow: 0, sizeDiv: 32, bold: 0 },
  boxed: { label: '黑底白字', color: '&H00FFFFFF', outline: 2, shadow: 0, sizeDiv: 27, bold: 0, borderStyle: 3 },
};

export function resolveSubtitleStyle(style = {}, height = 1920) {
  const preset = SUBTITLE_PRESETS[style.preset] || SUBTITLE_PRESETS.classic;
  return {
    fontName: 'Microsoft YaHei',
    fontSize: Number(style.fontSize) || Math.round(height / preset.sizeDiv),
    primaryColor: style.primaryColor || preset.color,
    outlineColor: style.outlineColor || '&H00000000',
    outline: style.outline ?? preset.outline,
    shadow: style.shadow ?? preset.shadow,
    bold: preset.bold,
    borderStyle: preset.borderStyle || 1,
    marginV: Number(style.marginV) || 0,
  };
}

export function toAss(shots, { width = 1080, height = 1920, fontSize, style = {}, offset = 0 } = {}) {
  const st = resolveSubtitleStyle({ ...style, fontSize: fontSize || style?.fontSize }, height);
  const fs_ = st.fontSize;
  const marginLR = Math.round(width * 0.07);
  const marginV = st.marginV || Math.round(height * 0.075);
  const maxChars = Math.max(8, Math.floor((width - marginLR * 2) / fs_));
  const tl = buildTimeline(shots, offset);

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${st.fontName},${fs_},${st.primaryColor},&H00FFFFFF,${st.outlineColor},&H64000000,${st.bold},0,0,0,100,100,0,0,${st.borderStyle},${st.outline},${st.shadow},2,${marginLR},${marginLR},${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ].join('\n');

  const events = tl.map((c) => {
    const lines = wrapLine(c.text, maxChars).join('\\N');
    return `Dialogue: 0,${toAssTime(c.start)},${toAssTime(c.end)},Default,,0,0,0,,${lines}`;
  }).join('\n');

  return header + '\n' + events + '\n';
}

export function toTsv(shots) {
  const head = ['镜号', '原文', '口播稿', '画面描述', '英文提示词', '景别', '情绪', '转场', '场景', '时长(秒)', '图片', '音频'];
  const rows = shots.map((s) => [s.index, s.text, s.narration, s.sceneZh, s.promptEn, s.shotType, s.emotion, s.transition, s.sceneId, s.duration, s.image, s.audio]);
  const esc = (v) => String(v ?? '').replace(/\t/g, ' ').replace(/\r?\n/g, ' ');
  return [head, ...rows].map((r) => r.map(esc).join('\t')).join('\n');
}

export function toPromptList(shots) {
  return shots.map((s) => `【第${s.index}镜】\n画面：${s.sceneZh}\n正向提示词：${s.promptEn}\n负向提示词：${s.negative}\n`).join('\n');
}
