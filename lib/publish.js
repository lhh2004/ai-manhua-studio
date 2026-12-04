import fs from 'node:fs';
import path from 'node:path';

export function buildFileName(project, { ext = 'mp4', suffix = '灰灰', date = new Date(), withDate = true } = {}) {
  const title = (project?.publish?.title || project?.idea?.title || project?.name || '未命名')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '')
    .replace(/\s+/g, '')
    .trim()
    .slice(0, 40);
  const md = `${date.getMonth() + 1}月${date.getDate()}日`;
  const parts = [];
  if (withDate) parts.push(md);
  parts.push(title);
  if (suffix) parts.push(suffix);
  return `${parts.join('-')}.${ext}`;
}

const HOOK_SUFFIX = [
  '她以为一切都在掌握之中，直到那天推开门。',
  '所有人都等着看她笑话，却没人想到她会这样反击。',
  '真相揭开的那一刻，全场安静了。',
  '这一次，她不再退让。',
];

export function buildPublishCopy(project) {
  const idea = project?.idea || {};
  const title = project?.publish?.title
    || idea.title
    || (project?.name || '').replace(/（.*?）/g, '')
    || '未命名漫剧';

  const baseTags = (idea.tags && idea.tags.length) ? [...idea.tags] : ['漫剧', '短剧'];
  const genreTag = idea.genre ? idea.genre.split(/[\/／]/).map((s) => s.trim()).filter(Boolean) : [];
  const extra = ['小说推文', 'AI漫剧', '一口气看完', '反转', '高能'];
  const tags = [...new Set([...baseTags, ...genreTag, ...extra])].slice(0, 10).map((t) => `#${t}`);

  const hook = idea.hook || HOOK_SUFFIX[(project?.shots?.length || 0) % HOOK_SUFFIX.length];
  const conflict = idea.conflict || '';
  const twist = idea.twist || '';
  const audience = idea.audience || '';

  const lines = [];
  lines.push(title);
  if (hook) lines.push(hook);
  if (conflict) lines.push(`冲突：${conflict}`);
  if (twist) lines.push(`反转：${twist}`);
  if (audience) lines.push(`适看人群：${audience}`);
  lines.push('');
  lines.push(tags.join(' '));

  return {
    title,
    tags,
    description: lines.join('\n'),
    shortTitle: title.length > 20 ? title.slice(0, 20) : title,
  };
}

export function readinessCheck(project, settings, health) {
  const items = [];
  const shots = project?.shots || [];
  const push = (id, label, ok, level, detail = '') => items.push({ id, label, ok, level, detail });

  push('ffmpeg', '渲染引擎可用', !!(health?.tools?.ffmpeg?.ok), 'block',
    health?.tools?.ffmpeg?.ok ? '' : '未找到 ffmpeg，请到「设置与体检」指定路径');

  push('shots', '已切分分镜', shots.length > 0, 'block',
    shots.length ? `共 ${shots.length} 镜` : '请先在「剧本分镜」中导入剧本');

  const noPrompt = shots.filter((s) => !s.promptEn).length;
  push('prompts', '每镜都有画面提示词', noPrompt === 0, 'warn',
    noPrompt ? `${noPrompt} 个镜头缺少提示词` : '已全部生成');

  const noImage = shots.filter((s) => !s.image).length;
  push('images', '每镜都有配图', noImage === 0, 'warn',
    noImage ? `${noImage} 个镜头将使用占位图` : '已全部配图');

  const noAudio = shots.filter((s) => !s.audio).length;
  push('audio', '每镜都有配音', noAudio === 0, 'warn',
    noAudio ? `${noAudio} 个镜头为静音` : '已全部配音');

  const totalDur = shots.reduce((a, s) => a + (Number(s.duration) || 0), 0);
  push('duration', '成片时长合理', totalDur >= 15, 'warn',
    `预计 ${Math.round(totalDur)} 秒${totalDur < 15 ? '（偏短，建议 ≥15 秒）' : ''}`);

  push('bgm', '已选择背景音乐', !!(project?.audio?.bgm), 'warn',
    project?.audio?.bgm ? '已选择' : '未选配乐，成片会显得干');

  push('title', '已确定发布标题', !!(project?.publish?.title || project?.idea?.title), 'warn',
    project?.publish?.title || project?.idea?.title || '未设置标题，将使用项目名');

  const outputDir = project?.output?.dir || settings?.outputDir || '';
  let writable = false;
  if (outputDir) {
    try {
      fs.mkdirSync(outputDir, { recursive: true });
      const probe = path.join(outputDir, `.__probe_${Date.now()}`);
      fs.writeFileSync(probe, '1');
      fs.unlinkSync(probe);
      writable = true;
    } catch { writable = false; }
  }
  push('output', '输出目录可写', writable, 'warn', writable ? outputDir : '输出目录不可写，将回退到工作区');

  const blocks = items.filter((i) => !i.ok && i.level === 'block');
  return {
    items,
    blockCount: blocks.length,
    warnCount: items.filter((i) => !i.ok && i.level === 'warn').length,
    ready: blocks.length === 0,
  };
}

export function estimateCost(project, pricing = {}) {
  const p = { image: 0.10, tts: 0.02, llm: 0.01, ...(pricing || {}) };
  const shots = project?.shots || [];
  const imageCount = shots.filter((s) => s.image && !s.placeholder).length;
  const audioCount = shots.filter((s) => s.audio).length;
  const chars = shots.reduce((a, s) => a + (s.text || '').length, 0);

  const imageCost = imageCount * Number(p.image || 0);
  const ttsCost = audioCount * Number(p.tts || 0);
  const llmCost = (chars / 1000) * Number(p.llm || 0);
  return {
    imageCount, audioCount, chars: Math.round(chars),
    imageCost: round2(imageCost), ttsCost: round2(ttsCost), llmCost: round2(llmCost),
    total: round2(imageCost + ttsCost + llmCost),
    currency: 'CNY',
  };
}

function round2(n) { return Math.round(n * 100) / 100; }
