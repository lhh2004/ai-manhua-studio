import { castAnchors } from './storyboard.js';

const FACE_RE = /脸|眼|眉|唇|鼻|肤|发|神情|表情|眉间|眼尾/;
const OUTFIT_RE = /衣|袍|袖|带|镯|冠|靴|装|裙|披|领|织纹|绣/;
const PROP_RE = /前景|中景|背景|墙|门|窗|碗|刀|剑|灯|床|桌|地|屋顶|碎|血|雨|雪|烛|灰|尘/;
const HAND_RE = /手|指|掌|腕|攥|握|捏|拳/;

const VARIANTS = [
  {
    label: '特写·正面平视',
    size: '特写', move: '镜头固定',
    light: '单侧柔光贴脸，背景压暗两级，浅景深只留眼睛清晰',
    comp: '面部占画幅 2/3，眼睛落在上三分之一线，头顶留 0.08 画幅',
    act: '眼神从涣散向上收紧，睫毛轻颤，呼吸停在半口',
    pick: ['face', 'face', 'outfit'],
  },
  {
    label: '近景·侧 45° 过肩',
    size: '近景', move: '镜头缓慢推近',
    light: '侧逆光勾边，眼神光点亮，背景虚化成色块',
    comp: '人物占画面左侧 0.4，右侧留 0.25 画幅给对手肩线，视线相交于画面中心偏上',
    act: '下颌微抬，嘴唇将启未启，肩线保持不动，只转半张脸',
    pick: ['face', 'outfit', 'outfit'],
  },
  {
    label: '中景·低机位仰拍',
    size: '中景', move: '镜头轻微横移',
    light: '顶光压顶形成硬阴影，地面反光补暗部',
    comp: '人物脚踩 y0.82 地平线，头顶留 0.15 画幅，重心落画面中心',
    act: '重心前压半步，持械的手抬到一半，衣摆随动作张开',
    pick: ['outfit', 'hand', 'prop'],
  },
  {
    label: '全景·略俯',
    size: '全景', move: '镜头缓慢拉远',
    light: '环境光为主，冷暖对比，远处雾气朦胧',
    comp: '人物占画幅高度 1/3，环境留白 0.6，前景/中景/背景三层纵深',
    act: '人物立于场景纵深中身形不动，只有衣摆与发梢被风带起',
    pick: ['prop', 'prop', 'outfit'],
  },
  {
    label: '特写·手部与道具',
    size: '特写', move: '镜头固定',
    light: '窄光打亮道具边缘，其余压成暗部',
    comp: '手部与道具占画面中心，指节、材质与磨损细节清晰',
    act: '指节因用力泛白，指尖有一丝不易察觉的颤动',
    pick: ['hand', 'hand', 'face'],
  },
  {
    label: '侧影·逆光轮廓',
    size: '近景', move: '镜头缓慢横摇',
    light: '强逆光，人物成半剪影，发丝与衣摆透光',
    comp: '人物偏画面右侧 0.6，左侧留大面积光斑与空气感',
    act: '侧身停住半秒，只有呼吸让肩背微微起伏',
    pick: ['outfit', 'face', 'prop'],
  },
  {
    label: '高机位俯拍·压迫构图',
    size: '中景', move: '镜头俯拍缓降',
    light: '顶部单光源，四周压暗，形成漩涡式明暗',
    comp: '人物位于画面下方 1/3，地面纹路形成引导线',
    act: '人物仰头看向画面上方，喉结轻动，肩线收紧',
    pick: ['face', 'prop', 'outfit'],
  },
  {
    label: '前景遮挡·平视',
    size: '中景', move: '镜头固定',
    light: '前景物体挡去 1/4 画面，形成窥视感',
    comp: '前景遮挡占画面左缘 1/4，人物在中景右侧，焦点落在眼睛',
    act: '人物透过前景缝隙停在原地，眼神先动、身体不动',
    pick: ['prop', 'face', 'outfit'],
  },
];

const QUALITY = '4K 超高清，细节清晰，无模糊，无重影，皮肤与布料有真实质感';
const NEGATIVE = '无字幕，无文字水印，无肢体变形，禁止多人同脸，禁止多余手指，禁止服装突变';
const SIZE_LIMIT = { 特写: 170, 近景: 230, 中景: 190, 全景: 130 };

function trimText(text, limit) {
  if (!limit || text.length <= limit) return text;
  let out = '';
  for (const c of text.split('；')) {
    const next = out ? `${out}；${c}` : c;
    if (next.length > limit) return out ? `${out}…` : `${c.slice(0, limit)}…`;
    out = next;
  }
  return `${out}…`;
}

