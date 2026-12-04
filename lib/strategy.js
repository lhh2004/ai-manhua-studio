
export const HOOK_TEMPLATES = [
  {
    id: 'humiliation',
    name: '当众羞辱（退婚 / 开除）',
    genres: ['古风/宅斗', '都市/爽文'],
    formula: '{who}在{scene}，被{enemy}当众撕了{object}，说{who}{insult}。',
    vars: { who: '我', scene: '满堂宾客面前', enemy: '未婚夫', object: '婚书', insult: '这辈子只配做妾' },
    examples: [
      '退婚那天，他把婚书撕碎扔在我脸上，说我配不上沈家。',
      '年会上总监当众撕了我的方案，说我这辈子只配做前台。',
    ],
    tip: '前 3 秒只给「羞辱动作 + 一句狠话」，背景一个字都别解释。',
  },
  {
    id: 'identity',
    name: '身份反转（扮猪吃虎）',
    genres: ['都市/爽文', '玄幻/仙侠'],
    formula: '他们笑{who}{insult}，直到{enemy}跪下来喊{who}{reveal}。',
    vars: { insult: '连饭都吃不起', enemy: '董事长', reveal: '一声家主' },
    examples: [
      '全村都笑我是废物，直到那架直升机停在我家院子里。',
      '他们把我赶出董事会，三天后跪着求我签那份合同。',
    ],
    tip: '先立「被看轻」的具体场景，反转只露一个称呼或一个动作就够。',
  },
  {
    id: 'countdown',
    name: '倒计时（限时压迫）',
    genres: ['悬疑/推理', '都市/爽文', '古风/宅斗'],
    formula: '还有{number}天，{event}，而我必须在{deadline}之前{goal}。',
    vars: { number: '三', event: '她就要嫁给我最恨的人', deadline: '天亮', goal: '把真相摆到所有人面前' },
    examples: [
      '距离手术还有六小时，签字的家属栏里，没有一个人愿意写名字。',
      '七天后这栋楼就要拆，而尸体的位置，只有我知道。',
    ],
    tip: '数字必须具体（三天、七小时），观众会本能地等那个时刻。',
  },
  {
    id: 'counterintuitive',
    name: '反常结论（先抛结果）',
    genres: ['悬疑/推理', '现代言情', '古风/宅斗'],
    formula: '{result}。而这一切，都从{trigger}开始。',
    vars: { result: '我亲手把母亲送进了监狱', trigger: '她递给我那碗汤' },
    examples: [
      '我杀了人，警察却替我把证据烧了。',
      '婚礼当天我逃了，全场只有新郎在笑。',
    ],
    tip: '第一句就把最不可能的结果说完，第二句只留一个引子，观众才会往下看。',
  },
  {
    id: 'question',
    name: '悬念提问（直问观众）',
    genres: ['悬疑/推理', '无限流/规则怪谈'],
    formula: '如果{condition}，你敢{action}吗？我试了，代价是{cost}。',
    vars: { condition: '镜子里的你比你慢半秒', action: '回头', cost: '我再也出不了这间屋子' },
    examples: [
      '如果电梯每天半夜都停在负四层，你敢按下去吗？',
      '规则说不要相信镜子，可镜子里的我在朝我求救。',
    ],
    tip: '提问要具体到可想象的动作，别问抽象的人生问题。',
  },
  {
    id: 'rebirth',
    name: '重生 / 回到那一天',
    genres: ['古风/宅斗', '都市/爽文'],
    formula: '我死在那年{season}，睁开眼，又回到了{day}。这一次，我{change}。',
    vars: { season: '冬天', day: '退婚那天', change: '不会再让那碗药端进门' },
    examples: [
      '我死在大雪那天，睁眼时，继母正端着那碗药站在门口。',
      '重生回高考前夜，我第一件事是撕了妹妹的准考证。',
    ],
    tip: '把「死法」和「重回的那一刻」对齐成同一个物象（药、雪、门），记忆点最强。',
  },
  {
    id: 'number',
    name: '硬数字开场',
    genres: ['都市/爽文', '悬疑/推理'],
    formula: '{number}，{fact}。而第{last}个，是我自己。',
    vars: { number: '七个人走进那间屋子', fact: '只有一个人活着出来', last: '七' },
    examples: [
      '三十天，我给他发了两百条消息，他回了一条：别再联系。',
      '七个证人，六份口供对不上，剩下那份写的是我的名字。',
    ],
    tip: '数字越精确越可信，最后一句必须把自己也放进局里。',
  },
  {
    id: 'dialogue',
    name: '狠话对白开场',
    genres: ['现代言情', '古风/宅斗', '都市/爽文'],
    formula: '「{line}」\n他说这话时，{action}。',
    vars: { line: '你配不上我', action: '我正把他的行李一件件扔出门' },
    examples: [
      '「你只是替代品。」他说完，我把婚戒放进了他咖啡里。',
      '「离了我你什么都不是。」第二天，我买下了他整家公司。',
    ],
    tip: '引号里的狠话 + 紧接一个反向动作，反差就是钩子。',
  },
];

