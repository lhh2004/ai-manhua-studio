
import { chatCompletion } from './ai.js';

export function characterSheetPrompt(stylePrefix, c) {
  const look = [
    c.en,
    c.appearance,
    c.costume,
    c.identity ? `${c.identity}` : '',
  ].filter(Boolean).join(', ');
  return [
    `character turnaround reference sheet of ${look || 'the character'}, sharp facial features clearly readable, neutral expression with subtle micro-expression, natural standing A-pose, costume material texture fully visible`,
    'vertical layout, four panels stacked top to bottom: front view, side view, back view, and a head close-up portrait; full body head-to-toe in the three body panels; identical costume, hairstyle and body proportion in every panel',
    'plain pure white background, no environment, no props, no text, no watermark, no border',
    'soft three-point studio lighting, frontal key light with gentle fill, no color cast, neutral white balance',
    'orthographic character sheet, 3D rendered look, ultra detailed skin and fabric texture, clean edges, 8k, sharp focus',
    stylePrefix,
  ].filter(Boolean).join(' | ');
}

export function propPrompt(stylePrefix, o) {
  return [
    `single prop reference of ${o.en || o.name}, material and wear marks fully visible, no people, no hands`,
    [o.desc, 'period-accurate 1980s rural China object, worn edges, patina, realistic surface detail'].filter(Boolean).join(', '),
    'product shot, object centered, three-quarter view, 100mm macro, shallow depth of field',
    'plain pure white background, soft studio softbox lighting, neutral white balance, no harsh shadow',
    'photorealistic material rendering, ultra detailed, 8k, sharp focus, no text, no watermark',
    stylePrefix,
  ].filter(Boolean).join(' | ');
}

export function scenePrompt(stylePrefix, s) {
  return [
    'environment only, absolutely no people, empty scene',
    [
      s.en, s.desc,
      'period-accurate 1980s rural China architecture and objects, spatial layering with clear foreground, midground and background, believable clutter and weathering',
    ].filter(Boolean).join(', '),
    'wide establishing shot, 24mm wide angle, deep focus, eye-level, rule of thirds composition',
    [s.tone, 'natural directional light with visible light source, soft atmospheric haze, cinematic color grading'].filter(Boolean).join(', '),
    'cinematic environment concept art, ultra detailed textures, 8k, sharp focus, no text, no watermark',
    stylePrefix,
  ].filter(Boolean).join(' | ');
}

const SYSTEM = `你是短剧制片。请从小说正文中找出所有有名有姓、或对剧情有推动作用的登场人物，以及所有关键场景。
要求：
1. 忽略纯路人（如"路人甲""围观群众""旁边的人"），但店家、邻居、医生这类有台词或有作用的配角要保留；
2. 每个角色给出：姓名、别名、身份、年龄、性格、外貌（脸型/眼型/眉形/鼻唇/肤色/发型/体型/标志性特征）、服装（款式/颜色/布料质感/磨损褶皱/配饰）、英文描述；英文描述要把外貌与服装写成可直接用于 AI 绘图的英文短语（含面部五官与材质细节），不要出现剧情；
3. 每个场景给出：名称、中文描述（地点/陈设/氛围）、色调光线、英文描述（同样只写视觉，不写剧情，不写人物）；
4. 场景 3–8 个，道具 3–8 个（道具指推动剧情的实物：存折、汇款单、金链、房契、病历等），按重要程度排序；
5. 只输出 JSON，不要解释。格式：
{"characters":[{"name":"","aliases":[],"identity":"","age":"","personality":"","appearance":"","costume":"","en":""}],
 "scenes":[{"name":"","desc":"","tone":"","en":""}],
 "props":[{"name":"","desc":"","en":""}]}`;

export async function extractCast(llm, text) {
  const body = String(text || '').slice(0, 20000);
  if (body.trim().length < 50) throw new Error('正文太短，无法提取角色与场景');
  const out = await chatCompletion(llm, {
    system: SYSTEM,
    user: `小说正文如下：\n\n${body}`,
    temperature: 0.3,
    timeout: 180000,
  });
  const jsonText = pickJson(out);
  let data;
  try { data = JSON.parse(jsonText); } catch { throw new Error('大模型返回的不是合法 JSON，请重试一次'); }
  return {
    characters: Array.isArray(data.characters) ? data.characters : [],
    scenes: Array.isArray(data.scenes) ? data.scenes : [],
    props: Array.isArray(data.props) ? data.props : [],
  };
}

