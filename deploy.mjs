/* 一键把更新提交上去并触发 GitHub Pages 重建
 *
 *   node deploy.mjs "这次改了什么"
 *
 * 流程：从主仓库 local 拉取 → 提交副本改动 → push origin master → 反向同步主仓库
 * 主仓库路径可用环境变量 MANJU_MAIN_REPO 覆盖（默认 F:/商业2.0/ai漫剧全流程）
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MAIN = process.env.MANJU_MAIN_REPO || 'F:/商业2.0/ai漫剧全流程';
const SITE = 'https://lhh2004.github.io/ai-manhua-studio/';

function git(args, cwd = ROOT, timeout = 180000) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] });
}
function attempt(args, cwd = ROOT, timeout = 180000) {
  try { return { ok: true, out: git(args, cwd, timeout).trim() }; }
  catch (e) { return { ok: false, out: String(e.stderr || e.message || '').trim() }; }
}
const info = (s) => console.log('  ' + s);
const fail = (s) => { console.error('\n✗ ' + s); process.exit(1); };

console.log('AI 漫剧全流程 · 一键部署');
console.log('  副本仓库：' + ROOT);

// 0. remote 检查
const remotes = git(['remote']).trim().split(/\s+/).filter(Boolean);
if (!remotes.includes('local') || !remotes.includes('origin')) {
  fail('缺少 remote：需要 local（主仓库）与 origin（GitHub）。详见 docs/github-setup.md');
}

// 1. 把主仓库的新提交带进副本（主仓库需先 commit）
const fetched = attempt(['fetch', 'local', 'master']);
if (!fetched.ok) fail('从主仓库拉取失败：' + fetched.out);
const merged = attempt(['merge', '--ff-only', 'FETCH_HEAD']);
if (!merged.ok) {
  fail('无法快进合并主仓库更新（两边历史分叉）。请先手动处理：\n' + merged.out);
}
info(merged.out.split('\n')[0] || '主仓库无新提交');

// 2. 提交副本里的改动
git(['add', '-A']);
let hasChanges = false;
try { git(['diff', '--cached', '--quiet']); } catch { hasChanges = true; }
if (hasChanges) {
  const msg = process.argv.slice(2).join(' ').trim()
    || `docs: 更新作品集内容 ${new Date().toLocaleString('zh-CN', { hour12: false })}`;
  // 带上兜底身份：换台机器 clone 后未配置 git user 也能直接提交
  const who = process.env.GIT_AUTHOR_NAME || 'LHH2004';
  const mail = process.env.GIT_AUTHOR_EMAIL || 'LHH2004@users.noreply.github.com';
  const c = attempt(['-c', `user.name=${who}`, '-c', `user.email=${mail}`, 'commit', '-m', msg]);
  if (!c.ok) fail('提交失败：' + c.out);
  info('已提交：' + msg);
} else {
  info('副本无新改动');
}

// 3. 推送到 GitHub（Pages 会自动重建）
const pushed = attempt(['push', 'origin', 'master']);
if (!pushed.ok) {
  fail('推送失败（检查网络 / GitHub 授权）：' + pushed.out);
}
info(pushed.out.split('\n').filter(Boolean).slice(-1)[0] || '已推送 origin/master');

// 4. 反向同步主仓库，保持两边历史一致（失败不阻断发布）
if (fs.existsSync(path.join(MAIN, '.git'))) {
  const f = attempt(['fetch', ROOT, 'master'], MAIN);
  const m = f.ok ? attempt(['merge', '--ff-only', 'FETCH_HEAD'], MAIN) : { ok: false, out: f.out };
  info(m.ok ? '主仓库已同步' : '主仓库同步跳过：' + (m.out.split('\n')[0] || '无新提交'));
} else {
  info('未找到主仓库，跳过反向同步（可设 MANJU_MAIN_REPO）');
}

console.log('\n✓ 完成。GitHub Pages 会在 1–2 分钟内自动重建：');
console.log('  ' + SITE);
