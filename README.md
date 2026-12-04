# AI 漫剧全流程 · AI Manju Studio

> **从一句创意，到可直接发布的成片** —— 一台电脑上跑完的本地一站式工作台。
> 零第三方依赖、无构建步骤、离线可用、自带 Node 与 ffmpeg。

![零第三方依赖](https://img.shields.io/badge/依赖-零第三方-blue) ![Node](https://img.shields.io/badge/Node-22%2B-339933) ![构建](https://img.shields.io/badge/构建-无需-5b6ee1) ![许可](https://img.shields.io/badge/License-MIT-orange) ![SKILL](https://img.shields.io/badge/SKILL-14%20个%20%2F%205%20条链-8a5cd6)

[![使用演示视频](demo/cover.png)](demo/AI漫剧全流程-使用演示-带旁白.mp4)

**▶ 点击封面观看 53 秒使用演示**（1920×1080 · 中文旁白）：打开工作台 → AI 导演分镜 → 21 镜剧本 → 四机位配图 → Edge 免费配音 → 投放前质检 → 视频成本闸门，完整走一遍。
视频文件：[demo/AI漫剧全流程-使用演示-带旁白.mp4](demo/AI漫剧全流程-使用演示-带旁白.mp4) · [在线作品集单页](docs/index.html)

---

## 这个作品集在讲什么

不只是「能出片」，而是把**爆款方法论**和**成本纪律**做成系统默认值：

| 要解决的事 | 做法 | 结果 |
|---|---|---|
| 画风逐镜漂移、像 AI 拼贴 | 统一色彩脚本 + 5 组光影材质预设 + 19 键生理微表情词库 | 提示词里不再出现「他很生气」，只有镜头拍得到的反应 |
| 剧情靠抽奖，爆不爆看原著 | 爆款总导演预设：前 3 秒视觉奇观、每 15 秒爆点、一招拆三镜、标准情绪词 | 21 镜自检全绿：爆点断档 0 / 首镜奇观命中 / 抽象词 0 |
| 多机位出图后视频串味 | `mergeShotVisual` 合并 4 机位共识，`pickSceneConsensus` 补回环境，只取本镜出场角色 | 视频提示词是「一个总提示词」，不是人物特写堆砌 |
| 真视频 0.5 元/秒烧钱 | `lib/cost.js` 成本账本：先报价 → 确认 → 200 元/月硬封顶；静态镜走免费运镜 | 与会员制同量级封顶，且每笔花费可查 |
| 长流程跑一半失败就重来 | 幂等续跑、缺图自动占位、关键帧审核闸门、任务队列 | 21 镜 / 84 秒项目可分批恢复 |
| 接入一堆服务就变重 | Node 原生 HTTP + 原生前端，零 npm install | 双击 bat 即用，断网照常跑 |

## 三件套一放

| 资料 | 内容 |
|---|---|
| [README.md](README.md) | 一键启动 · 部署与使用全流程记录（本页） |
| [行业级系统优化方案.md](行业级系统优化方案.md) | 为什么「爆款导演 + 成本闸门」是生存技能 |
| [docs/architecture.svg](docs/architecture.svg) | 系统流水线架构图（14 SKILL / 5 条预设链） |

![系统流水线](docs/architecture.svg)

> 演示视频开场的三张白卡，就是上面这三份资料并排铺开的样子。

## 核心能力

- **双预设 AI 导演**：标准导演（3–5 秒切片 + 首帧生图 / 图生视频时间轴）与爆款总导演（红果榜一法则），都能复制系统提示词、导出 JSON、一键应用回项目。
- **电影感提示词引擎**：9 种运镜、7 段式结构、生理反应微表情、青橙 / 侧逆光 / 体积雾 / PBR 反光预设，多机位画面合成单一总提示词。
- **两阶段出图与人物一致性**：先出预演图人工勾选「晋级」再出正式图；角色四视图、`@参考图` 锚定、只注入本镜出场角色。
- **质检双闸**：导演侧爆款自检（爆点断档 / 奇观命中 / 抽象情绪词），发布侧投放前质检（评分 / 问题 / 修复建议）。
- **全本地后期**：ffmpeg Ken Burns 运镜、黑场转场、片头标题卡、字幕预设、BGM 自动闪避、一键打包发布物料 ZIP。
- **成本闸门**：单价表 + 月度账本 + 生成前报价确认 + 预算拦截，本月花费实时可见。
- **极速降本工作流**：全片强制打 `render_mode`（`static_2D` / `micro_video` / `high_dynamic`），只有高燃镜调用 Seedance 且 ≤15%、单镜成片 ≤3 秒；其余镜 Agnes 首帧 + FFmpeg 缩放动画，0 元。详见 [极速降本工作流.md](极速降本工作流.md)。

## 实测数据（示例项目《我合成了全世界 · 第1集》）

| 指标 | 结果 |
|---|---|
| 分镜 | 21 镜 / 约 82 秒（原始 84.1 秒，high_dynamic 镜钳到 3 秒后），DeepSeek 爆款模式重切 |
| 爆款自检 | 爆点断档 0、首镜奇观命中、抽象情绪词 0、平均强度 9.3 |
| 首镜验证 | 4 机位图（特写 / 侧 45° / 低机位 / 略俯）+ 720×1280 / 24fps / 4.04s 视频 |
| 配音 | 21 / 21 镜，Edge 免费朗读，语速 2.9 字/秒 |
| 成本分级路由 | 21 镜 → `static_2D` 3 镜 / `micro_video` 15 镜 / `high_dynamic` 3 镜（15% 配额 3，超配额降级 5 镜） |
| 一集视频花费 | 原方案约 42 元 → **约 6 元**（仅 3 镜 × 4 秒 API 实付），降本约 **86%** |
| 成本闸门 | 真视频 0.5 元/秒 → 先报价确认 + 月度预算 200 元封顶；免费运镜通道 0 元 |

> 哩布哩布 AI 会员 200 元/月可生成 100+ 条视频（折算约 0.4 元/秒）。本系统不靠换更便宜的接口，而是靠**先报价确认 + 月度封顶 + 免费分流**把花费锁死。

## 界面一览

| AI 导演分镜 · 爆款模式 | 剧本分镜 · 21 镜 |
|---|---|
| ![导演分镜](docs/assets/shot-director.png) | ![剧本分镜](docs/assets/shot-script.png) |

| 分镜配图 · 多机位 | 能力接入 · 视频成本闸门 |
|---|---|
| ![分镜配图](docs/assets/shot-images.png) | ![成本闸门](docs/assets/shot-cost.png) |

## 快速开始

```bash
# Windows：双击即可
启动漫剧工具.bat

# 或任意系统（Node 22+）
node server.js
# → http://127.0.0.1:8848
```

不需要 `npm install`，不需要联网。首次启动自动探测 ffmpeg、中文字体与素材目录；打不开就先双击 `检查环境.bat`。详细说明见 [本地打开指南.md](本地打开指南.md)。

## GitHub Pages 作品集页面

在线地址：**https://lhh2004.github.io/ai-manhua-studio/** · 仓库：**https://github.com/lhh2004/ai-manhua-studio**

### 构建配置

| 项 | 值 |
|---|---|
| 构建方式 | `Deploy from a branch`（纯静态，**无本地构建步骤**） |
| 分支 / 目录 | `master` / `/docs` |
| 入口文件 | `docs/index.html` |
| 页面资源 | `docs/assets/`（封面、演示视频副本、4 张工作台截图）、`docs/architecture.svg` |
| 认证 | Git Credential Manager（首次推送会弹一次 GitHub 授权，之后免输） |

`docs/index.html` 全部用相对路径引用资源，`docs/assets/demo.mp4` 是演示视频的副本（让 Pages 页面能直接播放）。因此页面自包含，不依赖仓库其他目录；推送成功后 GitHub 会在 **1–2 分钟内自动重建**，无需手动点发布。

### 每次更新怎么提交上去

改完文件后，在干净副本 `F:\商业2.0\ai-manju-repo` 里执行一条命令即可：

```bash
node deploy.mjs "这次改了什么"
```

它会依次：① 从主仓库 `local` 拉取新提交 → ② 提交副本里的改动 → ③ `git push origin master` → ④ 反向同步主仓库并提示 Pages 自动重建。不写说明时自动带时间戳。

也可以手动走三步：

```bash
git pull local master          # 把主仓库的更新带进副本
git add -A && git commit -m "更新说明"
git push origin master         # Pages 自动重建
```

> 两个仓库分工：原项目 `F:\商业2.0\ai漫剧全流程` 是**主仓库**（日常开发，含素材与密钥），
> `ai-manju-repo` 是**干净副本**（对外发布）。副本的 `local` remote 指向主仓库、`origin` 指向 GitHub，
> 所以在主仓库里改的内容也能被一键带上去。完整建仓与 Pages 操作记录见 [docs/github-setup.md](docs/github-setup.md)。

## 目录结构

```
ai-manju-repo/
├─ server.js              # Node 原生 HTTP 服务与全部 API
├─ lib/                   # director / cinematic / qc / cost / render / store ...
├─ public/                # 原生 JS 前端（app.js / index.html / styles.css）
├─ skills/                # SKILL 契约 manifest.json + 双实现 + GATES 校验
├─ docs/
│  ├─ index.html          # 作品集单页（可作 GitHub Pages）
│  ├─ architecture.svg    # 系统流水线架构图
│  ├─ assets/             # 产品截图与封面
│  └─ github-setup.md     # 建仓与推送指引
├─ demo/                  # 演示视频、封面、旁白、可复现录制脚本
├─ deploy.mjs             # 一键同步 + 提交 + 推送（Pages 自动重建）
├─ 行业级系统优化方案.md  # 方法论与优化路线
└─ 功能清单.md            # 页面与能力清单
```

## 极速降本工作流（成本分级路由）

**只有被标记为高燃高潮的镜头，才给 Seedance API 发请求。** 这条规则写死在服务端，前端开关不可关闭。

| `render_mode` | 判定 | video_prompt | 成片方式 | 花费 |
| --- | --- | --- | --- | --- |
| `static_2D` | 对话 / 静态环境 / 人物站立 | **空值** | Agnes 首帧 + FFmpeg 镜头推拉 | 0 元 |
| `micro_video` | 微表情 / 发丝飘动 | 不调付费接口 | 免费生图 + FFmpeg 微运镜 | 0 元 |
| `high_dynamic` | 高燃动作 / 物理破碎 / 法术爆炸 | 低动态防崩坏提示词 | Seedance | 按秒 |

硬约束：`high_dynamic` ≤ 全片 15%（超出配额自动降级为 `micro_video`）、单镜成片 ≤3 秒。Seedance 平台最小出 4 秒，落盘后用 FFmpeg 裁到 3 秒，成本按 API 实付秒数如实记账。首帧极致法 + 低动态提示词避免抽卡崩坏，爆发感由剪辑白闪（`fx=flash`）与音效制造，不靠大模型做大动作。

三个入口：`GET /motion-assess` 返回分级看板、`POST /generate-videos` 只对高燃镜报价并等确认、`POST /free-motion` 一键为其余镜生成 FFmpeg 缩放动画（可勾选 Agnes 自动补图，全程 0 元）。完整规则、代码位置与实测数据见 [极速降本工作流.md](极速降本工作流.md)。

## 视频成本闸门

真视频按秒计费（Seedance mini 约 0.5 元/秒），不加控制一集就能烧掉几十元。三层控制：

1. **先报价再花钱**：任何视频生成请求先返回「镜数 × 秒数 × 单价 = 预计花费」，经确认后才调用接口。
2. **月度预算封顶**：默认 200 元/月，超出直接拦截；花费记在 `data/cost.json`（不入库）。
3. **成本分级路由**：非 `high_dynamic` 镜强制走免费通道（Agnes 首帧 + FFmpeg 缩放动画），一键全流程不自动生成付费视频。

单价与预算在「能力接入 → 视频生成」配置，本月花费显示在「分镜配图」页。

## 数据安全

- **API Key 只存你自己的电脑（`data/settings.json`），绝不随程序分发**：公开仓库与打包分享版都不含 `data/`，界面回显一律打码；别人 clone 本项目必须填**他自己**的 Key，调接口扣的是他自己的钱，与你的账号无关。
- 项目数据在 `data/projects/*.json`，素材在 `workspace/<项目ID>/`，复制这两个目录即可迁移。
- `.gitignore` 排除 `.env`、密钥、素材与录屏中间产物；公开仓库里没有任何凭据。
- 旧项目文件自动升级：打开时补齐新字段，老项目直接可用。

## 文档索引

[功能清单](功能清单.md) · [本地打开指南](本地打开指南.md) · [行业级系统优化方案](行业级系统优化方案.md) · [极速降本工作流](极速降本工作流.md) · [生产化改造方案](生产化改造方案.md) · [提示词模板](提示词模板-Seedance5.0.md) · [诊断报告](诊断报告.md) · [使用说明](使用说明.txt) · [作品集单页](docs/index.html) · [建仓与 Pages 指引](docs/github-setup.md) · [一键部署脚本](deploy.mjs)

---

**License:** MIT · 从一句创意到可发布的成片，全程本地运行。
