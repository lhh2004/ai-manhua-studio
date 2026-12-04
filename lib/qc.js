/** 成片质检与钩子评分：把“好不好看”变成可计算的分数，不合格项直接指出该重做哪一镜 */

import { splitCues } from './pipeline.js';

const HOOK_WORDS = /死|血|疯|滚|退婚|离婚|抛弃|重生|穿越|系统|合成|废|废物|跪下|打脸|羞辱|秘密|真相|竟然|忽然|突然|救|杀|抢|夺|逃|绝境|最后|三秒|倒计时|不然|否则|末世|纪元|废土|辐射|变异|觉醒|胎记|外星|机甲|末日/;
const TURN_WORDS = /但是|可是|然而|没想到|谁知|偏偏|结果|反而|竟然|原来|其实|却|不料|反手|转头|竟是|不成想/;

/* ===== P0-2 / P0-3 爆款质检三件套 =====
 * 红果算法最看重的是「前 3 秒留人 + 15 秒一个爆点」，
 * 所以这三项不通过，画面再美也拿不到量。
 */
const SPECTACLE_WORDS = /血|火|爆炸|闪电|暴雨|跪|撕|砸|碎|刀|剑|枪|坠落|撞|雷|烟|血泊|尸|断|裂|风暴|雪崩|塌|瞳孔|青筋/;
const ABSTRACT_EMOTION = /很生气|非常愤怒|很难过|很开心|十分震惊|极度愤怒|悲伤欲绝|十分难过|非常开心/g;
const HIGH_INTENSITY = /爆发|打脸|狠戾|恐惧|决绝|反击|反杀|怒吼|咆哮|崩溃|惊愕|挑衅/;

/** 只扫描提示词字段：台词里出现「生气」是剧情需要，不算违规 */
function promptTextOf(shot) {
  const imgs = Array.isArray(shot?.imagePrompts) ? shot.imagePrompts.map((x) => (typeof x === 'string' ? x : x?.prompt || '')).join(' ') : '';
  return [shot?.promptBase, shot?.promptEn, shot?.prompt, shot?.videoPrompt, imgs].filter(Boolean).join(' ');
}

/** 单镜强度 1–10：情绪标签 + 动作词共同决定 */
function shotIntensity(shot) {
  const emo = String(shot?.emotion || '');
  const txt = `${shot?.text || ''}${shot?.narration || ''}${promptTextOf(shot)}`;
  let v = 4;
  if (HIGH_INTENSITY.test(emo)) v += 4;
  if (/砸|碎|撞|劈|砍|爆发|反杀|打脸|跪|血|爆炸|闪电|青筋|瞳孔/.test(txt)) v += 2;
  if (/空镜|回忆|平静|沉默|转身离开|字幕|旁白/.test(txt)) v -= 1;
  return Math.max(1, Math.min(10, v));
}

/** 镜头里真正被念出来的字：口播稿优先，其次台词 */
function speechOf(shot) {
  return String(shot?.narration || shot?.voiceover || shot?.dialogue || shot?.text || '');
}

function textOf(shot) {
  return String(speechOf(shot) || shot?.prompt || shot?.description || '');
}

/** 一个镜头实际可用的配图数：封面与变体合并去重，避免漏算封面 */
function imgCount(shot) {
  const set = new Set([...(shot?.images || []).filter(Boolean), ...(shot?.image ? [shot.image] : [])]);
  return set.size;
}

/** 一屏能读完的字数：字幕两行 × 每行 16 字 */
const CUE_MAX = 30;

/** 按字幕生成规则切分，取实际最长的一条：判断的是“一屏读不读得完”，不是整镜台词总量 */
function longestLine(shot) {
  const parts = splitCues(speechOf(shot));
  if (!parts.length) return 0;
  return Math.max(...parts.map((t) => t.replace(/\s/g, '').length));
}