function pickJson(s) {
  const t = String(s || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  return a >= 0 && b > a ? t.slice(a, b + 1) : t;
}

export function guessVoice(c) {
  const s = `${c.name || ''} ${c.identity || ''} ${c.appearance || ''} ${c.personality || ''}`;
  const female = /女|娘|妈|婆|母|姐|妹|姑|姨|妃|后|千金|小姐/.test(s)
    || !/男|父|爹|兄|弟|爷|公公|叔/.test(s);
  const old = /老|年长|五十|六十|祖母|奶/.test(s);
  if (female) return old ? 'zh-CN-liaoning-XiaobeiNeural' : 'zh-CN-XiaoxiaoNeural';
  return old ? 'zh-CN-YunjianNeural' : 'zh-CN-YunxiNeural';
}

const VOICE_POOL = {
  femaleYoung: ['zh-CN-XiaoyiNeural', 'zh-CN-XiaoxiaoNeural', 'zh-CN-shaanxi-XiaoniNeural'],
  femaleMature: ['zh-CN-XiaoxiaoNeural', 'zh-CN-liaoning-XiaobeiNeural', 'zh-CN-XiaoyiNeural'],
  maleYoung: ['zh-CN-YunxiNeural', 'zh-CN-YunyangNeural', 'zh-CN-YunxiaNeural'],
  maleMature: ['zh-CN-YunjianNeural', 'zh-CN-YunyangNeural', 'zh-CN-YunxiaNeural'],
};

export function voiceProfileOf(c) {
  const name = String(c.name || '');
  const s = `${name} ${c.identity || ''} ${c.appearance || ''} ${c.personality || ''}`;
  const nameMale = /太监|宦官|公公|侍卫|将军|太医|御医|皇帝|皇上|王爷|侯爷|公子|少爷|书生|和尚|道士|丞相|大臣|皇子|世子|管家|掌柜|师父|长老|男/;
  const nameFemale = /太后|太妃|皇后|妃|公主|小姐|夫人|丫鬟|婢|嬷嬷|尼姑|女|母|婆|姐|妹|姑|姨|娘|妈/;
  const roleMale = /太监|宦官|侍卫|将军|太医|御医|王爷|公子|少爷|书生|和尚|道士|丞相|大臣|皇子|世子|管家|掌柜/;
  let isFemale;
  if (nameMale.test(name)) isFemale = false;
  else if (nameFemale.test(name)) isFemale = true;
  else isFemale = !roleMale.test(s);
  const isOld = /老|年长|四十|五十|六十|祖母|奶|嬷嬷|老爷|太妃|太后|长老|师父/.test(s);
  return { isFemale, isOld };
}

function baseName(name) {
  return String(name || '').replace(/[（(].*?[)）]/g, '').trim();
}

export function assignVoices(characters = []) {
  const used = new Set();
  const byBase = new Map();
  const plan = characters.map((c) => {
    const keep = String(c.voice || '').trim();
    if (keep) {
      used.add(keep);
      byBase.set(baseName(c.name), keep);
    }
    return { c, keep };
  });
  for (const item of plan) {
    if (item.keep) continue;
    const twin = byBase.get(baseName(item.c.name));
    if (twin) { item.c.voice = twin; continue; }
    const { isFemale, isOld } = voiceProfileOf(item.c);
    const key = isFemale ? (isOld ? 'femaleMature' : 'femaleYoung') : (isOld ? 'maleMature' : 'maleYoung');
    const pool = VOICE_POOL[key];
    let voice = pool.find((v) => !used.has(v));
    if (!voice) {
      voice = pool[0];
      item.c.voiceSpeed = used.size % 2 ? 0.9 : 1.08;
    }
    item.c.voice = voice;
    used.add(voice);
    byBase.set(baseName(item.c.name), voice);
  }
  return characters;
}