function presentNames(shot, chars) {
  const hay = `${shot.text || ''} ${shot.sceneZh || ''} ${shot.desc || ''}`;
  const out = [];
  for (const c of chars) {
    const names = [c.name, ...(c.aliases || [])].filter(Boolean);
    if (names.some((n) => n.length >= 2 && hay.includes(n))) out.push(c.name);
  }
  for (const l of shot.lines || []) {
    if (l.speaker && !out.includes(l.speaker)) out.push(l.speaker);
  }
  return [...new Set(out)];
}

function clausesOf(shot) {
  const raw = String(shot.promptEn || '');
  const m = raw.match(/主体：([\s\S]*?)(?:\||镜头语言|光影|$)/);
  const body = (m ? m[1] : raw) || raw;
  return body.split(/[；;]/).map((s) => s.trim()).filter((s) => s.length >= 4);
}

function categorize(clauses) {
  const cats = { face: [], outfit: [], prop: [], hand: [], all: clauses };
  for (const c of clauses) {
    if (HAND_RE.test(c)) cats.hand.push(c);
    if (FACE_RE.test(c)) cats.face.push(c);
    if (OUTFIT_RE.test(c)) cats.outfit.push(c);
    if (PROP_RE.test(c)) cats.prop.push(c);
  }
  return cats;
}

function anchorLine(who, anchors, chars) {
  const items = [];
  for (const name of who.slice(0, 2)) {
    const c = chars.find((x) => x.name === name || (x.aliases || []).includes(name));
    const a = c && anchors.find((x) => x.name === c.name);
    if (!a) continue;
    items.push(`${a.tag} 作为${a.name}的形象参考（脸型、发型、服装主色与随身物保持不变）`);
  }
  return items.join('，');
}

export function buildImagePrompts(project, shot, { count = 4 } = {}) {
  const n = Math.max(1, Math.min(Number(count) || 4, VARIANTS.length));
  const anchors = castAnchors(project);
  const chars = project.characters || [];
  const who = presentNames(shot, chars);
  const lead = who[0] || '主角';
  const refLine = anchorLine(who, anchors, chars);
  const ctx = categorize(clausesOf(shot));
  const used = new Set();

  const scene = String(shot.sceneZh || shot.desc || '').trim() || '延续上一镜场景，环境细节保持一致';
  const genre = (project.style && project.style.genre) || '古装剧情';
  const w = Number(project.style?.width) || 1080;
  const h = Number(project.style?.height) || 1920;
  const ratio = h > w ? '9:16 竖屏' : '16:9 横屏';
  const dialogues = (shot.lines || []).filter((l) => l.kind === 'dialogue' && l.text).slice(0, 2);
  const whoSpeak = [...new Set(dialogues.map((l) => l.speaker).filter(Boolean))].join('、');
  const dialogueLine = dialogues.length
    ? `表情依据：本镜台词「${dialogues.map((l) => l.text).join('」「')}」${whoSpeak ? `（${whoSpeak}）` : ''}，定格在说话前的微表情，口型微张但不夸张，说话人 3/4 侧脸朝镜头，嘴部不被遮挡`
    : '表情依据：本镜无台词，情绪靠眼神、下颌与手指外化';
  const mood = shot.emotion ? `${shot.emotion}；` : '情绪克制；';

  const PERSON_RE = /脸|眼|眉|唇|鼻|肤|发|衣|袍|袖|带|镯|冠|手|指|掌|腕|攥|握/;
  const personPool = [...ctx.face, ...ctx.outfit, ...ctx.hand];

  const subjectFor = (v) => {
    const picks = [];
    for (const kind of v.pick) {
      const hit = (ctx[kind] || []).find((x) => !used.has(x));
      if (hit) { used.add(hit); picks.push(hit); }
    }
    if (!picks.some((x) => PERSON_RE.test(x)) && personPool.length) {
      const person = personPool.find((x) => !used.has(x)) || personPool[0];
      used.add(person);
      picks.unshift(person);
    }
    if (!picks.length) {
      const fallback = ctx.all.find((x) => !used.has(x));
      if (fallback) { used.add(fallback); picks.push(fallback); }
    }
    return picks.join('；');
  };

  return VARIANTS.slice(0, n).map((v, i) => {
    const detail = trimText(subjectFor(v), SIZE_LIMIT[v.size]);
    const lines = [
      refLine || `${lead}：沿用角色设定图中的脸型、发型与服装主色`,
      `[${v.size}] [${v.move}]`,
      `主体：${detail || `${lead}，沿用角色设定图中的脸型、发型与服装主色`}`,
      `动作/表情：${mood}${v.act}，幅度极小，一帧只做一个动作`,
      dialogueLine,
      `场景：${scene}`,
      `光影与氛围：${v.light}`,
      `构图：${v.comp}`,
      `风格与画质：电影感${genre}，写实摄影，${w}×${h} ${ratio}，${QUALITY}`,
      `反向约束：${NEGATIVE}`,
    ];
    return {
      variant: i + 1,
      label: v.label,
      prompt: lines.join('\n'),
      negative: NEGATIVE,
    };
  });
}
