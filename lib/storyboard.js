import fs from 'node:fs';
import path from 'node:path';
import { chatCompletion } from './ai.js';

const SIZE_HINT = [
  [/特写|瞳孔|手指|颤抖|泪/, '特写'],
  [/近景|半身|肩|脸/, '近景'],
  [/全景|远景|大殿|长街|旷野|俯瞰|屋檐/, '全景'],
  [/中景|腰|桌|床|门/, '中景'],
];

const MOVE_HINT = [
  [/推|靠近|逼近|推进/, '缓慢推近'],
  [/拉|后退|远离/, '缓慢拉远'],
  [/摇|环顾|扫过/, '匀速横摇'],
  [/跟|随|追/, '低机位跟随'],
  [/俯|高/, '俯拍缓降'],
  [/仰|低/, '仰拍缓升'],
];

const SFX_TEXT = {
  rain: '雨声与屋檐滴水，远处闷雷',
  wind: '风声掠过衣摆，空旷回响',
  crowd: '人群低频嘈杂，器物轻碰',
  fire: '烛火噼啪，火苗轻爆',
  water: '水波轻晃，滴水回响',
  tension: '低频压迫感，心跳微微加重',
  room: '室内底噪，衣料摩擦',
};

const ACTION_RE = /打|斗|剑|刀|拳|掌|踢|扑|撞|闪避|格挡|劈|刺|战|杀|袭|扯|掐|拽/;

const ACTION_SFX = [
  [/剑|刀|兵器|出鞘|拔/, '金属出鞘与轻碰，余响短促'],
  [/脚步|走|踏|奔|追/, '脚步与衣料摩擦，随步频渐近'],
  [/瓷|碗|杯|碎|摔/, '瓷器碰撞与碎裂，高频收尾'],
  [/门|推门|关/, '木门吱呀与门闩落位'],
  [/雨|檐|水/, '雨打屋檐与滴水回响'],
  [/火|烛|灯/, '烛火噼啪与火苗轻爆'],
  [/马|车|街|市|人群/, '远处车马与市井低频嘈杂'],
  [/风/, '风声掠过衣摆'],
];

const EMOTION_WORDS = [
  [/怒|恨|咬牙|斥|吼|厉|冷声|凜/, 2],
  [/哭|泪|悲|痛|绝望|崩|颤|哽咽/, 2],
  [/惊|愕|慌|怕|怔|僵/, 1],
  [/笑|暖|柔|羞|喜|轻叹|安心/, -1],
];

export function guessShotSize(shot) {
  const hay = `${shot.sceneZh || ''} ${shot.camera || ''} ${shot.text || ''}`;
  for (const [re, name] of SIZE_HINT) if (re.test(hay)) return name;
  return '中景';
}

export function guessMove(shot) {
  const hay = `${shot.camera || ''} ${shot.sceneZh || ''}`;
  for (const [re, name] of MOVE_HINT) if (re.test(hay)) return name;
  return '镜头缓推';
}

export function castAnchors(project) {
  const out = [];
  let n = 0;
  for (const c of project.characters || []) {
    if (!c.refImage || !fs.existsSync(c.refImage)) continue;
    n += 1;
    out.push({ tag: `@图片${n}`, name: c.name, image: c.refImage });
  }
  return out;
}

function tagFor(name, anchors, chars) {
  if (!name) return '';
  const hit = chars.find((c) => c.name === name || (c.aliases || []).includes(name) || c.name.includes(name));
  const a = hit && anchors.find((x) => x.name === hit.name);
  return a ? `${hit.name}（${a.tag}）` : (hit ? hit.name : name);
}