export function inspect(project) {
  const shots = project?.shots || [];
  const characters = project?.characters || [];
  const issues = [];
  const fixes = [];
  let score = 100;

  if (!shots.length) {
    return { ok: true, score: 0, grade: '无分镜', issues: ['还没有分镜，无法质检'], fixes: [], stats: {} };
  }

  const noImage = shots.filter((s) => imgCount(s) === 0);
  const fewImage = shots.filter((s) => imgCount(s) > 0 && imgCount(s) < 4);
  const noAudio = shots.filter((s) => !s.audio);
  const noSfx = shots.filter((s) => !s.sfx);
  const badDur = shots.filter((s) => !(Number(s.duration) >= 2.5));
  const total = shots.reduce((a, s) => a + (Number(s.duration) || 0), 0);

  if (noImage.length) {
    score -= Math.min(36, noImage.length * 12);
    issues.push(`${noImage.length} 个镜头没有配图`);
    fixes.push(`补配图：${noImage.map((s) => '镜' + s.index).join('、')}`);
  }
  if (fewImage.length) {
    score -= Math.min(12, fewImage.length * 1);
    issues.push(`${fewImage.length} 个镜头配图不足 4 张`);
    fixes.push('为配图不足的镜头补足 4 张不同机位');
  }
  if (noAudio.length) {
    score -= Math.min(24, noAudio.length * 5);
    issues.push(`${noAudio.length} 个镜头没有配音`);
    fixes.push(`补配音：${noAudio.map((s) => '镜' + s.index).join('、')}`);
  }
  if (noSfx.length) {
    score -= Math.min(8, noSfx.length * 1);
    issues.push(`${noSfx.length} 个镜头没有环境音`);
  }
  if (badDur.length) {
    score -= Math.min(10, badDur.length * 2);
    issues.push(`${badDur.length} 个镜头时长少于 2.5 秒，观众来不及读字`);
    fixes.push('把过短的镜头合并或延长到 3 秒以上');
  }
  if (total > 0 && total < 30) {
    score -= 10;
    issues.push(`整集只有 ${total.toFixed(1)} 秒，太短留不住人`);
    fixes.push('把整集做到 60 秒以上，最好 90 秒');
  }

  const longLines = [];
  for (const s of shots) {
    if (longestLine(s) > CUE_MAX) longLines.push(s.index);
  }
  if (longLines.length) {
    score -= Math.min(6, longLines.length);
    issues.push(`${longLines.length} 个镜头单屏字幕过长，一屏读不完`);
    fixes.push('单条字幕压到 30 字以内，多的拆到下一屏');
  }

  const tooFast = shots.filter((s) => {
    const chars = speechOf(s).replace(/\s/g, '').length;
    return chars > 0 && Number(s.duration) > 0 && chars / Number(s.duration) > 7;
  });
  if (tooFast.length) {
    score -= Math.min(8, tooFast.length * 2);
    issues.push(`${tooFast.length} 个镜头语速过快（超过 7 字/秒），观众跟不上`);
    fixes.push(`放慢或删减：${tooFast.map((s) => '镜' + s.index).join('、')}`);
  }

  const missingRef = characters.filter((c) => !c.refImage);
  if (missingRef.length) {
    score -= Math.min(8, missingRef.length * 2);
    issues.push(`${missingRef.length} 个角色没有参考图，跨镜容易变脸`);
    fixes.push(`给角色补参考图：${missingRef.map((c) => c.name).slice(0, 4).join('、')}`);
  }

  const first = textOf(shots[0] || {});
  const hookOk = HOOK_WORDS.test(first);
  if (!hookOk) {
    score -= 8;
    issues.push('开场没有钩子，前三秒留不住人');
    fixes.push('第一镜台词换成冲突、悬念或异常事件');
  }

  const turnCount = shots.filter((s) => TURN_WORDS.test(textOf(s))).length;
  if (shots.length >= 8 && turnCount < 2) {
    score -= 4;
    issues.push('全片反转太少，节奏平');
    fixes.push('每 8–10 个镜头安排一次反转');
  }

  /* ---- P0-2 爆点密度：15 秒窗口内必须有一个高强度镜 ---- */
  let clock = 0;
  const boomGaps = [];
  const intensityCurve = [];
  for (const s of shots) {
    const d = Number(s.duration) || 0;
    const it = shotIntensity(s);
    intensityCurve.push(it);
    clock += d;
    if (it >= 7) clock = 0;
    if (clock >= 15) { boomGaps.push(s.index); clock = 0; }
  }
  if (boomGaps.length) {
    score -= Math.min(18, boomGaps.length * 6);
    issues.push(`${boomGaps.length} 处超过 15 秒没有爆点，观众会在这里划走`);
    fixes.push(`在这些镜头前后补冲突/反杀/情绪爆发：${boomGaps.map((i) => '镜' + i).join('、')}`);
  }

  /* ---- P0-3 首帧奇观：前 3 秒没有视觉冲击就拿不到点击 ---- */
  const firstShot = shots[0] || {};
  const firstSpectacle = SPECTACLE_WORDS.test(`${firstShot.text || ''}${promptTextOf(firstShot)}`);
  if (!firstSpectacle) {
    score -= 10;
    issues.push('前 3 秒没有视觉奇观，首帧抓不住人');
    fixes.push('首镜加一个强视觉事件：闪电/碎裂/跪地/血/瞳孔骤缩/青筋暴起');
  }

  /* ---- P0-3 微表情有效性：提示词里出现抽象情绪词直接扣分 ---- */
  const abstractShots = [];
  let abstractCount = 0;
  for (const s of shots) {
    const hits = promptTextOf(s).match(ABSTRACT_EMOTION);
    if (hits) { abstractCount += hits.length; abstractShots.push(s.index); }
  }
  if (abstractCount) {
    score -= Math.min(12, abstractCount * 3);
    issues.push(`提示词里有 ${abstractCount} 处抽象情绪词，模型只能画出「塑料脸」`);
    fixes.push(`把这些改成生理反应（下颌咬紧/瞳孔收缩/指节泛白）：${abstractShots.map((i) => '镜' + i).join('、')}`);
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const grade = score >= 90 ? '可直接投放' : score >= 75 ? '小改可投' : score >= 60 ? '需要返工' : '不建议发布';

  const density = total > 0 ? (shots.reduce((a, s) => a + speechOf(s).length, 0) / total).toFixed(1) : '0';

  return {
    ok: true,
    score,
    grade,
    hook: hookOk,
    issues,
    fixes,
    stats: {
      shots: shots.length,
      seconds: Math.round(total * 10) / 10,
      withImage: shots.length - noImage.length,
      withAudio: shots.length - noAudio.length,
      withSfx: shots.length - noSfx.length,
      perShotImages: Math.round((shots.reduce((a, s) => a + imgCount(s), 0) / shots.length) * 10) / 10,
      charsPerSecond: density,
      turns: turnCount,
      characters: characters.length,
      // P0-2 / P0-3 爆款三件套
      boomGaps: boomGaps.length,
      firstSpectacle,
      abstractEmotions: abstractCount,
      intensityPeak: intensityCurve.length ? Math.max(...intensityCurve) : 0,
      intensityAvg: intensityCurve.length
        ? Math.round((intensityCurve.reduce((a, b) => a + b, 0) / intensityCurve.length) * 10) / 10
        : 0,
    },
  };
}
