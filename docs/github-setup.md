# 建仓与推送指引

> **✅ 当前状态（2026-12-04）**：仓库已创建并推送完成 —— <https://github.com/lhh2004/ai-manhua-studio>（公开，`master` 分支，4 次提交）。
> GitHub Pages 已开启（`master` / `/docs`），在线作品集：<https://lhh2004.github.io/ai-manhua-studio/>（首次构建约 1–2 分钟）。
> 下面的表单值与命令保留作操作记录，无需再执行。

`https://github.com/new` 是**创建仓库的页面**，不是已存在的仓库地址。仓库创建好后才能推送。下面是按项目情况填好的一套值。

## 1. 在 GitHub「创建新仓库」页面这样填

| 字段 | 建议值 |
|---|---|
| Owner（所有者） | `LHH2004`（保持默认） |
| Repository name（仓库名称）* | `ai-manhua-studio` |
| Description（描述） | `从一句创意到可发布成片的本地 AI 漫剧工作台｜零依赖 · 爆款导演 · 成本闸门｜含 53 秒演示视频` |
| 可见性 | **Public（公开）** |
| Add a README | **不要勾选** —— 本地已有 README |
| Add .gitignore | **不要选模板** —— 本地已有 `.gitignore` |
| Choose a license | 可不选 —— 本地已有 `LICENSE`（MIT） |
| 分支算法 | SHA-1（默认） |

> 三个「添加」都保持关闭很重要：GitHub 若自动创建初始提交，远程会与本地历史冲突，推送前还得先 `git pull --rebase`。

点 **Create repository** 后，得到的地址形如：
`https://github.com/LHH2004/ai-manhua-studio.git`

## 2. 推送（已完成）

```bash
cd F:/商业2.0/ai-manju-repo

git remote add origin https://github.com/LHH2004/ai-manhua-studio.git
git push -u origin master
```

本机装有 Git Credential Manager，但当前没有已保存的 github.com 凭据：第一次推送会弹出浏览器授权窗口，用 `LHH2004` 账号登录一次即可。若不想走弹窗，可在 GitHub → Settings → Developer settings → Personal access tokens 生成带 `repo` 权限的 token，推送时用 token 代替密码。

> 当前分支是 `master`（不是 `main`），推送与 Pages 配置都按 `master` 选。

## 3. GitHub Pages（已开启）

推送后：仓库 **Settings → Pages → Build and deployment**：

- Source: `Deploy from a branch`
- Branch: `master` / `/docs`
- Save

稍等片刻访问：`https://LHH2004.github.io/ai-manhua-studio/`
（`docs/index.html` 是入口，视频与截图都在 `docs/assets/` 下，可离线自包含播放。）

## 4. 已做的隔离（不用担心泄密）

`.gitignore` 已排除：`.env`、`data/settings.json`（真实 API Key）、`.trae/`、`.workbuddy/`、`workspace/`（2.3G 素材）、`.screenshots/`（637M 截图）、`bin/`、`libtv/`、`node_modules/`、录屏中间帧与含凭据的调试脚本。

仓库内最大文件是演示视频 `docs/assets/demo.mp4` / `demo/AI漫剧全流程-使用演示-带旁白.mp4`（5.2MB），远低于 GitHub 单文件 100MB 上限。

## 5. 两个本地仓库的关系

- `F:\商业2.0\ai漫剧全流程\.git` —— 原项目主仓库（含 3 次基础提交）
- `F:\商业2.0\ai-manju-repo` —— 从主仓库克隆的干净副本，**推送用这份**
- 副本的 remote：`local` → 主仓库（同步用 `git pull local master`），`origin` → GitHub（推送用 `git push origin master`）

每次在主仓库提交新内容后，在副本里 `git pull` 即可同步，再 `git push` 到 GitHub。