export const BEAT_TEMPLATES = [
  {
    id: 'expect-break',
    name: '预期 → 打破',
    formula: '所有人都以为{expect}，可直到{turn}，我才明白{truth}。',
    vars: { expect: '她会来求我', turn: '她把那份合同烧了', truth: '她从来没想赢，只想让我输' },
    tip: '反转要推翻「观众已经有把握的判断」，而不是补充新信息。',
  },
  {
    id: 'ally-enemy',
    name: '盟友 → 主谋',
    formula: '一直帮我的人，{action}。原来从头到尾，{truth}。',
    vars: { action: '就是按下那个按钮的人', truth: '这局棋是替我准备的' },
    tip: '最亲近的人翻面，情绪落差最大，但前面必须埋过一处「他太热心了」。',
  },
  {
    id: 'win-lose',
    name: '赢了 → 代价',
    formula: '我赢了，{cost}。而他们真正想要的，{truth}。',
    vars: { cost: '代价是再也见不到她', truth: '从来不是这场官司' },
    tip: '爽点之后立刻给代价，观众才不会觉得「太假」。',
  },
  {
    id: 'identity-flip',
    name: '弱者 → 真正的身份',
    formula: '他们还在笑，{action}。那一刻我才知道，{truth}。',
    vars: { action: '门外走进来的人却朝我行礼', truth: '我不是被赶出来的那个' },
    tip: '反转动作要外部可见（行礼、跪地、让路），不要只靠内心独白。',
  },
];

export const AESTHETICS = [
  {
    id: 'anti-beauty',
    name: '反审美 · 记忆点脸',
    desc: '不追求精致五官，用一个辨识度极强的缺陷做记忆锚点（《丑狐》式反审丑）。',
    promptPrefix: 'stylized manhua illustration, deliberately asymmetrical face, old scar across left eyebrow, weathered skin texture, restrained ink palette, hard rim light, cinematic vertical composition',
    appearance: '左眉一道旧疤，脸型不对称，眼神沉，不追求精致五官',
    palette: '墨黑 / 锈红 / 脏白',
    negative: 'smooth perfect skin, plastic beauty, symmetrical doll face, korean idol face',
    tip: '把缺陷固定在同一侧同一位置，跨镜才认得出是同一个人。',
  },
  {
    id: 'job-contrast',
    name: '职业反差',
    desc: '最普通的职业装束 + 最不普通的气场，让人先疑惑再记住。',
    promptPrefix: 'Chinese comics style manhua illustration, ordinary workwear with dirt and wear, cold sharp eyes, harsh overhead light, muted desaturated palette, cinematic vertical composition',
    appearance: '穿着洗旧的工作服，指甲有磨损，眼神冷静得不像这个身份的人',
    palette: '水泥灰 / 荧光橙 / 冷白',
    negative: 'glamorous fashion, luxury brand, perfect makeup, studio softbox',
    tip: '服装越日常，眼神越要「不属于这里」，反差才成立。',
  },
  {
    id: 'duotone',
    name: '双色hard-light（强风格）',
    desc: '只保留两种主色，靠光比塑造情绪，画面辨识度极高。',
    promptPrefix: 'bold duotone manhua illustration, two-color palette, hard directional light, deep shadows, high contrast, graphic negative space, vertical cinematic composition',
    appearance: '轮廓分明，半边脸埋在暗部，五官靠光影而不是线条交代',
    palette: '深青 / 血橙',
    negative: 'flat lighting, pastel colors, soft gradient, low contrast',
    tip: '一集只用一个色对，跨集换色即换情绪，天然适合作系列视觉。',
  },
  {
    id: 'ink-gold',
    name: '国风岩彩 · 金石气',
    desc: '矿物色 + 金线，古风题材的高辨识度方案，避免「共享一张脸」。',
    promptPrefix: 'Chinese guofeng manhua illustration, mineral pigment texture, gold leaf linework, aged silk background, dramatic side light, vertical composition, cinematic',
    appearance: '眉眼有旧妆痕，发丝用金线勾边，肤质偏纸感',
    palette: '石青 / 朱砂 / 泥金',
    negative: 'modern anime style, glossy 3d render, neon colors, plastic skin',
    tip: '金线只勾轮廓，别勾满，否则出图容易糊成一团。',
  },
  {
    id: 'grain-film',
    name: '粗粝胶片 · 现实感',
    desc: '颗粒、暗角、轻微偏色，让漫剧有「纪实」的可信度。',
    promptPrefix: 'gritty cinematic manhua illustration, heavy film grain, vignette, slight color shift, handheld framing, natural window light, vertical composition',
    appearance: '皮肤有瑕疵与油光，眼眶下有青影，像真实生活里的人',
    palette: '暖黄 / 冷蓝 / 灰绿',
    negative: 'clean digital art, airbrushed skin, perfect symmetry, studio lighting',
    tip: '颗粒感会吃掉细节，脸部特写镜要适当降低颗粒强度。',
  },
];