function subjectOf(shot, anchors, chars) {
  const hay = `${shot.text || ''} ${shot.sceneZh || ''}`;
  const found = [];
  for (const c of chars) {
    const names = [c.name, ...(c.aliases || [])].filter(Boolean);
    if (names.some((n) => n.length >= 2 && hay.includes(n))) {
      const a = anchors.find((x) => x.name === c.name);
      found.push(a ? `${c.name}（${a.tag}）` : c.name);
    }
  }
  if (found.length) return [...new Set(found)].join('、');
  const first = anchors[0];
  return first ? `主角（${first.tag}）` : '主角';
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

function blockingOf(shot, chars, anchors) {
  const who = presentNames(shot, chars).slice(0, 3);
  const mark = (n) => tagFor(n, anchors, chars);
  const hay = `${shot.text || ''} ${shot.sceneZh || ''} ${shot.camera || ''}`;
  const fight = ACTION_RE.test(hay);
  if (fight && who.length >= 2) {
    return `${mark(who[0])}(x0.30,y0.46) 攻、${mark(who[1])}(x0.70,y0.54) 守，间距约 0.4 画幅；接触点固定在画面中心偏上(y0.42)，攻防方向由左向右，禁止瞬移与越轴`;
  }
  if (who.length >= 2) {
    const [a, b] = who;
    return `${mark(a)}(x0.34,y0.58) 与 ${mark(b)}(x0.66,y0.56) 相对而立，肩线错开，过肩构图留 0.2 画幅气口；视线相交于画面中心(y0.50)，不越轴`;
  }
  if (who.length === 1) {
    return `${mark(who[0])}(x0.50,y0.55) 略偏左 0.1 画幅，视线朝画面右侧留白处；脚踩 y0.82 地平线，头顶留 0.12 画幅天头，不居中死板`;
  }
  return '空镜：主体在 x0.50,y0.50，前景留 0.3 画幅做纵深，光源位于左前方 45°';
}

function sfxLayersOf(shot) {
  const env = SFX_TEXT[shot.sfxPreset] || '室内底噪与空间混响';
  const hay = `${shot.text || ''} ${shot.sceneZh || ''}`;
  let act = '衣料摩擦与轻微呼吸';
  for (const [re, text] of ACTION_SFX) if (re.test(hay)) { act = text; break; }
  const hasVoice = !!shot.audio
    || (shot.lines || []).some((l) => l.kind === 'dialogue' && l.text);
  const voice = hasVoice ? '本镜对白贴前（-6dB），旁白压低（-10dB）' : '本镜无对白，留白（-∞dB）';
  return `环境层：${env}（-28dB，全片铺底）｜动作层：${act}（-18dB，随动作起落）｜人声层：${voice}`;
}

function emotionLevel(shot, ratio) {
  let lv = ratio < 0.2 ? 3 : ratio < 0.6 ? 5 : ratio < 0.85 ? 7 : 8;
  const hay = `${shot.text || ''} ${shot.sceneZh || ''} ${shot.emotion || ''}`;
  for (const [re, delta] of EMOTION_WORDS) if (re.test(hay)) lv += delta;
  return Math.max(1, Math.min(10, lv));
}

function emotionText(shot, level, prevLevel) {
  const trend = prevLevel == null ? '起' : level > prevLevel ? '上升' : level < prevLevel ? '回落' : '持平';
  const inner = shot.emotion || '情绪克制';
  return `${level}/10 ${trend}（${inner}；靠眼神、下颌与手指外化，禁止夸张表情）`;
}

function bridgeOf(shot, prev, sameShot) {
  if (sameShot) {
    return `承接本镜上一段（镜${shot.index} 第 ${prev.seg} 段）：同一动作不重起，从上一段的中后段接上，只换景别不换机位侧，人物站位坐标与朝向保持不动`;
  }
  if (!prev) {
    return '开场镜：先建立空间与光位（主光左前方 45°），定下全片不越轴的一侧，人物朝向与后续镜头一致';
  }
  const tail = String(prev.text || '').replace(/\s+/g, '').slice(-24);
  return `承接镜${prev.index}结尾「${tail}」；本镜沿用同一侧光位与同一站位基线，动作方向与视线延续上一镜，不出画、不跳轴、不换机位侧`;
}

function buildScene(shot, {
  start, duration, anchors, chars, segIndex = 0, segCount = 1,
  prev = null, prevLevel = null, idx = 0, total = 1,
}) {
  const end = start + duration;
  const range = `[${start.toFixed(1)}s-${end.toFixed(1)}s]`;
  const baseEmotion = shot.emotion
    ? `${shot.emotion}，外化为眼神、呼吸与手指的细微动作，不做夸张表情`
    : '情绪克制，靠眼神与手部细节传递';
  const moves = ['缓慢推近', '特写固定', '匀速横摇', '缓慢拉远'];
  const move = segCount > 1 ? moves[segIndex % moves.length] : guessMove(shot);
  const all = shot.lines || [];
  const from = Math.floor((segIndex * all.length) / segCount);
  const to = Math.floor(((segIndex + 1) * all.length) / segCount);
  const lines = segCount > 1 ? all.slice(from, to).filter((l) => l.kind === 'dialogue' && l.text) : all.filter((l) => l.kind === 'dialogue' && l.text);

  const ratio = total > 1 ? Math.min(1, (idx + segIndex / segCount) / total) : 0.5;
  const level = emotionLevel(shot, ratio);
  const bridge = segIndex > 0
    ? bridgeOf(shot, { seg: segIndex }, true)
    : bridgeOf(shot, prev, false);
  const blocking = blockingOf(shot, chars, anchors);
  const sfxLayers = sfxLayersOf(shot);
  const mood = emotionText(shot, level, prevLevel);

  const parts = [
    `${range} ${guessShotSize(shot)} ${move}`,
    `主体：${subjectOf(shot, anchors, chars)}`,
    `站位：${blocking}`,
    `动作/表情：${baseEmotion}`,
    `情绪强度：${mood}`,
    `场景/环境：${shot.sceneZh || shot.desc || '延续上一镜场景'}`,
    `音效分层：${sfxLayers}`,
    `承接：${bridge}`,
  ];
  parts.push(lines.length ? `台词：${lines.map((l) => `${l.speaker ? l.speaker + '：' : ''}「${l.text}」`).join(' / ')}` : '台词：无');
  parts.push('约束：无字幕，无重影，无肢体变形，慢动作优先，禁止快速奔跑与激烈打斗');
  return {
    prompt: parts.join('\n'),
    承接: bridge,
    站位: blocking,
    音效分层: sfxLayers,
    情绪强度: mood,
    level,
  };
}

export function buildRuleBased(project) {
  const anchors = castAnchors(project);
  const chars = project.characters || [];
  const style = project.style || {};
  const w = Number(style.width) || 1080;
  const h = Number(style.height) || 1920;
  const ratio = h > w ? '9:16 竖屏' : '16:9 横屏';
  const scenes = [];
  let cursor = 0;
  const shots = project.shots || [];
  let prevShot = null;
  let prevLevel = null;
  for (let si = 0; si < shots.length; si++) {
    const shot = shots[si];
    const total = Math.max(1, Number(shot.duration) || 4);
    const segs = total > 6 ? Math.ceil(total / 4) : 1;
    const each = Math.max(3, Math.min(5, total / segs));
    let lastLevel = prevLevel;
    for (let i = 0; i < segs; i++) {
      const built = buildScene(shot, {
        start: cursor,
        duration: each,
        anchors,
        chars,
        segIndex: i,
        segCount: segs,
        prev: prevShot,
        prevLevel: lastLevel,
        idx: si,
        total: shots.length,
      });
      scenes.push({
        scene_id: segs > 1 ? `${shot.index}-${i + 1}` : String(shot.index),
        duration: `${each.toFixed(1).replace(/\.0$/, '')}s`,
        承接: built.承接,
        站位: built.站位,
        音效分层: built.音效分层,
        情绪强度: built.情绪强度,
        prompt: built.prompt,
      });
      lastLevel = built.level;
      prevLevel = built.level;
      cursor += each;
    }
    prevShot = shot;
  }
  return {
    project_name: project.name || '未命名项目',
    global_style: `电影感${style.genre || '古装剧情'}，4K 超高清，${w}×${h} ${ratio}，统一色调与柔和光影，真实皮肤与布料物理质感`,
    scenes,
  };
}

export async function buildWithLLM(project, llm, { timeout = 300000 } = {}) {
  const base = buildRuleBased(project);
  if (!llm || !llm.apiKey) return base;
  const anchors = castAnchors(project);
  const castText = (project.characters || [])
    .map((c) => {
      const a = anchors.find((x) => x.name === c.name);
      return `- ${c.name}${a ? ` → ${a.tag}` : ''}：${c.identity || ''}；${c.appearance || ''}；${c.personality || ''}`;
    })
    .join('\n');
  const scriptText = (project.shots || [])
    .map((s) => `第${s.index}镜（${(Number(s.duration) || 4).toFixed(1)}s）：${s.text || ''}｜画面：${s.sceneZh || ''}`)
    .join('\n');

  const system = [
    '你是顶级 AI 漫剧导演、分镜师与音效设计师。把小说文本改编成视频大模型可直接使用的分镜 JSON。',
    '硬性要求：',
    '1) 禁止大动作，一律慢动作；不得出现快速奔跑、激烈打斗，靠镜头切换与慢动作制造张力。',
    '2) 情绪必须外化，写眼神、嘴角、呼吸、手指等可拍细节，禁止直接写“他很难过”。',
    '3) 打斗必须有攻防转换、接触点与物理反馈，禁止瞬移与呆立。',
    '4) 用 @图片1 @图片2 锚定角色长相，不得改写标签。',
    '5) 每个镜头 3–5 秒，prompt 必须是多行文本，依次包含：[时间区间] [景别] [运镜]、主体、站位、动作/表情、情绪强度、场景/环境、音效分层、承接、台词、约束（无字幕，无重影，无肢体变形）。',
    '6) 每个 scene 必须同时给出四个独立字段：承接（与上一镜的动作/光位/站位怎么连上，首镜写建立空间与光位）、站位（写成 x/y 坐标，取值 0–1，左上为原点，双人要写间距与视线交点，打斗要写攻方守方与接触点）、音效分层（环境层/动作层/人声层三层，每层写明内容与 dB）、情绪强度（0–10 数值 + 上升/回落/持平 + 外化方式）。',
    '只输出 JSON，不要解释，不要 Markdown 代码块。',
  ].join('\n');

  const user = [
    `项目：${project.name}`,
    `全局画风：${base.global_style}`,
    `角色锚定：\n${castText || '（无角色图）'}`,
    `分镜原文：\n${scriptText}`,
    '请输出：{"project_name":"...","global_style":"...","scenes":[{"scene_id":"1","duration":"4s","承接":"...","站位":"...","音效分层":"...","情绪强度":"...","prompt":"..."}]}',
  ].join('\n\n');

  let raw = '';
  try {
    raw = await chatCompletion(llm, { system, user, temperature: 0.6, timeout });
  } catch {
    return base;
  }
  const text = String(raw || '').replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const at = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (at < 0 || end <= at) return base;
  let got;
  try { got = JSON.parse(text.slice(at, end + 1)); } catch { return base; }
  if (!Array.isArray(got?.scenes) || !got.scenes.length) return base;
  return {
    project_name: got.project_name || base.project_name,
    global_style: got.global_style || base.global_style,
    scenes: got.scenes
      .filter((s) => s && s.prompt)
      .map((s, i) => {
        const fallback = base.scenes[i] || base.scenes[0] || {};
        return {
          scene_id: String(s.scene_id || i + 1),
          duration: String(s.duration || '4s'),
          承接: String(s.承接 || s.bridge || fallback.承接 || ''),
          站位: String(s.站位 || s.blocking || fallback.站位 || ''),
          音效分层: String(s.音效分层 || s.sfx_layers || fallback.音效分层 || ''),
          情绪强度: String(s.情绪强度 || s.emotion_intensity || fallback.情绪强度 || ''),
          prompt: String(s.prompt),
        };
      }),
  };
}

export function writeStoryboard(project, dir, storyboard) {
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const jsonFile = path.join(dir, `分镜提示词-${stamp}.json`);
  fs.writeFileSync(jsonFile, JSON.stringify(storyboard, null, 2), 'utf8');
  const anchors = castAnchors(project);
  const anchorFile = path.join(dir, `图片锚定-${stamp}.txt`);
  const lines = ['角色锚定对照（@图片N 对应的角色参考图）', ''];
  anchors.forEach((a) => lines.push(`${a.tag}\t${a.name}\t${path.basename(a.image)}`));
  if (!anchors.length) lines.push('（还没有角色参考图，请在「角色」页生成或上传后再导出）');
  fs.writeFileSync(anchorFile, lines.join('\r\n'), 'utf8');
  return { jsonFile, anchorFile, anchors };
}