function cleanVars(vars = {}) {
  const out = {};
  for (const [k, v] of Object.entries(vars || {})) {
    const s = String(v ?? '').trim();
    if (s) out[k] = s;
  }
  return out;
}

function fill(template, vars = {}) {
  return String(template || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}

function unique(list) {
  return Array.from(new Set(list.map((s) => String(s || '').trim()).filter(Boolean)));
}

export function list() {
  return {
    hooks: HOOK_TEMPLATES.map((t) => ({
      id: t.id, name: t.name, genres: t.genres, example: t.examples[0], tip: t.tip,
    })),
    beats: BEAT_TEMPLATES.map((t) => ({ id: t.id, name: t.name, tip: t.tip })),
    aesthetics: AESTHETICS.map((a) => ({
      id: a.id, name: a.name, desc: a.desc, palette: a.palette, appearance: a.appearance, tip: a.tip,
    })),
  };
}

export function buildHook(templateId, vars = {}) {
  const tpl = HOOK_TEMPLATES.find((t) => t.id === templateId) || HOOK_TEMPLATES[0];
  const merged = { ...tpl.vars, ...cleanVars(vars) };
  const line = fill(tpl.formula, merged);
  const variants = unique([line, ...tpl.examples.map((e) => fill(e, merged))]).slice(0, 3);
  return { id: tpl.id, name: tpl.name, genres: tpl.genres, line, variants, tip: tpl.tip, vars: merged };
}

export function buildBeat(beatId, vars = {}) {
  const tpl = BEAT_TEMPLATES.find((t) => t.id === beatId) || BEAT_TEMPLATES[0];
  const merged = { ...tpl.vars, ...cleanVars(vars) };
  return { id: tpl.id, name: tpl.name, line: fill(tpl.formula, merged), tip: tpl.tip };
}

export function composeOpening(project = {}, opts = {}) {
  const vars = cleanVars(opts.vars);
  const hook = buildHook(opts.templateId, vars);
  const beat = opts.beatId ? buildBeat(opts.beatId, vars) : null;
  return { hook, beat, text: [hook.line, ...(beat ? [beat.line] : [])].join('\n') };
}

export function applyAesthetic(project = {}, aestheticId) {
  const aes = AESTHETICS.find((a) => a.id === aestheticId) || AESTHETICS[0];
  const style = { ...(project.style || {}) };
  const neg = String(style.negative || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
  for (const n of String(aes.negative || '').split(/[,，]/).map((s) => s.trim())) {
    if (n && !neg.includes(n)) neg.push(n);
  }
  style.promptPrefix = aes.promptPrefix;
  style.negative = neg.join(', ');
  style.aestheticId = aes.id;
  project.style = style;
  project.idea = { ...(project.idea || {}), aestheticId: aes.id };

  let changed = 0;
  project.characters = (project.characters || []).map((c) => {
    const app = String(c.appearance || '').trim();
    if (!app) { changed++; return { ...c, appearance: aes.appearance }; }
    if (app.includes(aes.appearance)) return c;
    changed++;
    return { ...c, appearance: `${app}；辨识点：${aes.appearance}` };
  });

  return {
    id: aes.id, name: aes.name, palette: aes.palette, tip: aes.tip,
    appearance: aes.appearance, promptPrefix: aes.promptPrefix, characters: changed,
  };
}
